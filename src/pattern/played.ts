/**
 * @file What somebody played while the piece went round, as mini-notation.
 *
 * `inTime` finds where the notes were meant: which grid, how late the hand was, how much it swung,
 * and after how many bars it began again. `written` is the shortest text that plays them there.
 * Nothing here knows the page, the clock or the sound. Times are in cycles; a cycle is a bar.
 *
 * What they promise (tests/properties/played.prop.test.ts):
 * - What was played in time is written in time, in the bars in which it was played. How long a note lasts is
 *   told in steps of the grid on which the notes begin, so that a hand that lets go early writes no rests.
 *   Only where one round differs a little from another (`slips`) does it write what most of them had, or the last.
 * - Played again as it is written, it is written the same.
 * - All of it a little late, or each note a little off, does not change what is heard. Notes on the last third of
 *   a beat, and none on the second, may be written as triplets or as a swing: they sound the same.
 */

export interface Struck {
  /** As the code calls it: `c4`, `bd`. */
  word: string;
  from: number;
  /** When it was let go. */
  to: number;
}

export interface Note { word: string; at: number; for: number }

export interface InTime {
  /** To a bar. Everything below is counted in these. */
  steps: number;
  /** After so many it begins again. */
  bars: number;
  /** The bar in which it begins, counted from the piece's own beginning: Strudel's `late(shift)`. Not 0 only where a long note would otherwise be cut. */
  shift: number;
  /** Each second step comes later by this part of a step: Strudel's `swingBy(swing, steps / 2)`. */
  swing: number;
  /** Seconds behind the beat, all of it together. Taken out. */
  late: number;
  notes: Note[];
  /** Notes that one round had and another had not. */
  slips: number;
}

/** In seconds, how far a hand strays from the beat it means, and how far all of it may lag behind, by habit or by a slow keyboard. */
const MACHINE = { stray: 0.004, lag: 0.008 }, PERSON = { stray: 0.02, lag: 0.02 };
/** Somebody who does not do this every day. They are believed on the beat and on its half: a tune a little too straight is better than a sixteenth that nobody meant. */
const LOOSE = { stray: 0.035, lag: 0.04 };
const handsAt = (parts: number, swing: number) => (parts <= 2 && !swing ? [MACHINE, PERSON, LOOSE] : [MACHINE, PERSON]);
/**
 * The places in a beat where a note may be meant, and how much it takes to believe that: the beat itself nothing,
 * a half little, a triplet or a quarter more, an eighth of a beat a lot. In the coin of the distances below, and
 * chosen by trying random parts. At 120 beats a minute a hand that strays 20 ms gets 99 of 100 plain rhythms and
 * sixteenths back as it meant them, and 95 of 100 triplets; one that strays 30 ms, 93 plain ones and half of the triplets.
 */
const BEATS: { parts: number; doubt: number[]; first: number }[] = [
  { parts: 1, doubt: [0], first: 0 },
  { parts: 2, doubt: [0, 0.3], first: 0.2 },
  { parts: 4, doubt: [0, 1.4, 0.3, 1.4], first: 0.4 },
  { parts: 3, doubt: [0, 1.3, 1.3], first: 1.5 },
  { parts: 6, doubt: [0, 2.1, 1.3, 0.3, 1.3, 2.1], first: 6 },
  { parts: 8, doubt: [0, 2.4, 1.4, 2.4, 0.3, 2.4, 1.4, 2.4], first: 6 },
];
/** Swing is triplets at most: beyond that it is a dotted rhythm, and is written as one. */
const SWINGS = [0.1, 0.15, 0.2, 0.25, 0.3, 1 / 3];
const swingDoubt = (parts: number) => (parts === 2 ? 4 : 6);
const LOOPS = [1, 2, 4, 8];
const mod = (a: number, n: number) => ((a % n) + n) % n;
const mean = (all: readonly number[]) => all.reduce((sum, x) => sum + x, 0) / all.length;
const middle = (all: readonly number[]) => [...all].sort((a, b) => a - b)[all.length >> 1]!;

/** One was let go when the next came, or nearly, and that was not at once, in seconds: they are no chord. To write one all the same takes this much. */
const AT_ONCE = 0.04, NEARLY = 1 / 3, NO_CHORD = 14;
/** Which notes follow each other so, by their place in `struck`. */
function following(struck: readonly Struck[], cps: number): (readonly [first: number, then: number])[] {
  const order = struck.map((_, i) => i).sort((a, b) => struck[a]!.from - struck[b]!.from);
  return order.slice(1).map((then, i) => [order[i]!, then] as const).filter(([a, b]) => struck[a]!.to - struck[b]!.from <= NEARLY * (struck[a]!.to - struck[a]!.from) && (struck[b]!.from - struck[a]!.from) / cps > AT_ONCE);
}

interface Fit { steps: number; swing: number; late: number; doubt: number; at: number[] }

/** Where the notes were meant: the reading that leaves the least to doubt, with the hand off by so much here and so much there. */
function meant(seconds: readonly number[], beat: number, beats: number, follow: readonly (readonly [number, number])[]): Fit {
  let best: Fit = { steps: beats, swing: 0, late: 0, doubt: Infinity, at: [] };
  const most = Math.min(3 * PERSON.lag, beat / 9);
  for (const { parts, doubt, first } of BEATS) for (const swing of parts === 2 || parts === 4 ? [0, ...SWINGS] : [0]) {
    // The places of one beat, and the next beat after them.
    const places = [...doubt, 0].map((d, i) => ({ step: i, at: ((i + (i % 2) * swing) / parts) * beat, d }));
    // One of the notes is about as late as all of them together.
    const tries = new Set([0]);
    for (const t of seconds) for (const { at } of places) { const late = mod(t - at + beat / 2, beat) - beat / 2; if (Math.abs(late) < most) tries.add(Math.round(late * 200) / 200); }
    for (const { stray, lag } of handsAt(parts, swing)) for (const about of tries) {
      const at = new Array<number>(seconds.length), spread = 2 * stray ** 2, wide = seconds.length * Math.log(stray / MACHINE.stray) + first + (swing ? swingDoubt(parts) : 0);
      let late = about, all = Infinity;
      for (let round = 0; round < 3; round++) {
        let off = 0;
        all = wide + late ** 2 / (2 * lag ** 2);
        for (let n = 0; n < seconds.length; n++) {
          const t = seconds[n]! - late, turn = Math.floor(t / beat), rest = t - turn * beat;
          let [least, step, by] = [Infinity, 0, 0];
          for (const place of places) {
            const from = rest - place.at, now = place.d + (from * from) / spread;
            if (now < least) [least, step, by] = [now, place.step, from];
          }
          at[n] = turn * parts + step;
          off += by;
          all += least;
        }
        if (round < 2) late += off / seconds.length;
      }
      for (const [a, b] of follow) if (at[a] === at[b]) all += NO_CHORD;
      if (all < best.doubt - 1e-9) best = { steps: parts * beats, swing, late, doubt: all, at };
    }
  }
  return best;
}

/** What a slip costs, in notes that need not be written: a round is only taken for the same as another if it nearly is. */
const SLIP = 4;
/** And a loop that begins at another bar than the piece: one word more to read. */
const LATER = 1;

/** Folded into a loop of `bars`: what is in it, and how much was played otherwise in one round than in another. */
function folded(notes: readonly Note[], steps: number, bars: number, beats: number): { notes: Note[]; slips: number } {
  const loop = bars * steps, first = Math.min(...notes.map((n) => n.at)), last = Math.max(...notes.map((n) => n.at));
  const places = new Map<string, Note[]>();
  for (const n of notes) {
    const key = `${mod(n.at, loop)} ${n.word}`;
    places.set(key, [...(places.get(key) ?? []), n]);
  }
  let slips = 0;
  const kept: Note[] = [];
  for (const all of places.values()) {
    const at = mod(all[0]!.at, loop), times = new Set(all.map((n) => n.at)).size;
    const rounds = Math.floor((last - at) / loop) - Math.ceil((first - at) / loop) + 1;
    const length = middle(all.map((n) => n.for));
    const lengths = all.map((n) => n.for);
    // A slip too: a note cut by the end of the loop, and by a beat or more.
    slips += Math.min(times, rounds - times) + (length - (loop - at) >= steps / beats || Math.min(...lengths) * 2 < Math.max(...lengths) ? 1 : 0);
    // As often with it as without: as it was the last time.
    if (times * 2 > rounds || (times * 2 === rounds && all.some((n) => n.at + loop > last))) kept.push({ word: all[0]!.word, at, for: Math.min(length, loop - at) });
  }
  // In the loop a key may come again sooner than it did when it was played.
  for (const n of kept) for (const m of kept) if (m.word === n.word && m.at > n.at) n.for = Math.min(n.for, m.at - n.at);
  return { notes: kept.sort((a, b) => a.at - b.at || (a.word < b.word ? -1 : 1)), slips };
}

/** `beats`: to a cycle. */
export function inTime(struck: readonly Struck[], cps: number, beats = 4): InTime | null {
  if (!struck.length) return null;
  const follow = following(struck, cps), { steps, swing, late, at } = meant(struck.map((s) => s.from / cps), 1 / (beats * cps), beats, follow);
  // No grid is fine enough for these two: the first goes one step before, if there is room.
  for (const [a, b] of follow) if (at[a] === at[b] && !at.includes(at[a]! - 1)) at[a]!--;
  const notes = struck.map((s, i): Note => ({ word: s.word, at: at[i]!, for: Math.max(1, Math.round((s.to - s.from) * steps)) }));
  // The fingers of one chord let go together, if they nearly do.
  const together = Math.min(3 * PERSON.stray * cps, 0.5 / steps);
  for (const start of new Set(at)) {
    const chord = struck.map((s, i) => ({ s, n: notes[i]! })).filter(({ n }) => n.at === start), ends = chord.map(({ s }) => s.to);
    if (Math.max(...ends) - Math.min(...ends) < together) for (const { n } of chord) n.for = Math.max(1, Math.round(mean(chord.map(({ s }) => s.to - s.from)) * steps));
  }
  let best: (Pick<InTime, "bars" | "shift" | "notes" | "slips"> & { cost: number }) | null = null;
  for (const bars of LOOPS) for (let shift = 0; shift < bars; shift++) {
    const { notes: kept, slips } = folded(notes.map((n) => ({ ...n, at: n.at - shift * steps })), steps, bars, beats), cost = kept.length + slips * SLIP + (shift ? LATER : 0);
    if (!best || cost < best.cost) best = { bars, shift, notes: kept, slips, cost };
    if (!slips) break;
  }
  const { bars, shift, notes: kept, slips } = best!;
  return { steps, bars, shift, swing, late, notes: kept, slips };
}

// ---------------------------------------------------------------- writing

interface Text { text: string; cost: number }
interface Event { word: string; at: number; for: number }
const NOT: Text = { text: "", cost: Infinity };
const cheaper = (a: Text, b: Text): Text => (b.cost < a.cost - 1e-9 ? b : a);
const BRACKET = 1.2, WEIGHT = 0.6, TIMES = 0.5;

/** One voice, never two sounds at once. `held`: how long a note lasts matters, as it does not for a drum. */
class Voice {
  private readonly known = new Map<string, Text>();
  constructor(private readonly events: readonly Event[], private readonly held: boolean, private readonly steps: number) {}

  /** One thing in the place from `at` for `long` steps. */
  one(at: number, long: number): Text {
    const key = `${at} ${long}`, was = this.known.get(key);
    if (was) return was;
    const inside = this.events.filter((e) => e.at >= at && e.at < at + long), [first] = inside;
    let best = NOT;
    if (!first) best = { text: "~", cost: 1 };
    else {
      if (inside.length === 1 && first.at === at && (!this.held || first.for === long)) best = { text: first.word, cost: 1 };
      const each = long / inside.length;
      if (inside.length > 1 && Number.isInteger(each) && inside.every((e, i) => e.word === first.word && e.at === at + i * each && (!this.held || e.for === each))) best = { text: `${first.word}*${inside.length}`, cost: 1 + TIMES };
      if (long > 1 && this.steps % long === 0 && at % long === 0) {
        const row = this.row(at, long);
        best = cheaper(best, { text: `[${row.text}]`, cost: row.cost + BRACKET });
      }
    }
    this.known.set(key, best);
    return best;
  }

  /** Several, one after the other. The beats come first: of two ways as short as each other, four in a bar is easier to read. */
  row(at: number, long: number): Text {
    const parts = Array.from({ length: long }, (_, i) => i + 1).filter((n) => n > 1 && long % n === 0).sort((a, b) => Math.abs(a - 4) - Math.abs(b - 4));
    return parts.map((n) => this.cut(at, long / n, n)).reduce(cheaper, NOT);
  }

  private cut(at: number, unit: number, parts: number): Text {
    const rest: Text[] = Array<Text>(parts + 1).fill(NOT);
    rest[parts] = { text: "", cost: 0 };
    for (let i = parts - 1; i >= 0; i--) {
      for (let n = 1; i + n <= parts && n < parts && (n === 1 || this.held); n++) {
        const one = this.one(at + i * unit, n * unit), then = rest[i + n]!;
        // `c4@3` is a long note. `[c4 e4]@3` and `c4*2@3` are puzzles.
        if (n > 1 && one.cost > 1) continue;
        rest[i] = cheaper(rest[i]!, { text: `${one.text}${n > 1 ? `@${n}` : ""}${then.text && " "}${then.text}`, cost: one.cost + (n > 1 ? WEIGHT : 0) + then.cost });
      }
    }
    return rest[0]!;
  }
}

/** Notes that begin and end together are one chord; those that overlap otherwise need a voice each. A drum is a voice of its own. */
function voices(notes: readonly Note[], held: boolean): Event[][] {
  if (!held) return [...new Set(notes.map((n) => n.word))].map((word) => notes.filter((n) => n.word === word));
  const chords = new Map<string, Note[]>(), all: Event[][] = [];
  for (const n of notes) chords.set(`${n.at} ${n.for}`, [...(chords.get(`${n.at} ${n.for}`) ?? []), n]);
  for (const chord of chords.values()) {
    const words = [...new Set(chord.map((n) => n.word))], { at, for: long } = chord[0]!;
    const event = { word: words.length > 1 ? `[${words.join(",")}]` : words[0]!, at, for: long };
    const free = all.find((voice) => { const last = voice.at(-1)!; return last.at + last.for <= at; });
    if (free) free.push(event);
    else all.push([event]);
  }
  return all;
}

/** Bars that are alike and next to each other are written once. */
const runs = (bars: readonly string[]) => bars.flatMap((bar, i) => {
  if (bar === bars[i - 1]) return [];
  let n = 1;
  while (bars[i + n] === bar) n++;
  return [n > 1 ? `${bar}!${n}` : bar];
}).join(" ");

export function written({ steps, bars, notes }: Pick<InTime, "steps" | "bars" | "notes">, held: boolean): string {
  return voices(notes, held).map((events) => {
    const voice = new Voice(events, held, steps);
    if (held && events.some((e) => Math.floor(e.at / steps) !== Math.floor((e.at + e.for - 1) / steps))) {
      const one = voice.one(0, bars * steps);
      return `${one.cost < Infinity ? one.text : `[${voice.row(0, bars * steps).text}]`}/${bars}`;
    }
    const each = Array.from({ length: bars }, (_, i) => voice.one(i * steps, steps));
    if (bars === 1) return each[0]!.text.replace(/^\[([^[\]]*(?:\[[^[\]]*\][^[\]]*)*)\]$/, (whole, inner: string) => (/,/.test(inner) && !/ /.test(inner) ? whole : inner));
    return `<${runs(each.map((bar) => bar.text))}>`;
  }).join(", ");
}
