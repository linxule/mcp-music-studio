// =============================================================================
// convert-abc-to-strudel — bridge the two studio modes
//
// Turns one voice of a scored ABC tune into a Strudel mini-notation pattern, so a
// play-sheet-music composition can be remixed live with play-live-pattern.
//
// Time, pitch, ties and tuplets come from the Score. This file only writes
// Strudel: a bar is one cycle, and a note's share of it is its `@` weight.
// =============================================================================

import { DRUMS } from "../sound/gm.js";
import { ZERO, add, equal, sub, toNumber, type Ratio } from "../score/ratio.js";
import type { Score, ScoreBar, ScoreNote, ScoreVoice } from "../score/read.js";
import { signIn } from "../score/unroll.js";
import { asciiChordSymbol, irealChordSymbol, isChordSymbol } from "./harmony.js";

// -----------------------------------------------------------------------------
// Public API types
// -----------------------------------------------------------------------------

export interface AbcToStrudelArgs {
  abcNotation: string;
  /** 1-based voice index across all staves of the tune. */
  voice?: number;
  /** Strudel sound for the melody line (a GM soundfont name). */
  sound?: string;
}

export interface AbcToStrudelSuccess {
  ok: true;
  /** Runnable Strudel code (setcps + note + optional chord lines). */
  code: string;
  /** One mini-notation group per bar, e.g. `[c4@2 d4 e4]`. */
  bars: string[];
  /**
   * Chord symbols per bar in ABC/lead-sheet spelling, carried forward when a bar
   * has none. A bar that changes chord partway through holds a weighted
   * sub-pattern, e.g. `[Dm7 G7]`. The emitted `code` uses the same shape but
   * respelled for Strudel's voicing dictionary (`Cmaj7` there is `C^7`).
   */
  chords: string[];
  /** Features that could not survive the conversion. */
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

/**
 * GM program number → Strudel soundfont name, indexed by program (0–127).
 *
 * ABC's `%%MIDI program 73` and Strudel's `gm_flute` name the same instrument;
 * without this table a flute part converted to a piano with nothing said about
 * it. The names are Strudel's own spellings — several differ from the GM
 * caption (program 0 is `gm_piano`, not `gm_acoustic_grand_piano`; 4 is
 * `gm_epiano1`; 23 is `gm_bandoneon`) — and a test checks every one of them
 * against the pinned REPL bundle's sound list.
 */
export const GM_PROGRAM_SOUNDS: readonly string[] = [
  // 0–7 piano
  "gm_piano", "gm_piano" /* gm_bright_acoustic_piano is not in the REPL bundle */, "gm_piano" /* gm_electric_grand_piano is not in the REPL bundle */, "gm_piano" /* gm_honky_tonk_piano is not in the REPL bundle */,
  "gm_epiano1", "gm_epiano2", "gm_harpsichord", "gm_clavinet",
  // 8–15 chromatic percussion
  "gm_celesta", "gm_glockenspiel", "gm_music_box", "gm_vibraphone",
  "gm_marimba", "gm_xylophone", "gm_tubular_bells", "gm_dulcimer",
  // 16–23 organ
  "gm_drawbar_organ", "gm_percussive_organ", "gm_rock_organ", "gm_church_organ",
  "gm_reed_organ", "gm_accordion", "gm_harmonica", "gm_bandoneon",
  // 24–31 guitar
  "gm_acoustic_guitar_nylon", "gm_acoustic_guitar_steel", "gm_electric_guitar_jazz",
  "gm_electric_guitar_clean", "gm_electric_guitar_muted", "gm_overdriven_guitar",
  "gm_distortion_guitar", "gm_guitar_harmonics",
  // 32–39 bass
  "gm_acoustic_bass", "gm_electric_bass_finger", "gm_electric_bass_pick", "gm_fretless_bass",
  "gm_slap_bass_1", "gm_slap_bass_2", "gm_synth_bass_1", "gm_synth_bass_2",
  // 40–47 strings
  "gm_violin", "gm_viola", "gm_cello", "gm_contrabass",
  "gm_tremolo_strings", "gm_pizzicato_strings", "gm_orchestral_harp", "gm_timpani",
  // 48–55 ensemble
  "gm_string_ensemble_1", "gm_string_ensemble_2", "gm_synth_strings_1", "gm_synth_strings_2",
  "gm_choir_aahs", "gm_voice_oohs", "gm_synth_choir", "gm_orchestra_hit",
  // 56–63 brass
  "gm_trumpet", "gm_trombone", "gm_tuba", "gm_muted_trumpet",
  "gm_french_horn", "gm_brass_section", "gm_synth_brass_1", "gm_synth_brass_2",
  // 64–71 reed
  "gm_soprano_sax", "gm_alto_sax", "gm_tenor_sax", "gm_baritone_sax",
  "gm_oboe", "gm_english_horn", "gm_bassoon", "gm_clarinet",
  // 72–79 pipe
  "gm_piccolo", "gm_flute", "gm_recorder", "gm_pan_flute",
  "gm_blown_bottle", "gm_shakuhachi", "gm_whistle", "gm_ocarina",
  // 80–87 synth lead
  "gm_lead_1_square", "gm_lead_2_sawtooth", "gm_lead_3_calliope", "gm_lead_4_chiff",
  "gm_lead_5_charang", "gm_lead_6_voice", "gm_lead_7_fifths", "gm_lead_8_bass_lead",
  // 88–95 synth pad
  "gm_pad_new_age", "gm_pad_warm", "gm_pad_poly", "gm_pad_choir",
  "gm_pad_bowed", "gm_pad_metallic", "gm_pad_halo", "gm_pad_sweep",
  // 96–103 synth effects
  "gm_fx_rain", "gm_fx_soundtrack", "gm_fx_crystal", "gm_fx_atmosphere",
  "gm_fx_brightness", "gm_fx_goblins", "gm_fx_echoes", "gm_fx_sci_fi",
  // 104–111 ethnic
  "gm_sitar", "gm_banjo", "gm_shamisen", "gm_koto",
  "gm_kalimba", "gm_bagpipe", "gm_fiddle", "gm_shanai",
  // 112–119 percussive
  "gm_tinkle_bell", "gm_agogo", "gm_steel_drums", "gm_woodblock",
  "gm_taiko_drum", "gm_melodic_tom", "gm_synth_drum", "gm_reverse_cymbal",
  // 120–127 sound effects
  "gm_guitar_fret_noise", "gm_breath_noise", "gm_seashore", "gm_bird_tweet",
  "gm_telephone", "gm_helicopter", "gm_applause", "gm_gunshot",
];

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

/** `C4 D2 E2` in 4/4 becomes `c4@2 d4 e4`: each step weighted by the largest length that divides them all. */
function weighted(slots: readonly Slot[]): string {
  const common = slots.reduce((d, s) => (d * s.dur.d) / gcd(d, s.dur.d), 1n);
  const lengths = slots.map((s) => (s.dur.n * common) / s.dur.d);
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
      dropped.add(`chord symbol "${raw}" (not a chord tonal can read)`);
      continue;
    }
    const ireal = irealChordSymbol(abc);
    if (!ireal) dropped.add(`chord symbol "${abc}" has no Strudel voicing (that cycle is silent)`);
    if (events.at(-1)?.abc !== abc) events.push({ at: sub(note.at, bar.at), abc, ireal });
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

/** `C` is 4/4, `C|` is 2/2, and free time is counted as 4/4. */
function metre(signature: string): { num: number; den: number } {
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

function reportLosses(score: Score, voice: ScoreVoice, n: number, voices: ScoreVoice[], dropped: Set<string>): void {
  const { notes, bars } = voice;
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
    if (command === "program" && soundForProgram(value) === null) dropped.add(`%%MIDI program ${params.join(" ")} (not a GM program)`);
    if (command === "transpose" && value % 12 !== 0) dropped.add(`%%MIDI transpose ${params.join(" ")} (only whole octaves are carried over)`);
  }
  const others = new Set(directives.map((d) => d.command).filter((c) => c !== "program" && c !== "channel" && !c.endsWith("transpose")));
  if (others.size) dropped.add(`%%MIDI ${[...others].join(", ")} (ABC's own accompaniment — write it as extra Strudel layers instead)`);
  if (voices.length > 1) dropped.add(`${voices.length - 1} other voice${voices.length === 2 ? "" : "s"} (re-run with voice: 2…${voices.length})`);

  const { num, den } = metre(bars[0]!.signature);
  const short = (bar: ScoreBar) => toNumber(bar.length) < num / den - 1e-9;
  if (bars.length > 1 && short(bars[0]!)) dropped.add("pickup bar is stretched to a full cycle");
  if (bars.length > 1 && short(bars.at(-1)!)) dropped.add("final bar is a pickup — Strudel will stretch it to a full cycle");
}

export function convertAbcToStrudel(args: AbcToStrudelArgs, score: Score): AbcToStrudelResult {
  if (!args.abcNotation?.trim()) return { ok: false, error: "No ABC notation supplied." };
  const errors = score.problems.filter((p) => p.severe).map((p) => (p.line === undefined ? p.message : `Line ${p.line}: ${p.message}`));
  if (errors.length) return { ok: false, error: `ABC notation has errors:\n${[...new Set(errors)].join("\n")}` };

  const voices = score.voices.filter((v) => v.over === null);
  const n = Math.max(1, Math.floor(args.voice ?? 1));
  const voice = voices[n - 1];
  if (!voices.length) return { ok: false, error: "No music staves found in that ABC." };
  if (!voice) return { ok: false, error: `Voice ${n} not found — this tune has ${voices.length} voice${voices.length === 1 ? "" : "s"}.` };
  if (!voice.notes.some((note) => note.pitches.length))
    return { ok: false, error: `Voice ${n} has no playable notes. Check the voice number, or that the ABC body has music after the K: line.` };

  const dropped = new Set<string>();
  const transposes = score.directives.filter((d) => d.command === "transpose" && (d.voice === null || d.voice === voice.id));
  const octaves = (note: ScoreNote) => {
    const by = Number(transposes.findLast((d) => d.offset < note.id)?.params.at(-1) ?? 0) / 12;
    return Number.isInteger(by) ? by : 0;
  };

  const bars: string[] = [];
  const chords: string[] = [];
  const voicings: string[] = [];
  const REST: ChordEvent = { at: ZERO, abc: "~", ireal: null };
  let chord = REST;
  let last: ScoreNote | undefined;
  const inBar = voice.bars.map((): ScoreNote[] => []);
  for (const note of voice.notes) inBar[note.bar]!.push(note);
  for (const bar of voice.bars) {
    const notes = inBar[bar.index]!;
    bars.push(notes.some((note) => note.pitches.length) ? renderBar(steps(notes, last, octaves, dropped), bar.signature) : "~");
    last = notes.at(-1);
    // A chord lasts until the next one, so a bar that begins before its first symbol begins with the last bar's.
    const events = readChords(notes, bar, dropped);
    if (!events.length || !equal(events[0]!.at, ZERO)) events.unshift({ ...chord, at: ZERO });
    chords.push(renderChords(events, bar.length, (e) => e.abc));
    voicings.push(renderChords(events, bar.length, (e) => e.ireal ?? "~"));
    chord = events.at(-1)!;
  }
  reportLosses(score, voice, n, voices, dropped);

  // One bar is one cycle, so the speed comes from the bar's length in quarter notes.
  const { num, den } = metre(voice.bars[0]!.signature);
  const quarters = (num * 4) / den;
  const tempo = score.tempo[0]!;
  const lines = tempo.written ? [`setcps(${Math.round(240 / tempo.secondsPerWhole)}/60/${quarters})`] : [];

  // An explicit `sound`, then the tune's own instrument. A double-quoted string is
  // mini-notation to Strudel, so a sound has to be one bare word.
  const asked = args.sound?.trim() ?? "";
  const usable = SAFE_SOUND.test(asked);
  if (asked && !usable)
    dropped.add(`sound ${jsString(asked)} is not a usable Strudel sound name (letters, digits, _ : - only) — using ${DEFAULT_STRUDEL_SOUND}`);
  const { program } = voice.notes.find((x) => x.pitches.length)!;
  const sound = usable ? asked : asked ? DEFAULT_STRUDEL_SOUND : soundForProgram(program)!;

  // Strudel plays only the last expression, so a melody and its chords go in one stack.
  const layers = [program === DRUMS ? `s("<${bars.join(" ")}>")` : `note("<${bars.join(" ")}>").s(${jsString(sound)})`];
  if (chords.some((c) => c !== "~")) layers.push(`chord("<${voicings.join(" ")}>").voicing().s(${jsString(CHORD_STRUDEL_SOUND)})`);
  lines.push(layers.length === 1 ? layers[0]! : `stack(\n  ${layers.join(",\n  ")}\n)`);
  const code = lines.join("\n");

  const header =
    `${score.title ? `${jsString(score.title)} — ` : ""}voice ${n} of ${voices.length}, ` +
    `${bars.length} bar${bars.length === 1 ? "" : "s"} in ${num}/${den}. Each bar is one Strudel cycle. Play it with play-live-pattern.`;
  // play-live-pattern's `bpm` means bpm/60/4: right for a bar of four quarters, wrong for any other.
  const tempoNote = !tempo.written ? "" :
    `\n\nTempo is already set — don't pass \`bpm\` for this pattern` +
    (quarters === 4
      ? "; it would override the tune's own tempo. Edit the setcps() line instead."
      : ` (its bar is ${quarters} quarter-note${quarters === 1 ? "" : "s"}, not 4). Edit the setcps() line instead.`);
  return {
    ok: true, code, bars, chords, dropped: [...dropped], voiceCount: voices.length,
    text: `${header}\n\n${code}\n\n${dropped.size ? `Dropped: ${[...dropped].join("; ")}.` : "Lossless for this tune."}${tempoNote}`,
  };
}
