/**
 * @file The only file that touches abc2svg.
 *
 * vendor/abc2svg is upstream's source, unedited. Whatever we need to be
 * different is done here, through the hooks the engine offers:
 *   - only plain text blocks reach it (it would evaluate `%%beginjs`);
 *   - every symbol gets its exact time before the engine sorts and spaces them;
 *   - voices that share a staff share its clef;
 *   - `%%MIDI` lines, which the engine ignores, are handed on.
 */
import { Abc, type AbcSymbol, type AbcVoice } from "../generated/abc2svg.js";
import { DRUM_NAMES } from "../sound/gm.js";
import { KEY_ENDS } from "./source.js";
import { ZERO, add, approximate, mul, ratio, toNumber, type Ratio } from "./ratio.js";

/** The engine's units per whole note. */
const WHOLE = 1536;
/** Times are written back to this fraction of a unit, so sums and differences stay exact in a double. */
const GRID = 2 ** 20;

export const TYPE = { BAR: 0, GRACE: 4, METER: 6, MREST: 7, NOTE: 8, REST: 10, TEMPO: 14 } as const;

export interface Timed {
  at: Ratio;
  dur: Ratio;
}

/** A `%%MIDI` line, or `%%transpose`. `voice` is null when it stands before any `V:` and speaks for the whole tune. */
export interface Directive {
  voice: string | null;
  offset: number;
  command: string;
  params: string[];
}

export interface Parsed {
  voices: AbcVoice[];
  times: Map<AbcSymbol, Timed>;
  info: Record<string, string | undefined>;
  directives: Directive[];
}

export interface Listener {
  /** Once, after parsing and before layout. Layout adds bar symbols of its own at line breaks. */
  onParsed(parsed: Parsed): void;
  /** `severe` when notation was lost, not merely odd. */
  onProblem(message: string, severe: boolean, offset?: number): void;
  /** A line did not fit: it needs this many times the width. */
  onNarrow?(times: number): void;
  /** Asks for the page, which comes a line of music at a time. */
  onSvg?(svg: string): void;
  /** Called with each note and rest as it is drawn. An empty box named `n` and the number returned is put over it; `data-at` says how far into it the note stands. */
  onDrawn?(type: "note" | "rest", start: number, x: number): number;
}

/** Engine units → whole notes. */
export const units = (x: number): Ratio => (Number.isInteger(x) ? ratio(x, WHOLE) : approximate(x / WHOLE));
const onGrid = (r: Ratio): number => Math.round(toNumber(r) * WHOLE * GRID) / GRID;

/**
 * The one clock. The engine rounds each level of a tuplet to a whole unit, so the
 * time is recomputed from each written value and the tuplets open around it.
 */
function timeVoices(voices: AbcVoice[]): Map<AbcSymbol, Timed> {
  const times = new Map<AbcSymbol, Timed>();
  const exact = new Map<number, Ratio>(); // the engine's time → ours, for voices that join part-way
  for (const voice of voices) {
    const open: { left: number; scale: Ratio }[] = [];
    let at = ZERO;
    let expected = 0;
    for (let s = voice.sym; s; s = s.next) {
      // An unfinished tuplet leaves everything after it without a time of its own.
      const time = Number.isFinite(s.time) ? s.time : expected;
      // A `&` overlay, or a voice brought in by a later %%score, starts away from zero.
      if (Math.abs(time - expected) > 1e-3) at = exact.get(time) ?? units(time);
      else if (!open.length && !exact.has(time)) exact.set(time, at);
      for (const t of s.tp ?? []) open.push({ left: t.ro, scale: ratio(t.q, t.p) });
      // The last note of an unfinished tuplet has no length at all; it gets the one it was written with.
      const asWritten = Number.isFinite(s.dur_orig) ? s.dur_orig : undefined;
      const lost = s.dur !== undefined && !Number.isFinite(s.dur);
      const length = lost ? toNumber(open.reduce((d, t) => mul(d, t.scale), units(asWritten ?? 0))) * WHOLE : s.dur ?? 0;
      let dur = units(length);
      const counts = s.type === TYPE.NOTE || s.type === TYPE.REST;
      if (counts && open.length) {
        const written = open.reduce((d, t) => mul(d, t.scale), units(asWritten ?? length));
        // `dur=` on a voice scales outside the tuplets; trust the engine there. One unit of
        // rounding for each open tuplet is not a reason to.
        if (Math.abs(toNumber(written) * WHOLE - length) <= open.length + 1) dur = written;
      }
      expected = time + length;
      times.set(s, { at, dur });
      at = add(at, dur);
      if (counts) {
        for (const t of open) t.left -= 1;
        while (open.length && open.at(-1)!.left <= 0) open.pop();
      }
    }
  }
  for (const [s, { at, dur }] of times) {
    s.time = onGrid(at);
    if (s.dur !== undefined && s.dur !== 0) s.dur = onGrid(dur);
    if (s.type === TYPE.GRACE) for (let g = s.extra; g; g = g.next) g.time = s.time;
  }
  return times;
}

/**
 * Since 1.23.2 a staff whose voices name different clefs is given an automatic one,
 * which turns over in the middle of a bar. The first voice's clef is the staff's.
 */
function shareClefs(engine: Abc, voices: AbcVoice[]): void {
  const placed = engine.get_cur_sy().voices;
  voices.forEach((voice, v) => {
    const first = voices.findIndex((_, u) => placed[u] && placed[v] && placed[u].st === placed[v].st);
    if (first >= 0 && first < v && voice.clef && voices[first]!.clef) voice.clef = { ...voice.clef, clef_type: voices[first]!.clef.clef_type };
  });
}

function* linked(symbol: AbcSymbol | undefined): Generator<AbcSymbol> {
  for (let s = symbol; s; s = s.next) yield s;
}

export const UNFINISHED_PAGE = "The page could not be finished";

/** Said of `[Q:1/4=60]` in a tune that began at our own tempo. */
const BESIDE_THE_POINT = /^No previous tempo/;

/** What the engine calls an error and a player would shrug at. H to W are letters for ornaments a tune defines itself; a stray dash is a lost tie. */
const HARMLESS = /^(Bad tie|Different bars|Bad character '[-H-Wh-w]'|There cannot be chord symbols on measure bars)/;

export function runEngine(source: string, listener: Listener): void {
  const directives: Directive[] = [];
  let times = new Map<AbcSymbol, Timed>();
  let parsed = false;
  const engine: Abc = new Abc({
    read_file: () => "",
    imagesize: "",
    errbld: (severity, text, _file, offset) => {
      if (BESIDE_THE_POINT.test(text)) return;
      if (!parsed) return listener.onProblem(text, severity === "error" && !HARMLESS.test(text), offset);
      // From here on it is about the page, not about what the author wrote.
      const [, needs, has] = /^Line too much shrunk ([\d.]+) \S+ ([\d.]+)/.exec(text) ?? [];
      if (needs) listener.onNarrow?.(Number(needs) / Number(has));
    },
    get_abcmodel: (_first, voices, _names, info) => {
      if (parsed) return;
      parsed = true;
      listener.onParsed({ voices, times, info, directives });
    },
    ...(listener.onSvg ? { img_out: listener.onSvg } : {}),
    ...(listener.onDrawn ? { anno_stop: (type, start, _stop, x, y, width, height, symbol) => {
      if (type !== "note" && type !== "rest") return;
      const at = symbol?.x ?? x;
      engine.out_svg(`<rect class="n${listener.onDrawn!(type, start, at)}" data-at="${(at - x).toFixed(1)}" x="`);
      engine.out_sxsy(x, '" y="', y);
      engine.out_svg(`" width="${width.toFixed(1)}" height="${engine.ah(height).toFixed(1)}"/>\n`);
    } } : {}),
  });

  // The parser hands every `begin` block to this method however the directive was
  // spelled or its prefix changed, so a script cannot get past it by syntax.
  const block = engine.do_begin_end;
  engine.do_begin_end = function (type, option, text) {
    if (type === "text") block.call(this, type, option, text);
  };

  // The engine tunes `K:HP` like a set of pipes, a semitone and a half sharp, and one by one
  // out of tune with every other instrument. Here a pipe tune sounds as it is written.
  const pipes = /^\s*%%\s*temperament/m.test(source) ? -1 : source.search(/^\s*K:\s*H[Pp]|\[K:\s*H[Pp]/m);
  const inTune = (voices: AbcVoice[]) => {
    for (const voice of voices)
      for (let s = voice.sym; s; s = s.next)
        for (const chord of s.type === TYPE.GRACE ? linked(s.extra) : [s])
          if (s.istart > pipes) for (const note of chord.notes ?? []) note.midi = Math.floor(note.midi - 1);
  };

  const firstLabel = source.search(/^V:|\[V:/m);
  const header = source.search(/^K:/m);
  const directive = engine.do_pscom;
  engine.do_pscom = function (text) {
    const [name, command, ...params] = text.trim().split(/\s+/);
    if (name === KEY_ENDS) {
      const { acc, ckey } = this.get_curvoice() ?? {};
      acc?.forEach((sharps, pitch) => { if (sharps === ckey?.k_map?.[pitch % 7]) delete acc[pitch]; });
      return;
    }
    if (name?.toUpperCase() === "MIDI" && command) {
      const offset = this.get_parse().istart;
      const voice = firstLabel >= 0 && offset > firstLabel ? this.get_curvoice()?.id ?? null : null;
      directives.push({ voice, offset, command, params });
      return;
    }
    // `%%percmap g closed-hi-hat x` is abcjs's way of saying `%%MIDI drummap g 42`.
    if (name === "percmap" && command) {
      const offset = this.get_parse().istart;
      const drum = Number(params[0]) || DRUM_NAMES.indexOf(params[0]?.toLowerCase() ?? "") + 35;
      if (drum < 35) return listener.onProblem(`%%percmap: there is no drum called "${params[0] ?? ""}".`, false, offset);
      directives.push({ voice: null, offset, command: "drummap", params: [command, String(drum)] });
      return;
    }
    // The engine moves what is printed and leaves the pitch it was written at; the reader
    // moves that. After a key change it would never come back from this.
    if (name === "transpose" && command) {
      const offset = this.get_parse().istart;
      if (offset > header) return listener.onProblem("%%transpose belongs in the header, before K:. It is left out here.", false, offset);
      directives.push({ voice: null, offset, command: "%%transpose", params: [command] });
    }
    directive.call(this, text);
  };

  const adjust = engine.voice_adj;
  engine.voice_adj = function (staffChange) {
    adjust.call(this, staffChange);
    if (staffChange) return; // the voices are still being read
    if (pipes >= 0) inTune(this.get_voice_tb());
    times = timeVoices(this.get_voice_tb());
    shareClefs(this, this.get_voice_tb());
  };

  try {
    engine.tosvg("score", source);
  } catch (error) {
    // The engine has bugs of its own. If it fails in layout, what was read before then stands.
    listener.onProblem(parsed ? `${UNFINISHED_PAGE}: something in the notation trips the engraver.` : "The notation could not be read: something in it trips the parser.", !parsed);
    console.debug("abc2svg:", error);
  }
}
