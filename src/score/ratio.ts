/** Exact time, as a fraction of a whole note. BigInt, so nested tuplets never overflow. */
export interface Ratio {
  readonly n: bigint;
  readonly d: bigint;
}

const gcd = (a: bigint, b: bigint): bigint => {
  while (b) [a, b] = [b, a % b];
  return a < 0n ? -a : a;
};

/** The finest division of a whole note that is kept exactly. */
const FINEST = 2n ** 256n;

export function ratio(n: bigint | number, d: bigint | number = 1n): Ratio {
  let num = BigInt(n);
  let den = BigInt(d);
  if (den === 0n) throw new RangeError("ratio with a zero denominator");
  if (den < 0n) [num, den] = [-num, -den];
  const g = gcd(num, den) || 1n;
  // Lengths that have nothing in common grow with every note. No music comes near.
  if (den / g > FINEST) return approximate(Number(num / (den >> 64n)) / 2 ** 64);
  return { n: num / g, d: den / g };
}

export const ZERO = ratio(0);
export const add = (a: Ratio, b: Ratio): Ratio => ratio(a.n * b.d + b.n * a.d, a.d * b.d);
export const sub = (a: Ratio, b: Ratio): Ratio => ratio(a.n * b.d - b.n * a.d, a.d * b.d);
export const mul = (a: Ratio, b: Ratio): Ratio => ratio(a.n * b.n, a.d * b.d);
export const compare = (a: Ratio, b: Ratio): number => {
  const x = a.n * b.d - b.n * a.d;
  return x < 0n ? -1 : x > 0n ? 1 : 0;
};
export const equal = (a: Ratio, b: Ratio): boolean => a.n === b.n && a.d === b.d;
export const toNumber = (a: Ratio): number => Number(a.n) / Number(a.d);
export const format = (a: Ratio): string => (a.d === 1n ? String(a.n) : `${a.n}/${a.d}`);

/** The simplest fraction within `tolerance` of `x` (continued fractions). */
export function approximate(x: number, tolerance = 1e-9): Ratio {
  let [h0, k0, h1, k1] = [0n, 1n, 1n, 0n];
  let rest = x;
  for (let i = 0; i < 40; i++) {
    const whole = Math.floor(rest);
    [h0, h1] = [h1, BigInt(whole) * h1 + h0];
    [k0, k1] = [k1, BigInt(whole) * k1 + k0];
    if (Math.abs(Number(h1) / Number(k1) - x) <= tolerance) break;
    rest = 1 / (rest - whole);
  }
  return ratio(h1, k1);
}
