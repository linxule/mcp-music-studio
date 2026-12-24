/** Music is drawn while it is being written, however fast it comes: src/sheet/newest.ts. */
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { newest } from "../src/sheet/newest";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

/** Something new every `every` ms, `times` times, and drawing one of them takes `takes` ms. */
async function write(every: number, times: number, takes: number) {
  const drawn: { value: number; at: number }[] = [];
  let [now, most] = [0, 0];
  const began = Date.now();
  const drafts = newest(async (value: number) => {
    most = Math.max(most, ++now);
    await new Promise((done) => setTimeout(done, takes));
    now--;
    drawn.push({ value, at: Date.now() - began });
  }, 120);
  for (let i = 1; i <= times; i++) {
    drafts.put(i);
    await vi.advanceTimersByTimeAsync(every);
  }
  await vi.advanceTimersByTimeAsync(1000);
  return { drawn, most, drafts };
}

it.each([[10, 8], [90, 12], [300, 4]])("shows music that comes every 30 ms, when a drawing takes %i ms", async (takes, atLeast) => {
  const { drawn, most } = await write(30, 40, takes);
  expect(drawn[0]!.at).toBe(takes);
  expect(drawn.length).toBeGreaterThanOrEqual(Math.min(atLeast, 10));
  expect(drawn.length).toBeLessThanOrEqual(12);
  expect(drawn.at(-1)!.value).toBe(40);
  expect(most).toBe(1);
  // It never stands still for longer than a drawing and the wait before it.
  for (const [i, { at }] of drawn.entries()) if (i) expect(at - drawn[i - 1]!.at).toBeLessThanOrEqual(2 * Math.max(120, takes));
});

it("forgets what has not begun when it is told to stop, and goes on afterwards", async () => {
  const drawn: number[] = [];
  const drafts = newest(async (n: number) => void drawn.push(n), 120);
  drafts.put(1);
  drafts.put(2);
  drafts.stop();
  await vi.advanceTimersByTimeAsync(500);
  drafts.put(3);
  await vi.advanceTimersByTimeAsync(500);
  expect(drawn).toEqual([1, 3]);
});
