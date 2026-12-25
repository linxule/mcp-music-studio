import { afterEach, describe, expect, it, vi } from "vitest";
// @ts-ignore -- no types published
import * as core from "@strudel/core";
// @ts-ignore -- no types published
import * as mini from "@strudel/mini";
// @ts-ignore -- no types published
import { transpiler } from "@strudel/transpiler";
import { createRunner, drawnBy, type RunnerOptions } from "../src/strudel/run";
import type { Piece } from "../src/strudel/engine";
import { evalStrudel } from "../src/sealed/strudel-eval";

const execute = (body: string, scope: Record<string, unknown>) => {
  const names = Object.keys(scope).filter((name) => new RegExp(`\\b${name.replaceAll("$", "\\$")}\\b`).test(body));
  return new Function(...names, `return (async()=>{${body}\n})()`)(...names.map((name) => scope[name]));
};
const runner = (more: Partial<RunnerOptions> = {}) => createRunner({ core, transpiler, execute, names: () => ({ ...core, ...mini }) as Record<string, unknown>, ...more });
const run = async (code: string, options = {}): Promise<Piece> => {
  const ran = await runner()(code, options);
  if (!ran.ok) throw ran.problem.cause;
  return ran.piece;
};
const sounds = (piece: Piece, muted = false) => piece.notes(0, 1, { muted }).notes.map((n) => `${n.part ?? "-"}:${n.sound}${n.muted ? " silent" : ""}`);

describe("running code", () => {
  it("plays the last line, or everything with a label", async () => {
    expect(sounds(await run('s("bd")\ns("hh")'))).toEqual(["-:hh"]);
    expect(sounds(await run('$: s("bd")\n$: s("hh")\nbass: note("c2").s("saw")\n5'))).toEqual(["$0:bd", "$1:hh", "bass:saw"]);
    expect(sounds(await run('s("bd").p("x")\ns("hh").d1'))).toEqual(["x:bd", "1:hh"]);
  });

  it("gives a name the last pattern that has it", async () => {
    expect(sounds(await run('a: s("bd")\na: s("hh")'))).toEqual(["a:hh"]);
  });

  it("keeps what is silent, apart", async () => {
    const piece = await run('_drums: s("bd")\nbass: s("saw")\nlead_: s("sine")\n_$: s("hh")');
    expect(sounds(piece)).toEqual(["bass:saw"]);
    expect(sounds(piece, true).sort()).toEqual(["_$:hh silent", "_drums:bd silent", "bass:saw", "lead_:sine silent"]);
    expect(sounds(await run('_a: s("bd")'))).toEqual([]);
  });

  it("lets those that play alone play alone", async () => {
    const piece = await run('a: s("bd")\nS$: s("hh")\nSb: s("cp")');
    expect(sounds(piece)).toEqual(["S$0:hh", "Sb:cp"]);
    expect(piece.parts.map((p) => [p.id, p.muted])).toEqual([["a", true], ["S$0", false], ["Sb", false]]);
  });

  it("does each() to every one and all() to all of them", async () => {
    expect((await run('each(x => x.fast(2))\nall(x => x.gain(.5))\n$: s("bd")\n$: s("hh")')).notes(0, 1).notes.map((n) => [n.from, n.sound, n.gain])).toEqual([[0, "bd", 0.5], [0, "hh", 0.5], [0.5, "bd", 0.5], [0.5, "hh", 0.5]]);
    expect(sounds(await run('all(x => x.s("cp"))\ns("bd")'))).toEqual(["-:cp"]);
  });

  it("has the tempo of the code, and sets none itself", async () => {
    const onTempo = vi.fn(), evaluate = runner({ onTempo });
    const cps = async (code: string) => { const r = await evaluate(code); return r.ok && r.piece.cps; };
    expect(await cps('setcps(0.7)\ns("bd")')).toBe(0.7);
    expect(await cps('setcpm(120/4)\ns("bd")')).toBe(0.5);
    expect(await cps('setcps("0.6")\ns("bd")')).toBe(0.6);
    expect(await cps('s("bd")')).toBe(null);
    expect(await cps('setcps(0/0)\ns("bd")')).toBe(null);
    expect(onTempo).not.toHaveBeenCalled();
    await evaluate('later(() => setcps(2))\ns("bd")', { scope: { later: (f: () => void) => setTimeout(f, 5) } });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(onTempo.mock.calls).toEqual([[2]]);
  });

  it("says when nothing was there to play", async () => {
    for (const code of ['s("bd")\nsetcps(1)', 's("bd")\nall(x => x)', 'const x = 1\nx', 'document']) {
      expect(await runner()(code, { scope: { document: {} } })).toMatchObject({ ok: true, value: expect.anything() });
    }
    expect(await runner()("silence")).not.toHaveProperty("value");
  });

  it("gives back what was thrown, and where the parser stopped", async () => {
    const ran = await runner()('s("bd")\nnote("c3"');
    expect(ran).toMatchObject({ ok: false, problem: { aborted: false, at: { from: 17, to: 17 } } });
    expect(await runner()("nobody()")).toMatchObject({ ok: false, problem: { message: "nobody is not defined", at: null } });
  });

  it("knows the characters a note was written with", async () => {
    const code = 'note("c3 [e3 g3]").s("saw")', piece = await run(code);
    expect(piece.notes(0, 1).notes.map((n) => n.places.map(({ from, to }) => code.slice(from, to)))).toEqual([["saw", "c3"], ["saw", "e3"], ["saw", "g3"]]);
    expect(drawnBy(piece).miniLocations.map(([from, to]) => code.slice(from, to))).toEqual(["c3", "e3", "g3", "saw"]);
  });

  it("gives this code its own names and wrappers, and no other code", async () => {
    const evaluate = runner(), seen: string[] = [];
    const p = (original: (id: string) => unknown) => function (this: unknown, id: string) { seen.push(id); return original.call(this, id); };
    const stack = (original: (...a: unknown[]) => unknown) => (...a: unknown[]) => { seen.push(`stack ${a.length}`); return original(...a); };
    await evaluate('x: stack(mine, s("hh"))', { scope: { mine: (core as any).s("bd") }, around: { stack }, methods: { p } });
    expect(seen).toEqual(["stack 2", "x"]);
    expect(await evaluate("y: stack(mine)")).toMatchObject({ ok: false, problem: { message: "mine is not defined" } });
    await evaluate('z: stack(s("bd"))');
    expect(seen).toEqual(["stack 2", "x"]);
  });

  it("plays what was written for 1.3.0", async () => {
    const pitches = async (code: string) => (await evalStrudel(code)).piece!.notes(0, 1).notes.map((n) => n.pitch);
    for (const [was, now] of [["neopolitan:major", "neapolitan:major"], ["neopolitan:major:pentatonic", "neapolitan:major:pentatonic"], ["prometheus:neopolitan", "prometheus:neapolitan"]]) {
      const old = await pitches(`n("0 1 2 3 4 5").scale("C:${was}")`);
      expect(old).toHaveLength(6);
      expect(old).toEqual(await pitches(`n("0 1 2 3 4 5").scale("C:${now}")`));
    }
    expect(await pitches('note("c4 e4").s("sine").dough().supradough().delayspeed(2)')).toEqual([60, 64]);
  });

  describe("one after the other", () => {
    afterEach(() => void vi.useRealTimers());

    it("in the order they were asked for", async () => {
      const evaluate = runner(), order: string[] = [], scope = { wait: (ms: number) => new Promise((r) => setTimeout(r, ms)) };
      await Promise.all([
        evaluate('await wait(20)\na: s("bd")', { scope, onStart: () => order.push("a") }).then((r) => order.push(`a ${r.ok && r.piece.parts.length}`)),
        evaluate('b: s("bd")\nc: s("hh")', { onStart: () => order.push("b") }).then((r) => order.push(`b ${r.ok && r.piece.parts.length}`)),
      ]);
      expect(order).toEqual(["a", "a 1", "b", "b 2"]);
    });

    it("and not at all when it was given up before its turn", async () => {
      const evaluate = runner(), given = new AbortController(), onStart = vi.fn(), scope = { wait: () => new Promise((r) => setTimeout(r, 10)) };
      const first = evaluate('await wait()\ns("bd")', { scope }), second = evaluate('s("hh")', { signal: given.signal, onStart });
      given.abort();
      expect(await second).toMatchObject({ ok: false, problem: { aborted: true } });
      expect(onStart).not.toHaveBeenCalled();
      expect(await first).toMatchObject({ ok: true });
    });

    it("but does not wait for ever for one that never ends", async () => {
      vi.useFakeTimers();
      const evaluate = runner(), after = vi.fn();
      void evaluate("await new Promise(() => {})");
      void evaluate('s("hh")').then(after);
      await vi.advanceTimersByTimeAsync(9_000);
      expect(after).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(2_000);
      expect(after.mock.calls[0]![0]).toMatchObject({ ok: true });
    });
  });
});
