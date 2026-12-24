/**
 * @file fraction.js for an interpreter. Strudel's time is made of these, millions of them for a
 * long piece, and the original counts each in BigInt. Here they are ordinary numbers as long as
 * those are exact, and the original has the rest: whatever is too large, and what is seldom
 * asked for. tests/sealed-fraction.test.ts holds the two against each other.
 *
 * An interpreter pays for every call and compiles nothing away. So what Strudel does most is
 * written out here, and whether a number is exact is asked in the line that uses it: NaN, which
 * stands where a number was too large, fails there as well.
 */
import Original from "fraction.js";

/* eslint-disable @typescript-eslint/no-explicit-any -- the original takes anything */
type Any = any;

/** Below this, a sum or a product that a number shows is the true one. */
const EXACT = 2 ** 53, BELOW = -EXACT;

interface Fraction {
  /** The numerator with its sign, and the denominator, in lowest terms. NaN where `big` has them. */
  up: number;
  down: number;
  big?: Any;
}

function Fraction(a?: Any, b?: Any): Any {
  if (b === undefined) {
    // They are never changed, so a copy would be the same.
    if (a instanceof (Fraction as Any)) return a;
    if (typeof a === "number" && a < EXACT && a > BELOW) {
      if (Math.floor(a) === a) return new Made(a + 0, 1);
      const found = decimal(Math.abs(a));
      if (found) return a < 0 ? new Made(-found.up, found.down) : found;
    }
  }
  return wrapped(new Original(plain(a), plain(b)));
}

const Made = function (this: Fraction, up: number, down: number) { this.up = up; this.down = down; } as Any as new (up: number, down: number) => Any;

const LIMIT = BigInt(EXACT);
function wrapped(original: Any): Any {
  if (!(original instanceof Original)) return original;
  const { s, n, d } = original as Any;
  if (n < LIMIT && d < LIMIT) return new Made(Number(s * n) + 0, Number(d));
  const it = new Made(NaN, NaN);
  it.big = original;
  return it;
}
const exact = (it: Fraction): Any => it.big ?? new Original(BigInt(it.up), BigInt(it.down));
/** As the original can read it. */
const plain = (x: Any): Any => (x instanceof (Fraction as Any) ? exact(x) : x);

function lowest(up: number, down: number): Any {
  let a = up < 0 ? -up : up, b = down;
  while (b) { const rest = a % b; a = b; b = rest; }
  // `a` is 0 for nothing over nothing only, and no caller has that.
  return a === 1 ? new Made(up, down) : new Made(up / a + 0, down / a);
}
/**
 * The fraction next to a decimal number, as the original looks for it: between two neighbours, always
 * nearer by one step, which for a small number are ten million steps. Most of them go the same way
 * as the one before, and how many do is found here by doubling.
 */
const FINEST = 10_000_000;
function decimal(x: number): Any {
  let z = 1;
  if (x >= 1) { z = 10 ** Math.floor(1 + Math.log10(x)); x /= z; }
  let A = 0, B = 1, C = 1, D = 1, n = 0, d = 1;
  while (B <= FINEST && D <= FINEST) {
    const M = (A + C) / (B + D);
    if (x === M) {
      if (B + D <= FINEST) { n = A + C; d = B + D; } else if (D > B) { n = C; d = D; } else { n = A; d = B; }
      break;
    }
    const over = x > M;
    // The lower neighbour goes up by the other one, or the upper goes down.
    let steps = 1;
    const same = over
      ? (k: number) => B + (k - 1) * D <= FINEST && x > (A + k * C) / (B + k * D)
      : (k: number) => D + (k - 1) * B <= FINEST && x < (k * A + C) / (k * B + D);
    if (same(2)) {
      while (same(steps * 2)) steps *= 2;
      for (let more = steps / 2; more >= 1; more /= 2) if (same(steps + more)) steps += more;
    }
    if (over) { A += steps * C; B += steps * D; } else { C += steps * A; D += steps * B; }
    if (B > FINEST) { n = C; d = D; } else { n = A; d = B; }
  }
  const up = n * z;
  return up < EXACT ? lowest(up, d) : null;
}
const common = (a: number, b: number): number => { while (b) { const rest = a % b; a = b; b = rest; } return a; };

const TOO_LARGE: Fraction = { up: NaN, down: NaN };
/** The other number of an operation, where it is not a fraction already. */
function other(a: Any, b: Any): Fraction {
  if (b !== undefined) return TOO_LARGE;
  return typeof a === "number" || a instanceof (Fraction as Any) ? (Fraction as Any)(a) : TOO_LARGE;
}

const byOriginal = (name: string) => function (this: Fraction, a?: Any, b?: Any): Any { return wrapped(exact(this)[name](plain(a), plain(b))); };
const slow = Object.fromEntries(
  ["abs", "neg", "add", "sub", "mul", "div", "mod", "gcd", "lcm", "inverse", "pow", "log", "equals", "lt", "lte", "gt", "gte", "compare", "ceil", "floor", "round", "roundTo", "divisible", "toString", "toFraction", "toLatex", "toContinued", "simplify"]
    .map((name) => [name, byOriginal(name)]),
) as Record<string, (this: Fraction, a?: Any, b?: Any) => Any>;

const field = (get: (it: Fraction) => Any) => ({ get(this: Fraction) { return get(this); }, enumerable: true, configurable: true });

Fraction.prototype = {
  ...slow,
  clone(this: Fraction) { return this; },
  add(this: Fraction, a?: Any, b?: Any): Any {
    const it = b === undefined && a instanceof (Fraction as Any) ? a : other(a, b), { up, down } = it, mine = this.up, under = this.down;
    if (down === under) {
      const all = mine + up;
      if (all < EXACT && all > BELOW) return down === 1 ? new Made(all, 1) : lowest(all, down);
    } else {
      const x = mine * down, y = up * under, all = x + y, below = under * down;
      if (x < EXACT && x > BELOW && y < EXACT && y > BELOW && all < EXACT && all > BELOW && below < EXACT) return lowest(all, below);
    }
    return slow.add!.call(this, a, b);
  },
  sub(this: Fraction, a?: Any, b?: Any): Any {
    const it = b === undefined && a instanceof (Fraction as Any) ? a : other(a, b), { up, down } = it, mine = this.up, under = this.down;
    if (down === under) {
      const all = mine - up;
      if (all < EXACT && all > BELOW) return down === 1 ? new Made(all, 1) : lowest(all, down);
    } else {
      const x = mine * down, y = up * under, all = x - y, below = under * down;
      if (x < EXACT && x > BELOW && y < EXACT && y > BELOW && all < EXACT && all > BELOW && below < EXACT) return lowest(all, below);
    }
    return slow.sub!.call(this, a, b);
  },
  mul(this: Fraction, a?: Any, b?: Any): Any {
    const it = b === undefined && a instanceof (Fraction as Any) ? a : other(a, b), x = this.up * it.up, below = this.down * it.down;
    return x < EXACT && x > BELOW && below < EXACT ? (below === 1 ? new Made(x + 0, 1) : lowest(x + 0, below)) : slow.mul!.call(this, a, b);
  },
  div(this: Fraction, a?: Any, b?: Any): Any {
    const it = b === undefined && a instanceof (Fraction as Any) ? a : other(a, b), x = this.up * it.down, below = this.down * it.up;
    if (x < EXACT && x > BELOW && below < EXACT && below > BELOW && below !== 0) return below === 1 ? new Made(x + 0, 1) : below < 0 ? lowest(-x + 0, -below) : lowest(x + 0, below);
    return slow.div!.call(this, a, b);
  },
  mod(this: Fraction, a?: Any, b?: Any): Any {
    const it = other(a, b), x = this.up * it.down, y = Math.abs(it.up * this.down), below = this.down * it.down;
    return x < EXACT && x > BELOW && y < EXACT && y > 0 && below < EXACT ? lowest(x % y + 0, below) : slow.mod!.call(this, a, b);
  },
  lcm(this: Fraction, a?: Any, b?: Any): Any {
    // Of a decimal number, the original takes the numbers it found and not their lowest terms, and that shows here.
    const { up, down } = typeof a === "number" && Math.floor(a) !== a ? TOO_LARGE : other(a, b), x = Math.abs(this.up * up);
    return x < EXACT && x > 0 ? lowest(x, common(Math.abs(up), Math.abs(this.up)) * common(down, this.down)) : slow.lcm!.call(this, a, b);
  },
  compare(this: Fraction, a?: Any, b?: Any): Any {
    const it = b === undefined && a instanceof (Fraction as Any) ? a : other(a, b), x = this.up * it.down, y = it.up * this.down;
    return x < EXACT && x > BELOW && y < EXACT && y > BELOW ? (x < y ? -1 : x > y ? 1 : 0) : slow.compare!.call(this, a, b);
  },
  equals(this: Fraction, a?: Any, b?: Any): Any {
    const { up, down } = b === undefined && a instanceof (Fraction as Any) ? a : other(a, b), mine = this.up;
    return up === up && mine === mine ? up === mine && down === this.down : slow.equals!.call(this, a, b);
  },
  // The remainder is exact where the quotient of two large numbers would be rounded.
  floor(this: Fraction, places?: Any): Any {
    const { up, down } = this;
    if (places || up !== up) return slow.floor!.call(this, places);
    if (down === 1) return this;
    const rest = up % down;
    return new Made((up - rest) / down - (rest < 0 ? 1 : 0) + 0, 1);
  },
  ceil(this: Fraction, places?: Any): Any {
    const { up, down } = this;
    if (places || up !== up) return slow.ceil!.call(this, places);
    const rest = up % down;
    return new Made((up - rest) / down + (rest > 0 ? 1 : 0) + 0, 1);
  },
  valueOf(this: Fraction) { return this.big ? this.big.valueOf() : this.up / this.down; },
  toJSON() { throw new TypeError("Do not know how to serialize a BigInt"); },
};
Object.defineProperties(Fraction.prototype, {
  constructor: { value: Fraction, enumerable: false, configurable: true, writable: true },
  s: field((it) => (it.big ? it.big.s : it.up < 0 ? -1n : 1n)),
  n: field((it) => (it.big ? it.big.n : BigInt(Math.abs(it.up)))),
  d: field((it) => (it.big ? it.big.d : BigInt(it.down))),
});
Made.prototype = Fraction.prototype;

export { Fraction as default, Fraction };
