/**
 * @file Who covers whom. Each part is heard alone and then with all the others over it, band by band,
 * by the ear in sones.ts; what is left of it is what a listener has of it.
 */
import { BANDS, edgesOf, middleOf } from "./bands.js";
import { placeOf } from "./faults.js";
import type { Bars, Covered, Written } from "./heard.js";
import type { Trace } from "./listen.js";
import { alone, excite, under } from "./sones.js";

/** A telephone's loudspeaker: 24 dB less for every octave below this. */
const SMALL = 300;
const small = Float64Array.from({ length: BANDS }, (_, b) => 1 / (1 + (SMALL / middleOf(b)) ** 8));

/**
 * A part is lost where it is less than a tenth of its due: of four parts, less than a fortieth of
 * all that is heard. In scores that sound good every part had a third of its due at least, taken over
 * the piece; the inner ones fall under a tenth when they are turned down by about 10 dB.
 */
const LOST = 0.1;
/** And for this many seconds on end, or as long as it plays at all if that is shorter. */
const LONG = 2.5;
/** With more than this left of it nobody covers it: it is too soft by itself. */
const ITS_OWN = 0.35;
/** Without bars, looked at in stretches this many seconds long. */
const WINDOW = 2;

export interface Voice { name: string; trace: Trace }

export interface Left {
  /** Of its loudness, from 0 to 1. */
  left: number;
  /** Of all that is heard while it sounds, how much is this part. */
  share: number;
  leftOnPhone: number;
  /** In each bar; null where it rests. */
  course: (number | null)[];
}

type Ear = "left" | "right";
const EARS: readonly Ear[] = ["left", "right"];

export function coverOf(voices: readonly Voice[], scale: number, bars: Bars | undefined): { left: Left[]; covered: Covered[] } {
  const frames = Math.max(0, ...voices.map(({ trace }) => trace.bands.left.length / BANDS)), hop = voices[0]?.trace.hop ?? 1;
  const edges = bars ? bars.at : Array.from({ length: Math.ceil((frames * hop) / WINDOW) + 1 }, (_, i) => Math.min(frames * hop, i * WINDOW));
  const stretches = edges.length - 1, stretchAt = new Int32Array(frames);
  for (let f = 0, s = 0; f < frames; f++) {
    while (s < stretches - 1 && (f + 0.5) * hop >= edges[s + 1]!) s++;
    stretchAt[f] = s;
  }

  // Sones of each part in each stretch: by itself, and what is left; what is lost, band by band; and who has it.
  const row = () => voices.map(() => new Float64Array(stretches));
  const [whole, left, phone, shared] = [row(), row(), row(), row()];
  /** Sones left of each part in each frame, and by itself. */
  const now = voices.map(() => new Float32Array(frames)), solo = voices.map(() => new Float32Array(frames));
  const lost = voices.map(() => new Float64Array(stretches * BANDS));
  const power = voices.map(() => new Float64Array(stretches * BANDS)), over = voices.map(() => new Float64Array(stretches * BANDS));
  const takes = voices.map(() => voices.map(() => new Float64Array(stretches)));

  const own = voices.map(() => new Float64Array(BANDS)), excited = voices.map(() => new Float64Array(BANDS));
  const [all, others, covering, thin, thinned] = Array.from({ length: 5 }, () => new Float64Array(BANDS)) as [Float64Array, Float64Array, Float64Array, Float64Array, Float64Array];
  for (const ear of EARS) for (let f = 0; f < frames; f++) {
    const s = stretchAt[f]!;
    all.fill(0);
    const sounds = voices.map(({ trace }, v) => {
      const from = trace.bands[ear], mine = own[v]!;
      let most = 0;
      for (let b = 0; b < BANDS; b++) {
        const p = (mine[b] = (from[f * BANDS + b] ?? 0) * 2 * scale);
        all[b]! += p;
        if (p > most) most = p;
      }
      if (most > 1) excite(mine, excited[v]!);
      else excited[v]!.fill(0);
      return most > 1;
    });
    for (let v = 0; v < voices.length; v++) {
      if (!sounds[v]) continue;
      const mine = own[v]!, heard = excited[v]!;
      for (let b = 0; b < BANDS; b++) others[b] = Math.max(0, all[b]! - mine[b]!);
      excite(others, covering);
      for (let b = 0; b < BANDS; b++) {
        const n = alone(b, heard[b]!), l = under(b, heard[b]!, covering[b]!), gone = Math.max(0, n - l), at = s * BANDS + b;
        whole[v]![s]! += n;
        left[v]![s]! += l;
        solo[v]![f]! += n;
        now[v]![f]! += l;
        if (gone <= 0) continue;
        lost[v]![at]! += gone;
        // Weighed with what is lost there: it does not matter how far apart they are where nobody is covered.
        power[v]![at]! += gone * heard[b]!;
        over[v]![at]! += gone * covering[b]!;
        let sum = 0;
        for (let m = 0; m < voices.length; m++) if (m !== v) sum += excited[m]![b]!;
        for (let m = 0; m < voices.length; m++) if (m !== v && sum > 0) takes[v]![m]![s]! += (gone * excited[m]![b]!) / sum;
      }
      for (let b = 0; b < BANDS; b++) { thin[b] = mine[b]! * small[b]!; others[b]! *= small[b]!; }
      excite(thin, thinned);
      excite(others, covering);
      for (let b = 0; b < BANDS; b++) phone[v]![s]! += under(b, thinned[b]!, covering[b]!);
    }
  }

  // What share a part has is asked while it sounds, and the more the louder it is: a drum is heard when it is struck, and not between.
  for (let f = 0; f < frames; f++) {
    const all = now.reduce((a, x) => a + x[f]!, 0);
    if (all > 0) for (let v = 0; v < voices.length; v++) shared[v]![stretchAt[f]!]! += (solo[v]![f]! * now[v]![f]!) / all;
  }

  const sum = (x: Float64Array) => x.reduce((a, b) => a + b, 0);
  // In each stretch: who plays there. A note that only dies away in the next bar is not playing.
  const plays = whole.map((x, v) => {
    const notes = voices[v]!.trace.notes?.found, mean = sum(x) / Math.max(1, x.filter((n) => n > 0).length);
    return Array.from(x, (n, s) => n > 0 && (notes ? notes.some(({ note }) => note.at < edges[s + 1]! - 0.02 && note.until > edges[s]! + 0.02) : n > 0.25 * mean));
  });
  const due = Array.from({ length: stretches }, (_, s) => 1 / Math.max(1, plays.filter((p) => p[s]).length));
  const covered = voices.flatMap((_, v) => {
    const is = plays[v]!.map((p, s) => p && shared[v]![s]! < LOST * due[s]! * whole[v]![s]!), playing = plays[v]!.reduce((t, p, s) => t + (p ? edges[s + 1]! - edges[s]! : 0), 0);
    const out: Covered[] = [];
    for (let from = 0; from < stretches; from++) {
      if (!is[from]) continue;
      let to = from + 1;
      while (to < stretches && (is[to] || (!plays[v]![to] && is.slice(to).includes(true)))) to++;
      while (!is[to - 1]) to--;
      if (edges[to]! - edges[from]! >= Math.min(LONG, 0.9 * playing)) out.push(tell(v, from, to));
      from = to;
    }
    return out;
  });

  function tell(v: number, from: number, to: number): Covered {
    const over_ = (x: Float64Array) => { const out = new Float64Array(BANDS); for (let s = from; s < to; s++) for (let b = 0; b < BANDS; b++) out[b]! += x[s * BANDS + b]!; return out; };
    const count = (x: Float64Array) => sum(x.subarray(from, to));
    const gone = over_(lost[v]!), [low, high] = most(gone, 0.7), inside = (x: Float64Array) => sum(over_(x).subarray(low, high + 1));
    const by = voices.map((voice, m) => ({ name: voice.name, takes: count(takes[v]![m]!) })).sort((a, b) => b.takes - a.takes);
    return {
      part: voices[v]!.name, ...placeOf(edges[from]!, edges[to]!, bars),
      by: count(left[v]!) > ITS_OWN * count(whole[v]!) ? [] : by.filter((m, i) => m.takes > 0 && (i === 0 || m.takes > by[0]!.takes / 2)).slice(0, 3).map((m) => m.name),
      low: edgesOf(low)[0], high: edgesOf(high)[1],
      share: count(shared[v]!) / count(whole[v]!), left: count(left[v]!) / count(whole[v]!), under: 10 * Math.log10(inside(over[v]!) / inside(power[v]!)),
    };
  }

  return { left: voices.map((_, v) => ({ left: sum(left[v]!) / (sum(whole[v]!) || 1), share: sum(shared[v]!) / (sum(whole[v]!) || 1), leftOnPhone: sum(phone[v]!) / (sum(whole[v]!) || 1), course: [...whole[v]!].map((x, s) => (x > 0 ? left[v]![s]! / x : null)) })), covered };
}

/** The fewest neighbouring bands that hold this share of it all. */
function most(x: Float64Array, share: number): [first: number, last: number] {
  const all = x.reduce((a, b) => a + b, 0);
  let best: [number, number] = [0, BANDS - 1];
  for (let first = 0; first < BANDS; first++) for (let last = first, sum = 0; last < BANDS && last - first < best[1] - best[0]; last++) {
    sum += x[last]!;
    if (sum >= share * all) best = [first, last];
  }
  return best;
}

/** Seconds within which two begin together, and how many of the notes of each must be the other's too. */
const [TOGETHER, MINE, THEIRS] = [0.06, 0.7, 0.5];

/** Whether a part goes under because one of those over it plays the same line, in unison or octaves away: that is how an orchestra gives a line its colour, and nothing is lost. */
export function doubles({ part, by, from, to }: Covered, notesOf: (part: string) => readonly Written[]): boolean {
  const there = (name: string) => notesOf(name).filter((n) => n.pitch !== null && n.gain > 0 && n.at > from - TOGETHER && n.at < to), mine = there(part);
  const same = (a: readonly Written[], b: readonly Written[]) => a.filter((n) => b.some((m) => Math.abs(m.at - n.at) < TOGETHER && Math.abs(m.pitch! - n.pitch! - 12 * Math.round((m.pitch! - n.pitch!) / 12)) < 0.3)).length / a.length;
  return mine.length > 0 && by.some((name) => { const theirs = there(name); return theirs.length > 0 && same(mine, theirs) >= MINE && same(theirs, mine) >= THEIRS; });
}
