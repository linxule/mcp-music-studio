// =============================================================================
// Score follow during playback (src/sheet-follow.ts)
//
// The follow used to scrollIntoView({ block: "nearest" }) the first lit
// notehead on every beat: on a two-staff system the bass staff stayed below the
// fold, the view lurched mid-line whenever the top voice rested, and a hand
// scroll was pulled back within a beat. The unit is now the whole system, and
// the view moves only when it has to.
// =============================================================================

import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  FOLLOW_MARGIN_PX,
  followScrollTarget,
  moveToSee,
  stavesToSee,
  type FollowInput,
} from "../src/sheet-follow";

// A 500px view over a 2000px score; systems are 180px tall.
const base: FollowInput = {
  systemTop: 0,
  systemBottom: 180,
  scrollTop: 0,
  viewHeight: 500,
  scrollHeight: 2000,
  lineChanged: false,
};

const at = (over: Partial<FollowInput>) => followScrollTarget({ ...base, ...over });

describe("followScrollTarget", () => {
  it("leaves the view alone while the playing system is fully visible", () => {
    expect(at({ systemTop: 200, systemBottom: 380 })).toBeNull();
  });

  it("brings the WHOLE system into view, not just its top staff", () => {
    // Treble staff visible, bass staff cut off at the bottom edge — the old bug.
    const target = at({ systemTop: 400, systemBottom: 580 });
    expect(target).toBe(400 - FOLLOW_MARGIN_PX);
  });

  it("puts a new system that starts low in the view at the top, to show what follows", () => {
    expect(at({ systemTop: 300, systemBottom: 480, lineChanged: true })).toBe(
      300 - FOLLOW_MARGIN_PX,
    );
  });

  it("does not move for a new system already in the upper third (keeps the title up on line 1)", () => {
    expect(at({ systemTop: 80, systemBottom: 260, lineChanged: true })).toBeNull();
  });

  it("scrolls back up to a system above the view", () => {
    expect(at({ scrollTop: 900, systemTop: 300, systemBottom: 480 })).toBe(
      300 - FOLLOW_MARGIN_PX,
    );
  });

  it("clamps to the end of the score", () => {
    expect(at({ systemTop: 1900, systemBottom: 2000, lineChanged: true })).toBe(1500);
  });

  it("shows the top of a system taller than the view", () => {
    expect(at({ systemTop: 700, systemBottom: 1400 })).toBe(700 - FOLLOW_MARGIN_PX);
  });

  it("does nothing when the whole score fits", () => {
    expect(at({ scrollHeight: 500, systemTop: 400, systemBottom: 580 })).toBeNull();
  });

  it("does nothing for sub-pixel corrections", () => {
    // A system taller than the view, already shown from (almost) its top.
    expect(at({ scrollTop: 401, systemTop: 412, systemBottom: 1200 })).toBeNull();
  });

  it("does nothing without usable geometry", () => {
    expect(at({ viewHeight: 0, systemTop: 900, systemBottom: 1000 })).toBeNull();
    expect(at({ systemTop: Number.NaN })).toBeNull();
  });
});

describe("whoever plays or is heard alone sees their own staff", () => {
  const quartet = [["1"], ["2"], ["3"], ["4"]].map((voices) => ({ voices }));
  const names = (...states: string[]) => states.map((state, i) => ({ voice: String(i + 1), muted: state !== "heard", yours: state === "yours" }));

  it("whose it is: one's own, else those that are left, else nobody's in particular", () => {
    expect(stavesToSee(quartet, names("heard", "heard", "heard", "yours"))).toEqual([3, 3]);
    expect(stavesToSee(quartet, names("silent", "silent", "heard", "silent"))).toEqual([2, 2]);
    expect(stavesToSee(quartet, names("silent", "heard", "yours", "heard"))).toEqual([2, 2]);
    expect(stavesToSee(quartet, names("silent", "heard", "heard", "heard"))).toEqual([1, 3]);
    expect(stavesToSee(quartet, names("heard", "heard", "heard", "heard"))).toBeNull();
    expect(stavesToSee(quartet, names("silent", "silent", "silent", "silent"))).toBeNull();
    expect(stavesToSee(quartet, [])).toBeNull();
  });
  it("both hands of a piano, two voices on one staff, and a line that somebody has no staff in", () => {
    expect(stavesToSee([{ voices: ["1"] }, { voices: ["2"] }, { voices: ["3"] }], names("heard", "yours", "yours"))).toEqual([1, 2]);
    expect(stavesToSee([{ voices: ["1", "2"] }, { voices: ["3"] }], names("heard", "yours", "heard"))).toEqual([0, 0]);
    expect(stavesToSee([{ voices: ["1"] }, { voices: ["2"] }], names("heard", "heard", "yours"))).toBeNull();
  });
  it("is in the window after every note, and nothing moves while it is there", () => {
    const px = fc.integer({ min: -4000, max: 4000 }), high = fc.integer({ min: 1, max: 400 });
    let [still, moved, tall] = [0, 0, 0];
    fc.assert(fc.property(px, high, px, high, (top, height, from, room) => {
      const [bottom, to] = [top + height, from + room], by = moveToSee(top, bottom, from, to), inside = top >= from && bottom <= to;
      expect(by === 0).toBe(inside || (height > room && top === from));
      if (height > room) { tall++; return void expect(top - by).toBe(from); }
      expect(top - by).toBeGreaterThanOrEqual(from);
      expect(bottom - by).toBeLessThanOrEqual(to);
      if (inside) still++;
      else {
        moved++;
        // Not further than it takes: it stands at one of the two edges.
        expect(top - by === from || bottom - by === to).toBe(true);
      }
    }), { numRuns: 3000, examples: [[10, 40, 0, 400], [0, 400, 0, 400], [5, 90, 5, 40]] });
    expect(still).toBeGreaterThan(0);
    expect(Math.min(moved, tall)).toBeGreaterThan(300);
  });
});
