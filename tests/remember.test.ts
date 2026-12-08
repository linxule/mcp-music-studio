// remember() — named state that survives re-runs (src/shared/remember-store.ts,
// wired into src/shared/stage-runtime.ts and the validator in strudel-eval.ts).
// Includes Codex + Kimi design review & rounds 1-3 regression suites.
import { describe, expect, it } from "vitest";
import { Pattern, State, TimeSpan, signal, stack } from "@strudel/core";
import {
  createRememberStore,
  freezeJson,
  MAX_REMEMBER_JSON,
  MAX_REMEMBER_NAMES,
  MAX_REMEMBER_PER_EVALUATION,
  MAX_REMEMBER_WAITING,
} from "../src/shared/remember-store";
import { settle, spliceAt } from "../src/shared/splice";
import { evalStrudelSandboxed, queryHaps } from "../src/shared/strudel-eval";
import { validateStrudelInProcess } from "../src/shared/strudel-validate-core";
import { STRUDEL_GALLERY } from "../src/strudel-gallery";
import { STAGE_GUIDES } from "../src/strudel-guide-stage";
import { createStageHarness } from "./helpers/studio-harness";

const GRID = { kick: [1, 0, 0, 0], snare: [0, 0, 1, 0] };

const onsets = (pat: any, b: number, e: number) =>
  pat.queryArc(b, e).filter((h: any) => h.hasOnset()).map((h: any) => `${Number(h.whole.begin)}:${h.value}`);

describe("remember() — persistence across evaluations", () => {
  it("keeps the stored value across re-runs, resets on version/type change, and clears on stop()", () => {
    const h = createStageHarness();
    let d: any;
    h.run(() => {
      d = h.g.remember("drums", GRID, { version: 1 });
      h.g.onTap(() => d.update((v: any) => { v.kick[1] = 1 }, "kick on step 2"));
    });
    expect(d.value).toEqual(GRID);
    h.tap();
    expect(d.value.kick).toEqual([1, 1, 0, 0]);
    let d2: any;
    h.run(() => { d2 = h.g.remember("drums", GRID, { version: 1 }); });
    expect(d2.value.kick).toEqual([1, 1, 0, 0]);

    // Version or top-level type change resets to init
    h.run(() => { d = h.g.remember("drums", GRID, { version: 2 }); });
    expect(d.value).toEqual(GRID);
    h.run(() => { d = h.g.remember("drums", [1, 2, 3], { version: 2 }); });
    expect(d.value).toEqual([1, 2, 3]);

    // Rolled-back evaluation changes nothing
    const token = h.stage.begin();
    h.g.remember("drums", { other: true }, { version: 9 }).set({ other: false });
    h.g.remember("fresh", 1);
    h.stage.rollback(token);
    expect(d.value).toEqual([1, 2, 3]);
    expect(h.stage.remembered().map((e) => e.name)).toEqual(["drums"]);

    // stop() clears the store, and later writes are dropped
    h.stage.stop();
    expect(h.stage.remembered()).toEqual([]);
    d.set([9]);
    expect(h.stage.remembered()).toEqual([]);
  });
});

describe("remember() — merges: the AI's targeted edit, once", () => {
  const mergeHat = { merge: (v: any) => { v.snare[3] = 1 }, label: "snare on step 4" };

  it("applies a merge once per (source, label, version) and accepts returned values", () => {
    const h = createStageHarness();
    let d: any;
    h.run(() => { d = h.g.remember("drums", GRID, mergeHat); });
    expect(d.value.snare).toEqual([0, 0, 1, 1]);
    d.set({ ...d.value, snare: [0, 0, 1, 0] });
    h.run(() => { d = h.g.remember("drums", GRID, mergeHat); });
    expect(d.value.snare).toEqual([0, 0, 1, 0]);

    h.run(() => { d = h.g.remember("drums", GRID, { merge: (v: any) => { v.kick[2] = 1 }, label: "kick on step 3" }); });
    expect(d.value.kick).toEqual([1, 0, 1, 0]);
    expect(h.changes.filter((c) => c.by === "ai").map((c) => c.text)).toEqual(["snare on step 4", "kick on step 3"]);

    h.run(() => { d = h.g.remember("n", 1, { merge: (v: number) => v + 1 }); });
    expect(d.value).toBe(2);
  });

  it("a merge that throws, returns bad JSON, changes type, or declares state discards ALL ops", () => {
    const h = createStageHarness();
    let a: any;
    h.run(() => {
      a = h.g.remember("a", { x: 1 });
      h.g.remember("b", { y: 1 });
    });
    const badMerges = [
      () => { throw new Error("boom"); },
      () => Number.NaN,
      () => [1, 2],
      async (v: any) => v,
      () => { h.g.remember("leaked", 7); return { y: 2 }; },
      () => { a.set({ x: 99 }); throw new Error("fail"); },
    ];
    for (const bad of badMerges) {
      h.run(() => {
        a = h.g.remember("a", { x: 1 }, { merge: (v: any) => { v.x = 2 } });
        h.g.remember("b", { y: 1 }, { merge: bad as any });
      });
      expect(a.value).toEqual({ x: 1 });
    }
    expect(h.errors.filter(([api]) => api === "remember")).toHaveLength(badMerges.length);
  });
});

describe("remember() — transactions at the swap's bar & provisional activation", () => {
  it("deferred state is stored only at activateState, reporting the swap bar and surviving listener writes", () => {
    const h = createStageHarness();
    let old: any;
    h.run(() => { old = h.g.remember("drums", GRID); });

    let next: any;
    const token = h.run(() => {
      next = h.g.remember("drums", GRID, { merge: (v: any) => { v.kick[3] = 1 }, label: "kick on 4" });
      h.g.onTap(() => next.update((v: any) => { v.snare[0] = 1 }, "snare on 1"));
    }, { deferState: true });

    expect(old.value.kick).toEqual([1, 0, 0, 0]);
    expect(next.value.kick).toEqual([1, 0, 0, 0]);
    expect(h.json("drums")).toBe('{"kick":[1,0,0,0],"snare":[0,0,1,0]}');

    h.tap(); // listener write before bar survives into merge
    h.stage.activateState(token, 8);
    expect(next.value).toEqual({ kick: [1, 0, 0, 1], snare: [1, 0, 1, 0] });
    expect(old.value).toEqual(next.value);
    expect(h.changes.filter((c) => c.by === "ai")).toEqual([
      { name: "drums", by: "ai", text: "kick on 4", cycle: 8 },
    ]);
  });

  it("B1/B2/B3: no preview — top-level writes compose with merge once at activation, failed transactions leave no trace", () => {
    const h = createStageHarness();
    let calls = 0;
    let n: any;
    let o: any;
    h.run(() => {
      n = h.g.remember("n", 0);
      o = h.g.remember("o", 0);
    });
    const t1 = h.run(() => {
      n = h.g.remember("n", 0, { merge: (v: number) => { calls++; return v + 10; } });
      n.set(n.value + 1);
      expect(n.value).toBe(0);
      o = h.g.remember("o", 0);
      h.g.onTap(() => o.set(1));
    }, { deferState: true });
    for (let i = 0; i < 5; i++) void n.value;
    h.tap();
    expect(h.json("o")).toBe("1");
    expect(calls).toBe(0);
    h.stage.activateState(t1);
    expect(calls).toBe(1);
    expect(n.value).toBe(11);

    // B2: failing merge in deferred transaction drops everything
    const t2 = h.run(() => {
      n = h.g.remember("n", 0, { merge: () => 999 });
      h.g.remember("bad", 0, { merge: () => { throw new Error("bad merge"); } });
    }, { deferState: true });
    h.stage.activateState(t2);
    expect(n.value).toBe(11);
  });

  it("B4 & rollback: superseded, rolled-back, and retired evaluations cannot activate or write", () => {
    const h = createStageHarness();
    let one: any;
    let two: any;
    h.run(() => { one = h.g.remember("n", 0); });
    const t2 = h.run(() => { two = h.g.remember("n", 0, { merge: () => 2 }); }, { deferState: true });
    const t3 = h.run(() => { h.g.remember("n", 0, { merge: () => 3 }); }, { deferState: true });
    // Newer run fails -> does not cancel t2/t3; activating t3 drops t2
    const failed = h.stage.begin();
    h.g.remember("n", 0, { merge: () => 9 });
    h.stage.rollback(failed);

    h.stage.activateState(t3);
    h.stage.activateState(t2);
    expect(two.value).toBe(3);
    two.set(4); // superseded handles cannot write
    one.set(11); // retired handles cannot write
    expect(h.json("n")).toBe("3");

    // Rolled-back deferred eval's handles cannot write or activate
    const dToken = h.run(() => { two = h.g.remember("x", 0, { merge: () => 5 }); }, { deferState: true });
    h.stage.rollback(dToken);
    two.set(99);
    h.stage.activateState(dToken);
    expect(h.json("x")).toBeUndefined();
  });

  it("P1: activateStateNow activates immediately for stopped player, provisionally until commit", () => {
    const h = createStageHarness();
    let a: any;
    let b: any;
    h.run(() => {
      a = h.g.remember("a", 1);
      b = h.g.remember("b", 1);
    });

    // Stale activateStateNow ignored
    const stale = h.stage.begin();
    h.g.remember("a", 1, { merge: () => 99 });
    const token = h.stage.begin();
    const a2 = h.g.remember("a", 1, { merge: () => 5, label: "up" });
    const b2 = h.g.remember("b", 1);
    h.stage.activateStateNow(stale);
    expect(a.value).toBe(1);

    h.stage.activateStateNow(token);
    expect(a2.value).toBe(5);
    expect(h.changes.filter((c) => c.by === "ai")).toEqual([]); // provisional until commit

    a2.set(6); // same name activation changed
    b2.set(7); // name activation did not change
    h.stage.rollback(token);
    expect(a.value).toBe(1);
    expect(b.value).toBe(7);

    // Committed activateStateNow logs merge once and keeps handles live
    const tCommit = h.stage.begin();
    const a3 = h.g.remember("a", 1, { merge: () => 72, label: "up a fifth" });
    h.g.onTap(() => a3.update((v: number) => v + 1, "plus one"));
    h.stage.activateStateNow(tCommit);
    const pat = signal(() => a3.value).segment(4);
    expect(onsets(pat, 0, 0.5)).toEqual(["0:72", "0.25:72"]);
    h.stage.commit(tCommit);
    expect(h.changes.filter((c) => c.by === "ai").map((c) => c.text)).toEqual(["up a fifth"]);
    h.tap();
    expect(a3.value).toBe(73);
  });

  it("#2: refused write during version reset changes nothing; accepted write waits for the bar", () => {
    const h = createStageHarness();
    let v1: any;
    h.run(() => {
      v1 = h.g.remember("n", 0, { version: 1 });
      h.g.onTap(() => v1.set(7));
    });
    h.tap();
    let v2: any;
    let next = Number.NaN;
    const token = h.run(() => {
      v2 = h.g.remember("n", 10, { version: 2 });
      h.g.onTap(() => v2.set(next));
    }, { deferState: true });
    h.tap(); // refused NaN
    expect(h.json("n")).toBe("7");
    next = 11;
    h.tap(); // accepted: waits for bar
    expect(v1.value).toBe(7);
    expect(v2.value).toBe(10);
    expect(h.json("n")).toBe("7");
    h.stage.activateState(token);
    expect(v2.value).toBe(11);
    expect(h.json("n")).toBe("11");
  });

  it("P2a/P2b: replayed updates isolate side writes on failure, apply once on success, and copy objects", () => {
    const h = createStageHarness();
    let b: any;
    h.run(() => {
      h.g.remember("a", 0);
      b = h.g.remember("b", 0);
    });
    const failToken = h.run(() => {
      const a = h.g.remember("a", 0);
      b = h.g.remember("b", 0);
      a.update((v: number) => { b.set(99); return v + 1; });
      h.g.remember("c", 0, { merge: () => { throw new Error("bad"); } });
    }, { deferState: true });
    h.stage.activateState(failToken);
    expect(b.value).toBe(0);

    const obj = { n: 1 };
    let aOk: any;
    let bOk: any;
    let h1: any;
    const okToken = h.run(() => {
      aOk = h.g.remember("a", 0);
      bOk = h.g.remember("b", 0);
      h1 = h.g.remember("h", { n: 0 });
      aOk.update((v: number) => { bOk.update((w: number) => w + 1); return v + 1; });
      h1.set(obj);
    }, { deferState: true });
    obj.n = 99;
    h.stage.activateState(okToken);
    expect(aOk.value).toBe(1);
    expect(bOk.value).toBe(1);
    expect(h1.value).toEqual({ n: 1 });
  });

  it("P2d: waiting-swap queue is bounded to MAX_REMEMBER_WAITING", () => {
    const h = createStageHarness();
    let v: any;
    h.run(() => { v = h.g.remember("v", 0); });
    const tokens: number[] = [];
    const handles: any[] = [];
    for (let i = 1; i <= MAX_REMEMBER_WAITING + 5; i++) {
      tokens.push(h.run(() => { handles.push(h.g.remember("v", 0, { merge: () => i })); }, { deferState: true }));
    }
    h.stage.activateState(tokens[0]);
    expect(v.value).toBe(0);
    handles[0].set(42);
    expect(v.value).toBe(0);
    h.stage.activateState(tokens.at(-1)!);
    expect(v.value).toBe(MAX_REMEMBER_WAITING + 5);
  });
});

describe("remember() — splice integration & query exception recovery", () => {
  it("#3: a query crossing the bar plays old state before and merged state from the bar", () => {
    const h = createStageHarness();
    let old: any;
    h.run(() => { old = h.g.remember("n", 0); });
    const oldPat = signal(() => old.value).segment(16);
    let next: any;
    const token = h.run(() => { next = h.g.remember("n", 0, { merge: () => 9 }); }, { deferState: true });
    const spliced = spliceAt(oldPat, signal(() => next.value).segment(16), 1, stack as any, -Infinity, () => h.stage.activateState(token, 1));
    const got = onsets(spliced, 0.9, 1.1);
    expect(got).toContain("0.9375:0");
    expect(got).toContain("1:9");
    expect(old.value).toBe(9);
  });

  it("P2c & settle: query exceptions never re-run pre-bar arcs after hook, and settle() fires unfired hooks", () => {
    let state = 0;
    let fires = 0;
    let thrown = false;
    const reader = signal(() => state).segment(16);
    const flaky = new (Pattern as any)((st: any) => {
      if (!thrown) { thrown = true; throw new Error("one-time"); }
      return reader.query(st);
    });
    const hooked: any = spliceAt(reader, flaky, 1, stack, -Infinity, () => { fires++; state = 9; });
    const seen: string[] = [];
    for (const [b, e] of [[0.9, 1.1], [1.1, 1.3]] as const) {
      try { for (const hap of hooked.queryArc(b, e)) seen.push(`${Number(hap.whole.begin)}:${hap.value}`); } catch {}
    }
    expect(fires).toBe(1);
    expect(seen.filter((s) => Number(s.split(":")[0]) < 1 && s.endsWith(":9"))).toEqual([]);

    // Pre-bar exception leaves hook unfired until retry succeeds
    let preFires = 0;
    let preState = 0;
    let preThrown = false;
    const preReader = signal(() => preState).segment(16);
    const flakyOld = new (Pattern as any)((st: any) => {
      if (!preThrown) { preThrown = true; throw new Error("one-time"); }
      return preReader.query(st);
    });
    const plainStack = (...pats: any[]) => new (Pattern as any)((st: any) => pats.flatMap((p) => p.query(st)));
    const preHooked: any = spliceAt(flakyOld, preReader, 1, plainStack as any, -Infinity, () => { preFires++; preState = 9; });
    const q = (b: number, e: number) => preHooked.query(new (State as any)(new (TimeSpan as any)(b, e)));
    expect(() => q(0.9, 1.1)).toThrow();
    expect(preFires).toBe(0);
    const values = q(0.9, 1.1).map((hap: any) => `${Number(hap.whole.begin)}:${hap.value}`);
    expect(preFires).toBe(1);
    expect(values).toContain("0.9375:0");
    expect(values).toContain("1:9");

    // settle() fires unfired boundary hook once
    let sFires = 0;
    const sHooked: any = spliceAt(signal(() => 0).segment(4), signal(() => 0).segment(4), 2, stack, -Infinity, () => sFires++);
    expect(settle(sHooked, 2.5)).not.toBe(sHooked);
    settle(sHooked, 3);
    expect(sFires).toBe(1);
  });
});

describe("remember() — attribution, snapshot, frozen JSON & validation", () => {
  it("attributes tap writes, falls back to describe(), and keeps onFrame/async tap writes silent", async () => {
    const h = createStageHarness();
    let d: any;
    h.run(() => {
      d = h.g.remember("drums", GRID, { describe: (v: any) => `kicks: ${v.kick.join("")}` });
      h.g.onTap(() => d.update((v: any) => { v.kick[1] = 1 }, (v: any) => `kick ${v.kick[1] ? "on" : "off"} step 2`));
    });
    h.tap();
    expect(h.changes).toEqual([{ name: "drums", by: "listener", text: "kick on step 2", cycle: 2 }]);
    expect(h.taps).toEqual([{ changedState: true }]);
    expect(h.order).toEqual(["remembered", "tap"]);

    h.run(() => {
      d = h.g.remember("drums", GRID, { describe: (v: any) => `kicks: ${v.kick.join("")}` });
      h.g.onTap(() => d.update((v: any) => { v.kick[2] = 1 }));
    });
    h.tap();
    expect(h.changes.at(-1)?.text).toBe("kicks: 1110");

    // Empty tap, onFrame, and async tap continuation
    h.changes.length = 0;
    h.taps.length = 0;
    let n: any;
    h.run(() => {
      n = h.g.remember("n", 0);
      h.g.onFrame(() => n.set(n.value + 1));
      h.g.onTap(async () => { await Promise.resolve(); n.set(100); });
    });
    h.stateChanged.mockClear();
    h.frame();
    h.tap();
    await Promise.resolve();
    await Promise.resolve();
    expect(n.value).toBe(100);
    expect(h.changes).toEqual([]);
    expect(h.taps).toEqual([{ changedState: false }]);
    expect(h.stateChanged).toHaveBeenCalledTimes(2);
  });

  it("remembered() reports metadata, K6 declared flags, and B7 snapshot notifications", () => {
    const h = createStageHarness();
    let d: any;
    h.run(() => {
      d = h.g.remember("drums", [0, 0], { describe: (v: number[]) => `${v.filter(Boolean).length} on` });
      h.g.remember("b", 2);
    });
    h.tick(500);
    d.set([1, 0]);
    expect(h.stage.remembered().find((e) => e.name === "drums")).toEqual({
      name: "drums", json: "[1,0]", text: "1 on", rev: 2, at: 1500, declared: true,
    });

    h.stateChanged.mockClear();
    h.run(() => { h.g.remember("drums", [0, 0]); });
    const byName = Object.fromEntries(h.stage.remembered().map((e) => [e.name, e.declared]));
    expect(byName).toEqual({ drums: true, b: false });
    expect(h.stateChanged).toHaveBeenCalled();

    // #9: new description of same value notifies
    h.run(() => { h.g.remember("x", 1, { describe: () => "old" }); });
    h.stateChanged.mockClear();
    h.run(() => { h.g.remember("x", 1, { describe: () => "new" }); });
    expect(h.stage.remembered().find((e) => e.name === "x")?.text).toBe("new");
    expect(h.stateChanged).toHaveBeenCalled();
  });

  it("freezes values, copies caller objects, preserves __proto__, and rejects non-JSON/oversized inputs", () => {
    const h = createStageHarness();
    let d: any;
    const mine = { kick: [1] };
    h.run(() => {
      d = h.g.remember("drums", GRID);
      h.g.remember("mine", mine);
    });
    expect(() => { d.value.kick[0] = 0; }).toThrow(TypeError);
    expect(() => { d.value.extra = 1; }).toThrow(TypeError);
    expect(d.value).toBe(d.value);
    mine.kick[0] = 9;
    expect(h.json("mine")).toBe('{"kick":[1]}');

    expect(() => d.set([1])).toThrow(TypeError);
    expect(() => d.update(async (v: any) => v)).toThrow(TypeError);
    expect(() => d.update("nope")).toThrow(TypeError);

    for (const bad of [
      Number.NaN, Infinity, { f: () => 1 }, undefined, new Map(), new Date(),
      new (class Point { x = 1 })(), [1, , 3], 1n,
    ]) {
      expect(() => freezeJson(bad, "t")).toThrow(TypeError);
    }
    let deep: unknown = 1;
    for (let i = 0; i < 9; i++) deep = [deep];
    const circular: any = { a: 1 };
    circular.self = circular;
    for (const big of [deep, circular, "x".repeat(MAX_REMEMBER_JSON + 1), Array(3000).fill(1)]) {
      expect(() => freezeJson(big, "t")).toThrow(RangeError);
    }
    expect(() => freezeJson(Array(5000).fill(0), "remember('n')")).toThrow(/more than 4096 parts/);

    const v = freezeJson(JSON.parse('{"__proto__": {"x": 1}}'), "t");
    expect(v.json).toBe('{"__proto__":{"x":1}}');
    expect(Object.getPrototypeOf(v.value)).toBe(Object.prototype);
  });

  it("enforces per-eval/store/control-namespace bounds and argument validation", () => {
    expect(typeof createRememberStore).toBe("function");
    const h = createStageHarness();
    let token = h.stage.begin();
    for (let i = 0; i < MAX_REMEMBER_PER_EVALUATION; i++) h.g.remember(`s${i}`, i);
    expect(() => h.g.remember("one-more", 0)).toThrow(RangeError);
    expect(() => h.g.remember("s0", 0)).toThrow(/declared twice/);
    h.stage.rollback(token);

    for (let round = 0; round < 5; round++) {
      h.run(() => { for (let i = 0; i < 6; i++) h.g.remember(`r${round}-${i}`, i); });
    }
    const names = h.stage.remembered().map((e) => e.name);
    expect(names.length).toBeLessThanOrEqual(MAX_REMEMBER_NAMES);
    for (let i = 0; i < 6; i++) expect(names).toContain(`r4-${i}`);

    // Control namespace collision both ways
    token = h.stage.begin();
    h.g.fader("rain");
    expect(() => h.g.remember("rain", 0)).toThrow(/already a control/);
    h.stage.rollback(token);
    token = h.stage.begin();
    h.g.remember("rain", 0);
    expect(() => h.g.fader("rain")).toThrow(/already a remember\(\) name/);
    h.stage.rollback(token);

    // Options validation
    token = h.stage.begin();
    expect(() => h.g.remember("", 1)).toThrow(TypeError);
    expect(() => h.g.remember("a", 1, "x" as any)).toThrow(TypeError);
    expect(() => h.g.remember("b", 1, { describe: "x" as any })).toThrow(TypeError);
    expect(() => h.g.remember("c", 1, { merge: 1 as any })).toThrow(TypeError);
    expect(() => h.g.remember("d", 1, { version: {} as any })).toThrow(TypeError);
    h.stage.rollback(token);

    // #8 + B5: callback-declared names share limit, wait for bar, and stay declared
    const h2 = createStageHarness();
    h2.run(() => { h2.g.remember("old", 0); });
    const cbTok = h2.run(() => {
      for (let i = 0; i < MAX_REMEMBER_PER_EVALUATION - 1; i++) h2.g.remember(`top${i}`, i);
      h2.g.onTap(() => { h2.g.remember("late", 1); h2.g.remember("late2", 2); });
    }, { deferState: true });
    h2.tap();
    expect(h2.errors.some(([, err]) => err instanceof RangeError)).toBe(true);
    expect(h2.stage.remembered().map((e) => e.name)).toEqual(["old"]);
    h2.stage.activateState(cbTok);
    expect(h2.stage.remembered().find((e) => e.name === "late")?.declared).toBe(true);
    expect(h2.stage.remembered().find((e) => e.name === "late2")).toBeUndefined();
    expect(h2.stage.remembered().find((e) => e.name === "old")?.declared).toBe(false);
  });

  it("openStage() asks once per committed evaluation, never for failed ones", () => {
    const h = createStageHarness();
    h.run(() => { h.g.openStage(); h.g.openStage(); });
    expect(h.requestStage).toHaveBeenCalledTimes(1);
    h.g.openStage();
    expect(h.requestStage).toHaveBeenCalledTimes(1);
    const token = h.stage.begin();
    h.g.openStage();
    h.stage.rollback(token);
    expect(h.requestStage).toHaveBeenCalledTimes(1);
    h.run(() => h.g.openStage());
    expect(h.requestStage).toHaveBeenCalledTimes(2);
    h.run(() => undefined);
    h.g.openStage();
    expect(h.requestStage).toHaveBeenCalledTimes(3);
  });
});

describe("remember() through the real transpiler, validator, and gallery pieces", () => {
  it("evaluates with Strudel's transpiler untouched and resets per validation run", async () => {
    const { pattern, error } = await evalStrudelSandboxed(`
      const d = remember("notes", { n: 60, mode: "up" }, { merge: v => { v.n = 64 }, label: 'up a third' })
      note(signal(() => d.value.mode === 'up' ? d.value.n : 0).segment(1))
    `);
    expect(error).toBeUndefined();
    expect(queryHaps(pattern, 1).haps.map((h: any) => h.value.note)).toEqual([64]);

    const countCode = `
      const d = remember('count', 0)
      onFrame(() => d.set(d.value + 1))
      note(signal(() => 60 + d.value).segment(1))
    `;
    const a = await evalStrudelSandboxed(countCode);
    const b = await evalStrudelSandboxed(countCode);
    expect(queryHaps(a.pattern, 1).haps[0].value.note).toBe(61);
    expect(queryHaps(b.pattern, 1).haps[0].value.note).toBe(61);
  });

  it("validates errors, warnings, callback-first declarations (#10), and merge timeouts (B6)", async () => {
    const validate = (code: string) => validateStrudelInProcess(code, { timeoutMs: 8000 });
    expect((await validate(`remember('x', { f: () => 1 })\ns("bd")`)).error?.message).toMatch(/isn't JSON/);
    expect((await validate(`fader('x')\nremember('x', 0)\ns("bd")`)).error?.message).toMatch(/already a control/);
    expect((await validate(`remember('x', 0)\nremember('x', 1)\ns("bd")`)).error?.message).toMatch(/declared twice/);
    expect((await validate(`remember('x', { a: "two words" })\ns("bd")`)).error?.message).toMatch(/single quotes/);

    const merged = await validate(`openStage()\nconst d = remember('x', { n: 1 }, { merge: v => { throw new Error('nope') } })\ns("bd")`);
    expect(merged.ok).toBe(true);
    expect(merged.warnings?.join(" ")).toMatch(/remember: a merge failed/);

    const frozen = await validate(`const d = remember('grid', [0, 0])\nonFrame(() => { d.value[0] = 1 })\ns("bd")`);
    expect(frozen.ok).toBe(true);
    expect(frozen.warnings?.join(" ")).toMatch(/onFrame callback threw/);

    const lazyCode = `
      let h = null
      onFrame(() => { h = remember('lazy', 0, { merge: () => 99 }) })
      onEvent(s("bd"), () => { remember('lazy', 0, { merge: () => 99 }) })
      note(signal(() => (h ? h.value : 1)).segment(1))
    `;
    const lazyRes = await validate(lazyCode);
    expect(lazyRes.ok).toBe(true);
    expect(lazyRes.warnings?.join(" ") ?? "").not.toMatch(/declared twice/);
    expect(queryHaps((await evalStrudelSandboxed(lazyCode)).pattern, 1).haps.map((x: any) => x.value.note)).toEqual([99]);

    const loopCode = "remember('n', 0, { merge: () => { const t = Date.now(); while (Date.now() - t < 600) {} return 1 } })\ns(\"bd\")";
    const started = Date.now();
    const { error } = await evalStrudelSandboxed(loopCode, { timeoutMs: 80 });
    expect(Date.now() - started).toBeLessThan(500);
    expect(String((error as Error)?.message ?? error)).toMatch(/timed out/i);
  });

  it("#4: Trade a Beat and the guide recipe play every lit cell", async () => {
    const rowOnsets = (haps: any[], sound: string) =>
      haps.filter((x: any) => x.value.s === sound && x.hasOnset()).map((x: any) => Number(x.whole.begin)).sort((a, b) => a - b);
    const steps = (row: number[]) => row.flatMap((v, i) => (v ? [i / 8] : []));

    const piece = STRUDEL_GALLERY.find((p) => p.id === "trade-a-beat")!;
    const { pattern, error } = await evalStrudelSandboxed(piece.code);
    expect(error).toBeUndefined();
    const { haps } = queryHaps(pattern, 1);
    expect(rowOnsets(haps, "bd")).toEqual(steps([1, 0, 0, 0, 1, 0, 1, 0]));
    expect(rowOnsets(haps, "sd")).toEqual(steps([0, 0, 1, 0, 0, 0, 1, 0]));
    expect(rowOnsets(haps, "hh")).toEqual(steps([1, 1, 1, 1, 1, 1, 1, 1]));
    expect(rowOnsets(haps, "oh")).toEqual([]);

    const text = (STAGE_GUIDES as Record<string, string>).interactive;
    const start = text.indexOf("await initHydra()\nconst ROWS");
    const end = text.indexOf("\n\n", text.indexOf("stack(...ROWS.map", start));
    const guideRes = await evalStrudelSandboxed(text.slice(start, end));
    expect(guideRes.error).toBeUndefined();
    const guideHaps = queryHaps(guideRes.pattern, 1).haps;
    expect(rowOnsets(guideHaps, "sd")).toEqual(steps([0, 0, 1, 0, 0, 0, 1, 0]));
    expect(rowOnsets(guideHaps, "bd")).toEqual(steps([1, 0, 0, 0, 1, 0, 0, 0]));
  });
});
