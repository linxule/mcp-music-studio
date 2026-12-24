/** The music never waits for the picture, whatever a picture costs. */
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { Pace } from "../../src/stage/pace";

/** How far ahead the notes are laid out, and how often somebody looks whether there are more (src/sound/player.ts). */
const AHEAD = 250, TICK = 25, FRAME = 1000 / 60;

/** `rhythm`: how often the page is asked for a picture. `behind`: what a picture costs somebody else than this thread, so that the next frames come later. */
interface World { seconds?: number | (() => number); chip?: boolean; rhythm?: number; behind?: (fine: number) => number; /** How long no note begins. */ free?: (now: number) => number }

/**
 * One thread for `seconds` of music: the player looks for notes, and the Stage draws whenever it may. `costs` says what
 * the n-th picture takes. A chip that is given up is followed by our own drawing. Gives back every picture, and how
 * often and how long the notes came late.
 */
function play(pace: Pace, costs: (n: number, fine: number, chip: boolean, now: number) => number, { seconds = 30, chip = false, rhythm = FRAME, behind = () => 0, free = () => 0 }: World = {}) {
  const pictures: { from: number; to: number; fine: number; chip: boolean }[] = [], late: { at: number; by: number }[] = [];
  let now = 0, laid = AHEAD, tick = 0, frame = 0, busy = 0;
  while (now < 1000 * (typeof seconds === "number" ? seconds : seconds())) {
    if (tick <= frame) {
      now = Math.max(now, tick); tick = now + TICK;
      // Late is what should have begun meanwhile.
      if (now - laid > free(laid)) late.push({ at: now, by: now - laid });
      laid = now + AHEAD;
      continue;
    }
    now = Math.max(now, frame);
    const from = now, next = () => { frame = (Math.floor(Math.max(from, busy) / rhythm + 1e-9) + 1) * rhythm; };
    if (!pace.may(now, true, free(now))) { next(); continue; }
    now += costs(pictures.length, pace.fine, chip, now);
    const more = behind(pace.fine);
    if (more) busy = now + more;
    next();
    pictures.push({ from, to: now, fine: pace.fine, chip });
    if (!pace.drew(from, now)) { expect(chip).toBe(true); chip = false; pace.drawnBy("plain"); }
  }
  return { pictures, late, chip };
}

const kind = fc.constantFrom("chip" as const, "plain" as const);
const cost = fc.oneof(fc.double({ min: 0.1, max: 30, noNaN: true }), fc.double({ min: 30, max: 2300, noNaN: true }));

describe("the pace of the pictures", () => {
  it("leaves everybody else twice as long as a picture took, whatever it took", () => {
    fc.assert(fc.property(kind, fc.array(cost, { minLength: 1, maxLength: 40 }), (kind, costs) => {
      const { pictures } = play(new Pace(kind), (n) => costs[n % costs.length]!, { seconds: 60, chip: kind === "chip" });
      pictures.slice(1).forEach((p, i) => { const before = pictures[i]!, took = before.to - before.from; if (took > 6) expect(p.from - before.to).toBeGreaterThanOrEqual(2 * took - 1e-6); });
    }), { numRuns: 300, examples: [["chip", [2300]], ["plain", [2300]]] });
  });

  it("lets the notes come late a few times in the beginning, however slow the machine, and then hardly ever", () => {
    // What has to be done for every picture, and what grows with its dots: by a chip, and by us.
    const slow = fc.record({ solids: fc.double({ min: 0, max: 400, noNaN: true }), dots: fc.double({ min: 0, max: 2300, noNaN: true }) });
    fc.assert(fc.property(fc.boolean(), slow, slow, (chip, theirs, ours) => {
      const full = (m: typeof theirs) => m.solids + m.dots;
      // Each takes three times as long as it is drawn: two by the chip, one of ours, and the coarsest, which is the last.
      const over = 3 * ((chip ? 2 * full(theirs) : 0) + full(ours) + ours.solids + ours.dots * 0.3) + 200;
      const { late, pictures } = play(new Pace(chip ? "chip" : "plain"), (_, fine, chip) => (chip ? theirs.solids + theirs.dots * fine * fine : ours.solids + ours.dots * fine), { seconds: 40, chip });
      // The first of a chip, the one it is given up for, and two of ours. Then it is tried again after four seconds, eight and sixteen.
      expect(late.filter((l) => l.at < Math.min(over, 4000)).length).toBeLessThanOrEqual(chip ? 4 : 2);
      expect(late.length).toBeLessThanOrEqual((chip ? 4 : 2) + 3);
      expect(pictures.filter((p) => p.from > over && p.to - p.from > 200).length).toBeLessThanOrEqual(3);
    }), { numRuns: 1000, examples: [[true, { solids: 0, dots: 2300 }, { solids: 20, dots: 40 }], [true, { solids: 400, dots: 2300 }, { solids: 400, dots: 0 }], [false, { solids: 0, dots: 0 }, { solids: 250, dots: 0 }], [true, { solids: 199, dots: 0 }, { solids: 119, dots: 0 }],
      // Too slow for either: the fourth ends just after 25 seconds, and there is no fifth.
      [true, { solids: 333, dots: 2300 }, { solids: 394, dots: 2300 }]] });
  });

  it("takes nothing from whoever is quick", () => {
    fc.assert(fc.property(kind, fc.double({ min: 0.1, max: 5.9, noNaN: true }), (kind, ms) => {
      const { pictures, late } = play(new Pace(kind), () => ms, { seconds: 10, chip: kind === "chip" });
      expect(late).toEqual([]);
      expect(pictures.length).toBeGreaterThan(590);
      expect(pictures.every((p) => p.fine === 1)).toBe(true);
    }), { numRuns: 50 });
  });

  it("is fine again after the trouble is over, and does not go up and down for ever", () => {
    // Ten slow seconds, then quick ones.
    const pace = new Pace("chip");
    let clock = 0;
    const { pictures } = play(pace, () => { const ms = clock < 10_000 ? 24 : 2; clock += Math.max(FRAME, 3 * ms); return ms; }, { seconds: 60, chip: true });
    expect(Math.min(...pictures.map((p) => p.fine))).toBe(0.5);
    expect(pictures.at(-1)!.fine).toBe(1);
    // A machine that can do the second step and not the first: it tries less and less often.
    const back = play(new Pace("chip"), (_, fine) => (fine > 0.9 ? 30 : 3), { seconds: 300, chip: true }).pictures;
    const tries = back.filter((p, i) => i && p.fine > 0.9 && back[i - 1]!.fine <= 0.9).map((p) => p.from);
    expect(tries.length).toBeLessThan(8);
  });

  it("gives a chip up after one picture that takes this long, but not after its first", () => {
    const pace = new Pace("chip");
    expect(pace.drew(0, 700)).toBe(true);
    expect(pace.drew(3000, 3150)).toBe(true);
    expect(pace.drew(6000, 6210)).toBe(false);
    // Before the music two in a row say so, and then nobody has heard it.
    const quiet = new Pace("chip");
    expect([[0, 700], [3000, 3400], [6000, 6010], [6100, 6500]].map(([a, b]) => quiet.drew(a!, b!, false))).toEqual([true, true, true, true]);
    expect(quiet.drew(9000, 9400, false)).toBe(false);
  });

  it("stands still where even the least is too much, and the music has only to rest", () => {
    const pace = new Pace("plain"), { pictures } = play(pace, () => 300, { seconds: 60 });
    expect(pictures.length).toBeLessThan(8);
    expect(pace.still).toBe(true);
    expect(pace.may(pictures.at(-1)!.to + 3000)).toBe(false);
    pace.rested();
    expect(pace.may(0)).toBe(true);
  });

  // Now for the picture: whoever is only disturbed has it back.
  const trouble = fc.array(fc.record({ at: fc.double({ min: 0, max: 40_000, noNaN: true }), ms: fc.double({ min: 60, max: 2300, noNaN: true }) }), { maxLength: 30 });
  it("comes back, as fine as before, when a quick machine is disturbed no longer", () => {
    fc.assert(fc.property(kind, fc.double({ min: 0.5, max: 1, noNaN: true }), trouble, (kind, share, all) => {
      const chip = kind === "chip", holds = [...all].sort((a, b) => a.at - b.at), quick = { chip: 5 * share, plain: 28 * share };
      let over = 0;
      // Whatever is being drawn when a hiccup comes takes that much longer.
      const { pictures } = play(new Pace(kind), (_, __, chip, now) => { let ms = chip ? quick.chip : quick.plain; if (holds.length && holds[0]!.at <= now) { ms += holds.shift()!.ms; over = now + 3 * ms; } return ms; }, { seconds: () => Math.max(holds.length ? 400 : 0, (2 * over) / 1000 + 30), chip });
      // At the latest after as long again as the trouble lasted, and ten seconds.
      const from = 2 * over + 10_000, after = pictures.filter((p) => p.from > from && p.from < from + 20_000);
      expect(holds).toEqual([]);
      expect(after.length).toBeGreaterThan(150);
      expect(after.every((p) => p.fine === 1)).toBe(true);
    }), { numRuns: 400, examples: [
      ["chip", 1, [{ at: 5000, ms: 250 }]], ["chip", 1, [{ at: 5000, ms: 250 }, { at: 7000, ms: 130 }, { at: 8000, ms: 130 }]],
      ["plain", 1, [{ at: 10_000, ms: 125 }, { at: 39_000, ms: 125 }]],
      // While the page is still loading, nobody has shown yet what they can.
      ["chip", 1, [0, 100, 900, 2500, 4000].map((at) => ({ at, ms: 700 }))], ["plain", 1, [0, 1000, 3000].map((at) => ({ at, ms: 500 }))],
    ] });
  });

  it("takes the page as often as it comes: thirty frames a second are no reason to be coarse", () => {
    for (const rhythm of [1000 / 30, 1000 / 24, 100]) {
      const { pictures } = play(new Pace("chip"), () => 1, { seconds: 30, chip: true, rhythm });
      expect(pictures.every((p) => p.fine === 1)).toBe(true);
      expect(pictures.length).toBeGreaterThan((30_000 / rhythm) * 0.95);
    }
    // A chip that needs that long by itself is spared, and then the pictures come as they should.
    const slow = play(new Pace("chip"), () => 1, { seconds: 30, chip: true, behind: (fine) => 40 * fine * fine }).pictures.filter((p) => p.from > 5000 && p.from < 8000);
    // Now and then it looks whether it can do more.
    expect(slow.filter((p) => p.fine < 0.7).length / slow.length).toBeGreaterThan(0.8);
    expect(slow.length).toBeGreaterThan(160);
  });

  it("shows whoever goes elsewhere where they are, as soon as the last picture has been rested from, and tries the next one no later for that", () => {
    const ms = fc.double({ min: 121, max: 2300, noNaN: true });
    // With nobody lit a picture is cheaper, and that says nothing about the others.
    fc.assert(fc.property(kind, ms, fc.double({ min: 0.05, max: 1, noNaN: true }), fc.array(fc.double({ min: 0, max: 30_000, noNaN: true }), { maxLength: 12 }), (kind, ms, unlit, moments) => {
      /** Every picture nobody asked for, once it stands still. */
      const tries = (asks: number[]) => {
        const pace = new Pace(kind), out: number[] = [];
        let now = 0;
        const draw = (asked: boolean) => { const took = asked ? ms * unlit : ms; pace.drew(now, now + took, true, asked) || pace.drawnBy("plain"); now += took; };
        while (!pace.still) { if (pace.may(now)) draw(false); else now += FRAME; }
        for (const at of asks.map((a) => now + a).sort((a, b) => a - b)) {
          while (now < at) { if (pace.may(now)) { out.push(now); draw(false); } else now += FRAME; }
          const from = now;
          while (!pace.may(now, true, 0, true)) now += FRAME;
          expect(now - from).toBeLessThanOrEqual(2 * ms + FRAME);
          draw(true);
          expect(pace.still).toBe(true);
          if (ms * unlit > 6) expect(pace.may(now + 1.9 * ms * unlit, true, 0, true)).toBe(false);
        }
        const last = now + 60_000;
        while (now < last) { if (pace.may(now)) { out.push(now); draw(false); } else now += FRAME; }
        return out;
      };
      const asked = tries(moments), alone = tries([]);
      alone.slice(0, 3).forEach((t, i) => expect(asked[i]! - t).toBeLessThanOrEqual((moments.length + 1) * 3 * (ms + FRAME)));
    }), { numRuns: 200 });
  });

  it("where every picture is too much, tries again less and less often, or when no note is near", () => {
    fc.assert(fc.property(kind, fc.double({ min: 260, max: 2300, noNaN: true }), fc.boolean(), (kind, ms, quickAtFirst) => {
      const { late } = play(new Pace(kind), (n) => (quickAtFirst && n < 100 ? 4 : ms), { seconds: 600, chip: kind === "chip" }), at = late.map((l) => l.at);
      // Four to find it out, and then after a second or four, and twice as long each time, up to two minutes.
      expect(at.length).toBeLessThanOrEqual(4 + 11);
      at.slice(5).forEach((t, i) => expect(t - at[i + 4]!).toBeGreaterThan(Math.min(110_000, 1.7 * (at[i + 4]! - at[i + 3]!) - 3 * ms)));
    }), { numRuns: 100 });
    // A second without a note, every ten: there a picture of 400 ms is nobody's loss.
    const free = (now: number) => Math.max(0, 1000 - (now % 10_000)), { pictures, late } = play(new Pace("plain"), () => 400, { seconds: 120, free });
    expect(pictures.filter((p) => p.from > 5000).length).toBeGreaterThan(8);
    expect(late.filter((l) => l.at > 5000).length).toBeLessThan(6);
  });
});
