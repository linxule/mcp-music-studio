import fc from "fast-check";
import Original from "fraction.js";
import { describe, expect, it } from "vitest";
import Fraction from "../src/sealed/fraction";

/* eslint-disable @typescript-eslint/no-explicit-any */
type Any = any;
const Quick = Fraction as Any, Slow = Original as Any;

/** What a fraction is, or what else came of it. */
const told = (x: Any): unknown => {
  if (x === null || typeof x !== "object") return typeof x === "bigint" ? `${x}n` : Object.is(x, -0) ? "-0" : x;
  if (Array.isArray(x)) return x.map(told);
  return `${x.s * x.n}/${x.d}`;
};
const tried = (run: () => Any): unknown => { try { return told(run()); } catch (error) { return `threw ${(error as Error).message}`; } };

const whole = fc.oneof({ weight: 6, arbitrary: fc.integer({ min: -400, max: 400 }) }, { weight: 1, arbitrary: fc.constantFrom(0, -0, 1, -1) });
/** Where numbers stop being exact. */
const large = fc.oneof(fc.maxSafeInteger(), fc.integer({ min: 2 ** 25, max: 2 ** 31 }), fc.constantFrom(2 ** 53 - 1, 2 ** 53, 2 ** 53 + 2, -(2 ** 53), 2 ** 60, 1e21));
const below = fc.oneof({ weight: 6, arbitrary: fc.integer({ min: 1, max: 200 }) }, { weight: 1, arbitrary: fc.integer({ min: 2 ** 25, max: 2 ** 40 }) });
const pair = fc.tuple(fc.oneof({ weight: 5, arbitrary: whole }, { weight: 1, arbitrary: large }), below);
const operand = fc.oneof(
  { weight: 6, arbitrary: pair.map(([n, d]) => (F: Any) => new F(n, d)) },
  { weight: 3, arbitrary: whole.map((n) => () => n) },
  { weight: 1, arbitrary: large.map((n) => () => n) },
  { weight: 2, arbitrary: fc.oneof(fc.integer({ min: -99999, max: 99999 }).map((x) => x / 1000), fc.double({ noNaN: true, min: 0.01, max: 1000 })).map((x) => () => x) },
  { weight: 1, arbitrary: fc.constantFrom<Any>(undefined, null, NaN, "1/3", "0.25", "-1.5", "x", 7n, [1, 2], { n: 3, d: 4 }, {}).map((x) => () => x) },
);
const TWO = ["add", "sub", "mul", "div", "mod", "gcd", "lcm", "equals", "lt", "lte", "gt", "gte", "compare", "roundTo", "divisible"];
const ONE = ["abs", "neg", "clone", "inverse", "floor", "ceil", "round", "valueOf", "toString", "toFraction"];

describe("the fractions of the sealed reader", () => {
  it("are those of fraction.js, whatever is done to them, small or large", () => {
    const met = { small: 0, large: 0, threw: 0 };
    fc.assert(fc.property(pair, fc.array(fc.tuple(fc.constantFrom(...TWO), operand), { maxLength: 6 }), fc.constantFrom(...ONE), ([n, d], steps, last) => {
      let quick = new Quick(n, d), slow = new Slow(n, d);
      expect(told(quick)).toBe(told(slow));
      for (const [name, other] of steps) {
        const a = tried(() => quick[name](other(Quick))), b = tried(() => slow[name](other(Slow)));
        expect(a, `${told(slow)} ${name} ${String(told(other(Slow)))}`).toEqual(b);
        if (String(b).startsWith("threw")) { met.threw++; continue; }
        const next = slow[name](other(Slow));
        if (next instanceof Slow) { quick = quick[name](other(Quick)); slow = next; }
        met[quick.big ? "large" : "small"]++;
      }
      expect(tried(() => quick[last]()), last).toEqual(tried(() => slow[last]()));
      for (const places of [1, 3]) expect(tried(() => quick.floor(places))).toEqual(tried(() => slow.floor(places)));
      expect([quick.s, quick.n, quick.d]).toEqual([slow.s, slow.n, slow.d]);
    }), { numRuns: 4000 });
    expect(met.small).toBeGreaterThan(3000);
    expect(met.large).toBeGreaterThan(300);
    expect(met.threw).toBeGreaterThan(300);
  });

  it("are the ones that fraction.js finds for a decimal number", () => {
    const near = fc.tuple(fc.integer({ min: 1, max: 60 }), fc.integer({ min: 1, max: 60 }), fc.constantFrom(0, 0, 1e-7, -1e-9, 1e-12)).map(([n, d, off]) => n / d + off);
    const x = fc.oneof(near, fc.double({ noNaN: true, min: 1e-3, max: 1 }), fc.double({ noNaN: true, min: 1, max: 1e6 }), fc.integer({ min: 1, max: 9999 }).map((n) => n / 1000));
    fc.assert(fc.property(x, fc.boolean(), (x, minus) => { expect(told(new Quick(minus ? -x : x))).toBe(told(new Slow(minus ? -x : x))); }), { numRuns: 4000 });
    for (const x of [1e-5, 1e-7, 1.5e-7, 1e-8, 1e-12, 0.9999999, 0.99999999, 5e-324, Math.PI * 1e9, 2 ** 52 + 0.5]) expect(told(new Quick(x)), String(x)).toBe(told(new Slow(x)));
  });

  it("make of infinity what fraction.js makes of it", () => {
    for (const make of [(F: Any) => new F(Infinity), (F: Any) => new F(1, 4).add(-Infinity)]) expect(tried(() => make(Quick))).toEqual(tried(() => make(Slow)));
  });

  it("are read from all that fraction.js reads", () => {
    fc.assert(fc.property(operand, fc.option(operand, { nil: undefined }), (a, b) => {
      for (const make of [(F: Any) => new F(a(F), b?.(F)), (F: Any) => F(a(F), b?.(F))]) expect(tried(() => make(Quick))).toEqual(tried(() => make(Slow)));
    }), { numRuns: 3000 });
  });
});
