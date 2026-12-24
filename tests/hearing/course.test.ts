// Bar after bar: how loud, where, and what stands still.
import { expect, it } from "vitest";
import { hear, listen, type Written } from "../../src/hearing/index";
import { BOWED, factor, mixed, play } from "./make";

const bars = { at: [0, 1, 2, 3, 4], numbers: [1, 2, 1, 3] };
const note = (bar: number, pitch: number, level = 0): Written & { level: number } => ({ at: bar, until: bar + 0.88, pitch, part: "a", gain: 1, level: factor(level) });
const heard = (...notes: Written[]) => hear({ mix: listen(play(notes, BOWED, 4)), bars });

it("follows the loudness, with the numbers the bars have on the page", () => {
  const { course } = heard(note(0, 60), note(1, 60, 6), note(2, 60, -6), note(3, 60));
  expect(course.map((b) => [b.bar, b.at])).toEqual([[1, 0], [2, 1], [1, 2], [3, 3]]);
  const [a, b, c, d] = course.map((x) => x.loudness!) as [number, number, number, number];
  expect([b - a, c - a, d - a].map(Math.round)).toEqual([6, -6, 0]);
});

it("is null where nothing sounds", () => {
  const { course } = heard(note(0, 60), note(3, 60));
  expect(course[2]).toMatchObject({ loudness: null, most: null, balance: { centre: null } });
});

it("moves up as the music does, all through each bar and not at one moment of it", () => {
  const { course } = heard(note(0, 40), note(1, 60), note(2, 80), { ...note(3, 40), until: 3.2 }, { ...note(3, 88), at: 3.4, until: 3.9 });
  const centres = course.map((b) => b.balance.centre!);
  expect(centres[0]!).toBeLessThan(centres[1]!);
  expect(centres[1]!).toBeLessThan(centres[2]!);
  expect(centres[3]!).toBeGreaterThan(centres[0]! * 1.5);
  for (const { balance } of course) expect(Object.values(balance.shares).reduce((a, b) => a + b, 0)).toBeCloseTo(1, 1);
});

it("shows a tone that stands", () => {
  const drone: Written = { at: 0, until: 3.9, pitch: 69, part: "a", gain: 3 }, one = { ...BOWED, overtones: [1] };
  const { course } = hear({ mix: listen(mixed(play([drone], one, 4), play([48, 64, 55, 72].map((p, i) => note(i, p)), BOWED, 4))), bars });
  for (const { most } of course) { expect(Math.abs(most!.hertz - 440)).toBeLessThan(25); expect(most!.share).toBeGreaterThan(0.2); }
});
