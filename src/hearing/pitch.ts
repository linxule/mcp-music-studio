/** @file How high a sound is, by how soon its wave comes back (after de Cheveigné and Kawahara's YIN). */

/** The lowest and the highest that is looked for, in hertz. */
const [LOWEST, HIGHEST] = [25, 5000];
/** Of two periods, the shorter is the right one if the wave is nearly as like itself after it. Two periods are as good as one, and half of one is not. */
const NEARLY = 0.05;

export interface Period {
  /** Samples, with a fraction. */
  samples: number;
  /** What is left of the sound when the wave a period before is taken away: 0 is a tone, 1 is noise. */
  noise: number;
}

/** The wave from a point between two samples on, `lag` after `at`: 16 taps of a windowed sinc. */
function moved(x: Float32Array, at: number, lag: number, length: number): Float32Array {
  const whole = Math.floor(lag), by = lag - whole;
  const taps = Float64Array.from({ length: 16 }, (_, k) => { const t = k - 7 - by; return t === 0 ? 1 : (Math.sin(Math.PI * t) / (Math.PI * t)) * Math.cos((Math.PI * t) / 17) ** 2; });
  return Float32Array.from({ length }, (_, i) => { let y = 0; for (let k = 0; k < 16; k++) y += (x[at + whole + i + k - 7] ?? 0) * taps[k]!; return y; });
}

/** How unlike the wave from `at` on is to itself `lag` samples later, or to another, over `length` samples: 0 the same, 1 nothing to do with it. */
function unlike(x: Float32Array, at: number, lag: number, length: number, other?: Float32Array): number {
  let [apart, power] = [0, 0];
  for (let i = at; i < at + length; i++) {
    const a = x[i]!, b = other ? other[i - at]! : x[i + lag]!;
    apart += (a - b) * (a - b);
    power += a * a + b * b;
  }
  return power > 1e-12 ? apart / power : 1;
}

/** Where between three points the lowest is, from the middle one. */
const dip = (before: number, here: number, after: number) => { const bend = before - 2 * here + after; return bend > 0 ? Math.max(-0.5, Math.min(0.5, (before - after) / (2 * bend))) : 0; };

/** The period of a wave, from several looks at it, each beginning at one of these samples; null where there is too little of it. */
export function periodAt(x: Float32Array, rate: number, at: readonly number[]): Period | null {
  const longest = Math.floor(rate / LOWEST), shortest = Math.max(2, Math.floor(rate / HIGHEST));
  // Too near the end there is nothing left to compare with.
  const all = at.filter((from) => x.length - from > 3 * longest), looks = all.length ? all : [Math.min(...at)];
  const length = Math.min(longest * 2, x.length - Math.max(...looks) - longest - 2);
  if (length < rate / 100) return null;
  const each = looks.map((at) => {
    const d = new Float64Array(longest + 2);
    let sum = 0;
    for (let lag = 1; lag <= longest + 1; lag++) {
      let apart = 0;
      for (let i = at; i < at + length; i++) { const by = x[i]! - x[i + lag]!; apart += by * by; }
      sum += apart;
      d[lag] = sum > 0 ? (apart * lag) / sum : 1;
    }
    return { at, d, least: d.subarray(shortest, longest + 1).reduce((a, b) => Math.min(a, b)) };
  });
  // The clearer half of the looks decides: what is struck begins with much that is no part of its tone, and what is let go ends so.
  const clear = each.sort((a, b) => a.least - b.least).slice(0, Math.ceil(each.length / 2)), d = new Float64Array(longest + 2);
  for (const look of clear) look.d.forEach((v, lag) => { d[lag]! += v / clear.length; });
  const dips: number[] = [];
  for (let lag = shortest; lag <= longest; lag++) if (d[lag]! <= d[lag - 1]! && d[lag]! < d[lag + 1]!) dips.push(lag);
  const least = dips.reduce((l, lag) => Math.min(l, d[lag]!), Infinity), best = dips.find((lag) => d[lag]! < least + NEARLY);
  if (!best) return null;
  const mean = (lag: number, over: number) => clear.reduce((s, { at }) => s + unlike(x, at, lag, over), 0) / clear.length;
  let samples = best + dip(d[best - 1]!, d[best]!, d[best + 1]!);
  const noise = Math.min(1, mean(best, length));
  // A high tone has only a few samples to a period. Many periods later the same error is spread over all of them.
  const room = x.length - Math.max(...looks);
  for (let times = 2; times * samples + 2 < room - length / 2 && times * samples < rate / 20; times *= 2) {
    // The overtones of a struck bar fit into no period, and pull the first dip to one side. They die away sooner than the tone: later it is where it belongs. Further than a quarter of a period away another one may begin, if this one is two or three.
    const far = Math.max(1, Math.floor(samples / 4)), from = Math.round(times * samples) - far, over = Math.min(length, room - from - 2 * far - 2);
    if (over < rate / 100) break;
    const by = Array.from({ length: 2 * far + 1 }, (_, i) => mean(from + i, over)), least = by.indexOf(Math.min(...by)), near = from + least, here = by[least]!;
    const [before, after] = [by[least - 1] ?? mean(near - 1, over), by[least + 1] ?? mean(near + 1, over)];
    if (here > Math.min(before, after) || here > noise + 0.1) break;
    samples = (near + dip(before, here, after)) / times;
  }
  // A short period that falls between two samples is hard to see, and twice or three times it falls on one. Then the wave between the samples is asked.
  for (const part of [3, 2]) {
    const short = samples / part;
    if (short >= shortest && short < 60 && clear.reduce((s, { at }) => s + unlike(x, at, 0, 512, moved(x, at, short, 512)), 0) / clear.length < noise + NEARLY) return { samples: short, noise };
  }
  return { samples, noise };
}
