/** @file Everything that is known about a piece from its trace, and from the traces of its parts. */
import { BANDS } from "./bands.js";
import { coverOf, doubles } from "./cover.js";
import { faultsOf, squeezed } from "./faults.js";
import type { BarHeard, Bars, Heard, PartHeard } from "./heard.js";
import { imageOf } from "./image.js";
import type { Trace } from "./listen.js";
import { between, loudnessOf, sums } from "./loudness.js";
import { judge } from "./notes.js";
import { balanceOf, meanOf, mostOf, pressure, sensation } from "./sensation.js";

export interface Asked {
  /** The piece as it is heard. */
  mix: Trace;
  /** What went into the limiter, as `Trace.weighed` has it: without this nobody can say what it took. */
  before?: Trace["weighed"];
  /** Seconds that the piece has, if only its beginning was listened to. */
  of?: number;
  /** Each part by itself, from the same beginning, in front of any limiter: what that takes away it takes from all. */
  parts?: readonly { name: string; trace: Trace }[];
  bars?: Bars;
  /** Some cycles of a pattern that goes on: it may stop in the middle. */
  excerpt?: boolean;
}

/** With more ticks than this that nobody wrote, a part is a crackle. */
const CHANCE = 5;

export function hear({ mix, before, of, parts = [], bars, excerpt }: Asked): Heard {
  const sum = sums(...mix.weighed), loudness = loudnessOf(sum, mix.truePeak);
  const scale = pressure(loudness.integrated ?? 0), sones = sensation(mix, scale);
  const course = (bars?.numbers ?? []).map((bar, i): BarHeard => {
    const [from, to] = [bars!.at[i]!, bars!.at[i + 1]!], frame = (s: number) => Math.min(sones.length / BANDS, Math.max(0, Math.round(s / mix.hop))), loudness = between(sum, from / mix.slot, to / mix.slot);
    // What the next bar begins with reaches a little into a silent one.
    const mean = loudness === null ? new Float64Array(BANDS) : meanOf(sones, frame(from), frame(to));
    return { bar, at: from, loudness, balance: balanceOf(mean), most: mostOf(mean) };
  });
  const { left, covered } = coverOf(parts, scale, bars);
  // What ticks in a part by itself breaks nothing in the whole. Where it ticks by chance, like a crackle, nobody can say which click is one too many.
  const beginsOf = (trace: Trace) => trace.notes?.found.map(({ note }) => note.at);
  const crackles = parts.map(({ trace }) => { const begins = beginsOf(trace) ?? []; return trace.breaks.filter((b) => b.kind === "tick" && !begins.some((at) => Math.abs(at - b.at) < 0.01)).length > CHANCE; });
  // Loops and gates have holes of their own. Only of what sounds once is it known that there should be none.
  const once = (trace: Trace) => trace.notes?.found.every(({ note }) => note.once) ?? true;
  const known = parts.flatMap(({ trace }) => trace.breaks.map((b) => b.at)), begins = parts.length && parts.every(({ trace }) => trace.notes) ? parts.flatMap(({ trace }) => beginsOf(trace)!) : undefined;
  // Tops that a part has by itself are its sound.
  const flat = parts.some(({ trace }) => trace.flat.some(Boolean)) ? mix.flat.map(() => 0) : mix.flat;
  const whole = { ...mix, flat, breaks: mix.breaks.filter((b) => (b.kind === "hole" && parts.every(({ trace }) => once(trace))) || (!crackles.includes(true) && !known.some((at) => Math.abs(at - b.at) < 0.004))) };
  return rounded({
    seconds: mix.seconds, ...(of === undefined ? {} : { of }), loudness, balance: balanceOf(meanOf(sones)), image: imageOf(mix), faults: [...faultsOf(whole, bars, loudness, { excerpt, begins }), ...(before ? squeezed(mix, before, bars) : [])].sort((a, b) => a.from - b.from), course,
    parts: parts.map(({ name, trace }, i): PartHeard => {
      const own = sums(...trace.weighed), loud = loudnessOf(own, trace.truePeak);
      return {
        name, loudness: loud, balance: balanceOf(meanOf(sensation(trace, scale))), image: imageOf(trace), faults: faultsOf(once(trace) ? trace : { ...trace, breaks: trace.breaks.filter((b) => b.kind !== "hole") }, bars, loud, { part: true, begins: beginsOf(trace) }), share: left[i]!.share, left: left[i]!.left, leftOnPhone: left[i]!.leftOnPhone,
        notes: trace.notes && { ...judge(trace.notes, bars), ...(crackles[i] || loud.integrated === null ? { faults: [] } : {}) },
        course: (bars?.numbers ?? []).map((_, b) => ({ loudness: between(own, bars!.at[b]! / trace.slot, bars!.at[b + 1]! / trace.slot), left: left[i]!.course[b] ?? null })),
      };
    }),
    covered: covered.filter((place) => !doubles(place, (part) => parts.find((p) => p.name === part)!.trace.notes?.found.map((f) => f.note) ?? [])),
  });
}

/** To the thousandth: what lies behind it is the renderer's own noise, and would make every report a new one. */
const rounded = <T>(x: T): T => (typeof x === "number" ? Math.round(x * 1000) / 1000 : Array.isArray(x) ? x.map(rounded) : x && typeof x === "object" ? Object.fromEntries(Object.entries(x).map(([k, v]) => [k, rounded(v)])) : x) as T;
