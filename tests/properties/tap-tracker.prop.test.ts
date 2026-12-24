/** A scroll that begins on a button or a key is not a tap (195b9dd, 3a6b168). */
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { TAP_SLOP_PX, TapTracker } from "../../src/audio-unlock";

describe("TapTracker scroll vs tap invariants", () => {
  it("isTap() holds iff active and no move exceeded TAP_SLOP_PX and cancel() was not called", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: -500, max: 500 }),
        fc.integer({ min: -500, max: 500 }),
        fc.array(
          fc.oneof(
            // In eighths of a pixel, which add up exactly, and mostly near the 10 px that make it a scroll.
            fc.record({ kind: fc.constant("move" as const), dx: fc.integer({ min: -88, max: 88 }).map((n) => n / 8), dy: fc.integer({ min: -88, max: 88 }).map((n) => n / 8) }),
            fc.record({ kind: fc.constant("cancel" as const) }),
          ),
          { minLength: 0, maxLength: 10 },
        ),
        (x0, y0, actions) => {
          const tracker = new TapTracker();
          expect(tracker.active).toBe(false);
          expect(tracker.isTap()).toBe(false);

          tracker.start(x0, y0);
          expect(tracker.active).toBe(true);
          expect(tracker.isTap()).toBe(true);

          let panned = false;
          for (const act of actions) {
            if (act.kind === "cancel") {
              tracker.cancel();
              panned = true;
            } else {
              tracker.move(x0 + act.dx, y0 + act.dy);
              if (Math.hypot(act.dx, act.dy) > TAP_SLOP_PX) panned = true;
            }
            expect(tracker.isTap()).toBe(!panned);
          }

          tracker.reset();
          expect(tracker.active).toBe(false);
          expect(tracker.isTap()).toBe(false);
        },
      ),
      { numRuns: 200 },
    );
  });
});
