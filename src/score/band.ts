/**
 * @file The band: bass, chords and drums, worked out from the chord symbols, the
 *       metre, a style, and the tune's own `%%MIDI` lines.
 *
 * What it plays becomes extra voices in the Score, so repeats, tempo, sound and
 * export need to know nothing about it.
 */
import { ZERO, add, compare, equal, mul, ratio, sub, type Ratio } from "./ratio.js";
import { metreOf } from "./metre.js";
import type { Score, ScoreBar, ScoreNote, ScoreVoice } from "./read.js";
import { DRUMS } from "../sound/gm.js";

// -----------------------------------------------------------------------------
// Grooves
// -----------------------------------------------------------------------------

/**
 * One character per step; the steps share the bar equally. `-` holds the step before,
 * `.` is silence. Bass: `r` root, `3`, `5`, `f` root then fifth in turn. Chords: `c`.
 * Drums: `X` strong, `x` plain, `o` light.
 */
interface Groove {
  bass: string;
  chords: string;
  /** GM drum, how loud, and its steps. */
  drums?: [drum: number, volume: number, steps: string][];
}

interface Style {
  chords: { program: number; volume: number };
  bass: { program: number; volume: number };
  /** By quarter-note beats, or `six` for bars that count in threes. A metre with no groove gets plain backing. */
  four?: Groove;
  three?: Groove;
  six?: Groove;
}

const [KICK, STICK, SNARE, HAT, PEDAL, RIDE, SHAKER] = [36, 37, 38, 42, 44, 51, 70];

export const STYLES = {
  rock: {
    chords: { program: 27, volume: 70 }, bass: { program: 33, volume: 85 },
    four: { bass: "r-.rr-..", chords: "..c-..c-", drums: [[KICK, 95, "X..xX..."], [SNARE, 95, "..X...X."], [HAT, 60, "xoxoxoxo"]] },
    three: { bass: "r---..", chords: "..c-c-", drums: [[KICK, 95, "X....."], [SNARE, 85, "..x.x."], [HAT, 60, "xoxoxo"]] },
    six: { bass: "r--r--", chords: "c--c--", drums: [[KICK, 95, "X....."], [SNARE, 95, "...X.."], [HAT, 60, "xooxoo"]] },
  },
  jazz: {
    chords: { program: 0, volume: 65 }, bass: { program: 32, volume: 85 },
    four: { bass: "r-3-5-3-", chords: "c-.c....", drums: [[RIDE, 65, "x.xox.xo"], [PEDAL, 60, "..x...x."], [KICK, 35, "x.x.x.x."]] },
    three: { bass: "r-3-5-", chords: "c-.c..", drums: [[RIDE, 65, "x.xoxo"], [PEDAL, 60, "..x.x."]] },
  },
  bossa: {
    chords: { program: 24, volume: 65 }, bass: { program: 32, volume: 85 },
    four: { bass: "r-.55-.r", chords: "c-.c-.c-", drums: [[KICK, 75, "x..xx..x"], [STICK, 60, "x..x..x."], [HAT, 45, "xxxxxxxx"]] },
  },
  waltz: {
    chords: { program: 0, volume: 70 }, bass: { program: 32, volume: 80 },
    three: { bass: "r---..", chords: "..c.c.", drums: [[KICK, 75, "x....."], [HAT, 40, "..x.x."]] },
  },
  march: {
    chords: { program: 61, volume: 65 }, bass: { program: 58, volume: 85 },
    four: { bass: "r-..5-..", chords: "..c...c.", drums: [[KICK, 90, "X...X..."], [SNARE, 75, "x.oxx.ox"]] },
    three: { bass: "r-....", chords: "..c.c.", drums: [[KICK, 90, "X....."], [SNARE, 75, "x.oxxo"]] },
    six: { bass: "r-.5-.", chords: "..c..c", drums: [[KICK, 90, "X..X.."], [SNARE, 75, "x.xx.x"]] },
  },
  reggae: {
    chords: { program: 27, volume: 65 }, bass: { program: 33, volume: 90 },
    four: { bass: "r-.r-.5-", chords: ".c.c.c.c", drums: [[KICK, 95, "....X..."], [STICK, 80, "....X..."], [HAT, 60, ".x.x.x.x"]] },
  },
  folk: {
    chords: { program: 25, volume: 70 }, bass: { program: 32, volume: 75 },
    four: { bass: "r-..5-..", chords: "..c-..c-", drums: [[KICK, 50, "x......."], [SHAKER, 35, "..x...x."]] },
    three: { bass: "r-....", chords: "..c-c-", drums: [[KICK, 50, "x....."]] },
    six: { bass: "r-.5-.", chords: "..c..c", drums: [[KICK, 50, "x..o.."]] },
  },
  classical: {
    chords: { program: 48, volume: 60 }, bass: { program: 42, volume: 75 },
    four: { bass: "r---5---", chords: "c---c---" },
    three: { bass: "r-----", chords: "c-----" },
    six: { bass: "r--5--", chords: "c--c--" },
  },
} satisfies Record<string, Style>;
export type StyleName = keyof typeof STYLES;

/** Plain backing: bass on the strong beats, chords between them. */
const PLAIN: Record<string, [bass: string, chords: string]> = {
  "2/2": ["f-......", "....c-.."], "3/2": ["f-..........", "....c-..c-.."], "4/2": ["f-......f-......", "....c-......c-.."],
  "2/4": ["f...", "..c."], "3/4": ["f.....", "..c.c."], "4/4": ["f...f...", "..c...c."], "5/4": ["f.....f...", "..c.c...c."],
  "6/4": ["f...f...f...", "..c...c...c."], "3/8": ["f..", "..c"], "5/8": ["f..f.", ".cc.c"], "6/8": ["f..f..", "..c..c"],
  "7/8": ["f..f.f.", ".cc.c.c"], "9/8": ["f..f..f..", "..c..c..c"], "10/8": ["f..f..f.f.", ".cc.cc.c.c"],
  "11/8": ["f..f..f.f..", ".cc.cc.c.cc"], "12/8": ["f..f..f..f..", "..c..c..c..c"],
};

interface Hit {
  /** Fractions of the bar. */
  from: Ratio;
  length: Ratio;
  what: string;
}

function hitsOf(steps: string): Hit[] {
  const hits: Hit[] = [];
  [...steps].forEach((what, i) => {
    if (what === "-" && hits.length) hits.at(-1)!.length = add(hits.at(-1)!.length, ratio(1, steps.length));
    else if (what !== "." && what !== "-") hits.push({ from: ratio(i, steps.length), length: ratio(1, steps.length), what });
  });
  return hits;
}

/** Of a pattern for one bar, and of all that somebody in the band plays. */
const MOST_SIGNS = 200, MOST_STRUCK = 100_000;
/** A length as it is written, or what it is without one. Nothing has none at all, or more than anybody would write. */
const long = (written: string | undefined, otherwise: number) => Math.min(Number(written) || otherwise, 9999);

/** `%%MIDI gchord`: f bass, c chord, b both, z rest, G to K and g to k single notes; a number lengthens. It fills the bar. */
function fromGchord(pattern: string): Hit[] {
  const tokens = [...pattern.slice(0, MOST_SIGNS).matchAll(/([a-zA-Z])(\d*)/g)].map((m) => ({ what: m[1]!, length: long(m[2], 1) }));
  const total = tokens.reduce((sum, t) => sum + t.length, 0);
  let at = 0;
  return tokens.flatMap(({ what, length }) => {
    const hit = { from: ratio(at, total), length: ratio(length, total), what };
    at += length;
    return what === "z" ? [] : what === "b" ? [{ ...hit, what: "f" }, { ...hit, what: "c" }] : [hit];
  });
}

/** `%%MIDI drum d2zd/ 36 38 90 70`: the hits, then a drum for each, then a loudness for each. */
function fromDrumLine([pattern = "", ...numbers]: string[], bars: number): (Hit & { drum: number; volume: number })[] {
  const tokens = [...pattern.slice(0, MOST_SIGNS).matchAll(/([dz])(\d*)(\/?)(\d*)/g)].map((m) => ({
    plays: m[1] === "d", length: ratio(long(m[2], 1), m[3] ? long(m[4], 2) : 1),
  }));
  const count = tokens.filter((t) => t.plays).length;
  if (!count || numbers.length !== 2 * count) return [];
  const total = tokens.reduce((sum, t) => add(sum, t.length), ZERO);
  const scale = mul(ratio(total.d, total.n), ratio(bars));
  let at = ZERO;
  let k = 0;
  return tokens.flatMap(({ plays, length }) => {
    const hit = { from: mul(at, scale), length: mul(length, scale), what: "x" };
    at = add(at, length);
    if (!plays) return [];
    k += 1;
    return [{ ...hit, drum: Number(numbers[k - 1]), volume: Number(numbers[count + k - 1]) }];
  });
}

// -----------------------------------------------------------------------------
// Chords
// -----------------------------------------------------------------------------

interface Voicing {
  root: number;
  fifth: number;
  notes: number[];
}

const PITCH: Record<string, number> = { C: 36, D: 38, E: 40, F: 41, G: 43, A: 33, B: 35 };
const NO_CHORD = /^\(?(n\.?c\.?|no chord|tacet|break)\)?$/i;
const altered = (accidental: string | undefined) => (accidental === "#" ? 1 : accidental === "b" ? -1 : 0);

const DEGREE: Record<number, number> = { 2: 2, 3: 4, 4: 5, 5: 7, 6: 9, 7: 10, 8: 12, 9: 14, 11: 17, 13: 21 };

/** Everything a chord name is made of, after its root. */
const QUALITY = /ma(?!dd|ug)(?:j(?:or)?)?|mi(?:n(?:or)?)?|dim|dom|aug|sus|add|omit|no|alt|[mMjΔ∆△°˚ºø^]|[oh](?=\d|$)|([#b+-]?)(13|11|[2-9])|[+-]/g;
/** `MAJ7`, `Min7`: the words in any case. A lone `M` and `m` are not the same. */
const spelt = (quality: string) => quality.replace(/ma(?!dd|ug)j?|min?|dim|dom|aug|sus|add|omit|alt/gi, (word) => word.toLowerCase());

/**
 * A chord name after its root is a recipe: a triad, then what is added to it or
 * changed in it. Returns semitones above the root, lowest first.
 */
export function chordTones(quality: string): number[] {
  let third: number | null = 4;
  let fifth: number | null = 7;
  let seventh: number | null = null;
  let major = false;
  let diminished = false;
  const added = new Set<number>();
  const words = [...spelt(quality).matchAll(QUALITY)];
  let doing = "";
  words.forEach(([word, accidental, digits], i) => {
    const was = doing;
    doing = "";
    if (digits === undefined) {
      if (/^(m|mi|min|minor|-)$/.test(word)) third = 3;
      else if (/^(ma|maj|major|[MjΔ∆△^])$/.test(word)) {
        major = true;
        if (seventh !== null || (/[Δ∆△^]/.test(word) && !words[i + 1])) seventh = 11;
      } else if (/^(dim|o|[°˚º])$/.test(word)) [third, fifth, diminished] = [3, 6, true];
      else if (word === "ø" || word === "h") [third, fifth, seventh] = [3, 6, 10];
      else if (word === "aug" || word === "+") fifth = 8;
      else if (word === "sus") [third, doing] = [5, "sus"];
      else if (word === "add" || word === "no" || word === "omit") doing = word === "add" ? "add" : "no";
      return;
    }
    const n = Number(digits);
    // A sign before the first number is the triad's: `-7` is minor, `+7` is augmented.
    const leads = i === 0 && (accidental === "-" || accidental === "+");
    if (leads) accidental === "-" ? (third = 3) : (fifth = 8);
    const shift = leads ? 0 : accidental === "#" || accidental === "+" ? 1 : accidental ? -1 : 0;
    if (was === "sus" && (n === 2 || n === 4)) third = DEGREE[n]! + shift;
    else if (was === "add") added.add(DEGREE[n]! + shift);
    else if (was === "no") { if (n === 3) third = null; else if (n === 5) fifth = null; }
    else if (n === 3) return;
    else if (n === 5 && shift) fifth = 7 + shift;
    else if (n === 5) { if (i === 0) third = null; }
    else if (n === 7) seventh = major ? 11 : diminished ? 9 : 10;
    else {
      // 9, 11 and 13 stand on a seventh, unless something is there already.
      if (n > 8 && !shift && seventh === null && !added.size && third !== null) {
        seventh = major ? 11 : 10;
        if (n > 9) added.add(14);
        if (n === 11 && third === 4 && !major) third = null; // it would grind against the eleventh
      }
      added.add(DEGREE[n]! + shift);
    }
  });
  return [...new Set([0, third, fifth, seventh, ...added])].filter((x): x is number => x !== null).sort((x, y) => x - y);
}

/** Root position, the root between A1 and G sharp 2, the chord an octave above it. */
export function voice(symbol: string): Voicing | null {
  const [, letter, accidental, quality, slash, slashAccidental] =
    /^\(?([A-G])([#b]?)(.*?)(?:\/([A-G])([#b]?))?\)?$/.exec(symbol.trim().replace(/♭/g, "b").replace(/♯/g, "#")) ?? [];
  // "Chorus" and "Dolce" begin like chords in C and D, and are words.
  if (!letter || spelt(quality!).replace(QUALITY, "").search(/[^\s(),/*]/) >= 0) return null;
  const root = PITCH[letter]! + altered(accidental);
  const tones = chordTones(quality!);
  // The alternating bass is the chord's own fifth, a fourth below the root.
  const fifth = root + (tones.find((t) => t >= 6 && t <= 8) ?? 7) - 12;
  const bass = slash ? PITCH[slash]! + altered(slashAccidental) : null;
  return { root: bass ?? root, fifth: bass ?? fifth, notes: tones.map((t) => root + 12 + t) };
}

/** `G` to `K` climb the chord from its lowest note, going round again an octave up; small letters start an octave higher. */
function pitchesFor(what: string, chord: Voicing, first: boolean): number[] {
  if (what === "c") return chord.notes;
  if (what === "r") return [chord.root];
  if (what === "f") return [first ? chord.root : chord.fifth];
  if (what === "5") return [chord.fifth];
  if (what === "3") return [(chord.notes[1] ?? chord.notes[0]!) - 12];
  const rung = "GHIJK".indexOf(what.toUpperCase());
  if (rung < 0) return [];
  const { notes } = chord;
  return [notes[rung % notes.length]! + 12 * (Math.floor(rung / notes.length) + (what === what.toLowerCase() ? 1 : 0))];
}
/** False for words written where a chord goes. */
export const isChord = (symbol: string) => NO_CHORD.test(symbol) || voice(symbol) !== null;
const isBass = (what: string) => "rf35".includes(what);

// -----------------------------------------------------------------------------
// The tune's own instructions
// -----------------------------------------------------------------------------

/** What each `%%MIDI` command says at a moment in the piece. */
function instructions(score: Score) {
  const timed = score.directives.map((d) => {
    const speaker = score.voices.find((v) => v.id === d.voice) ?? score.voices[0]!;
    return { ...d, at: speaker.notes.find((n) => n.id > d.offset)?.at };
  });
  // Asked several times a bar, about a few commands.
  const lists = new Map<string, typeof timed>();
  return (at: Ratio, ...commands: string[]) => {
    const key = commands.join();
    if (!lists.has(key)) lists.set(key, timed.filter((d) => d.at && commands.includes(d.command)));
    return lists.get(key)!.findLast((d) => compare(d.at!, at) <= 0);
  };
}

function grooveFor(style: Style | undefined, metre: string): Groove | undefined {
  const [beats, unit] = metre.split("/").map(Number);
  if (unit === 8 && beats! % 3 === 0 && beats! >= 6) {
    const six = style?.six;
    // 12/8 is two bars of 6/8 to the band; 9/8 has a groove of its own only in plain backing.
    if (!six || beats === 9) return undefined;
    const twice = (steps: string) => steps.repeat(beats! / 6);
    return { bass: twice(six.bass), chords: twice(six.chords), ...(six.drums ? { drums: six.drums.map(([d, v, s]) => [d, v, twice(s)] as [number, number, string]) } : {}) };
  }
  if (metre === "3/4") return style?.three;
  if (metre === "4/4" || metre === "2/2") return style?.four;
  if (metre === "2/4" && style?.four) {
    const half = (steps: string) => steps.slice(0, 4);
    const { bass, chords, drums } = style.four;
    return { bass: half(bass), chords: half(chords), ...(drums ? { drums: drums.map(([d, v, s]) => [d, v, half(s)] as [number, number, string]) } : {}) };
  }
  return undefined;
}

// -----------------------------------------------------------------------------
// Playing
// -----------------------------------------------------------------------------

/** The high and low blocks of a counted bar. */
const [HIGH, LOW] = [76, 77];

/**
 * Bars before the music: the style's drums, or a count on each beat. A pickup
 * belongs to the last of them, as when a band counts "one, two, three" and is off.
 */
function countInto(lead: ScoreVoice, count: number, groove: Groove | undefined): ScoreVoice {
  const first = lead.bars[0]!;
  const whole = first.meter ?? first.length;
  const line = compare(first.length, whole) < 0 ? first.length : ZERO;
  const [beats, unit] = metreOf(first.signature).split("/").map(Number);
  const pulses = unit === 8 && beats! % 3 === 0 ? beats! / 3 : beats || 1;
  const hits = groove?.drums?.flatMap(([drum, volume, steps]) => hitsOf(steps).map((hit) => ({ ...hit, drum, volume: loudnessOf(volume, hit.what) }))) ??
    Array.from({ length: pulses }, (_, i) => ({ from: ratio(i, pulses), length: ratio(1, pulses), drum: i ? LOW : HIGH, volume: i ? 75 : 95 }));
  const bars: ScoreBar[] = [];
  const notes: ScoreNote[] = [];
  for (let i = 0; i < count; i++) {
    const at = sub(line, mul(whole, ratio(count - i)));
    bars.push({ ...first, index: i, at, length: whole });
    for (const hit of hits) {
      const when = add(at, mul(hit.from, whole));
      if (when.n < 0n) notes.push(sounded({ voice: -1, bar: i, at: when, dur: mul(hit.length, whole), pitches: [hit.drum], program: DRUMS, volume: hit.volume }));
    }
  }
  return { id: "count-in", name: "count-in", over: null, plays: [], band: "drums", bars, notes: notes.sort((a, b) => compare(a.at, b.at)) };
}

const loudnessOf = (volume: number, step: string) => Math.round(volume * (step === "X" ? 1 : step === "x" ? 0.85 : 0.55));

/** A note nobody wrote. */
const sounded = (note: Pick<ScoreNote, "voice" | "bar" | "at" | "dur" | "pitches" | "program" | "volume">): ScoreNote => ({
  id: -1, span: { start: -1, end: -1 }, letters: [], tied: note.pitches.map(() => false), marks: [], text: [], lyrics: [], grace: [], ...note,
});

/** The score with its band, and `count` bars before it. Bars, repeats and everything written are untouched. */
export function withBand(score: Score, name?: StyleName, count = 0): Score {
  const lead = score.voices[0];
  const chart = score.voices.find((v) => v.notes.some((n) => n.chord && isChord(n.chord)));
  if (!lead) return score;
  const style: Style | undefined = name && STYLES[name];
  const told = instructions(score);
  const number = (at: Ratio, command: string, otherwise: number) => Number(told(at, command)?.params[0] ?? otherwise);

  const parts = { bass: [] as ScoreNote[], chords: [] as ScoreNote[], drums: [] as ScoreNote[] };
  const strike = (part: keyof typeof parts, bar: number, at: Ratio, dur: Ratio, pitches: number[], program: number, volume: number) =>
    void (parts[part].length < MOST_STRUCK && parts[part].push(sounded({ voice: score.voices.length + Object.keys(parts).indexOf(part), bar, at, dur, pitches, program, volume })));

  const symbols = chart?.notes.filter((note) => note.chord) ?? [];
  let nextSymbol = 0;
  let chord: Voicing | null = null;
  let drumsSince = 0;
  lead.bars.forEach((bar, i) => {
    const metre = metreOf(bar.signature);
    const whole = bar.meter ?? bar.length;
    const end = add(bar.at, bar.length);
    const pickup = i === 0 && compare(bar.length, whole) < 0;
    /** A hit, in time, cut off at `until`. Null when it falls past the end of a short bar. */
    const place = (hit: Hit, until: Ratio) => {
      const at = add(bar.at, mul(hit.from, whole));
      if (compare(at, until) >= 0) return null;
      const room = sub(until, at);
      const dur = mul(hit.length, whole);
      return { at, dur: compare(dur, room) > 0 ? room : dur };
    };
    const groove = grooveFor(style, metre);

    // Drums. A pattern written in the tune wins over the style's.
    const line = told(bar.at, "drum");
    if (!pickup && told(bar.at, "drumon", "drumoff")?.command !== "drumoff") {
      if (line) {
        const bars = Math.max(1, Math.min(Math.round(number(bar.at, "drumbars", 1)) || 1, 99));
        const turn = drumsSince++ % bars;
        for (const hit of fromDrumLine(line.params, bars)) {
          const from = sub(hit.from, ratio(turn));
          const placed = from.n >= 0n && compare(from, ratio(1)) < 0 ? place({ ...hit, from }, end) : null;
          if (placed) strike("drums", i, placed.at, placed.dur, [hit.drum], DRUMS, hit.volume);
        }
      } else for (const [drum, volume, steps] of groove?.drums ?? [])
        for (const hit of hitsOf(steps)) {
          const placed = place(hit, end);
          if (placed) strike("drums", i, placed.at, placed.dur, [drum], DRUMS, loudnessOf(volume, hit.what));
        }
    }

    // Chords change where a symbol is written; until the next one, the last still holds.
    const changes: { at: Ratio; chord: Voicing | null }[] = [{ at: bar.at, chord }];
    for (; nextSymbol < symbols.length && compare(symbols[nextSymbol]!.at, end) < 0; nextSymbol++) {
      const note = symbols[nextSymbol]!;
      if (compare(note.at, bar.at) < 0) continue;
      const next = voice(note.chord!);
      if (!next && !NO_CHORD.test(note.chord!)) continue; // words, not a chord
      const last = changes.at(-1)!;
      if (next && last.chord && next.root === last.chord.root && next.notes.join() === last.chord.notes.join()) continue; // written again, not changed
      if (equal(note.at, last.at)) changes.pop();
      changes.push({ at: note.at, chord: next });
    }
    chord = changes.at(-1)!.chord;
    if (pickup || told(bar.at, "gchordon", "gchordoff")?.command === "gchordoff") return;

    const pattern = told(bar.at, "gchord")?.params[0];
    const [bass, chords] = groove ? [groove.bass, groove.chords] : PLAIN[metre] ?? ["", "c.".repeat(Math.max(1, Number(metre.split("/")[0]) || 1))];
    const hits = pattern ? fromGchord(pattern) : [...hitsOf(bass), ...hitsOf(chords)];
    const octave = (command: string) => 12 * Number(told(bar.at, command)?.params.find((p) => p.startsWith("octave="))?.slice(7) ?? 0);
    const sound = {
      bass: { program: number(bar.at, "bassprog", style?.bass.program ?? 0), volume: number(bar.at, "bassvol", style?.bass.volume ?? 64), shift: octave("bassprog") },
      chords: { program: number(bar.at, "chordprog", style?.chords.program ?? 0), volume: number(bar.at, "chordvol", style?.chords.volume ?? 48), shift: octave("chordprog") },
    };
    changes.forEach((change, k) => {
      if (!change.chord) return;
      const until = changes[k + 1]?.at ?? end;
      const from = change.at;
      /** A new root arrives with its chord. */
      const moved = k > 0 && change.chord.root !== changes[k - 1]!.chord?.root;
      const mine = hits.flatMap((hit) => {
        const placed = place(hit, until);
        if (!placed || compare(placed.at, from) < 0) return [];
        return [{ ...placed, what: moved && isBass(hit.what) && equal(placed.at, from) ? "r" : hit.what }];
      });
      // Every chord written is heard: its root where it arrives, and its notes at least once.
      const step = ratio(whole.n, whole.d * 8n);
      const short = compare(step, sub(until, from)) > 0 ? sub(until, from) : step;
      const hasBass = hits.some((h) => isBass(h.what));
      if (moved && hasBass && !mine.some((h) => isBass(h.what) && equal(h.at, from))) mine.push({ at: from, dur: short, what: "r" });
      if (hits.some((h) => h.what === "c") && !mine.some((h) => !isBass(h.what))) mine.push({ at: from, dur: short, what: "c" });
      let first = k === 0 || moved;
      for (const hit of mine.sort((a, b) => compare(a.at, b.at))) {
        const part = isBass(hit.what) ? "bass" : "chords";
        const { program, volume, shift } = sound[part];
        const pitches = pitchesFor(hit.what, change.chord, first).map((p) => p + shift);
        if (part === "bass") first = false;
        if (pitches.length) strike(part, i, hit.at, hit.dur, pitches, program, volume);
      }
    });
  });

  const voices = Object.entries(parts).filter(([, notes]) => notes.length)
    .map(([id, notes]): ScoreVoice => ({ id, name: id, over: null, plays: [], band: id as keyof typeof parts, bars: lead.bars, notes: notes.sort((a, b) => compare(a.at, b.at)) }));
  return {
    ...score, voices: [...score.voices, ...voices],
    ...(count > 0 && lead.bars[0] ? { countIn: countInto(lead, count, grooveFor(style, metreOf(lead.bars[0].signature))) } : {}),
  };
}
