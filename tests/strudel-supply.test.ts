import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Piece } from "../src/strudel/engine";
import { supply } from "../src/strudel/supply";

const [a, b] = ["a", "b"].map((name) => ({ name }) as unknown as Piece) as [Piece, Piece];
beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

function following(takes: (cycle: number) => number = () => 0, heard = Promise.resolve()) {
  const asked: string[] = [], clock = { now: 0 as number | null, cps: 0.5, asked: () => clock.now };
  const them = supply((piece, from, to) => { asked.push(`${(piece as unknown as { name: string }).name}${from}-${to}`); return new Promise((resolve) => setTimeout(resolve, takes(from))); }, clock, () => heard);
  return { ...them, asked, clock };
}

it("sends for the cycles to come in their order, forty seconds ahead, and goes on as the music does", async () => {
  const { follow, asked, clock, stop } = following();
  void follow(a, 0);
  await vi.advanceTimersByTimeAsync(5000);
  expect(asked).toEqual(Array.from({ length: 20 }, (_, i) => `a${i}-${i + 1}`));
  clock.now = 3.2;
  await vi.advanceTimersByTimeAsync(2000);
  expect(asked.slice(20)).toEqual(["a20-21", "a21-22", "a22-23", "a23-24"]);
  stop();
  clock.now = 9;
  await vi.advanceTimersByTimeAsync(5000);
  expect(asked).toHaveLength(24);
});

it("a sound that takes long holds up nobody, and what has gone by is not sent for any more", async () => {
  const { follow, asked, clock } = following((cycle) => (cycle === 1 ? 60_000 : 0));
  void follow(a, 0);
  await vi.advanceTimersByTimeAsync(2500);
  expect(asked.slice(0, 4)).toEqual(["a0-1", "a1-2", "a2-3", "a3-4"]);
  clock.now = 100;
  await vi.advanceTimersByTimeAsync(3000);
  expect(asked).toContain("a100-101");
  expect(asked).not.toContain("a99-100");
});

it("another piece has its turn from its own bar on, before it is heard", async () => {
  const { follow, asked, clock } = following();
  void follow(a, 0);
  await vi.advanceTimersByTimeAsync(200);
  clock.now = 2;
  const before = asked.length;
  void follow(b, 8);
  await vi.advanceTimersByTimeAsync(5000);
  expect(asked[before]).toBe("b8-9");
  expect(asked.slice(before).every((one) => one.startsWith("b"))).toBe(true);
  expect(asked.at(-1)).toBe("b27-28");
});

it("one that fails is one less", async () => {
  const asked: number[] = [];
  const { follow } = supply(async (_, from) => { asked.push(from); throw new Error("404"); }, { asked: () => 0, cps: 0.1 }, async () => {});
  void follow(a, 0);
  await vi.advanceTimersByTimeAsync(3000);
  expect(asked).toEqual([0, 1, 2, 3]);
});

it("sends for nothing before anybody can hear it, and then not for what was given up", async () => {
  let hear!: () => void;
  const { follow, asked } = following(() => 0, new Promise((done) => (hear = done)));
  void follow(a, 0);
  void follow(b, 0);
  await vi.advanceTimersByTimeAsync(60_000);
  expect([asked, vi.getTimerCount()]).toEqual([[], 0]);
  hear();
  await vi.advanceTimersByTimeAsync(5000);
  expect(asked.slice(0, 2)).toEqual(["b0-1", "b1-2"]);
  expect(asked).toHaveLength(20);
});
