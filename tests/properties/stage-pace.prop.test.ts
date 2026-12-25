/** The music never waits for the picture, whatever a picture costs; and nothing is taken from the picture that does not help the music. */
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { Pace, inPortions } from "../../src/stage/pace";

/** How far ahead the notes are laid out, and how often somebody looks whether there are more (src/sound/player.ts). */
const AHEAD = 250, TICK = 25, FRAME = 1000 / 60;

/** `rhythm`: how often the page is asked for a picture. `behind`: what a picture costs somebody else than this thread, so that the next frames come later. */
interface World { seconds?: number; rhythm?: number; behind?: (fine: number) => number }

/**
 * One thread for `seconds` of music: the player looks for notes, and the Stage draws whenever it may. `costs` says for how
 * long the n-th picture holds the thread. A chip that is given up is followed by our own drawing, which holds it for a
 * millisecond. Gives back every picture of the chip, and how often and how long the notes came late.
 */
function play(pace: Pace, costs: (n: number, now: number) => number, { seconds = 30, rhythm = FRAME, behind = () => 0 }: World = {}) {
  const pictures: { from: number; to: number; fine: number }[] = [], late: { at: number; by: number }[] = [];
  let now = 0, laid = AHEAD, tick = 0, frame = 0, busy = 0, chip = true;
  while (now < 1000 * seconds) {
    if (tick <= frame) {
      now = Math.max(now, tick); tick = now + TICK;
      // Late is what should have begun meanwhile.
      if (now > laid) late.push({ at: now, by: now - laid });
      laid = now + AHEAD;
      continue;
    }
    now = Math.max(now, frame);
    const from = now, next = () => { frame = (Math.floor(Math.max(from, busy) / rhythm + 1e-9) + 1) * rhythm; };
    if (!chip) { now += 1; next(); continue; }
    if (!pace.may(now)) { next(); continue; }
    now += costs(pictures.length, now);
    const more = behind(pace.fine);
    if (more) busy = now + more;
    next();
    pictures.push({ from, to: now, fine: pace.fine });
    chip = pace.drew(from, now);
  }
  return { pictures, late, chip };
}

const cost = fc.oneof(fc.double({ min: 0.1, max: 30, noNaN: true }), fc.double({ min: 30, max: 2300, noNaN: true }));

describe("the pace of the pictures", () => {
  it("leaves everybody else twice as long as a picture took, whatever it took", () => {
    fc.assert(fc.property(fc.array(cost, { minLength: 1, maxLength: 40 }), (costs) => {
      const { pictures } = play(new Pace(), (n) => costs[n % costs.length]!, { seconds: 60 });
      pictures.slice(1).forEach((p, i) => { const before = pictures[i]!, took = before.to - before.from; if (took > 6) expect(p.from - before.to).toBeGreaterThanOrEqual(2 * took - 1e-6); });
    }), { numRuns: 300, examples: [[[2300]]] });
  });

  it("lets the notes come late three times at the most, however slow the chip, and then never again", () => {
    // The first has its programs to make, and two show that it is no better afterwards.
    fc.assert(fc.property(fc.double({ min: 121, max: 2300, noNaN: true }), fc.double({ min: 0, max: 60, noNaN: true }), (ms, more) => {
      const { late, pictures, chip } = play(new Pace(), (n) => ms + (more * (n % 7)) / 7, { seconds: 120 });
      expect(late.length).toBeLessThanOrEqual(3);
      expect(pictures.length).toBeLessThanOrEqual(3);
      expect(chip).toBe(false);
    }), { numRuns: 200 });
  });

  it("gives up a chip that is slower as a rule than ours needs to be, and keeps one that was disturbed", () => {
    expect(play(new Pace(), () => 60).chip).toBe(false);
    expect(play(new Pace(), (n) => (n % 6 === 3 ? 700 : 8)).chip).toBe(true);
    // It is tried again twice, when the music rests, and always if it has shown that it is one.
    const bad = new Pace(), good = new Pace();
    expect([bad.again(), bad.again(), bad.again()]).toEqual([true, true, false]);
    good.again(); good.again(); play(good, () => 1, { seconds: 1 });
    expect(good.again()).toBe(true);
  });

  it("draws every picture of whoever is quick, and never more coarsely because of the thread: that would save it nothing", () => {
    fc.assert(fc.property(fc.double({ min: 0.1, max: 5.9, noNaN: true }), (ms) => {
      const { pictures, late } = play(new Pace(), () => ms, { seconds: 10 });
      expect(late).toEqual([]);
      expect(pictures.length).toBeGreaterThan(590);
    }), { numRuns: 50 });
    fc.assert(fc.property(fc.array(fc.double({ min: 0.1, max: 49, noNaN: true }), { minLength: 1, maxLength: 20 }), fc.array(fc.double({ min: 0, max: 40_000, noNaN: true }), { maxLength: 10 }), (costs, hiccups) => {
      const left = [...hiccups].sort((a, b) => a - b);
      const { pictures } = play(new Pace(), (n, now) => costs[n % costs.length]! + (left.length && left[0]! <= now ? (left.shift(), 700) : 0), { seconds: 50 });
      expect(pictures.every((p) => p.fine === 1)).toBe(true);
    }), { numRuns: 300, examples: [[[6.1], []], [[5.9], []], [[16], [100, 900]]] });
  });

  it("takes the page as often as it comes: thirty frames a second are no reason to be coarse", () => {
    for (const rhythm of [1000 / 30, 1000 / 24, 100]) {
      const { pictures } = play(new Pace(), () => 1, { seconds: 30, rhythm });
      expect(pictures.every((p) => p.fine === 1)).toBe(true);
      expect(pictures.length).toBeGreaterThan((30_000 / rhythm) * 0.95);
    }
  });

  it("spares a chip that needs too long by itself, looks now and then whether it can do more, and less and less often", () => {
    const { pictures } = play(new Pace(), () => 1, { seconds: 300, behind: (fine) => 40 * fine * fine }), soon = pictures.filter((p) => p.from > 5000 && p.from < 8000);
    expect(soon.filter((p) => p.fine < 0.8).length / soon.length).toBeGreaterThan(0.8);
    expect(soon.length).toBeGreaterThan(160);
    const tries = pictures.filter((p, i) => i && p.fine > pictures[i - 1]!.fine);
    expect(tries.length).toBeGreaterThan(1); expect(tries.length).toBeLessThan(9);
    // Ten slow seconds, and it is as fine as before.
    let clock = 0;
    const after = play(new Pace(), (_, now) => { clock = now; return 1; }, { seconds: 60, behind: (fine) => (clock < 10_000 ? 50 * fine * fine : 0) }).pictures;
    expect(Math.min(...after.map((p) => p.fine))).toBe(0.5);
    expect(after.at(-1)!.fine).toBe(1);
  });
});

describe("what takes long", () => {
  it("is done in portions, and what is no longer wanted is left", async () => {
    let done = 0;
    const steps = (n: number) => (function* () { for (let i = 0; i < n; i++) { for (const from = performance.now(); performance.now() - from < 3; ); done++; yield; } })();
    // Somebody else has a turn after two or three of them.
    let turns = 0;
    const other = setInterval(() => turns++, 0);
    expect(await inPortions(steps(30), () => true, () => 0)).toBe(true);
    clearInterval(other);
    expect(done).toBe(30); expect(turns).toBeGreaterThan(4);
    done = 0;
    expect(await inPortions(steps(1000), () => done < 10, () => 0)).toBe(false);
    expect(done).toBeLessThan(20);
  });
});
