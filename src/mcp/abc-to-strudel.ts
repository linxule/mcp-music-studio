// =============================================================================
// convert-abc-to-strudel — bridge the two studio modes
//
// Turns a scored ABC tune into Strudel mini-notation, a named line for each voice, so
// a play-sheet-music composition can be remixed live with play-live-pattern.
//
// Time, pitch, ties and tuplets come from the Score. This file only writes
// Strudel: a bar is one cycle, and a note's share of it is its `@` weight.
// =============================================================================

import { oneLine, quoted, several, theirs } from "../shared/theirs.js";
import { GM_PROGRAM_SOUNDS } from "../shared/gm-sounds.js";
import { MAX_SOURCE_CHARS } from "../shared/input-bounds.js";
import { DRUMS } from "../sound/gm.js";
import { notATune } from "../score/check.js";
import { ZERO, add, equal, ratio, sub, toNumber, type Ratio } from "../score/ratio.js";
import type { Score, ScoreBar, ScoreNote, ScoreVoice } from "../score/read.js";
import { signIn } from "../score/unroll.js";
import { asRecorded, INSTRUMENTS } from "../strudel/instrument-names.js";
import { asciiChordSymbol, irealChordSymbol, isChordSymbol, slashBass } from "../shared/harmony.js";

// -----------------------------------------------------------------------------
// Public API types
// -----------------------------------------------------------------------------

export interface AbcToStrudelArgs {
  abcNotation: string;
  /** One voice only, counted from 1 across all staves. All of them when it is left out. */
  voice?: number;
  /** Strudel sound for the melody line (a GM soundfont name). */
  sound?: string;
}

export interface AbcToStrudelSuccess {
  ok: true;
  /** Runnable Strudel code (setcps + note + optional chord lines). */
  code: string;
  /** One mini-notation group per bar, e.g. `[c4@2 d4 e4]`. Of the first voice, as are the chords. */
  bars: string[];
  /**
   * Chord symbols per bar in ABC/lead-sheet spelling, carried forward when a bar
   * has none. A bar that changes chord partway through holds a weighted
   * sub-pattern, e.g. `[Dm7 G7]`. The emitted `code` uses the same shape but
   * respelled for Strudel's voicing dictionary (`Cmaj7` there is `C^7`).
   */
  chords: string[];
  /** What the pattern does not play as the sheet player does. Empty only when it plays the same notes at the same time. */
  dropped: string[];
  /** How many voices the tune has, across all staves. */
  voiceCount: number;
  /** Agent-facing text: the code plus the lossiness note. */
  text: string;
}

export interface AbcToStrudelFailure {
  ok: false;
  error: string;
}

export type AbcToStrudelResult = AbcToStrudelSuccess | AbcToStrudelFailure;

export const DEFAULT_STRUDEL_SOUND = "gm_piano";
/** Sound used for the chord-symbol companion line. */
export const CHORD_STRUDEL_SOUND = "gm_epiano1";

// -----------------------------------------------------------------------------
// Sound names
// -----------------------------------------------------------------------------

export { GM_PROGRAM_SOUNDS };

/** Strudel soundfont name for a GM program number, or null if out of range. */
export function soundForProgram(program: number): string | null {
  if (!Number.isFinite(program)) return null;
  const index = Math.round(program);
  return GM_PROGRAM_SOUNDS[index] ?? null;
}

/**
 * A double-quoted string is MINI-NOTATION in Strudel, not a plain string, so a
 * sound name has to be a bare token — anything with a space, bracket, comma or
 * angle would be parsed as a pattern (or fail to parse at all).
 */
const SAFE_SOUND = /^[A-Za-z0-9_:-]+$/;

/**
 * Quote a value as a JavaScript string literal. Everything user-supplied that
 * reaches the emitted code goes through this, so a stray quote or newline can
 * never produce source that won't parse.
 */
function jsString(value: string): string {
  return JSON.stringify(value);
}

// -----------------------------------------------------------------------------
// Mini-notation
// -----------------------------------------------------------------------------

/** General MIDI's drum keys as Strudel names them. */
const DRUM_SOUNDS: Record<number, string> = {
  35: "bd", 36: "bd", 37: "rim", 38: "sd", 39: "cp", 40: "sd", 41: "lt", 42: "hh", 43: "lt", 44: "hh", 45: "mt", 46: "oh", 47: "mt", 48: "ht", 49: "cr",
  50: "ht", 51: "rd", 53: "rd", 55: "cr", 56: "cb", 57: "cr", 59: "rd", 70: "sh", 82: "sh",
};

interface Slot {
  dur: Ratio;
  text: string;
}

const gcd = (a: bigint, b: bigint): bigint => (b ? gcd(b, a % b) : a);
const total = (slots: readonly Slot[]) => slots.reduce((sum, s) => add(sum, s.dur), ZERO);

/** The finest division of a whole note in a pattern. */
const FINEST = 2n ** 40n;
/** `C4 D2 E2` in 4/4 becomes `c4@2 d4 e4`: each step weighted by the largest length that divides them all. */
function weighted(slots: readonly Slot[]): string {
  const common = slots.reduce((d, s) => (d > FINEST ? d : (d * s.dur.d) / gcd(d, s.dur.d)), 1n);
  // Lengths that have nothing in common would need numbers as long as the tune.
  const lengths = slots.map((s) => (common > FINEST ? BigInt(Math.max(1, Math.round(toNumber(s.dur) * Number(FINEST)))) : (s.dur.n * common) / s.dur.d));
  const unit = lengths.reduce(gcd);
  return slots.map((s, i) => (lengths[i]! === unit ? s.text : `${s.text}@${lengths[i]! / unit}`)).join(" ");
}

const nested = (slots: Slot[]): Slot => (slots.length === 1 ? slots[0]! : { dur: total(slots), text: `[${weighted(slots)}]` });

/** Cut the bar wherever `at` says a group ends, and put each group in its own brackets. */
function grouped(slots: readonly Slot[], endsGroup: (at: Ratio) => boolean, bracketRest = false): Slot[] {
  const out: Slot[] = [];
  let group: Slot[] = [];
  let at = ZERO;
  for (const slot of slots) {
    group.push(slot);
    at = add(at, slot.dur);
    if (endsGroup(at)) out.push(nested(group.splice(0)));
  }
  return group.length ? [...out, bracketRest ? nested(group) : group].flat() : out;
}

const powerOfTwo = (n: bigint) => (n & (n - 1n)) === 0n;

function renderBar(slots: readonly Slot[], signature: string): string {
  // Tuplets: from where the beat divides by something other than two, to where it is back.
  let steps = grouped(slots, (at) => powerOfTwo(at.d));
  // Compound time (6/8, 9/8, 12/8) reads in threes, unless a note crosses the beat.
  if (/^(6|9|12)\/8$/.test(signature)) {
    const onBeat = (at: Ratio) => (at.n * 8n) % (at.d * 3n) === 0n;
    const cuts = steps.slice(0, -1).map((_, i) => total(steps.slice(0, i + 1))).filter(onBeat).length;
    if (cuts > 0 && cuts === Math.ceil(toNumber(total(steps)) / (3 / 8) - 1e-9) - 1) steps = grouped(steps, onBeat, true);
  }
  return `[${weighted(steps)}]`;
}

// -----------------------------------------------------------------------------
// Pitches and chords
// -----------------------------------------------------------------------------

const NATURAL: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

/** Quarter-tones go to the nearer named note in the direction they lean. */
function spell(letter: string, midi: number): string {
  const octave = Math.round((midi - NATURAL[letter]!) / 12) - 1;
  const lean = midi - NATURAL[letter]! - 12 * (octave + 1);
  const steps = lean > 0 ? Math.ceil(lean) : Math.floor(lean);
  return `${letter.toLowerCase()}${(steps > 0 ? "#" : "b").repeat(Math.abs(steps))}${octave}`;
}

interface ChordEvent {
  at: Ratio;
  abc: string;
  /** Spelling Strudel's voicing dictionary accepts, e.g. `C^7`. Null when it has none. */
  ireal: string | null;
  /** The note under a slash chord, `f#2` for `D/F#`. */
  bass: string | null;
}

export function normalizeChordSymbol(name: string): string {
  return asciiChordSymbol(name);
}

function readChords(notes: readonly ScoreNote[], bar: ScoreBar, dropped: Set<string>): ChordEvent[] {
  const events: ChordEvent[] = [];
  for (const note of notes) {
    const raw = note.chord?.trim();
    if (!raw) continue;
    const abc = normalizeChordSymbol(raw);
    if (!isChordSymbol(abc)) {
      dropped.add(`chord symbol ${quoted(raw, 40)} (not a chord tonal can read)`);
      continue;
    }
    const ireal = irealChordSymbol(abc);
    if (!ireal) dropped.add(`chord symbol ${quoted(abc, 40)} has no Strudel voicing (that cycle is silent)`);
    if (events.at(-1)?.abc !== abc) events.push({ at: sub(note.at, bar.at), abc, ireal, bass: slashBass(abc) });
  }
  return events;
}

function renderChords(events: readonly ChordEvent[], length: Ratio, spelling: (e: ChordEvent) => string): string {
  const slots = events.map((e, i) => ({ dur: sub(events[i + 1]?.at ?? length, e.at), text: spelling(e) }));
  return slots.length === 1 ? slots[0]!.text : `[${weighted(slots)}]`;
}

// -----------------------------------------------------------------------------
// Conversion
// -----------------------------------------------------------------------------

interface Metre { num: number; den: number }
/** `C` is 4/4, `C|` is 2/2, and free time is counted as 4/4. */
function metre(signature: string): Metre {
  if (signature === "C|") return { num: 2, den: 2 };
  const [, top, bottom] = /^([\d+]+)\/(\d+)$/.exec(signature) ?? [];
  return top ? { num: top.split("+").reduce((sum, n) => sum + Number(n), 0), den: Number(bottom) } : { num: 4, den: 4 };
}

/** One bar's notes as steps, with a tie inside the bar folded into the note it holds. */
function steps(notes: readonly ScoreNote[], before: ScoreNote | undefined, octaves: (note: ScoreNote) => number, dropped: Set<string>): Slot[] {
  const slots: Slot[] = [];
  let previous = before;
  for (const note of notes) {
    const held = note.pitches.filter((p) => previous?.pitches.some((q, i) => q === p && previous!.tied[i]));
    const whole = held.length > 0 && held.length === note.pitches.length && held.length === previous!.pitches.length;
    previous = note;
    if (whole && slots.length) {
      slots.at(-1)!.dur = add(slots.at(-1)!.dur, note.dur);
      continue;
    }
    if (held.length) dropped.add(slots.length ? "ties inside chords (the held note is struck again)" : "ties across bar lines (the note is re-articulated)");
    const names = note.pitches.map((midi, i) => (note.program === DRUMS ? DRUM_SOUNDS[midi] ?? "perc" : spell(note.letters[i]!, midi + 12 * octaves(note))));
    slots.push({ dur: note.dur, text: names.length === 0 ? "~" : names.length === 1 ? names[0]! : `[${names.join(",")}]` });
  }
  return slots;
}

const MOST_BARS = 4;
/** A length as the tune counts: four eighths in 6/8 are 4/8, and in 4/4 they are 2/4. */
const counted = ({ n, d }: Ratio, den: number): string => { const by = BigInt(den); return by % d === 0n ? `${(n * by) / d}/${den}` : `${n}/${d}`; };
/** Bars that are not as long as a cycle lasts, and are made to. A pickup at either end has words of its own, and so has a new metre. */
function uneven({ bars }: ScoreVoice, { num, den }: Metre): string | null {
  const cycle = ratio(num, den);
  const changes = new Set(bars.map((b) => b.signature)).size > 1, short = (bar: ScoreBar) => toNumber(bar.length) < toNumber(cycle);
  const its = bars.filter((bar, i) => !equal(bar.length, changes && bar.meter ? bar.meter : cycle) && !(bars.length > 1 && (i === 0 || i === bars.length - 1) && short(bar)));
  if (!its.length) return null;
  const said = its.slice(0, MOST_BARS).map((bar) => `bar ${bar.index + 1} is ${counted(bar.length, den)} long`), more = its.length - said.length;
  const all = more ? [...said, `${more} more bar${more > 1 ? "s are" : " is"} not as long as the others`] : said;
  return `${all.length > 1 ? `${all.slice(0, -1).join(", ")} and ${all.at(-1)}, and each` : `${all[0]} and`} is made one cycle, as long as a bar of ${num}/${den}`;
}

function reportLosses(score: Score, voice: ScoreVoice, n: number, one: Metre, dropped: Set<string>): void {
  const { notes, bars } = voice, cycle = ratio(one.num, one.den);
  const odd = uneven(voice, one);
  if (odd) dropped.add(`${score.voices.filter((v) => v.over === null).length > 1 ? `voice ${n}: ` : ""}${odd}`);
  if (bars.some((b) => b.ending || (b.open + b.close).includes(":"))) dropped.add("repeats and alternate endings (bars are emitted in source order)");
  if ([...bars.flatMap((b) => b.marks ?? []), ...notes.flatMap((x) => [...x.marks, ...x.text])].some((words) => /^d[cs]/.test(signIn(words) ?? ""))) dropped.add("D.C. and D.S. (bars are emitted in source order)");
  if (new Set(bars.map((b) => b.signature)).size > 1) dropped.add("meter changes (every bar becomes one cycle)");
  if (score.tempo.length > 1) dropped.add("tempo changes inside the tune (setcps uses the first tempo)");
  if (notes.some((x) => x.grace.length)) dropped.add("grace notes");
  if (notes.some((x) => x.marks.length)) dropped.add("dynamics and ornaments");
  if (notes.some((x) => x.lyrics.length)) dropped.add("lyrics");
  if (notes.some((x) => x.pitches.some((p) => p % 1))) dropped.add("microtonal accidentals (rounded to the nearest semitone)");
  if (score.voices.some((v) => v.over !== null && score.voices[v.over] === voice)) dropped.add("the second line written with & in this voice");

  const rests = score.rests.find((r) => r.voice === voice.id);
  if (rests) dropped.add(`voice ${n} is left out of part of the page (${rests.bars} bar${rests.bars === 1 ? "" : "s"} filled with rests)`);

  const directives = score.directives.filter((d) => d.voice === null || d.voice === voice.id);
  for (const { command, params } of directives) {
    const value = Number(params.at(-1));
    if (command === "program" && soundForProgram(value) === null) dropped.add(`%%MIDI program ${theirs(params.join(" "), 40)} (not a GM program)`);
    if (command === "transpose" && value % 12 !== 0) dropped.add(`%%MIDI transpose ${theirs(params.join(" "), 40)} (only whole octaves are carried over)`);
  }
  const others = new Set(directives.map((d) => d.command).filter((c) => c !== "program" && c !== "channel" && !c.endsWith("transpose")));
  if (others.size) dropped.add(`%%MIDI ${several([...others].map((c) => theirs(c, 24)))} (ABC's own accompaniment — write it as extra Strudel layers instead)`);

  const short = (bar: ScoreBar) => toNumber(bar.length) < toNumber(cycle) - 1e-9;
  if (bars.length > 1 && short(bars[0]!)) dropped.add("pickup bar is stretched to a full cycle");
  if (bars.length > 1 && short(bars.at(-1)!)) dropped.add("final bar is a pickup — Strudel will stretch it to a full cycle");
}

interface Line {
  n: number;
  bars: string[];
  chords: string[];
  voicings: string[];
  /** What slash chords want under them, a string for each bar; `~` where there is nothing. */
  basses: string[];
  /** Its first note's. */
  program: number;
}

/** One voice, a string for each bar. */
function lineOf(score: Score, voice: ScoreVoice, n: number, dropped: Set<string>): Line {
  const transposes = score.directives.filter((d) => d.command === "transpose" && (d.voice === null || d.voice === voice.id));
  const octaves = (note: ScoreNote) => {
    const by = Number(transposes.findLast((d) => d.offset < note.id)?.params.at(-1) ?? 0) / 12;
    return Number.isInteger(by) ? by : 0;
  };
  const line: Line = { n, bars: [], chords: [], voicings: [], basses: [], program: voice.notes.find((x) => x.pitches.length)!.program };
  let chord: ChordEvent = { at: ZERO, abc: "~", ireal: null, bass: null };
  let last: ScoreNote | undefined;
  const inBar = voice.bars.map((): ScoreNote[] => []);
  for (const note of voice.notes) inBar[note.bar]!.push(note);
  for (const bar of voice.bars) {
    const notes = inBar[bar.index]!;
    line.bars.push(notes.some((note) => note.pitches.length) ? renderBar(steps(notes, last, octaves, dropped), bar.signature) : "~");
    last = notes.at(-1);
    // A chord lasts until the next one, so a bar that begins before its first symbol begins with the last bar's.
    const events = readChords(notes, bar, dropped);
    if (!events.length || !equal(events[0]!.at, ZERO)) events.unshift({ ...chord, at: ZERO });
    line.chords.push(renderChords(events, bar.length, (e) => e.abc));
    line.voicings.push(renderChords(events, bar.length, (e) => e.ireal ?? "~"));
    line.basses.push(events.some((e) => e.bass) ? renderChords(events, bar.length, (e) => e.bass ?? "~") : "~");
    chord = events.at(-1)!;
  }
  return line;
}

/** `gm_electric_bass_finger` is `electricBassFinger`. */
const camel = (words: string) => (words.replace(/^gm_/, "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").match(/[A-Za-z][A-Za-z0-9]*/g) ?? []).map((w, i) => (i ? w.charAt(0).toUpperCase() : w.charAt(0).toLowerCase()) + w.slice(1)).join("").slice(0, 24);

/** What a voice is called in the code: what its author called it, or else its instrument. Never a word that Strudel or JavaScript has. */
function nameLines(lines: readonly Line[], voices: readonly ScoreVoice[]): string[] {
  const taken = new Set(["chords", "basses"]);
  return lines.map(({ n, program }) => {
    const own = camel(voices[n - 1]!.name ?? "");
    const word = `${program === DRUMS ? "drums" : own.length > 3 ? own : camel(INSTRUMENTS.find((it) => it.program === program)?.name ?? GM_PROGRAM_SOUNDS[program] ?? "part")}Line`;
    let name = word;
    for (let i = 2; taken.has(name); i++) name = `${word}${i}`;
    taken.add(name);
    return name;
  });
}

/** Nobody reads more losses than this. */
const MOST_DROPPED = 16;
/** A chord has four or five notes where the tune has one: at the same gain it would be louder. */
const CHORD_GAIN = 0.4;

export function convertAbcToStrudel(args: AbcToStrudelArgs, score: Score): AbcToStrudelResult {
  if (!args.abcNotation?.trim()) return { ok: false, error: "No ABC notation supplied." };
  const errors = score.problems.filter((p) => p.severe).map((p) => (p.line === undefined ? oneLine(p.message, 240) : `Line ${p.line}: ${oneLine(p.message, 240)}`));
  if (errors.length) return { ok: false, error: `ABC notation has errors:\n${[...new Set(errors)].slice(0, 16).join("\n")}` };

  const words = notATune(score);
  if (words) return { ok: false, error: words };

  const voices = score.voices.filter((v) => v.over === null), sounds = (v: ScoreVoice) => v.notes.some((note) => note.pitches.length);
  if (!voices.length) return { ok: false, error: "No music staves found in that ABC." };
  const only = args.voice === undefined ? null : Math.max(1, Math.floor(args.voice));
  if (only && !voices[only - 1]) return { ok: false, error: `Voice ${only} not found — this tune has ${voices.length} voice${voices.length === 1 ? "" : "s"}.` };
  if (!(only ? sounds(voices[only - 1]!) : voices.some(sounds)))
    return { ok: false, error: `${only ? `Voice ${only}` : "That ABC"} has no playable notes. Check ${only ? "the voice number, or " : ""}that the ABC body has music after the K: line.` };

  const dropped = new Set<string>();
  const parts = voices.flatMap((voice, i) => ((only ? i === only - 1 : sounds(voice)) ? [lineOf(score, voice, i + 1, dropped)] : []));
  // They go round together: whoever is done before the others rests until they are.
  const most = Math.max(...parts.map(({ bars }) => bars.length));
  for (const part of parts) for (const of of [part.bars, part.chords, part.voicings, part.basses]) while (of.length < most) of.push("~");
  const lead = parts[0]!, harmony = parts.find(({ chords }) => chords.some((c) => c !== "~"));
  // One bar is one cycle, so the speed comes from the bar's length in quarter notes.
  const { num, den } = metre(voices[lead.n - 1]!.bars[0]!.signature), quarters = (num * 4) / den;
  for (const { n } of parts) reportLosses(score, voices[n - 1]!, n, { num, den }, dropped);
  for (const { message, line } of score.problems) dropped.add(`${line === undefined ? "" : `Line ${line}: `}${oneLine(message, 240)}`);
  const left = voices.length - parts.length;
  if (only && left) dropped.add(`${left} other voice${left === 1 ? "" : "s"} (leave out \`voice\` for all of them)`);

  // Where the tune has no tempo, the one that the sheet player takes: it is to sound the same.
  const tempo = score.tempo[0]!, perMinute = Number((240 / tempo.secondsPerWhole).toFixed(2)), setcps = `setcps(${perMinute}/60/${quarters})`;
  // Three quarters are a bar of 3/4 and one of 6/8: whoever makes a score of it again reads which.
  const lines = [num === 4 && den === 4 ? setcps : `${setcps} // ${num}/${den}`];

  // An explicit `sound`, then the tune's own instrument. A double-quoted string is
  // mini-notation to Strudel, so a sound has to be one bare word.
  const asked = args.sound?.trim() ?? "";
  const usable = SAFE_SOUND.test(asked);
  if (asked && !usable)
    dropped.add(`sound ${quoted(asked, 40)} is not a usable Strudel sound name (letters, digits, _ : - only) — using ${DEFAULT_STRUDEL_SOUND}`);
  /** The real instrument, where the sheet music plays one too: a tune sounds the same there and here. */
  const played = (part: Line) => part === lead && asked ? `.s(${jsString(usable ? asked : DEFAULT_STRUDEL_SOUND)})` : asRecorded(part.program) ?? `.s(${jsString(soundForProgram(part.program)!)})`;
  const written = (part: Line) => (part.program === DRUMS ? `s("<${part.bars.join(" ")}>")` : `note("<${part.bars.join(" ")}>")${played(part)}`);
  const asChords = `.s(${jsString(CHORD_STRUDEL_SOUND)}).gain(${CHORD_GAIN})`;
  const chordLine = harmony && `chord("<${harmony.voicings.join(" ")}>").voicing()${asChords}`;
  // `D/F#` says two things: a chord, and who is under it. In one string `/` would slow the pattern down.
  const bassLine = harmony?.basses.some((b) => b !== "~") && `note("<${harmony.basses.join(" ")}>")${asChords}`;
  const beside = [...(chordLine ? [{ name: "chords", line: chordLine }] : []), ...(bassLine ? [{ name: "basses", line: bassLine }] : [])];

  // Strudel plays only the last expression, so a melody and its chords go in one stack.
  if (parts.length > 1) {
    const names = nameLines(parts, voices);
    parts.forEach((part, i) => lines.push(`const ${names[i]} = ${written(part)}`));
    for (const { name, line } of beside) lines.push(`const ${name} = ${line}`);
    lines.push(`stack(${[...names, ...beside.map((it) => it.name)].join(", ")})`);
  } else lines.push(beside.length ? `stack(\n  ${[written(lead), ...beside.map((it) => it.line)].join(",\n  ")}\n)` : written(lead));
  const code = lines.join("\n");
  if (code.length > MAX_SOURCE_CHARS)
    return { ok: false, error: `As a pattern this is ${code.length.toLocaleString("en")} characters long, and play-live-pattern takes ${MAX_SOURCE_CHARS.toLocaleString("en")}. ${parts.length > 1 ? "Convert one voice with `voice`, or" : "Convert"} a part of the tune.` };

  const which = parts.length > 1 ? `${parts.length === voices.length ? `all ${parts.length}` : `${parts.length} of ${voices.length}`} voices` : `voice ${lead.n} of ${voices.length}`;
  const header =
    `${score.title ? `${quoted(score.title, 120)} — ` : ""}${which}, ` +
    `${lead.bars.length} bar${lead.bars.length === 1 ? "" : "s"} in ${num}/${den}. Each bar is one Strudel cycle. Play it with play-live-pattern.`;
  // play-live-pattern's `bpm` means bpm/60/4: right for a bar of four quarters, wrong for any other.
  const tempoNote = !tempo.written ?
    `\n\nThe tune has no tempo. The sheet player takes ${perMinute} quarter notes a minute then, and so does ${setcps}. Change that number for another` +
    (quarters === 4 ? ", or pass `bpm`." : `; don't pass \`bpm\` (its bar is ${quarters} quarter-note${quarters === 1 ? "" : "s"}, not 4).`) :
    `\n\nTempo is already set — don't pass \`bpm\` for this pattern` +
    (quarters === 4
      ? "; it would override the tune's own tempo. Edit the setcps() line instead."
      : ` (its bar is ${quarters} quarter-note${quarters === 1 ? "" : "s"}, not 4). Edit the setcps() line instead.`);
  return {
    ok: true, code, bars: lead.bars, chords: lead.chords, dropped: [...dropped], voiceCount: voices.length,
    text: `${header}\n\n${code}\n\n${dropped.size ? `Not the same as in the score: ${[...dropped].slice(0, MOST_DROPPED).join("; ")}${dropped.size > MOST_DROPPED ? `; and ${dropped.size - MOST_DROPPED} more` : ""}.` : "Lossless for this tune."}${tempoNote}`,
  };
}
