/**
 * @file The only file that touches abc2svg.
 *
 * vendor/abc2svg is upstream's source, unedited. Whatever we need to be
 * different is done here, through the hooks the engine offers:
 *   - only plain text blocks reach it (it would evaluate `%%beginjs`);
 *   - every symbol gets its exact time before the engine sorts and spaces them;
 *   - voices that share a staff share its clef;
 *   - `%%MIDI` lines, which the engine ignores, are handed on;
 *   - a line too wide for the page is turned over where `lines.ts` says.
 */
import { quoted } from "../shared/theirs.js";
import { Abc, abc2svg, allow, type AbcFont, type AbcSymbol, type AbcSystem, type AbcVoice } from "../generated/abc2svg.js";
import { DRUM_NAMES } from "../sound/gm.js";
import { turns, type Piece } from "./lines.js";
import { KEY_ENDS } from "./source.js";
import { ZERO, add, approximate, mul, ratio, toNumber, type Ratio } from "./ratio.js";

/**
 * The engine keeps voices, maps and much else under the names they have in the tune. Whatever these are, nothing of it may stay
 * on what every object has: other people's tunes are read in the same process.
 */
for (const name of Object.getOwnPropertyNames(Object.prototype)) Object.preventExtensions(Object(({} as Record<string, unknown>)[name]));

/** The engine's units per whole note. */
const WHOLE = 1536;
/** Times are written back to this fraction of a unit, so sums and differences stay exact in a double. */
const GRID = 2 ** 20;

export const TYPE = { BAR: 0, CLEF: 1, GRACE: 4, KEY: 5, METER: 6, MREST: 7, NOTE: 8, REST: 10, TEMPO: 14 } as const;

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
  /** By voice, the brace its staff is in, counted from 1. */
  braces: (number | undefined)[];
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

const ONE = ratio(1);
/** Tuplets in tuplets. */
const DEEPEST = 9;
/** Two times of the engine's are the same. */
const EXACT = 1e-3;
const counts = (s: AbcSymbol): boolean => s.type === TYPE.NOTE || s.type === TYPE.REST;

/**
 * How much longer than written a tuplet is, with all that is in it: `L:1/8=1/4` in a voice
 * doubles its notes. The engine rounds every note of a tuplet and makes up for it in the
 * later ones, so no single note can tell; the whole is right to one unit for each tuplet,
 * and so is the time after it.
 */
function whole(first: AbcSymbol): { longer: Ratio; tuplets: number } {
  const open: { left: number; scale: number }[] = [];
  let [written, length, tuplets] = [0, 0, 0];
  for (let s: AbcSymbol | undefined = first; s; s = s.next) {
    for (const t of (s.tp ?? []).slice(-DEEPEST)) open.push({ left: t.ro, scale: t.q / t.p }), tuplets++;
    if (!counts(s)) continue;
    written += open.reduce((d, t) => d * t.scale, s.dur_orig ?? 0);
    length += s.dur ?? 0;
    for (const t of open) t.left -= 1;
    while (open.length && open.at(-1)!.left <= 0) open.pop();
    if (!open.length) break;
  }
  return { longer: length > 0 && written > 0 ? approximate(length / written, tuplets / written) : ONE, tuplets };
}

/**
 * The one clock. The engine rounds each level of a tuplet to a whole unit, so the
 * time is recomputed from each written value and the tuplets open around it.
 */
function timeVoices(voices: AbcVoice[]): Map<AbcSymbol, Timed> {
  const times = new Map<AbcSymbol, Timed>();
  const exact = new Map<number, Ratio>(); // the engine's time → ours, for voices that join part-way
  for (const voice of voices) {
    const open: { left: number; scale: Ratio }[] = [];
    let [at, longer] = [ZERO, ONE];
    let [expected, rounding] = [0, EXACT];
    for (let s = voice.sym; s; s = s.next) {
      // An unfinished tuplet leaves everything after it without a time of its own.
      const time = Number.isFinite(s.time) ? s.time : expected;
      // A `&` overlay, or a voice brought in by a later %%score, starts away from zero.
      if (Math.abs(time - expected) > (open.length ? EXACT : rounding)) at = exact.get(time) ?? units(time);
      else if (!open.length && !exact.has(time)) exact.set(time, at);
      if (!open.length) rounding = EXACT;
      if (s.tp && !open.length) ({ longer, tuplets: rounding } = whole(s));
      for (const t of (s.tp ?? []).slice(-DEEPEST)) open.push({ left: t.ro, scale: ratio(t.q, t.p) });
      // The last note of an unfinished tuplet has no length at all; it gets the one it was written with.
      const asWritten = Number.isFinite(s.dur_orig) ? s.dur_orig : undefined;
      const lost = s.dur !== undefined && !Number.isFinite(s.dur);
      const length = lost ? toNumber(open.reduce((d, t) => mul(d, t.scale), units(asWritten ?? 0))) * WHOLE : s.dur ?? 0;
      const dur = counts(s) && open.length
        ? open.reduce((d, t) => mul(d, t.scale), asWritten === undefined ? units(length) : mul(units(asWritten), longer))
        : units(length);
      expected = time + length;
      times.set(s, { at, dur });
      at = add(at, dur);
      if (counts(s)) {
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

/** The engine's flags for a staff where a brace opens and closes, inside a bracket or not. */
const [BRACE_OPENS, BRACE_CLOSES] = [0x101, 0x202];

/**
 * Which voices `%%score` and `%%staves` put in one `{ }`. A later line may bring in the
 * other hand of a brace that was there before: it is the same brace.
 */
function bracesOf(engine: Abc, voices: AbcVoice[]): (number | undefined)[] {
  const found: (number | undefined)[] = voices.map(() => undefined);
  let count = 0;
  for (let system: AbcSystem | undefined = engine.get_cur_sy(); system; system = system.next) {
    const { voices: placed, staves } = system;
    const braces: number[][] = [];
    let open = false;
    staves.forEach((staff, st) => {
      const flags = staff?.flags ?? 0;
      if (flags & BRACE_OPENS) { braces.push([]); open = true; }
      if (open) voices.forEach((_, v) => { if (placed[v]?.st === st) braces.at(-1)!.push(v); });
      if (flags & BRACE_CLOSES) open = false;
    });
    for (const together of braces) {
      const brace = together.map((v) => found[v]).find(Boolean) ?? ++count;
      for (const v of together) found[v] ??= brace;
    }
  }
  return found;
}

const SQUARE = /[\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe6f\uff00-\uff60\uffe0-\uffe6]/;
const squareTwins = new WeakMap<AbcFont, AbcFont>();
/**
 * The engine takes every letter beyond ASCII to be as wide as an `a`. Chinese, Japanese and Korean
 * ones are twice that, so a syllable in them stood beside its note, and the line that holds it ran
 * through it. Such a syllable gets a font that is the same but for that `a`.
 */
function widthOfSyllables(voice: AbcVoice): void {
  for (let s = voice.sym; s; s = s.next) for (const syllable of s.a_ly ?? []) {
    if (!syllable || !SQUARE.test(syllable.t)) continue;
    const { font } = syllable;
    let twin = squareTwins.get(font);
    if (!twin) {
      let widths: number[] | undefined; // the engine fills the table when it first uses the font
      twin = Object.create(font, { cw_tb: { get: () => (widths ??= Object.assign(Array.from(font.cw_tb), { 0x61: font.size / font.swfac })) } }) as AbcFont;
      squareTwins.set(font, twin);
    }
    syllable.font = twin;
  }
}

/**
 * A tempo beside a bar line goes after it. The engine puts one that is written in another voice, or
 * just ahead of the bar line, before it; and if the line ends there at a repeat sign, which it
 * divides between the two lines, all the music after that is left off the page.
 */
function tempoAfterBar(voice: AbcVoice): void {
  for (let s = voice.sym; s; s = s.next) {
    const bar = s.next;
    if (s.type !== TYPE.TEMPO || bar?.type !== TYPE.BAR) continue;
    const [before, after] = [s.prev, bar.next];
    if (before) before.next = bar;
    else voice.sym = bar;
    bar.prev = before;
    bar.next = s;
    s.prev = bar;
    s.next = after;
    if (after) after.prev = s;
    s = bar; // it may stand before another
  }
}

/**
 * Whoever shows the page says for themselves who plays and how fast it starts, in words that
 * can be pressed. A tempo that measures itself by the one before it is the page's to print.
 */
function leaveToTheReader(voice: AbcVoice): void {
  delete voice.nm;
  delete voice.snm;
  for (let s = voice.sym; s && !s.time; s = s.next) if (s.type === TYPE.TEMPO && !s.new_beat) s.invis = true;
}

/**
 * Mark where the author's lines turn over. Runs when the widths are known and before the
 * engine cuts the music into lines, which it does wherever a symbol says `soln`. Left to
 * itself it may cut a long word in two, and draws the note under it twice or not at all.
 * Returns how many times this width the page must be for everything to go on it.
 */
function breakLines(engine: Abc, first: AbcSymbol): number {
  const { maxshrink } = engine.cfmt();
  const [voice] = engine.get_voice_tb();
  const wide = (...symbols: (AbcSymbol | undefined)[]) => symbols.reduce((sum, s) => {
    if (!s) return sum;
    engine.set_width(s);
    return sum + s.wl! + s.wr!;
  }, 0);
  let bracket = 0;
  for (let system: AbcSystem | undefined = engine.get_cur_sy(); system; system = system.next)
    for (const staff of system.staves) bracket = Math.max(bracket, staff && staff.flags & 0x500 ? 12 : staff && staff.flags & 0x5 ? 6 : 0);
  const page = engine.get_lwidth() - wide(voice?.clef, voice?.ckey) - bracket;
  let line = page - wide(voice?.meter);
  // `%%barsperstaff`: the engine is about to mark these places itself.
  const each = first.fmt?.barsperstaff;
  let bars = 0;
  for (let s: AbcSymbol | undefined = each ? first : undefined; s; s = s.ts_next) {
    if (s.type !== TYPE.BAR || !s.bar_num || ++bars % each!) continue;
    while (s.ts_next?.type === TYPE.BAR) s = s.ts_next;
    if (s.ts_next) s.ts_next.soln = true;
  }
  type Place = Piece & { start: AbcSymbol };
  let pieces: Place[] = [];
  const begin = (start: AbcSymbol, breaks: Piece["breaks"], opens?: Piece["opens"]) => { pieces.push({ start, nice: 0, least: 0, edge: 0, breaks, ...(opens ? { opens } : {}) }); };
  begin(first, 0);
  let narrow = 1;
  const lineEnds = () => {
    // What goes on one line, however tight, is the engine's to set.
    if (pieces.reduce((sum, p) => sum + p.least, pieces.at(-1)!.edge + (pieces[0]!.opens?.least ?? 0)) >= line) {
      const starts = turns(pieces, page, line);
      for (const i of starts ?? []) pieces[i]!.start.soln = true;
      if (!starts) narrow = Math.max(narrow, ...pieces.map((p) => ((p.opens?.least ?? 0) + p.least + p.edge) / Math.min(page, line)));
    }
    [pieces, line] = [[], page];
  };
  /** Voices in the middle of a beam. */
  const beams = new Set<number>();
  let ended = false;
  let opening = false;
  /** The bar lines just passed, where they carry a sign that belongs to what comes after. */
  let sign: Piece["opens"];
  for (let s: AbcSymbol | undefined = first; s; ) {
    // Everything that stands at one place across the staves.
    const here = s;
    let [turned, held] = [false, beams.size > 0];
    let bar: AbcSymbol | undefined;
    do {
      turned ||= Boolean(s.soln); // sometimes 1
      if (s.type === TYPE.BAR) bar ??= s;
      held ||= Boolean(s.in_tuplet);
      if (s.beam_st) beams.add(s.v ?? 0);
      if (s.beam_end) beams.delete(s.v ?? 0);
      s = s.ts_next;
    } while (s && !s.seqst);
    turned &&= here !== first;
    // A new key at the start of a line is printed at the end of the one before.
    opening = (opening || turned) && (here.type === TYPE.KEY || here.type === TYPE.METER || here.type === TYPE.CLEF);
    const before = pieces.at(-1)!;
    // Where no time has passed there is nowhere to turn: a grace note stays with its note.
    if (turned || (before.least && !bar && here.time !== before.start.time)) {
      before.edge = here.wr ?? 0;
      if (turned) lineEnds();
      begin(here, turned || ended ? 0 : held ? 2 : 1, ended ? sign : undefined);
    }
    const least = here.shrink ?? 0;
    const nice = Math.max(least, least * maxshrink + (here.space ?? 0) * (1 - maxshrink));
    if (bar && !ended) sign = bar.text || bar.bar_type?.endsWith(":") ? { nice: 0, least: 0 } : undefined;
    if (bar && sign) sign = { nice: sign.nice + nice, least: sign.least + least };
    ended = Boolean(bar);
    if (opening) continue;
    const piece = pieces.at(-1)!;
    piece.least += least;
    piece.nice += nice;
  }
  lineEnds();
  return narrow;
}

function* linked(symbol: AbcSymbol | undefined): Generator<AbcSymbol> {
  for (let s = symbol; s; s = s.next) yield s;
}

/** A page this many times too narrow is drawn again on a wider one. */
export const NARROW = 1.02;
/** Thrown to leave a page that is going to be. Left to cut the lines itself, the engine loses notes, and on some words it never comes back. */
const UNWANTED = new Error("This page is not wanted");
/** Steps above or below, and the width of a `y`: nothing that is music comes near. */
const FARTHEST = 200, WIDEST = 5000;
/** Of all loops of the engine together. The pieces of the front page take 80,000, and 50,000 notes in forty voices 22 million. */
const MOST_TURNS = 60e6;
/** Those that follow a `&` included. */
const MOST_VOICES = 500;
/** With the repeats written out it may be as many again. More than that, and nobody waits for the page. */
export const MOST_NOTES = 50_000;
/** Letters in all directives together, and staves in all their systems. */
const MOST_SAID = 500_000, MOST_STAVES = 20_000;
class TooMany extends Error {}

export const UNFINISHED_PAGE = "The page could not be finished";

/** Said of `[Q:1/4=60]` in a tune that began at our own tempo. */
const BESIDE_THE_POINT = /^No previous tempo/;

/** What the engine calls an error and a player would shrug at. H to W are letters for ornaments a tune defines itself; a stray dash is a lost tie; a mark nobody knows is left out. */
const HARMLESS = /^(Bad tie|Different bars|Bad character "[-H-Wh-w]"|There cannot be chord symbols on measure bars|Unknown decoration|Too many words in lyric line)/;

/**
 * The engine fills words of the tune into its messages. Around them go two marks that no tune can have, by way of
 * its own table of translations, so that afterwards it is known whose words they are.
 */
const [THEIRS, OURS] = ["\u0001", "\u0002"];
const MARKED = new Proxy({} as Record<string, string>, {
  get: (_, message) => (typeof message === "string" && message.includes("$") ? message.replace(/'\$(\d)'|(!\$\d!|%%\$\d|\$\d)/g, (_all, n?: string, other?: string) => `${THEIRS}${other ?? `$${n}`}${OURS}`) : undefined),
});
const unmarked = (message: string) => message.replace(new RegExp(`${THEIRS}([^${OURS}]*)${OURS}`, "g"), (_, text: string) => quoted(text, 60));
/** What to do about it, where that is one short sentence. */
const ADVICE: [message: RegExp, advice: string][] = [
  [/^Unknown decoration/, ', so it is left out. A word over the staff is written as text: "^like this" before the note'],
  [/^Too many words in lyric line/, ": what is over is left out"],
];

export function runEngine(written: string, listener: Listener): void {
  allow(MOST_TURNS);
  // All engines share the lists of fonts, and each tune would leave a few in them.
  abc2svg.font_tb.length = 0;
  abc2svg.font_st = {};
  const source = written.replaceAll(THEIRS, " ").replaceAll(OURS, " ");
  const directives: Directive[] = [];
  let times = new Map<AbcSymbol, Timed>();
  let parsed = false;
  const engine: Abc = new Abc({
    read_file: () => "",
    imagesize: "",
    textrans: MARKED,
    errbld: (severity, filled, _file, offset) => {
      const text = unmarked(filled);
      if (BESIDE_THE_POINT.test(text)) return;
      // A mark is looked up without its place, but the line that is being read has one.
      if (!parsed) return listener.onProblem(text + (ADVICE.find(([message]) => message.test(text))?.[1] ?? ""), severity === "error" && !HARMLESS.test(text), offset ?? engine.get_parse()?.istart);
      // From here on it is about the page, not about what the author wrote.
      const [, needs, has] = /^Line too much shrunk ([\d.]+) \S+ ([\d.]+)/.exec(text) ?? [];
      if (needs) listener.onNarrow?.(Number(needs) / Number(has));
    },
    get_abcmodel: (_first, voices, _names, info) => {
      if (parsed) return;
      parsed = true;
      listener.onParsed({ voices, times, info, directives, braces: bracesOf(engine, voices) });
      if (listener.onSvg) voices.forEach(leaveToTheReader);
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
  const pipes = /^[ \t]*%%[ \t]*temperament/m.test(source) ? -1 : source.search(/^[ \t]*K:[ \t]*H[Pp]|\[K:[ \t]*H[Pp]/m);
  const inTune = (voices: AbcVoice[]) => {
    for (const voice of voices)
      for (let s = voice.sym; s; s = s.next)
        for (const chord of s.type === TYPE.GRACE ? linked(s.extra) : [s])
          if (s.istart > pipes) for (const note of chord.notes ?? []) note.midi = Math.floor(note.midi - 1);
  };

  const firstLabel = source.search(/^V:|\[V:/m);
  const header = source.search(/^K:/m);
  const directive = engine.do_pscom;
  let said = 0, staves = 0;
  engine.do_pscom = function (text) {
    const [name, command, ...params] = text.trim().split(/\s+/);
    // One letter may stand for a whole directive (`U:`), and be there many times.
    if ((said += text.length) > MOST_SAID || (/^\s*(?:score|staves|staffbreak)\b/.test(text) && (staves += this.get_voice_tb().length + 1) > MOST_STAVES)) throw new TooMany("This has more directives than can be read.");
    // The first would call whatever the engine has under a name, and the second writes where all tunes read.
    if (name === "loadjs" || name === "chordalias") return;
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
    // What the player sets around the page is not for the tune to print there.
    if (name === "writefields" && params[0] !== "0" && listener.onSvg) {
      const letters = command?.replace(/[TCO]/g, "");
      if (letters) directive.call(this, `writefields ${letters} ${params.join(" ")}`);
      return;
    }
    // `%%percmap g closed-hi-hat x` is abcjs's way of saying `%%MIDI drummap g 42`.
    if (name === "percmap" && command) {
      const offset = this.get_parse().istart;
      const drum = Number(params[0]) || DRUM_NAMES.indexOf(params[0]?.toLowerCase() ?? "") + 35;
      if (drum < 35) return listener.onProblem(`%%percmap: there is no drum called ${quoted(params[0], 40)}.`, false, offset);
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

  // The engine measures every symbol, makes room for words and chord names, and when it is about to
  // cut the lines asks once more for the first clef.
  const measure = engine.set_width;
  let stage: "measuring" | "cutting" | "done" = listener.onSvg ? "measuring" : "done";
  engine.set_width = function (s) {
    measure.call(this, s);
    const first = this.get_tsfirst();
    if (stage === "done" || !first) return;
    const voice = this.get_voice_tb()[0]!;
    if (stage === "measuring") {
      if (!s.ts_next) stage = "cutting";
    } else if (s === voice.clef) {
      stage = "done"; // breakLines() measures too
      const narrow = breakLines(this, first);
      if (narrow > 1 && listener.onNarrow) {
        listener.onNarrow(Math.max(narrow, NARROW + 0.01));
        throw UNWANTED;
      }
    }
  };

  // What follows a `&` begins as a copy of its voice, with the sharp that is tied over the bar line there.
  const read = engine.new_note;
  let known = 0, count = 0;
  engine.new_note = function (...parsed) {
    // Rests and grace notes are among them.
    if (++count > 2 * MOST_NOTES) throw new TooMany(`This is more than ${MOST_NOTES.toLocaleString("en")} notes, which is as much as can be read.`);
    for (const voices = this.get_voice_tb(); known < voices.length; known++) {
      if (known >= MOST_VOICES) throw new TooMany(`This is more than ${MOST_VOICES} voices, which is as much as can be read.`);
      if (voices[known]!.second) voices[known]!.acc_tie = null;
    }
    const parse = this.get_parse();
    if (parse.pq !== told) parse.pq = Object.assign(told, parse.pq);
    const symbol = read.apply(this, parsed);
    // A line is drawn for every step beside the staff, and paper is as wide as somebody asks for.
    for (const note of symbol?.notes ?? []) note.pit = Math.max(-FARTHEST, Math.min(note.pit, FARTHEST));
    if (symbol?.width) symbol.width = Math.min(symbol.width, WIDEST);
    return symbol;
  };
  // A tempo that several voices write is one. The engine knows it by its time; but the notes of a tuplet have their full
  // length until it closes, and then the clock goes back, so that another tempo can come at the time of one before it.
  // What a voice has written itself is never the same.
  const by = new Map<string | symbol, AbcVoice | undefined>();
  const told = new Proxy<Record<string, number>>({}, {
    set: (marks, mark, at) => (by.set(mark, engine.get_curvoice()), Reflect.set(marks, mark, at)),
    get: (marks, mark) => (String(mark).startsWith("Q") && by.get(mark) === engine.get_curvoice() ? undefined : Reflect.get(marks, mark)),
  });

  // It writes a comma or an apostrophe for each.
  const words = engine.set_vp;
  engine.set_vp = function (said) {
    words.call(this, said.map((word, i) => (said[i - 1] === "octave=" && Math.abs(Number(word)) > 9 ? "0" : word)));
  };

  const adjust = engine.voice_adj;
  engine.voice_adj = function (staffChange) {
    adjust.call(this, staffChange);
    if (staffChange) return; // the voices are still being read
    if (pipes >= 0) inTune(this.get_voice_tb());
    this.get_voice_tb().forEach(tempoAfterBar);
    this.get_voice_tb().forEach(widthOfSyllables);
    times = timeVoices(this.get_voice_tb());
    shareClefs(this, this.get_voice_tb());
  };

  try {
    engine.tosvg("score", source.endsWith("\n") ? source : `${source}\n`); // without it `%%tune` on the last line begins again at the first
  } catch (error) {
    if (error === UNWANTED) return;
    if (error instanceof TooMany) return listener.onProblem(error.message, true);
    // The engine has bugs of its own. If it fails in layout, what was read before then stands.
    listener.onProblem(parsed ? `${UNFINISHED_PAGE}: something in the notation trips the engraver.` : "The notation could not be read: something in it trips the parser.", !parsed);
    console.debug("abc2svg:", error);
  }
}
