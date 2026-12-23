/**
 * @file ABC text → a Score: every note with its exact time and the characters
 *       that wrote it.
 *
 * The one reading. Page, sound, checks, Stage and every conversion start from
 * here; nothing else interprets ABC.
 */
import { TYPE, runEngine, units, type Parsed } from "./engine.js";
import { ZERO, add, compare, equal, ratio, toNumber, type Ratio } from "./ratio.js";
import { applyEdits, tidy, restWhereLeftOut, type Edit, type Source } from "./source.js";

/** Where something is written, as offsets into the ABC the caller passed. */
export interface Span {
  start: number;
  end: number;
}

export interface ScoreNote {
  /** Offset of the note in the ABC: unique, and what a click or an edit needs. */
  id: number;
  span: Span;
  voice: number;
  bar: number;
  at: Ratio;
  dur: Ratio;
  /** MIDI numbers; a quarter-tone is .5. Empty for a rest. */
  pitches: number[];
  /** Per pitch: the letter it is written with, so 63 is known to be E flat and not D sharp. */
  letters: string[];
  /** Per pitch: tied into the next note. */
  tied: boolean[];
  marks: string[];
  text: string[];
  chord?: string;
  /** One syllable per verse. */
  lyrics: string[];
  grace: number[];
  /** `%%MIDI program` in force here. 128 is a drum kit. */
  program: number;
  /** 0 to 127, where the band or the tune asks for one. */
  volume?: number;
}

export interface ScoreBar {
  index: number;
  at: Ratio;
  length: Ratio;
  /** Null for free metre (`M:none`). */
  meter: Ratio | null;
  /** The metre as written: `6/8` and `3/4` last as long and are not the same. */
  signature: string;
  /** The bar line that ends it, as written: `|`, `:|`, `||`, `|]`. Several in a row are separated by a space. */
  close: string;
  /** The bar line that opens it (what closed the bar before), and the ending number it carries, if any. */
  open: string;
  ending?: string;
  /** Marks written on the closing bar line, such as `D.C.`. */
  marks?: string[];
  span: Span;
}

export interface ScoreVoice {
  id: string;
  name: string;
  /** Written with `&` inside another voice's bars. */
  overlay: boolean;
  /** Set on the parts the band adds; their notes have no notehead, and an `id` of -1. */
  band?: "bass" | "chords" | "drums";
  bars: ScoreBar[];
  notes: ScoreNote[];
}

export interface Score {
  abc: string;
  title: string;
  voices: ScoreVoice[];
  /** Bars counted before the music starts, at times below zero. */
  countIn?: ScoreVoice;
  /** Tempo changes, in seconds per whole note. The first is at 0; `written` is false if nobody asked for it. */
  tempo: { at: Ratio; secondsPerWhole: number; written: boolean }[];
  /** `%%MIDI` lines, in source order. */
  directives: { voice: string | null; offset: number; command: string; params: string[] }[];
  /** Voices left out of part of the page, which rest there. */
  rests: { voice: string; bars: number }[];
  /** What the parser could not read, and where. Lines count from 1. */
  problems: { message: string; severe: boolean; offset?: number; line?: number }[];
}

/** 180 quarter notes a minute: what players of ABC have always done when a tune does not say. */
const UNWRITTEN_TEMPO: Score["tempo"][number] = { at: ZERO, secondsPerWhole: 4 / 3, written: false };

/** A length divided by zero never returns from the parser. */
const DIVIDED_BY_ZERO = /[A-Ga-gxz\]][,']*\d*\/+0+(?![\d.])/;

const LETTERS = "CDEFGAB";
/** The engine counts staff steps, with middle C at 16. */
const letterOf = (step: number) => LETTERS[(((step - 16) % 7) + 7) % 7]!;
const metreOf = (written: { top: string; bot?: string }[] | undefined) =>
  written?.map((m) => (m.bot ? `${m.top}/${m.bot}` : m.top)).join("") || "none";

function readVoice(voice: Parsed["voices"][number], index: number, { times, directives }: Parsed, source: Source) {
  const out: ScoreVoice = { id: voice.id, name: voice.nm ?? "", overlay: /\do\d*$/.test(voice.id), bars: [], notes: [] };
  const tempo: Score["tempo"] = [];
  const programs = directives.filter((d) => d.command === "program" && (d.voice === null || d.voice === voice.id))
    .map((d) => ({ offset: d.offset, program: Number(d.params.at(-1)) })).filter((d) => d.program >= 0 && d.program < 128);
  const programAt = (offset: number) => programs.findLast((d) => d.offset < offset)?.program ?? 0;
  let meter = voice.meter.wmeasure > 1 ? units(voice.meter.wmeasure) : null;
  let signature = metreOf(voice.meter.a_meter);
  let length = ZERO;
  let barAt: Ratio | null = null;
  let from = -1;
  let opening = "";
  let ending: string | undefined;
  let grace: number[] = [];

  /** The bar so far ends here. `line` also opens the next. */
  const closeBar = (line: string, end: number) => {
    out.bars.push({
      index: out.bars.length, at: barAt!, length, meter, signature, close: line, open: opening,
      ...(ending ? { ending } : {}), span: { start: source.origin(from), end: source.origin(end) },
    });
    opening = line;
    ending = undefined;
    length = ZERO;
    barAt = null;
    from = -1;
  };

  for (let s = voice.sym; s; s = s.next) {
    // The engine adds a few symbols of its own after the notes are timed, the opening tempo among them.
    const { at, dur } = times.get(s) ?? { at: units(s.time), dur: ZERO };
    if (s.type === TYPE.METER) {
      meter = (s.wmeasure ?? 0) > 1 ? units(s.wmeasure!) : null;
      signature = metreOf(s.a_meter);
    } else if (s.type === TYPE.TEMPO) {
      if (s.tempo && s.tempo_notes?.length)
        tempo.push({ at, secondsPerWhole: 60 / (s.tempo * toNumber(units(s.tempo_notes.reduce((a, b) => a + b)))), written: true });
    } else if (s.type === TYPE.BAR) {
      const line = s.bar_type ?? "|";
      if (length.n > 0n) {
        closeBar(line, s.istart);
        ending = s.text;
      } else {
        // Bar lines with nothing between them (`| :|`, or `|` and then `[1` on the
        // next row) are one boundary, and keep all that was written on it.
        opening = opening ? `${opening} ${line}` : line;
        ending = s.text ?? ending;
        const before = out.bars.at(-1);
        if (before) before.close = opening;
      }
      const closed = out.bars.at(-1);
      if (closed && s.a_dd?.length) closed.marks = [...(closed.marks ?? []), ...s.a_dd.map((d) => d.name)];
    } else if (s.type === TYPE.GRACE) {
      for (let g = s.extra; g; g = g.next)
        if (g.type === TYPE.NOTE) grace.push(...(g.notes ?? []).map((n) => n.midi));
    } else if (s.type === TYPE.NOTE || s.type === TYPE.REST || s.type === TYPE.MREST) {
      const notes = s.type === TYPE.NOTE ? s.notes ?? [] : [];
      const annotations = s.a_gch ?? [];
      const chord = annotations.find((g) => g.type === "g")?.text;
      const span = { start: source.origin(s.istart), end: source.origin(s.iend) };
      // `Z4` is one symbol and four bars.
      const bars = s.type === TYPE.MREST ? Math.max(1, s.nmeas ?? 1) : 1;
      const each = { n: dur.n, d: dur.d * BigInt(bars) };
      for (let k = 0; k < bars; k++) {
        const start = k ? add(at, ratio(each.n * BigInt(k), each.d)) : at;
        if (from < 0) from = s.istart;
        barAt ??= start;
        out.notes.push({
          id: span.start, span, voice: index, bar: out.bars.length, at: start, dur: ratio(each.n, each.d),
          pitches: notes.map((n) => n.midi), letters: notes.map((n) => letterOf(n.pit)), tied: notes.map((n) => Boolean(n.tie_ty)),
          // Slides hang on a pitch, everything else on the note.
          marks: [...(s.a_dd ?? []), ...notes.flatMap((n) => n.a_dd ?? [])].map((d) => d.name),
          text: annotations.filter((g) => g.type !== "g").map((g) => g.text),
          ...(chord && k === 0 ? { chord } : {}),
          lyrics: (s.a_ly ?? []).flatMap((l) => (l ? [l.t] : [])),
          grace: s.type === TYPE.NOTE ? grace : [],
          program: programAt(s.istart),
        });
        length = add(length, ratio(each.n, each.d));
        if (k < bars - 1) closeBar("|", s.iend);
      }
      if (s.type === TYPE.NOTE) grace = [];
    }
  }
  if (length.n > 0n) closeBar("", source.text.length);
  return { voice: out, tempo };
}

export interface ReadOptions {
  onSvg?(svg: string): void;
  /** Called with each drawn symbol; `start` and `stop` are offsets in the ABC. */
  onDrawn?(type: string, start: number, stop: number, x: number, y: number, w: number, h: number): void;
  /** `%%` directives placed ahead of the tune, for the page only. */
  format?: string;
}

const lineOf = (abc: string, offset: number) => abc.slice(0, offset).split("\n").length;

function parse(abc: string, edits: Edit[], { format = "", onSvg, onDrawn }: ReadOptions): Score {
  const source = applyEdits(abc, format ? [{ at: 0, remove: 0, insert: format }, ...edits] : edits);
  const score: Score = {
    abc, title: "", voices: [], tempo: [UNWRITTEN_TEMPO], directives: [], rests: [], problems: [],
  };
  runEngine(source.text, {
    onProblem(message, severe, at) {
      const offset = at === undefined ? undefined : source.origin(at);
      score.problems.push({ message, severe, ...(offset === undefined ? {} : { offset, line: lineOf(abc, offset) }) });
    },
    onParsed(parsed) {
      const read = parsed.voices.map((v, i) => readVoice(v, i, parsed, source));
      const tempo = read.flatMap((r) => r.tempo).sort((a, b) => compare(a.at, b.at));
      score.title = parsed.info.T?.split("\n")[0] ?? "";
      score.voices = read.map((r) => r.voice);
      score.tempo = tempo[0]?.at.n === 0n ? tempo : [...score.tempo, ...tempo];
      score.directives = parsed.directives.map((d) => ({ ...d, offset: source.origin(d.offset) }));
    },
    ...(onSvg ? { onSvg } : {}),
    ...(onDrawn ? { onDrawn: (type, a, b, ...box) => onDrawn(type, source.origin(a), source.origin(b), ...box) } : {}),
  });
  return score;
}

const lengthOf = (voice: ScoreVoice): Ratio => {
  const last = voice.bars.at(-1);
  return last ? add(last.at, last.length) : ZERO;
};
/** Do the voices end together? */
const together = (score: Score) => {
  const ends = score.voices.filter((v) => !v.overlay).map(lengthOf);
  return ends.every((end) => equal(end, ends[0]!));
};

/** Parse (and, with `onSvg`, draw) the first tune in `abc`. */
export function readScore(abc: string, options: ReadOptions = {}): Score {
  const zero = DIVIDED_BY_ZERO.exec(abc);
  if (zero)
    return {
      abc, title: "", voices: [], tempo: [UNWRITTEN_TEMPO], directives: [], rests: [],
      problems: [{ severe: true, message: `A note cannot have a length divided by zero: ${zero[0]}`, offset: zero.index, line: lineOf(abc, zero.index) }],
    };
  const edits = tidy(abc);
  // The page is held back until the reading stands: if the voices come apart, a voice
  // may have been left out of part of the page, and the score is read again with its rests.
  const drawing: (() => void)[] = [];
  const held: ReadOptions = {
    ...(options.format ? { format: options.format } : {}),
    ...(options.onSvg ? { onSvg: (svg) => void drawing.push(() => options.onSvg!(svg)) } : {}),
    ...(options.onDrawn ? { onDrawn: (...drawn) => void drawing.push(() => options.onDrawn!(...drawn)) } : {}),
  };
  let score = parse(abc, edits, held);
  if (!together(score)) {
    const barsIn = (id: string, from: number, to: number) =>
      score.voices.find((v) => v.id === id)?.bars.filter((b) => b.span.start >= from && b.span.start < to).length ?? 0;
    const left = restWhereLeftOut(abc, barsIn);
    if (left) {
      const before = drawing.splice(0);
      const filled = parse(abc, [...edits, ...left.edits], held);
      if (together(filled)) score = { ...filled, rests: left.rests };
      else drawing.splice(0, Infinity, ...before);
    }
  }
  for (const draw of drawing) draw();
  return score;
}
