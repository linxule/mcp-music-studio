// What was fetched is kept for as long as there is room, and never at the cost of what a piece needs now.
import fc from "fast-check";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Kept } from "../../src/sound/kept";

const MOST = 100, SAFE = 10, AGAIN = { againMs: 50 };
function store() {
  let at = 0;
  const kept = new Kept({ most: MOST, safeMs: SAFE, now: () => at }), made: string[] = [], gone: string[] = [];
  return { kept, made, gone, pass: (ms: number) => (at += ms), ask: (name: string, bytes: number) => kept.get(name, async () => (made.push(name), name), () => bytes, { ...AGAIN, gone: () => void gone.push(name) }) };
}
beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

describe("a store with a limit", () => {
  it("makes a thing once, and lets the one go that nobody has asked for the longest", async () => {
    const s = store();
    for (const name of ["a", "b", "c"]) { await s.ask(name, 40); s.pass(1); }
    expect(s.gone).toEqual([]);
    s.pass(SAFE);
    await s.ask("b", 40);
    await s.ask("d", 40);
    expect(s.gone).toEqual(["a", "c"]);
    await s.ask("b", 40);
    expect(s.made).toEqual(["a", "b", "c", "d"]);
    await s.ask("a", 40);
    expect(s.made.at(-1)).toBe("a");
  });

  it("lets everything go when nobody needs it for now, and makes it again for whoever does", async () => {
    const s = store(), { kept } = s;
    for (const name of ["a", "b"]) await s.ask(name, 40);
    kept.clear();
    expect(s.gone).toEqual(["a", "b"]);
    await s.ask("a", 40);
    expect(s.made).toEqual(["a", "b", "a"]);
  });

  it("tries again what failed, but not at once", async () => {
    const kept = new Kept({ most: MOST, safeMs: SAFE, now: () => 0 }), make = vi.fn(async (): Promise<number> => { throw new Error("no"); }), ask = () => kept.get("x", make, () => 1, AGAIN);
    await expect(ask()).rejects.toThrow("no");
    await expect(ask()).rejects.toThrow("no");
    expect(make).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(60);
    await expect(ask()).rejects.toThrow("no");
    expect(make).toHaveBeenCalledTimes(2);
  });

  it("whatever anybody needs stays until he needs something else, and of the rest there is what there is room for", async () => {
    let kept_ = 0;
    await fc.assert(fc.asyncProperty(fc.array(fc.tuple(fc.constantFrom("a", "b"), fc.array(fc.integer({ min: 0, max: 9 }), { maxLength: 4 })), { maxLength: 30 }), async (turns) => {
      const who = { a: {}, b: {} }, needs = new Map<string, number[]>(), sizes = [5, 20, 30, 40, 60, 90, 10, 130, 70, 25], there = new Set<number>();
      const kept = new Kept({ most: MOST, safeMs: 0, now: () => 0 }), size = (some: Iterable<number>) => [...new Set(some)].reduce((sum, it) => sum + sizes[it]!, 0);
      for (const [name, some] of turns) {
        needs.set(name, some);
        const needed = kept.need(who[name as "a"]);
        for (const it of some) expect(needed(String(it))).toBe(true);
        await Promise.all(some.map((it) => (there.add(it), kept.get(String(it), async () => it, () => sizes[it]!, { againMs: 0, gone: (it) => void there.delete(it) }))));
        const all = new Set([...needs.values()].flat());
        for (const it of all) expect(kept.here(String(it)), `${it}`).toBe(it);
        expect(size(there)).toBeLessThanOrEqual(Math.max(MOST, size(all)));
        if (size(all) > MOST) kept_++;
      }
    }));
    expect(kept_).toBeGreaterThan(50);
  });

  it("whatever is asked for and when: what was asked for lately is there, and the rest fits", async () => {
    await fc.assert(fc.asyncProperty(fc.array(fc.tuple(fc.integer({ min: 0, max: 7 }), fc.integer({ min: 0, max: 15 })), { maxLength: 40 }), async (asks) => {
      const s = store(), sizes = [5, 20, 30, 40, 60, 90, 0, 130], last = new Map<number, number>();
      let now = 0;
      for (const [which, ms] of asks) {
        now += ms; s.pass(ms);
        const before = s.gone.length;
        await s.ask(String(which), sizes[which]!);
        last.set(which, now);
        const left = s.gone.slice(before).map(Number);
        const all = [...last.keys()].reduce((sum, it) => sum + sizes[it]!, 0);
        if (left.length) expect(all).toBeGreaterThan(MOST);
        for (const it of left) { expect(now - last.get(it)!).toBeGreaterThanOrEqual(SAFE); last.delete(it); }
        // More than there is room for is only there if all of it was asked for lately, whether the last one had to be made or not.
        const there = [...last.keys()], old = there.filter((it) => sizes[it]! > 0 && now - last.get(it)! >= SAFE);
        if (there.reduce((sum, it) => sum + sizes[it]!, 0) > MOST) expect(old).toEqual([]);
      }
    }));
  });
});
