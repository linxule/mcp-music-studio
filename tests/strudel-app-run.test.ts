// What becomes of a run of the text when something else happens meanwhile: the real function, with Strudel's own
// evaluation and the real transport, on a clock that the test moves.
import { describe, expect, it } from "vitest";
// @ts-ignore -- no types published
import * as core from "@strudel/core";
// @ts-ignore -- no types published
import * as mini from "@strudel/mini";
// @ts-ignore -- no types published
import { transpiler } from "@strudel/transpiler";
import { Listener } from "../src/lanes";
import { run, type RunHost } from "../src/strudel-app/run";
import type { Piece, PlayOptions } from "../src/strudel/engine";
import { createRunner } from "../src/strudel/run";
import { Transport } from "../src/strudel/transport";

function player() {
  let now = 5, tick: (() => void) | null = null;
  const heard: string[] = [], log: string[] = [], waits: Record<string, () => void> = {};
  const transport = new Transport({
    now: () => now,
    onNote: (hap) => heard.push(String((hap.value as { s?: string }).s)),
    setInterval: (f) => (tick = f),
    clearInterval: () => { tick = null; },
  });
  const execute = (body: string, scope: Record<string, unknown>) => {
    const names = Object.keys(scope).filter((name) => /^[\w$]+$/.test(name) && new RegExp(`\\b${name.replaceAll("$", "\\$")}\\b`).test(body));
    return new Function(...names, `return (async()=>{${body}\n})()`)(...names.map((name) => scope[name]));
  };
  // `await until('x')` in a piece, for a run that takes its time.
  const until = (name: string) => new Promise<void>((resolve) => { waits[name] = resolve; });
  let voice: Promise<void> | null = null, token = 0;
  const host: RunHost = {
    engine: {
      evaluate: createRunner({ core, transpiler, execute, names: () => ({ ...core, ...mini, until }) as Record<string, unknown> }) as RunHost["engine"]["evaluate"],
      get playing() { return transport.turns.at(-1)?.piece ?? transport.piece; },
      clock: transport,
      play: (piece: Piece, { at, onArrive, signal }: PlayOptions = {}) => new Promise((resolve) => {
        const giveUp = transport.play(piece, { at: typeof at === "function" ? at() : at, onArrive() { onArrive?.(); resolve(true); }, onGivenUp: () => resolve(false) });
        signal?.addEventListener("abort", giveUp, { once: true });
      }),
    },
    stage: {
      begin: () => (log.push("begin"), ++token),
      commit: (_, options) => void log.push(options?.deferState ? "commit, its state on the bar" : "commit"),
      rollback: () => void log.push("rollback"),
      activateState: (_, at) => void log.push(`state at ${at}`),
      globals: {} as RunHost["stage"]["globals"],
    },
    listener: new Listener(),
    listening: {},
    voice: () => voice,
    arrived: (piece, _, from) => void log.push(`${piece.code.match(/s\("(\w+)/)?.[1]} from ${from}`),
  };
  return {
    host, heard, log, transport,
    sing: (promise: Promise<void>) => { voice = promise; },
    /** Lets a run that waits go on. */
    go: async (name: string) => { for (let i = 0; i < 50 && !waits[name]; i++) await new Promise((r) => setTimeout(r, 1)); waits[name]!(); },
    pass(seconds: number) { for (let t = 0; t < seconds - 1e-9; t += 0.05) { now += 0.05; tick?.(); } },
    settle: () => new Promise((resolve) => setTimeout(resolve, 5)),
  };
}

describe("a run of the text", () => {
  it("plays, and has the page from its first note on", async () => {
    const { host, heard, log } = player();
    expect(await run(host, 's("bd*4")')).toEqual({ mistake: null, arrived: true });
    expect(log).toEqual(["begin", "commit", "bd from 0"]);
    expect(heard[0]).toBe("bd");
  });

  it("is shown and not played, unless something plays already", async () => {
    const { host, transport, heard } = player();
    expect((await run(host, 's("bd")', { play: false })).arrived).toBe(true);
    expect([transport.playing, heard.length]).toEqual([false, 0]);
    await run(host, 's("bd")');
    await run(host, 's("hh*8")', { play: false });
    expect((transport.piece as Piece).code).toBe('s("hh*8")');
  });

  it("with a mistake leaves the old piece playing, with all that is its own", async () => {
    const { host, transport, log } = player();
    await run(host, 's("bd")');
    log.length = 0;
    const { mistake, arrived } = await run(host, "nobody()");
    expect([mistake!.message, arrived]).toEqual(["nobody is not defined", false]);
    expect(log).toEqual(["begin", "rollback"]);
    expect((transport.piece as Piece).code).toBe('s("bd")');
  });

  it("that is cancelled while it runs is neither played nor called a mistake", async () => {
    const { host, transport, log, go } = player(), given = new AbortController();
    const ran = run(host, `await until('x')\ns("bd")`, { signal: given.signal });
    await new Promise((resolve) => setTimeout(resolve, 5));
    given.abort();
    await go("x");
    expect(await ran).toEqual({ mistake: null, arrived: false });
    expect([log, transport.playing]).toEqual([["begin", "rollback"], false]);
  });

  it("that is cancelled before its turn never starts, and undoes nothing of the one that has", async () => {
    const { host, transport, log, go } = player(), given = new AbortController();
    const first = run(host, `await until('x')\ns("bd")`), second = run(host, 's("hh")', { signal: given.signal });
    given.abort();
    await go("x");
    expect([(await first).arrived, (await second).arrived]).toEqual([true, false]);
    expect(log).toEqual(["begin", "commit", "bd from 0"]);
    expect((transport.piece as Piece).code).toContain("bd");
  });

  it("asked for later is heard, however long an earlier one takes", async () => {
    const { host, transport, go } = player();
    const first = run(host, `await until('x')\ns("bd")`), second = run(host, 's("hh")');
    await go("x");
    await Promise.all([first, second]);
    expect((transport.piece as Piece).code).toBe('s("hh")');
  });

  it("waits for its voice before the first bar, and not when it is cancelled meanwhile", async () => {
    for (const cancel of [false, true]) {
      const { host, transport, log, sing, settle } = player(), given = new AbortController();
      let ready!: () => void;
      sing(new Promise((resolve) => { ready = resolve; }));
      const ran = run(host, 's("bd")', { signal: given.signal });
      await settle();
      expect(transport.playing).toBe(false);
      if (cancel) given.abort();
      ready();
      expect((await ran).arrived).toBe(!cancel);
      expect(log.at(-1)).toBe(cancel ? "rollback" : "bd from 0");
    }
  });

  it("for a bar to come changes nothing before that bar, and then everything", async () => {
    const { host, heard, log, pass, settle } = player();
    await run(host, 's("bd*4")');
    log.length = heard.length = 0;
    const ran = run(host, 's("hh*4")', { at: 2 });
    await settle();
    pass(3);
    expect([log, new Set(heard)]).toEqual([["begin"], new Set(["bd"])]);
    pass(1.5);
    expect((await ran).arrived).toBe(true);
    expect(log).toEqual(["begin", "commit, its state on the bar", "state at 2", "hh from 2"]);
    expect(heard.slice(heard.indexOf("hh")).every((s) => s === "hh")).toBe(true);
  });

  it("chooses its bar when it is ready, so it comes in on one however long that took", async () => {
    const { host, transport, log, go, pass, settle } = player();
    await run(host, 's("bd*4")');
    const ran = run(host, `await until('x')\ns("hh*4")`, { at: () => Math.ceil(transport.asked()! + 0.1) });
    pass(7);
    const ready = transport.asked()!;
    await go("x");
    await settle();
    pass(3);
    expect((await ran).arrived).toBe(true);
    expect(log.at(-1)).toBe(`hh from ${Math.ceil(ready + 0.1)}`);
  });

  it.each(["withdrawn", "stopped", "overtaken"])("for a bar to come leaves no trace when it is %s before", async (how) => {
    const { host, heard, log, transport, pass, settle } = player(), given = new AbortController();
    await run(host, 's("bd*4")');
    const ran = run(host, 's("hh*4")', { at: 4, signal: given.signal });
    await settle();
    pass(1);
    log.length = 0;
    if (how === "withdrawn") given.abort();
    else if (how === "stopped") transport.stop();
    else await run(host, 's("cp*4")');
    expect(await ran).toEqual({ mistake: null, arrived: false });
    pass(12);
    expect(heard).not.toContain("hh");
    expect(log.filter((line) => line.startsWith("hh") || line.startsWith("state"))).toEqual([]);
    expect(transport.playing).toBe(how !== "stopped");
  });
});
