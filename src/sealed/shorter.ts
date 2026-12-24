/**
 * @file Shorter ways to what Strudel does most, for an interpreter, where every call costs. The
 * results are Strudel's own, and wherever a short way does not hold, its own way is taken.
 * tests/sealed-shorter.test.ts holds them against each other.
 */
/* eslint-disable @typescript-eslint/no-explicit-any -- Strudel ships no types */
type Any = any;

export function shorten({ Pattern, Hap, TimeSpan, Fraction }: Any): void {
  // Strudel asks `compare` through these, for each two instants that it holds against each other.
  const time = Fraction._original.prototype, { compare, floor } = time;
  time.sam = floor;
  time.max = function (this: Any, it: Any) { return compare.call(this, it) > 0 ? this : it; };
  time.min = function (this: Any, it: Any) { return compare.call(this, it) < 0 ? this : it; };

  // Most of what is asked for lies in one cycle, and is its only one.
  const cycles = Object.getOwnPropertyDescriptor(TimeSpan.prototype, "spanCycles")!.get!;
  Object.defineProperty(TimeSpan.prototype, "spanCycles", {
    configurable: true,
    get(this: Any) {
      const { up, down } = this.begin, end = this.end, rest = up % down;
      // To the next bar line, in parts of `down`.
      return end.up * down <= (up - rest + (rest < 0 ? 0 : down)) * end.down && up * end.down <= end.up * down && Math.abs(end.up * down) < 2 ** 52 ? [this] : cycles.call(this);
    },
  });

  // Each `.gain(.7)` is a pattern of its own, and is asked for its value once for every note: a new
  // state, a new span, its cycles, a hap, and what they share. Yet it is one value at all times. So a
  // pattern of one value knows how that is made (`one`), and hands it over without being asked.
  type One = { value(): Any; context(): Any };
  const { appLeft, withValue, withContext } = Pattern.prototype;
  const oneOf = (pattern: Any): One | null => {
    if (pattern.one !== undefined) return pattern.one;
    if (pattern.__pure === undefined) return (pattern.one = null);
    const [hap] = pattern.queryArc(0, 1);
    return (pattern.one = { value: () => hap.value, context: () => hap.context });
  };
  Pattern.prototype.withValue = function (this: Any, change: Any): Any {
    const pattern = withValue.call(this, change), one = oneOf(this);
    if (one) pattern.one = { value: () => change(one.value()), context: one.context };
    return pattern;
  };
  Pattern.prototype.withContext = function (this: Any, change: Any): Any {
    const pattern = withContext.call(this, change), one = oneOf(this);
    if (one) pattern.one = { value: one.value, context: () => change(one.context()) };
    return pattern;
  };
  Pattern.prototype.appLeft = function (this: Any, values: Any): Any {
    const pattern = appLeft.call(this, values), one = oneOf(values);
    if (!one) return pattern;
    const notes = this;
    pattern.query = (state: Any) => {
      const found: Any[] = [];
      for (const hap of notes.query(state)) {
        const { whole, part, context } = hap, span = whole ?? part;
        // Not over at the bar line, or with nothing of it in what was asked for: Strudel makes pieces of that, or none.
        const pieces = span.spanCycles.length !== 1 || compare.call(part.begin, part.end) >= 0 || (whole && (compare.call(part.begin, whole.begin) < 0 || compare.call(part.end, whole.end) > 0));
        if (pieces) {
          for (const its of values.query(state.setSpan(span))) {
            const shared = part.intersection(its.part);
            if (shared) found.push(new Hap(whole, shared, hap.value(its.value), its.combineContext(hap)));
          }
          continue;
        }
        const value = one.value(), its = one.context(), locations = context.locations || [];
        found.push(new Hap(whole, part, hap.value(value), { ...its, ...context, locations: its.locations ? its.locations.concat(locations) : locations }));
      }
      return found;
    };
    return pattern;
  };
}
