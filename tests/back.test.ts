import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { Back, type By } from "../src/pattern/back";

describe("take it back", () => {
  const begun = () => { const back = new Back(); back.plays("A", "piece"); return back; };

  it("is not offered for a piece that nobody has changed", () => expect(begun().to).toBeNull());
  it("brings back what plays, while a change waits to be heard", () => {
    const back = begun();
    back.reads("B");
    expect([back.waits, back.to]).toEqual([true, "A"]);
    back.reads("A");
    expect([back.waits, back.to]).toEqual([false, null]);
  });
  it("stays when the change is heard, and brings back what played before", () => {
    const back = begun();
    back.reads("B");
    back.plays("B", "hand");
    expect([back.waits, back.to]).toEqual([false, "A"]);
    back.plays("A", "piece"); // pressed
    expect(back.to).toBeNull();
  });
  it("is there when the model changes the music under somebody's ears", () => {
    const back = begun();
    back.plays("B", "model");
    expect(back.to).toBe("A");
  });
  it("goes with the next edit, which then has its own way back", () => {
    const back = begun();
    back.plays("B", "hand");
    back.reads("C");
    expect(back.to).toBe("B");
    back.reads("B");
    expect(back.to).toBeNull();
  });
  it("goes with a new piece, and with a sign that has a way back of its own", () => {
    for (const by of ["piece", "sign"] as const) {
      const back = begun();
      back.plays("B", "hand");
      back.plays("C", by);
      expect(back.to).toBeNull();
    }
  });
  it("stays when the same code is played again", () => {
    const back = begun();
    back.plays("B", "hand");
    back.plays("B", "hand");
    expect(back.to).toBe("A");
  });

  it("never offers what is there already, nor anything that has not been heard", () => {
    const step = fc.oneof(fc.record({ reads: fc.constantFrom("A", "B", "C") }), fc.record({ plays: fc.constantFrom("A", "B", "C"), by: fc.constantFrom<By>("hand", "model", "sign", "piece") }));
    fc.assert(fc.property(fc.array(step, { maxLength: 12 }), (steps) => {
      const back = new Back(), heard = new Set<string>();
      let text = "", playing = "";
      for (const s of steps) {
        if ("reads" in s) back.reads((text = s.reads));
        else back.plays(s.plays, s.by), heard.add((text = playing = s.plays));
        expect(back.waits).toBe(playing !== "" && text !== playing);
        if (back.to === null) continue;
        expect(back.to).not.toBe(text);
        expect(heard).toContain(back.to);
      }
    }), { numRuns: 1000 });
  });
});
