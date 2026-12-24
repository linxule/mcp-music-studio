/**
 * @file Whether the language in the pattern's world is still what it was when the pattern came. Code may
 * put anything in the place of `Array.prototype.map`, and Strudel, which stands in the same world, goes on
 * with that. What it plays then nobody can say, and the reader says so.
 *
 * That is said for the sake of whoever wrote the piece, and is no wall. It is looked at twice, after the
 * code has run and after each stretch of notes, so what was changed and put back in between is not seen,
 * and neither is a new name in front of an inherited one. Such a pattern only deceives itself: our
 * listener has a language of its own.
 */
/** The global object, and what of the language has no name in it. Asked in both worlds, in the same order. */
export function language(): object[] {
  const of = Object.getPrototypeOf, list = [][Symbol.iterator]();
  const steps = function* () { /* nothing */ }, later = async function* () { /* nothing */ };
  return [globalThis, of(list), of(of(list)), of(new Map().entries()), of(new Set().entries()), of(""[Symbol.iterator]()), of("a".matchAll(/a/g)), of(async () => undefined), of(steps), of(of(steps())), of(later), of(of(later())), of(Int8Array), of(Int8Array.prototype)];
}
/** Ours, or listened to while a pattern runs. */
const NOT_THE_LANGUAGE = new Set<PropertyKey>(["console", "performance", "globalThis"]);

interface Known { name: string; at: object; key: PropertyKey; was: PropertyDescriptor }
const isObject = (x: unknown): x is object => (typeof x === "object" && x !== null) || typeof x === "function";

/** `theirs`: the language over there, as it is now; `ours` says what belongs to it. Gives back what tells the first change. */
export function intact(theirs: readonly object[], ours: readonly object[] = language()): () => string | null {
  const all: Known[] = [], behind: { name: string; at: object; was: object | null }[] = [], seen = new Set<object>();
  const walk = (at: object, like: object, name: string): void => {
    if (seen.has(like)) return;
    seen.add(like);
    behind.push({ name, at, was: Reflect.getPrototypeOf(at) });
    for (const key of Reflect.ownKeys(like)) {
      const was = Reflect.getOwnPropertyDescriptor(at, key), its = Reflect.getOwnPropertyDescriptor(like, key)!;
      if (!was || NOT_THE_LANGUAGE.has(key)) continue;
      const called = typeof key === "symbol" ? `${name}[${key.description}]` : name ? `${name}.${key}` : key;
      all.push({ name: called, at, key, was });
      for (const what of ["value", "get", "set"] as const) if (isObject(was[what]) && isObject(its[what])) walk(was[what], its[what], called);
    }
  };
  theirs.forEach((at, i) => walk(at, ours[i]!, i ? "iterators" : ""));
  return () => {
    for (const { name, at, key, was } of all) {
      const is = Reflect.getOwnPropertyDescriptor(at, key);
      if (!is || !Object.is(is.value, was.value) || is.get !== was.get || is.set !== was.set) return name;
    }
    for (const { name, at, was } of behind) if (Reflect.getPrototypeOf(at) !== was) return name || "globalThis";
    return null;
  };
}
