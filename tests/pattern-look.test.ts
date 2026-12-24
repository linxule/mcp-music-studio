// What a pattern's code says about its look and its tempo, before anything has run.
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { beatsOf, drawsByHand, readsQuietly, stepped, themeFor, writtenBeats } from "../src/pattern/look";

describe("the ground a picture is drawn on", () => {
  it("is the page's, unless the piece draws or names colours itself", () => {
    expect(themeFor('note("c e g").pianoroll()', false)).toBe("whitescreen");
    expect(themeFor('note("c e g").pianoroll()', true)).toBe("blackscreen");
    for (const code of ["await initHydra()", "onFrame(({ ctx }) => {})", 'note("c").color("cyan")', 'note("c").pianoroll({ active: "#fff" })', "const ctx = getDrawContext()"])
      expect(themeFor(code, false), code).toBe("strudelTheme");
  });
  it("is not decided by what a comment or a string says", () => {
    expect(drawsByHand('// onFrame(x) would draw\ns("bd")')).toBe(false);
    expect(drawsByHand(`s("bd").tag('initHydra()')`)).toBe(false);
  });
});

describe("the tempo that is written", () => {
  it("is read when it is one plain number or sum", () => {
    for (const [code, beats] of [['s("bd")', 120], ["setcps(0.5)", 120], ["setcpm(30)", 120], ["setcpm(126/4)", 126], ["setcps(140/60/4)", 140]] as const)
      expect(writtenBeats(code), code).toBeCloseTo(beats);
  });
  it("is left open when only running the code can tell", () => {
    for (const code of ["setcps(speed)", "setcps(0.5); setcps(0.6)", "setcps(0.5 + x)", "setcps(0)"]) expect(writtenBeats(code), code).toBeNull();
  });
  it("is the player's own when the only setcps is in a comment", () => expect(writtenBeats('// setcps(2)\ns("bd")')).toBeCloseTo(beatsOf(0.5)));
});

describe("a step slower or faster", () => {
  const beats = fc.double({ min: 1, max: 900, noNaN: true });
  it("never goes the other way", () => fc.assert(fc.property(beats, (b) => { expect(stepped(b, 1)).toBeGreaterThanOrEqual(b); expect(stepped(b, -1)).toBeLessThanOrEqual(b); })));
  it("lands on a five, and really moves, between 20 and 400", () => fc.assert(fc.property(fc.double({ min: 25, max: 395, noNaN: true }), fc.constantFrom(-1 as const, 1 as const), (b, by) => {
    const to = stepped(b, by);
    expect(to % 5).toBe(0);
    expect(Math.abs(to - b)).toBeGreaterThan(0.4);
    expect(Math.abs(to - b)).toBeLessThanOrEqual(5.5);
  })));
  it("moves a tempo that was rounded when it was written", () => expect([stepped(124.992, 1), stepped(124.992, -1)]).toEqual([130, 120]));
});

describe("who plays in it, before anybody has pressed Play", () => {
  it("is found out where running the code can do nothing else", () => {
    for (const code of ['$: s("bd*4")', 'setcps(0.5)\nstack(s("bd"), note("c3"))', '// say("hello") would cost money\ns("bd")', "s('bd').tag('fetch(1)')"]) expect(readsQuietly(code), code).toBe(true);
  });
  it("waits for Play where it speaks, listens, draws, fetches or remembers", () => {
    for (const code of ['say("hello")\ns("bd")', 'sing("la", "c4")', "await initHydra()\ns('bd')", 'onFrame(() => {})\ns("bd")', "samples('github:a/b')\ns('x')", 's("bd").gain(tilt().x)', 'const it = await fetch(u)', 'openStage()\ns("bd")'])
      expect(readsQuietly(code), code).toBe(false);
  });
});
