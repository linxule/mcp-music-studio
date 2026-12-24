/**
 * @file What the Stage shows, as data: who plays (one player per written part, and
 * one for each of the band's), which figure draws them, and which of their notes
 * sound at a moment. No DOM, so the timing rules are tested directly.
 */
import type { PlannedVoice } from "../score/perform";
import type { Sound } from "../score/sounds";
import { DRUMS } from "../sound/gm";
import { seats } from "../sound/seats";
import type { FigureKind } from "./figures";
import { labelOf, shortName } from "./labels";

export interface StageNote {
  pitch: number;
  /** Seconds from the start of the audio. */
  start: number;
  end: number;
  /** 0 = a muted (practice) voice. */
  volume: number;
  /** How loud it is written, muted or not, when it starts and when it is let go; 1 is an ordinary note. */
  loud: number;
  fades: number;
  /** The written note it belongs to: the strokes of a trill have one. */
  id: number;
  plucked?: true;
}

export interface Player {
  /** The part it plays (see `partKey`): the same whatever it plays on, and whatever is arranged around it. */
  id: string;
  /** GM program, 128 for the drum kit. */
  program: number;
  /** The part's name on the page, or else the instrument's. */
  label: string;
  /** It is the part's own name, to be shown as it is written. */
  named: boolean;
  figure: FigureKind;
  /** Sorted by start. */
  notes: StageNote[];
  low: number;
  high: number;
  /** The longest note, which bounds how far back a sounding note can have started. */
  longest: number;
  /** The parts that go quiet when somebody takes this player's place: more than one for the hands of a pianist. */
  parts: string[];
  /** From -1 at the left to 1 at the right, as it is heard. */
  seat: number;
  /** Of a harpist: the key of the piece, in sharps or (below zero) flats. It says which string has the note. */
  fifths?: number;
}

/** GM program → the figure that draws it. Anything without its own figure plays on a keyboard with its name on the screen. */
export function figureFor(program: number): FigureKind {
  if (program === DRUMS) return "drums";
  if (program <= 3 || program === 6) return "grand";
  if (program >= 9 && program <= 15) return "mallets";
  if (program === 24 || program === 25 || (program >= 104 && program <= 107)) return "guitar";
  if (program >= 26 && program <= 31) return "guitar";
  if (program >= 33 && program <= 39) return "ebass";
  if (program === 32 || (program >= 40 && program <= 45) || (program >= 48 && program <= 51) || program === 110) return "bowed";
  if (program === 108 || program === 112 || program === 114) return "mallets";
  if (program === 72 || program === 73) return "flute";
  if (program === 78) return "whistle";
  if (program === 71) return "clarinet";
  if (program >= 64 && program <= 67) return "sax";
  if (program === 68 || program === 69) return "oboe";
  if (program === 70) return "bassoon";
  if (program === 46) return "harp";
  if (program === 56 || program === 59 || program === 61) return "trumpet";
  if (program === 57) return "trombone";
  if (program === 58) return "tuba";
  if (program === 60) return "horn";
  if (program === 113 || (program >= 115 && program <= 119)) return "drums";
  return "keys";
}

/** Which member of the violin family a bowed program draws. */
export function bowedKind(program: number): "violin" | "viola" | "cello" | "bass" {
  if (program === 40 || program === 110) return "violin";
  if (program === 41) return "viola";
  if (program === 43 || program === 32) return "bass";
  return "cello";
}

/** Is it an electric guitar (a solid body) rather than an acoustic one? */
export const isElectric = (program: number) => program >= 26 && program <= 31;

export type Voice = Pick<PlannedVoice, "id" | "name" | "over" | "band" | "brace">;

/** What a part is remembered by, so that it stays muted, or yours, when the band around it changes. A `&` line has its voice's. */
export const partKey = (voice: Pick<Voice, "id" | "band">) => voice.band ?? `voice ${voice.id}`;

/** An instrument as it reads in a sentence. */
export const inWords = (name: string) => name.toLowerCase().replace(/\b(french|english)\b/g, (word) => word[0]!.toUpperCase() + word.slice(1));

/** Words that a page prints beside a voice, on one line. Nobody calls a voice "2". */
const written = (name: string) => (/^\d*$/.test(name) ? "" : name.replace(/\s+/g, " ").trim());

/**
 * The parts that can be silent: not the count-in, nor a line written with `&`, which goes with its voice.
 * One that has no name on the page is called what it is: a hand, or the instrument it `plays`, counted if there are several.
 */
export function partsOf(voices: readonly Voice[], plays: ReadonlyMap<number, number> = new Map()): { key: string; name: string }[] {
  const parts = voices.flatMap((voice, v) => (voice.name !== "count-in" && voice.over === null ? [{ ...voice, program: plays.get(v) ?? 0, says: voice.band ?? written(voice.name) }] : []));
  const braced = parts.some((p) => p.brace);
  /** The staves of one keyboard: next to each other, and in one brace if the tune has any. */
  const oneKeyboard = (a: (typeof parts)[number] | undefined, b: (typeof parts)[number] | undefined) =>
    a && b && !a.says && !b.says && a.program === b.program && takesStaves(a.program) && a.program !== DRUMS && (!braced || (a.brace && a.brace === b.brace));
  const names = parts.map((p, k) => {
    if (p.says) return p.says;
    const [before, after] = [oneKeyboard(parts[k - 1], p), oneKeyboard(p, parts[k + 1])];
    if (after && !before && !oneKeyboard(parts[k + 1], parts[k + 2])) return "r.h.";
    if (before && !after && !oneKeyboard(parts[k - 2], parts[k - 1])) return "l.h.";
    return inWords(shortName(labelOf(p.program)));
  });
  return parts.map((p, k) => {
    const alike = names.flatMap((name, j) => (name === names[k] && !parts[j]!.says ? [j] : []));
    const alone = p.says || alike.length < 2 || names[k]!.endsWith(".h.");
    return { key: partKey(p), name: alone ? names[k]! : `${names[k]} ${ROMAN[alike.indexOf(k)] ?? alike.indexOf(k) + 1}` };
  });
}
const ROMAN = ["I", "II", "III", "IV", "V", "VI", "VII", "VIII"];
/** What each voice plays first. */
export const firstPrograms = (sounds: readonly Sound[]) => {
  const plays = new Map<number, number>();
  for (const s of sounds) if (!plays.has(s.voice)) plays.set(s.voice, s.program);
  return plays;
};

/** What one player plays from several staves: keyboards, mallets, accordions, a harp, a drum kit. (Two violins in a brace are two.) */
const takesStaves = (program: number) => program <= 21 || program === 23 || program === 46 || program === DRUMS;
/** Who a voice says it is, whichever hand it is: "Piano (LH)" is the piano. "LH", "2", "V2" and "T" are nobody in particular. */
const whose = (name: string) =>
  name.replace(/\b(?:[rl]\.? ?h|(?:right|left)(?:[ -]hand)?)\b/gi, "").replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "").replace(/^\p{L}?\d*$/u, "");

/** A violin that plucks or trembles is the same violin. */
const VIOLINS = [40, 41, 42, 43];
const WAYS_TO_PLAY_ONE = [44, 45];

const unnamed = (sounds: readonly Sound[]): Voice[] =>
  Array.from({ length: sounds.reduce((n, s) => Math.max(n, s.voice + 1), 0) }, (_, i) => ({ id: String(i + 1), name: "", over: null }));

/**
 * One player for each written voice, in the order of the score (so the melody comes
 * first), and one for each part of the band. What a voice has under `&` is its own.
 * A voice that changes instrument has each of them beside it.
 *
 * The staves of a keyboard are its player's two hands where a brace says so. The brace
 * wins: only in a tune without any is a staff taken for the other hand of the one above
 * it, on the same keyboard and without a name that says otherwise.
 *
 * A part that is `silent` keeps its notes, marked as yours to play. Without `known`,
 * nobody has a name but the instrument's.
 */
export function playersFrom(sounds: readonly Sound[], silent: (voice: number) => boolean = () => false, known?: readonly Voice[]): Player[] {
  const voices = known ?? unnamed(sounds);
  const chairs = seats(sounds);
  const owner = (s: Sound) => s.over ?? s.voice;
  const sorted = [...sounds].sort((a, b) => owner(a) - owner(b) || a.at - b.at || a.pitch - b.pitch);
  /** What a voice bows last before each moment, or, if it plucks first, what it bows next. */
  const violins = new Map<number, { at: number; program: number }[]>();
  for (const s of sorted) if (VIOLINS.includes(s.program)) (violins.get(owner(s)) ?? violins.set(owner(s), []).get(owner(s))!).push(s);
  const inHand = (s: Sound) => { const bowed = violins.get(owner(s)); return (bowed?.findLast((b) => b.at <= s.at) ?? bowed?.[0])?.program; };
  const braced = voices.some((voice) => voice.brace);
  type Seen = Player & { names: Set<string>; brace?: number };
  const players: Seen[] = [];
  /** Who plays the voice at hand, by instrument, and who plays the one above it. */
  let [here, above] = [new Map<number, Seen>(), new Map<number, Seen>()];
  let last = -1;
  for (const s of sorted) {
    const v = owner(s);
    if (v !== last) [here, above, last] = [new Map(), here, v];
    const program = (WAYS_TO_PLAY_ONE.includes(s.program) && inHand(s)) || s.program;
    let p = here.get(program);
    if (!p) {
      const voice = voices[v]!;
      const [key, who] = [partKey(voice), whose(written(voice.name))];
      if (takesStaves(program) && !voice.band) {
        if (braced) p = players.find((q) => voice.brace && q.brace === voice.brace && q.program === program);
        else if (!who || above.get(program)?.names.has(who)) p = above.get(program);
      }
      if (p) p.parts.push(key);
      else {
        const name = voice.band ? "" : written(voice.name);
        const instrument = labelOf(program);
        p = {
          id: here.size ? `${key} ${program}` : key, program, label: !name ? instrument : here.size ? `${name} (${instrument})` : name, named: name !== "", names: new Set(), brace: voice.brace,
          figure: figureFor(program), notes: [], low: Infinity, high: -Infinity, longest: 0, parts: [key], seat: chairs.get(v) ?? 0,
        };
        players.push(p);
      }
      if (who) p.names.add(who);
      here.set(program, p);
    }
    const pitch = Math.floor(s.pitch);
    p.notes.push({ pitch, start: s.at, end: s.at + s.hold, volume: silent(s.voice) ? 0 : s.gain, loud: s.gain, fades: s.fades, id: s.id, ...(s.plucked || WAYS_TO_PLAY_ONE[1] === s.program ? { plucked: true as const } : {}) });
    p.low = Math.min(p.low, pitch);
    p.high = Math.max(p.high, pitch);
    p.longest = Math.max(p.longest, s.hold);
  }
  // "Treble" and "Bass" are neither of them the name of the piano.
  for (const p of players) if (p.parts.length > 1) [p.named, p.label] = p.names.size === 1 ? [true, [...p.names][0]!] : [false, labelOf(p.program)];
  const buttons = new Map(partsOf(known ?? [], firstPrograms(sounds)).map((part) => [part.key, part.name]));
  return players.map(({ names: _names, brace: _brace, ...p }) => {
    p.notes.sort((a, b) => a.start - b.start || a.pitch - b.pitch);
    // Two violins without a name of their own are called what their buttons are.
    const twins = p.parts.length === 1 && p.label === labelOf(p.program) && players.some((q) => q.id !== p.id && q.label === p.label);
    const name = twins && buttons.get(p.parts[0]!);
    return name ? { ...p, label: name, named: true } : p;
  });
}

/** Where the music is. `begun`: this piece has been heard, whether or not it is playing now. */
export interface Position { t: number; running: boolean; begun: boolean; /** Paused, nothing is lit: so it is with the code and the lanes of a pattern, which the band stands over. */ dark?: boolean }

/** Nothing has sounded yet, or the music is back at its beginning. Paused anywhere else, a score stands on the notes it stopped at. */
export const waiting = ({ t, running, begun, dark = false }: Position) => !running && (dark || !(begun && t > 0));

/** A note lights for at least this long, so a staccato drum hit is seen. */
export const MIN_LIT_SECONDS = 0.09;

export interface Moment {
  /** Pitches sounding now. */
  on: number[];
  /** Pitches a muted voice would be playing now — the part you play. */
  yours: number[];
  /** Pitches starting within the lookahead. */
  next: number[];
  /** How many notes have started by now: its parity turns a bow round with each new note. */
  started: number;
}

/** First index whose note starts after `t`. */
function upperBound(notes: readonly StageNote[], t: number): number {
  let lo = 0, hi = notes.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (notes[mid].start <= t) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** What `player` is doing at `t` seconds, and what starts within `lookahead`. */
export function momentAt(player: Player, t: number, lookahead = 0): Moment {
  const notes = player.notes;
  const i = upperBound(notes, t);
  const on: number[] = [], yours: number[] = [], next: number[] = [];
  const reach = Math.max(player.longest, MIN_LIT_SECONDS);
  for (let j = i - 1; j >= 0 && notes[j].start > t - reach; j--) {
    const n = notes[j];
    if (t < Math.max(n.end, n.start + MIN_LIT_SECONDS)) (n.volume > 0 ? on : yours).push(n.pitch);
  }
  if (lookahead > 0) {
    for (let j = i; j < notes.length && notes[j].start <= t + lookahead; j++) next.push(notes[j].pitch);
  }
  return { on, yours, next, started: i };
}
