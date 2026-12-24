import { describe, expect, it } from "vitest";
// @ts-ignore -- no types published
import * as core from "@strudel/core";
// @ts-ignore -- no types published
import { mini } from "@strudel/mini";
import { pieceOf, through } from "../src/strudel/piece";
import type { Part, Pattern } from "../src/strudel/engine";

const { note, s, stack, cat, silence } = core as any;
const piece = (pattern: Pattern, parts: Part[] = [], cps: number | null = null) => pieceOf({ code: "", cps, parts, pattern });

describe("the notes of a piece", () => {
  it("has each once, where it begins, with what it sounds like", () => {
    const { notes, until, problem } = piece(stack(s(mini("bd:3 ~")).bank("RolandTR909").gain(0.5).velocity(0.5), note(mini("c3 <e3 g3>")).s("piano").clip(0.5))).notes(0, 2);
    expect([until, problem]).toEqual([2, null]);
    expect(notes.map((n) => [n.from, n.to, n.sound, n.variant, n.pitch, n.gain])).toEqual([
      [0, 0.5, "RolandTR909_bd", 3, null, 0.25],
      [0, 0.25, "piano", 0, 48, 1],
      [0.5, 0.75, "piano", 0, 52, 1],
      [1, 1.5, "RolandTR909_bd", 3, null, 0.25],
      [1, 1.25, "piano", 0, 48, 1],
      [1.5, 1.75, "piano", 0, 55, 1],
    ]);
  });

  it("does not depend on how the stretch is cut", () => {
    const it = piece(stack(note(mini("c3*7 e3?")).slow(3), s(mini("hh*16")).swingBy(1 / 3, 4)));
    const whole = it.notes(0, 12).notes, cut = [0, 0.3, 2.7, 5, 11.99].flatMap((from, i, all) => it.notes(from, all[i + 1] ?? 12).notes);
    expect(cut.length).toBe(whole.length);
    expect(cut.map((n) => n.from).sort()).toEqual(whole.map((n) => n.from).sort());
  });

  it("knows the part it came through, and those that are silent when asked", () => {
    const drums = s(mini("bd*2")), bass = note(mini("c2")).s("gm_acoustic_bass");
    const parts: Part[] = [{ id: "_drums", muted: true, pattern: drums }, { id: "bass", muted: false, pattern: bass }];
    const it = piece(stack(silence, through(bass, "bass")), parts);
    expect(it.notes(0, 1).notes.map((n) => [n.part, n.muted, n.from])).toEqual([["bass", false, 0]]);
    expect(it.notes(0, 1, { muted: true }).notes.map((n) => [n.part, n.muted, n.from])).toEqual([["_drums", true, 0], ["bass", false, 0], ["_drums", true, 0.5]]);
  });

  it("stops where it is told to, and says so", () => {
    const { notes, until } = piece(s(mini("hh*64"))).notes(0, 100, { most: 100 });
    expect(until).toBeLessThan(4);
    expect(notes.length).toBe(until * 64);
  });

  it("says what the pattern threw", () => {
    const it = piece(cat(s("bd"), s("bd").fmap(() => { throw new Error("no such thing"); })));
    expect(it.notes(0, 4)).toMatchObject({ until: 1, problem: "no such thing", notes: [{ sound: "bd" }] });
  });
});

describe("the tempo of a piece", () => {
  const cps = (...values: number[]) => (core as any).slowcat(...values.map((x) => s("bd").cps(x)));
  it("begins with what holds there, and has each change", () => {
    expect(piece(cps(0.5, 0.5, 1, 0.25), [], 0.6).tempo(0, 4)).toEqual([{ at: 0, cps: 0.5 }, { at: 2, cps: 1 }, { at: 3, cps: 0.25 }]);
    expect(piece(cps(0.5, 0.5, 1, 0.25)).tempo(2.5, 5)).toEqual([{ at: 2.5, cps: 1 }, { at: 3, cps: 0.25 }, { at: 4, cps: 0.5 }]);
  });
  it("is the code's own, or the one that is given", () => {
    expect(piece(s("bd"), [], 0.6).tempo(3, 9, 0.7)).toEqual([{ at: 3, cps: 0.6 }]);
    expect(piece(s("bd")).tempo(3, 9, 0.7)).toEqual([{ at: 3, cps: 0.7 }]);
    expect(piece(s("bd")).tempo(3, 9)).toEqual([{ at: 3, cps: 0.5 }]);
  });
});
