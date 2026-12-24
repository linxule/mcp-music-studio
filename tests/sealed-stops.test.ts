/** A pattern that does not answer: what is said then is what is known, and no more. */
import variant from "@jitl/quickjs-wasmfile-release-sync";
import { readFileSync } from "node:fs";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { sealedReader } from "../src/sealed/reader";
import { shutdownStrudelValidation, validateStrudelCode } from "../src/shared/strudel-validate";
import { ENDLESS, NOT_IN_TIME, type StrudelValidation } from "../src/shared/strudel-validation-types";
import { buildPlayLiveResult } from "../src/shared/tool-defs";
import { STRUDEL_GALLERY } from "../src/strudel-gallery";
import { met } from "./helpers/met";

const beside = (name: string) => readFileSync(new URL(`../dist/${name}`, import.meta.url));
let read: (code: string) => Promise<StrudelValidation>;
beforeAll(() => { const reader = sealedReader({ variant, wasm: new WebAssembly.Module(beside("quickjs.wasm")), script: beside("sealed.txt").toString("utf8") }); read = (code) => reader.validate(code); });
afterEach(() => vi.restoreAllMocks());
afterAll(shutdownStrudelValidation);

const told = (said: StrudelValidation) => (buildPlayLiveResult({ code: "" }, said).content[0] as { text: string }).text;
const PLAYS = `s("bd*4")`;
/** From bar `bar` on, `what` happens whenever it is asked. */
const from = (bar: number, what: string, plays = PLAYS) => `const p = ${plays}, real = p.queryArc.bind(p)\np.queryArc = (from, to, how) => { if (to > ${bar - 1}) { ${what} } return real(from, to, how) }\np`;
const LOOP = "for (;;) {}";
/** One step of the language that takes for ever: nobody is asked in between whether to go on. */
const NATIVE = "Array.prototype.includes.call({ length: 2 ** 53 - 1 }, 1)";

describe("a pattern that goes on without end from some bar on", () => {
  it.each([[6, PLAYS], [16, PLAYS], [17, PLAYS], [21, PLAYS], [60, PLAYS], [40, `note("<c4 d4 e4 f4 g4 a4 b4 c5>*2").s("piano")`]])("from bar %i on: which bar it is, and what plays before", async (bar, plays) => {
    const said = await read(from(bar, LOOP, plays)), text = told(said);
    expect(said.ok).toBe(true);
    expect(text).toContain(`- Bar ${bar} never comes: `);
    expect(text).toContain(`Read from its notes over ${bar - 1} bars`);
    // What did not come proves nothing.
    expect(text).not.toMatch(/It all comes back|The notes come back/);
    expect(text).not.toContain("than there was time for");
  });
  it("one that throws there is no loop either", async () => {
    const text = told(await read(from(21, "throw new Error('no more')")));
    expect(text).toContain('Read from its notes over 20 bars');
    expect(text).toContain('and there it fails: "no more"');
    expect(text).toContain("What was read comes back after 1 bar");
  });
  it("before any bar could be read", async () => {
    const text = told(await read(`let asked = 0\nconst p = ${PLAYS}, real = p.queryArc.bind(p)\np.queryArc = (from, to, how) => { if (++asked > 2) ${LOOP} return real(from, to, how) }\np`));
    expect(text).toContain("- Bar 1 never comes: ");
  });
  it("in a step that nobody can stop: the process is ended, and the answer knows no more than that", async () => {
    await validateStrudelCode(PLAYS);
    const said = await validateStrudelCode(from(6, NATIVE), { timeoutMs: 800 });
    expect(said).toEqual({ ok: true, unread: NOT_IN_TIME });
    expect((await validateStrudelCode(PLAYS)).reading).toContain("kick");
  }, 40_000);
  it("too much memory there, or too deep, is no endless loop", async () => {
    const full = told(await read(from(6, "const a = []; for (;;) a.push(new Float32Array(1 << 18).fill(1))")));
    expect(full).toContain("more memory than a pattern gets here");
    expect(full).not.toContain("never comes");
  });
});

describe("nothing that is heard", () => {
  it("one that is turned all the way down, and nobody else", async () => {
    expect(told(await read(`${PLAYS}.gain(0)`))).toContain("Nobody will hear it: all that plays in the 16 bars that were read is turned all the way down (kick).");
    expect(told(await read(`$: ${PLAYS}.gain(0)\n$: note("c3 e3").s("piano").velocity(0)`))).toContain("(kick and piano)");
    expect(told(await read(PLAYS))).not.toContain("Nobody");
  });
  it("one that fails before a note has come", async () => {
    expect(told(await read(from(5, "throw new Error('no more')", `s("<~ ~ ~ ~ bd>")`)))).toContain('In bar 5 it fails: "no more".');
  });
});

describe("time is not work", () => {
  const real = Date.now.bind(Date);
  /** From the `after`th look on, the clock runs an hour with every look at it. */
  const runaway = (after: number) => { let looks = 0; vi.spyOn(Date, "now").mockImplementation(() => real() + 3_600_000 * Math.max(0, ++looks - after)); return () => looks; };

  it("steps without end are an endless loop, and a clock that runs away is a busy computer", async () => {
    expect((await read(LOOP)).error).toEqual({ message: ENDLESS, ours: true });
    runaway(1);
    const said = await read(`let n = 0; for (let i = 0; i < 2e5; i++) n += i; ${PLAYS}`);
    expect(said).toEqual({ ok: true, unread: NOT_IN_TIME });
    expect(told(said)).not.toMatch(/until it is fixed|the code runs/);
  });

  it("whenever a computer gets stuck, nobody is told that a piece in the gallery has no end", async () => {
    const piece = STRUDEL_GALLERY.find((p) => p.id === "still-water")!.code, looks = runaway(Infinity), whole = await read(piece), all = looks();
    expect(whole.reading).toMatch(/^Read from/);
    let unread = 0, part = 0;
    for (let i = 0; i < 24; i++) {
      vi.restoreAllMocks();
      runaway(Math.floor((all * i) / 24));
      const said = await read(piece), text = told(said);
      expect(said.ok, text).toBe(true);
      expect(text).not.toMatch(/never comes|loop forever/);
      if (said.unread) { unread++; expect(said.unread).toBe(NOT_IN_TIME); }
      else if (said.reading !== whole.reading) { part++; expect(text).toMatch(/did not get further in time|than there was time for/); }
    }
    met({ unread, part });
  }, 120_000);
});
