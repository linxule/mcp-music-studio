/**
 * @file ABC text → a Score: every note with its exact time and the characters
 *       that wrote it.
 *
 * The one reading. Page, sound, checks, Stage and every conversion start from
 * here; nothing else interprets ABC.
 */
import type { AbcSymbol } from "../generated/abc2svg.js";
import { MOST_NOTES, NARROW, TYPE, UNFINISHED_PAGE, runEngine, units, type Parsed } from "./engine.js";
import { paceIn } from "./metre.js";
import { programNamed } from "./named.js";
import { ZERO, add, compare, equal, format, ratio, toNumber, type Ratio } from "./ratio.js";
import { applyEdits, tidy, restWhereLeftOut, voicesNamed, withoutSlurs, type Edit, type Source } from "./source.js";
import { howMuch, signIn } from "./unroll.js";
import { DRUMS } from "../sound/gm.js";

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
  /** `%%MIDI program` in force here, or the drum kit where `%%MIDI channel 10` is. */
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
  /**
   * What is typed for this bar, from bar line to bar line: with the chord names, the ornaments
   * and the spaces, without `[V:1]`. The later bars of a `Z4` have none of their own, nor has a
   * bar that is broken off for another voice.
   */
  text?: Span;
}

export interface ScoreVoice {
  id: string;
  name: string;
  /** For a second line, written with `&`: the voice whose bars it is in. */
  over: number | null;
  /** Which `{ }` of `%%score` its staff is in, if any. The staves of a piano share one. */
  brace?: number;
  /**
   * What it plays on, and from which offset. The first is what it starts with: what the score
   * says, or else the instrument the voice is called after, or else null.
   */
  plays: { from: number; program: number | null; named?: true }[];
  /** Set on the parts the band adds; their notes have no notehead, and an `id` of -1. */
  band?: "bass" | "chords" | "drums";
  bars: ScoreBar[];
  notes: ScoreNote[];
}

export interface Score {
  abc: string;
  title: string;
  /** The `T:` lines of the header after the first. */
  subtitles: string[];
  /** Who wrote it, where it is from, or "Somebody (Ireland)": `C:` and `O:`. */
  composer?: string;
  /** The key it begins in, as it sounds: how many sharps, or below zero how many flats. */
  fifths: number;
  voices: ScoreVoice[];
  /** Bars counted before the music starts, at times below zero. */
  countIn?: ScoreVoice;
  /**
   * Tempo changes, in seconds per whole note. The first is at 0; `written` is false if nobody asked for it.
   * `beat` is the note its number counts, and `words` what is written with it, such as "Andante".
   */
  tempo: { at: Ratio; secondsPerWhole: number; written: boolean; beat?: Ratio; words?: string }[];
  /** `%%MIDI` and `%%transpose` lines, in source order. */
  directives: { voice: string | null; offset: number; command: string; params: string[] }[];
  /** Voices left out of part of the page, which rest there. */
  rests: { voice: string; bars: number }[];
  /** What the parser could not read, and where. Lines count from 1. */
  problems: { message: string; severe: boolean; offset?: number; line?: number }[];
}

/** 180 quarter notes a minute: what players of ABC have always done when a tune does not say. */
const UNWRITTEN_TEMPO: Score["tempo"][number] = { at: ZERO, secondsPerWhole: 4 / 3, written: false };

/** A length divided by zero never returns from the parser. */
const DIVIDED_BY_ZERO = /[A-Ga-gxz\]][,']*\d*\/+0+(?!\d)/;

const LETTERS = "CDEFGAB";
/** The engine counts staff steps, with middle C at 16. */
const letterOf = (step: number) => LETTERS[(((step - 16) % 7) + 7) % 7]!;
type Written = NonNullable<AbcSymbol["notes"]>[number];
/** `^g`, `C,`: a note as ABC spells it, with the accidental only if one is written there. */
function nameOf({ pit, acc }: Written): string {
  const octave = Math.floor((pit - 16) / 7);
  const mark = acc === 1 ? "^" : acc === -1 ? "_" : acc === 3 ? "=" : "";
  return mark + (octave > 0 ? letterOf(pit).toLowerCase() + "'".repeat(octave - 1) : letterOf(pit) + ",".repeat(-octave));
}
/** A bar of a thousand beats, or of four and a half, is none that a band could play. */
const metreOf = (written: { top: string; bot?: string }[] | undefined) => {
  const metre = written?.map((m) => (m.bot ? `${m.top}/${m.bot}` : m.top)).join("") || "none";
  return written?.some((m) => /\d{3}|\./.test(m.top) || /\d{4}/.test(m.bot ?? "")) ? "none" : metre;
};

/** More than anybody writes, repeats and all. `Z99999999` is nine characters, and `|1-99` can stand after a page of notes. */
const MOST_BARS = 5_000;
/** Nobody reads more than this about one score. */
const MOST_PROBLEMS = 100;

/** Words in quotes and remarks may hold anything, `[V:2]` too: here they are blanks of the same length. */
const withoutWords = (abc: string) => abc.replace(/"[^"\n]*"|%.*/g, (words) => " ".repeat(words.length));

/** What is typed between two bar lines of a voice, around the music at `from`. Another voice may stand between them. */
function typedFor({ text, origin }: Source, past: number, from: number, end: number, ending: boolean): { text?: Span } {
  const before = withoutWords(text.slice(past, from));
  const label = before.lastIndexOf("[V:");
  let start = past + Math.max(before.lastIndexOf("\n") + 1, label < 0 ? 0 : before.indexOf("]", label) + 1);
  // `| [1` and `.|` belong to the bar lines.
  if (ending) start += /^\s*\[("[^"\n]*"|[\d,.-]+)/.exec(text.slice(start, from))?.[0].length ?? 0;
  if (text[end - 1] === "." && text[end] === "|") end--;
  return /\[V:|\nV:/.test(withoutWords(text.slice(start, end))) ? {} : { text: { start: origin(start), end: origin(end) } };
}

function readVoice(voice: Parsed["voices"][number], player: typeof voice, index: number, { times, directives }: Parsed, source: Source, tooLong: () => void, room: { notes: number }) {
  const out: ScoreVoice = { id: voice.id, name: voice.nm ?? "", over: null, plays: [], bars: [], notes: [] };
  const tempo: Score["tempo"] = [];
  const programs = directives.filter((d) => d.command === "program" && (d.voice === null || d.voice === player.id))
    .map((d) => ({ from: d.offset, program: Number(d.params.at(-1)) })).filter((d) => d.program >= 0 && d.program < 128);
  let first = voice.sym;
  while (first && first.type !== TYPE.NOTE) first = first.next;
  const said = programs.findLast((p) => p.from < (first?.istart ?? Infinity));
  const named = said ? null : programNamed(player.nm ?? "");
  const plays: ScoreVoice["plays"] = [
    { from: -1, program: said?.program ?? named, ...(named === null ? {} : { named: true }) }, ...programs.slice(said ? programs.indexOf(said) + 1 : 0),
  ];
  out.plays = plays.map((p) => ({ ...p, from: p.from < 0 ? -1 : source.origin(p.from) }));
  const drums = new Map(directives.filter((d) => d.command === "drummap").map((d) => [d.params.slice(0, -1).join(""), Number(d.params.at(-1))]));
  /** The key it sounds: for a drum, the one its written note stands for. */
  const keyOf = (note: Written, program: number) => (program === DRUMS && drums.get(nameOf(note))) || note.midi;
  const channels = directives.filter((d) => d.command === "channel" && (d.voice === null || d.voice === player.id));
  const programAt = (offset: number) =>
    Number(channels.findLast((d) => d.offset < offset)?.params[0]) === 10 ? DRUMS : plays.findLast((p) => p.from < offset)!.program ?? 0;
  let meter = voice.meter.wmeasure > 1 ? units(voice.meter.wmeasure) : null;
  let signature = metreOf(voice.meter.a_meter);
  let length = ZERO;
  let barAt: Ratio | null = null;
  let from = -1;
  /** Behind the last bar line, and behind the last note. */
  let [past, last] = [0, 0];
  let opening = "";
  let ending: string | undefined;
  let grace: number[] = [];

  /** The bar so far ends here. `line` also opens the next. */
  const closeBar = (line: string, end: number) => {
    out.bars.push({
      index: out.bars.length, at: barAt!, length, meter, signature, close: line, open: opening,
      ...(ending ? { ending } : {}), span: { start: source.origin(from), end: source.origin(end) },
      // Without a bar line it goes on to the end of its last line.
      ...(from >= past ? typedFor(source, past, from, line ? end : last + source.text.slice(last).search(/\n|$/), ending !== undefined) : {}),
    });
    past = end;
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
      const words = [s.tempo_str1, s.tempo_str2].filter(Boolean).join(" ");
      const pace = paceIn(s.tempo_str1 ?? "");
      if (s.tempo && s.tempo_notes?.length) {
        const beat = units(s.tempo_notes.reduce((a, b) => a + b));
        tempo.push({ at, secondsPerWhole: 60 / (s.tempo * toNumber(beat)), written: true, beat, ...(words ? { words } : {}) });
      } else if (pace) tempo.push({ at, secondsPerWhole: 240 / pace, written: true, words });
      else if (words && !at.n) tempo.push({ ...UNWRITTEN_TEMPO, words });
    } else if (s.type === TYPE.BAR) {
      const line = s.bar_type ?? "|";
      if (barAt) {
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
      // A hairpin or a slide closed on the bar line ends with the note before it.
      const marks = (s.a_dd ?? []).map((d) => d.name);
      out.notes.at(-1)?.marks.push(...marks.filter((m) => m.endsWith(")")));
      const signs = [...marks.filter((m) => !m.endsWith(")")), ...(s.a_gch ?? []).map((g) => g.text).filter((words) => signIn(words))];
      if (closed && signs.length) closed.marks = [...(closed.marks ?? []), ...signs];
      past = s.iend;
    } else if (s.type === TYPE.GRACE) {
      for (let g = s.extra; g; g = g.next)
        if (g.type === TYPE.NOTE) grace.push(...(g.notes ?? []).map((n) => keyOf(n, programAt(s.istart))));
    } else if (s.type === TYPE.NOTE || s.type === TYPE.REST || s.type === TYPE.MREST) {
      const notes = s.type === TYPE.NOTE ? s.notes ?? [] : [];
      const annotations = s.a_gch ?? [];
      const chord = annotations.find((g) => g.type === "g")?.text;
      const span = { start: source.origin(s.istart), end: source.origin(s.iend) };
      last = s.iend;
      // `Z4` is one symbol and four bars.
      const bars = s.type === TYPE.MREST ? Math.max(1, s.nmeas ?? 1) : 1;
      if (out.bars.length + bars > MOST_BARS || (room.notes -= bars) < 0) {
        tooLong();
        break;
      }
      const each = { n: dur.n, d: dur.d * BigInt(bars) };
      for (let k = 0; k < bars; k++) {
        const start = k ? add(at, ratio(each.n * BigInt(k), each.d)) : at;
        if (from < 0) from = s.istart;
        barAt ??= start;
        out.notes.push({
          id: span.start, span, voice: index, bar: out.bars.length, at: start, dur: ratio(each.n, each.d),
          pitches: notes.map((n) => keyOf(n, programAt(s.istart))), letters: notes.map((n) => letterOf(n.pit)), tied: notes.map((n) => Boolean(n.tie_ty)),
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
  if (barAt) closeBar("", source.text.length);
  return { voice: out, tempo };
}

/** Metres by how long their bars last, for a tune that names none. */
const BY_LENGTH: Record<string, string> = { "1/2": "2/4", "3/4": "3/4", "1": "4/4", "5/4": "5/4", "3/2": "3/2", "9/8": "9/8", "7/8": "7/8" };

/** `M:` was left out, not refused: if half the bars or more last as long as each other, that is the metre. A pickup and its last bar are the short ones. */
function countBars(voices: ScoreVoice[]): void {
  const bars = voices[0]?.bars ?? [];
  const count = new Map<string, { length: Ratio; bars: number }>();
  for (const { length } of bars) {
    const same = count.get(format(length)) ?? { length, bars: 0 };
    same.bars++;
    count.set(format(length), same);
  }
  const [usual] = [...count.values()].sort((a, b) => b.bars - a.bars || compare(b.length, a.length));
  const signature = usual && BY_LENGTH[format(usual.length)];
  if (!signature || usual.bars * 2 < bars.length) return;
  for (const bar of voices.flatMap((v) => v.bars)) Object.assign(bar, { signature, meter: usual.length });
}

/** Where a note was drawn: on which line of the page, and how far along it. */
interface Drawn { id: number; line: number; x: number }

const lineOf = (abc: string, offset: number) => abc.slice(0, offset).split("\n").length;

/** One pass of the engine. `format` goes ahead of the tune. `page` and `drawn` are filled in if they are given. */
function parse(abc: string, edits: Edit[], format = "", page?: string[], drawn?: Drawn[], onNarrow?: (times: number) => void): Score {
  const source = applyEdits(abc, format ? [{ at: 0, remove: 0, insert: format }, ...edits] : edits);
  const score: Score = {
    abc, title: "", subtitles: [], fifths: 0, voices: [], tempo: [UNWRITTEN_TEMPO], directives: [], rests: [], problems: [],
  };
  runEngine(source.text, {
    onProblem(message, severe, at) {
      if (score.problems.length >= MOST_PROBLEMS) return;
      const offset = at === undefined ? undefined : source.origin(at);
      score.problems.push({ message, severe, ...(offset === undefined ? {} : { offset, line: lineOf(abc, offset) }) });
    },
    onParsed(parsed) {
      let within = true;
      const room = { notes: MOST_NOTES };
      // What follows a `&` is a voice of its own to the engine. Whoever plays the line it is over plays it too.
      const player = (voice: Parsed["voices"][number]): typeof voice => {
        const over = parsed.voices.find((v) => v.voice_down === voice);
        return over ? player(over) : voice;
      };
      const read = parsed.voices.map((v, i) => readVoice(v, player(v), i, parsed, source, () => { within = false; }, room));
      const tempo: Score["tempo"] = [];
      let bare: string | undefined; // Words with no number of their own, at the place of the last one
      for (const next of read.flatMap((r) => r.tempo).sort((a, b) => compare(a.at, b.at))) {
        const before = tempo.at(-1);
        const elsewhere = !before || compare(before.at, next.at) !== 0;
        bare = next.written ? (elsewhere ? undefined : bare) : next.words;
        if (elsewhere) tempo.push(next);
        // Of several at one place the last is played: `Q:90` and then `[Q:140]`. Words and a number are one: `[Q:"Freely"][Q:1/4=60]`.
        else if (next.written) tempo.splice(-1, 1, { ...(bare ? { words: bare } : {}), ...next });
        else before.words ??= next.words!;
      }
      // `$1` changes the face, on a page.
      const [title = "", ...subtitles] = (parsed.info.T ?? "").replace(/\$\d/g, "").split("\n");
      Object.assign(score, { title, subtitles });
      const [by, from] = [parsed.info.C, parsed.info.O].map((lines) => lines?.replaceAll("\n", ", "));
      const composer = by && from ? `${by} (${from})` : by || from;
      if (composer) score.composer = composer;
      score.fifths = parsed.voices[0]?.key?.k_sf ?? 0;
      score.voices = read.map(({ voice }, i) => (parsed.braces[i] ? { ...voice, brace: parsed.braces[i] } : voice));
      // It has no bar lines, and so the bars of the voice it is over.
      parsed.voices.forEach((below, i) => {
        const over = parsed.voices.findIndex((v) => v.voice_down === below);
        if (over < 0) return;
        const [voice, { bars }] = [score.voices[i]!, score.voices[over]!];
        voice.over = score.voices[over]!.over ?? over;
        if (!bars.length) return;
        voice.bars = bars;
        // A bar without a bar line at its end goes on for as long as either of the two.
        const [open, final] = [bars.at(-1)!, voice.notes.at(-1)?.span.end ?? 0];
        if (!open.close && open.text && final > open.text.end) open.text.end = final + abc.slice(final).search(/\n|$/);
        let bar = 0;
        for (const note of voice.notes) {
          while (bars[bar + 1] && compare(bars[bar + 1]!.at, note.at) <= 0) bar++;
          note.bar = bar;
        }
      });
      if (!/^[ \t]*M:|\[M:/m.test(abc)) countBars(score.voices);
      score.tempo = tempo[0]?.at.n === 0n ? tempo : [...score.tempo, ...tempo];
      score.directives = parsed.directives.map((d) => ({ ...d, offset: source.origin(d.offset) }));
      const { bars, notes } = howMuch(score);
      if (within && bars <= MOST_BARS && notes <= MOST_NOTES) return;
      score.voices = []; // so that nobody starts on it, whatever they make of the problem
      score.problems.push({ message: `This is more than ${MOST_BARS.toLocaleString("en")} bars or ${MOST_NOTES.toLocaleString("en")} notes with its repeats, which is as much as can be played.`, severe: true });
    },
    ...(onNarrow ? { onNarrow } : {}),
    ...(page ? { onSvg: (svg) => void page.push(svg) } : {}),
    ...(drawn ? { onDrawn: (type, start, x) => {
      const id = source.origin(start);
      if (type === "note") drawn.push({ id, line: page?.length ?? 0, x });
      return id;
    } } : {}),
  });
  const moves = score.directives.filter((d) => d.command === "%%transpose").map((d) => ({ offset: d.offset, by: Number(d.params[0]) || 0 }));
  if (moves.length)
    for (const note of score.voices.flatMap((v) => v.notes)) {
      if (note.program === DRUMS) continue; // a snare is not a higher bass drum
      const by = moves.findLast((m) => m.offset < note.id)?.by ?? 0;
      note.pitches = note.pitches.map((p) => p + by);
      note.grace = note.grace.map((p) => p + by);
    }
  return score;
}

const lengthOf = (voice: ScoreVoice): Ratio => {
  const last = voice.bars.at(-1);
  return last ? add(last.at, last.length) : ZERO;
};
/** When the voices end, the last of them first. */
const endsOf = (score: Score) => score.voices.filter((v) => v.over === null).map(lengthOf).sort((a, b) => compare(b, a));

/**
 * The receipt: the notes on the page are the notes in the Score, each of them once,
 * and on every line they run left to right in time.
 */
export function receipt(score: Score, drawn: Drawn[]): string | null {
  const times = new Map(score.voices.flatMap((v) => v.notes.filter((n) => n.pitches.length).map((n) => [n.id, n.at])));
  const ids = new Set(drawn.map((d) => d.id));
  const missing = [...times.keys()].filter((id) => !ids.has(id));
  if (missing.length) return `${missing.length} of ${times.size} notes are not on the page, the first on line ${lineOf(score.abc, missing[0]!)}.`;
  const extra = drawn.find((d) => !times.has(d.id));
  if (extra || drawn.length > times.size) return "The page shows a note that is not played.";
  const along = drawn.toSorted((a, b) => a.line - b.line || a.x - b.x);
  const back = along.findIndex((d, i) => i > 0 && along[i - 1]!.line === d.line && d.x > along[i - 1]!.x + 0.5 && compare(times.get(d.id)!, times.get(along[i - 1]!.id)!) < 0);
  return back < 0 ? null : `Notes on line ${lineOf(score.abc, along[back]!.id)} are drawn out of order.`;
}

function read(abc: string, format?: string, onNarrow?: (times: number) => void): { score: Score; page: string[] } {
  const zero = DIVIDED_BY_ZERO.exec(abc);
  if (zero)
    return { page: [], score: {
      abc, title: "", subtitles: [], fifths: 0, voices: [], tempo: [UNWRITTEN_TEMPO], directives: [], rests: [],
      problems: [{ severe: true, message: `A note cannot have a length divided by zero: ${zero[0]}`, offset: zero.index, line: lineOf(abc, zero.index) }],
    } };
  const pass = (edits: Edit[]) => {
    const page: string[] = [];
    const drawn: Drawn[] = [];
    return { page, drawn, score: format === undefined ? parse(abc, edits) : parse(abc, edits, format, page, drawn, onNarrow) };
  };
  const edits = tidy(abc);
  let result = pass(edits);
  const ends = endsOf(result.score);
  if (ends.some((end) => !equal(end, ends[0]!))) {
    // A voice may have been left out of part of the page. Read again with its rests. Nobody ends later then than the one
    // that had the most: if so, they are written one after the other, and one has a bar too few.
    const barsIn = (id: string, from: number, to: number) =>
      result.score.voices.find((v) => v.id === id)?.bars.filter((b) => b.span.start >= from && b.span.start < to).length ?? 0;
    for (const order of [voicesNamed(abc), []]) {
      const left = restWhereLeftOut(abc, barsIn, order), filled = left && pass([...edits, ...left.edits]);
      if (!left || !filled?.score.voices.length || compare(endsOf(filled.score)[0]!, ends[0]!) > 0) continue;
      result = { ...filled, score: { ...filled.score, rests: left.rests } };
      break;
    }
  }
  if (result.score.problems.some((p) => p.message.startsWith(UNFINISHED_PAGE))) {
    // Most of its failures are slurs that end somewhere odd.
    const slurs = withoutSlurs(abc);
    const plainer = pass([...edits.filter((e) => !slurs.some((s) => s.at >= e.at && s.at < e.at + Math.max(1, e.remove))), ...slurs]);
    if (!plainer.score.problems.some((p) => p.message.startsWith(UNFINISHED_PAGE)) && !receipt(plainer.score, plainer.drawn)) {
      plainer.score.problems.push({ message: "The page is drawn without its slurs: one of them could not be placed.", severe: false });
      result = plainer;
    }
  }
  const { score, page, drawn } = result;
  const disagreement = format !== undefined && score.voices.length ? receipt(score, drawn) : null;
  if (disagreement) score.problems.push({ message: disagreement, severe: false });
  return { score, page };
}

/** Read the first tune in `abc`. */
export const readScore = (abc: string): Score => read(abc).score;

/**
 * Read it and draw it: SVG, a line of music to each, `width` pixels wide. Every note
 * and rest lies under a box named after its `id`. What stands over a score or beside it (the
 * title, who wrote it, the first tempo, who plays) is in the Score and not on the page. The markup is the engine's own and
 * must go through src/page/page.ts before it is shown.
 */
export function drawScore(abc: string, width: number): { score: Score; page: string[] } {
  const draw = (across: number, onNarrow?: (times: number) => void) => read(abc,
    `%%pagewidth ${Math.max(200, Math.round(across))}px\n%%leftmargin 0\n%%rightmargin 0\n%%topmargin 0\n%%botmargin 0\n%%topspace 0\n%%titlespace 0\n%%musicspace 6\n%%writefields TCO 0\n`, onNarrow);
  let times = 1;
  const drawing = draw(width, (n) => { times = Math.max(times, n); });
  // A bar too dense for a phone gets a wider page, shown smaller, rather than notes on top of each other.
  return times > NARROW ? draw(width * times * 1.02) : drawing;
}
