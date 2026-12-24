/**
 * @file One bar of one line of music, written so that it can be read: beats kept visible, long
 * notes divided and tied where a reader looks for the beat, triplets and their like in brackets.
 *
 * Times are whole numbers: so many ticks to a whole note that every length that can be written
 * is a whole number of them.
 */
export const WHOLE = 2 ** 7 * 9 * 5 * 7 * 11 * 13;

export interface Metre { top: number; bottom: number }

/** What sounds from one moment to another, or, with nothing to write, a rest. Within the bar; `into` and `on` are ties over its lines. */
export interface Slot {
  from: number;
  to: number;
  /** Writes it, given whether it is only held on from before. Left out for a rest. */
  write?(held: boolean): string;
  into?: boolean;
  on?: boolean;
  /** Written in front of it. */
  before?: string;
}

const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a);
/** What a time is a multiple of: 8 for an eighth, 12 for one of a triplet. */
const denominator = (x: number) => WHOLE / gcd(Math.abs(x) || WHOLE, WHOLE);
const oddPart = (n: number): number => (n % 2 ? n : oddPart(n / 2));

/** In 6/8 the beat is a dotted quarter. */
const isCompound = ({ top, bottom }: Metre) => bottom === 8 && top % 3 === 0 && top > 3;
export const barLength = ({ top, bottom }: Metre) => (WHOLE * top) / bottom;

/**
 * Where a note may not be cut into unseen. A note over a multiple of `step` must begin and end on
 * a multiple of `reach`, or it is divided there.
 */
interface Level { step: number; reach: number }
const finer = (step: number): Level[] => (step >= WHOLE / 64 ? [{ step, reach: step / 2 }, ...finer(step / 2)] : []);
function levelsOf(metre: Metre): Level[] {
  if (isCompound(metre)) return [{ step: (WHOLE * 3) / 8, reach: (WHOLE * 3) / 8 }, { step: WHOLE / 8, reach: WHOLE / 8 }, ...finer(WHOLE / 16)];
  if (metre.bottom === 8) return [{ step: WHOLE / 8, reach: WHOLE / 8 }, ...finer(WHOLE / 16)];
  return finer((metre.top === 4 && metre.bottom === 4) || metre.bottom === 2 ? WHOLE / 2 : WHOLE / 4);
}

const isPowerOfTwo = (x: number) => oddPart(denominator(x)) === 1 && oddPart(x / gcd(x, WHOLE)) === 1;
/** One note head, with a dot or without. */
const isOneNote = (x: number) => isPowerOfTwo(x) || (x % 3 === 0 && isPowerOfTwo(x / 3));

/** Cuts a stretch into lengths that one note each can have. */
function cut(from: number, to: number, levels: readonly Level[], rest: boolean): [number, number][] {
  const level = levels.find(({ step }) => (Math.floor(from / step) + 1) * step < to);
  if (!level) return [[from, to]];
  const { step, reach } = level, length = to - from;
  const whole = rest
    ? (isPowerOfTwo(length) && from % length === 0) || (from % step === 0 && length === step)
    : isOneNote(length) && from % reach === 0 && to % reach === 0;
  if (whole) return [[from, to]];
  let at = Math.ceil(to / step - 1) * step;
  while (at - step > from && !(isOneNote(at - from) && from % reach === 0 && (!rest || from % (at - from) === 0))) at -= step;
  return [...cut(from, at, levels, rest), ...cut(at, to, levels, rest)];
}

/** `count` notes in the time of `of`. */
interface Tuplet { from: number; to: number; count: number; of: number }

const MOST_IN_TUPLET = 13;
/** Nobody reads anything quicker. */
const QUICKEST = WHOLE / 64;

/** The stretches in which something begins or ends at a third, a fifth ... of the way. */
function tupletsIn(moments: readonly number[], metre: Metre): Tuplet[] {
  // One after the other: which of them comes first decides how the others are grouped.
  const bounds = [...new Set(moments)].sort((a, b) => a - b);
  const length = barLength(metre), beat = isCompound(metre) ? (WHOLE * 3) / 8 : WHOLE / 4;
  const widths = [...new Set([WHOLE / 16, WHOLE / 8, WHOLE / 4, ...(isCompound(metre) ? [beat, 2 * beat] : [WHOLE / 2, WHOLE]), length])].filter((w) => w <= length);
  const edges = new Set([0, length, ...bounds]);
  const found: Tuplet[] = [];
  for (const x of bounds) {
    if (oddPart(denominator(x)) === 1 || found.some((t) => t.from < x && x < t.to)) continue;
    let best: Tuplet | null = null, least = Infinity;
    for (const width of widths) for (let from = 0; from + width <= length; from += Math.min(width, beat)) {
      const to = from + width;
      if (x <= from || x >= to || found.some((t) => t.from < to && from < t.to)) continue;
      const inside = bounds.filter((y) => y > from && y < to);
      const parts = inside.map((y) => width / gcd(y - from, width));
      const count = Math.max(...parts.map(oddPart));
      if (count === 1 || count > MOST_IN_TUPLET) continue;
      let of = oddPart(width / gcd(width, WHOLE));
      while (of * 2 < count) of *= 2;
      if (!isPowerOfTwo(width / of) || !parts.every((n) => count % oddPart(n) === 0 && width / of / (n / oddPart(n)) >= QUICKEST)) continue;
      // Best is one that nothing reaches into or out of, and of those the shortest.
      const cost = 100 * [from, to].filter((edge) => !edges.has(edge)).length + width / (WHOLE / 16);
      if (cost < least) [best, least] = [{ from, to, count, of }, cost];
    }
    if (best) found.push(best);
  }
  return found.sort((a, b) => a.from - b.from);
}

/** Can all of these moments be written in one bar? */
export const canBeWritten = (bounds: readonly number[], metre: Metre): boolean => {
  const tuplets = tupletsIn(bounds, metre);
  return bounds.every((x) => tuplets.some((t) => t.from < x && x < t.to) || (oddPart(denominator(x)) === 1 && denominator(x) <= WHOLE / QUICKEST));
};

/** Into how many parts a beat may be divided for notes that are not where any can be written, and how much nearer to them the odder ones must come to be chosen, in whole notes. */
const DIVISIONS = [[1, 0], [2, 0.0005], [4, 0.001], [3, 0.002], [8, 0.003], [6, 0.004], [5, 0.005], [7, 0.006]] as const;
/** What it costs that two moments become one. */
const LOST = 0.02;

/**
 * Moments of a bar as they can be written: as they are, if all of them can, or else each beat's
 * on the division that comes nearest to them. Those that were in order stay so.
 */
export function settle(moments: readonly number[], metre: Metre): (moment: number) => number {
  const length = barLength(metre), beat = isCompound(metre) ? (WHOLE * 3) / 8 : WHOLE / 4;
  const inside = [...new Set(moments)].filter((x) => x > 0 && x < length).sort((a, b) => a - b);
  if (canBeWritten(inside, metre)) return (x) => x;
  const to = new Map<number, number>();
  for (let from = 0; from < length; from += beat) {
    const size = Math.min(beat, length - from), here = inside.filter((x) => x >= from && x < from + size);
    if (!here.length) continue;
    let [best, least] = [here, Infinity];
    for (const [parts, dearer] of DIVISIONS) {
      const each = (size * (size === beat && isCompound(metre) && parts > 1 ? 1 / 3 : 1)) / (isCompound(metre) && parts === 3 ? 4 : parts);
      const near = here.map((x) => from + Math.round((x - from) / each) * each);
      const cost = here.reduce((sum, x, i) => sum + Math.abs(x - near[i]!), 0) / here.length / WHOLE + dearer + LOST * (here.length - new Set(near).size);
      if (cost < least) [best, least] = [near, cost];
    }
    here.forEach((x, i) => to.set(x, best[i]!));
  }
  return (x) => to.get(x) ?? x;
}

/** `unit` is the length that a bare letter has. */
const lengthText = (length: number, unit: number): string => {
  const d = gcd(length, unit), [top, bottom] = [length / d, unit / d];
  return `${top === 1 ? "" : top}${bottom === 1 ? "" : bottom === 2 ? "/" : `/${bottom}`}`;
};

/** The slots must fill the bar, one after the other. */
export function writeBar(slots: readonly Slot[], metre: Metre, unit: number, silence = "z"): string {
  const bounds = slots.slice(1).map((s) => s.from), tuplets = tupletsIn(bounds, metre), length = barLength(metre), levels = levelsOf(metre);
  const beat = isCompound(metre) ? (WHOLE * 3) / 8 : WHOLE / 4;
  // Four eighths in a row are written under one beam.
  const paired = levels[0]!.step === WHOLE / 2 ? [0, 1].filter((half) => {
    const inside = slots.filter((s) => s.from < ((half + 1) * WHOLE) / 2 && s.to > (half * WHOLE) / 2);
    return inside.length === 4 && inside.every((s) => s.to - s.from === WHOLE / 8 && s.write);
  }) : [];
  const beamOf = (x: number) => (paired.includes(Math.floor(x / (WHOLE / 2))) ? `half ${Math.floor(x / (WHOLE / 2))}` : `beat ${Math.floor(x / beat)}`);

  const out: { before: string; text: string; short: boolean; beam: string }[] = [];
  const stretch = (from: number, to: number, tuplet?: Tuplet) => {
    // In a tuplet notes are written longer, or shorter, than they are.
    const origin = tuplet ? from : 0, longer = (x: number) => (tuplet ? Math.round(((x - origin) * tuplet.count) / tuplet.of) : x);
    const each = tuplet ? (to - from) / tuplet.of : 0;
    const inner = tuplet ? [{ step: each, reach: each }, ...finer(each / 2)] : levels;
    const first = out.length;
    for (const slot of slots) {
      const [a, b] = [Math.max(slot.from, from), Math.min(slot.to, to)];
      if (a >= b) continue;
      const pieces = cut(longer(a), longer(b), inner, !slot.write);
      pieces.forEach(([p, q], i) => {
        const begins = i === 0 && a === slot.from, ends = i === pieces.length - 1 && b === slot.to;
        const text = slot.write ? slot.write(!begins || !!slot.into) : silence;
        out.push({
          before: (begins && slot.before) || "",
          text: `${text}${lengthText(q - p, unit)}${slot.write && (!ends || slot.on) ? "-" : ""}`,
          short: q - p < WHOLE / 4, beam: tuplet ? `tuplet ${from}` : beamOf(p),
        });
      });
    }
    if (tuplet) {
      const { count, of } = tuplet, notes = out.length - first;
      out[first]!.text = `(${count === 3 && of === 2 && notes === 3 ? "3" : `${count}:${of}:${notes}`}${out[first]!.text}`;
    }
  };
  let at = 0;
  for (const tuplet of tuplets) {
    if (tuplet.from > at) stretch(at, tuplet.from);
    stretch(tuplet.from, tuplet.to, tuplet);
    at = tuplet.to;
  }
  if (at < length) stretch(at, length);
  return out.map(({ before, text, short, beam }, i) => (i === 0 || (short && out[i - 1]!.short && beam === out[i - 1]!.beam) ? "" : " ") + before + text).join("");
}
