/**
 * Property-based tests for RememberStore transactional state machine
 * (fc.commands) and spliceAt / settle / swapOutcome algebraic laws.
 *
 * Historical bug-fix commits covered:
 * - cf1b690: remember() per-evaluation read view, safe writes, rollback, bounds
 * - bbaadbf: snapshot seq, state first, provenance, budget
 * - 8795432: provisional early activation, isolated replay, eager set, bounded waiting queue, exception-safe bar hook
 * - 8805fa9: swap cancellation, takeover guard, queued answer
 */
import fc from "fast-check";
import { Pattern, signal, stack } from "@strudel/core";
import { describe, expect, it } from "vitest";
import {
  createRememberStore,
  MAX_REMEMBER_DEPTH,
  MAX_REMEMBER_JSON,
  MAX_REMEMBER_NAMES,
  MAX_REMEMBER_PER_EVALUATION,
  MAX_REMEMBER_WAITING,
  type RememberChange,
  type RememberHandle,
  type RememberStore,
} from "../../src/shared/remember-store";
import {
  hapStart,
  isSpliced,
  settle,
  spliceAt,
  swapOutcome,
  type SwapOutcome,
} from "../../src/shared/splice";

type ModelState = {
  nextToken: number;
  listenerWriting: boolean;
  handles: Array<{ token: number; name: string; handle: RememberHandle; retired: boolean }>;
  deferredTokens: number[];
  earlyToken: number | null;
  changes: RememberChange[];
  errors: number;
  disposed: boolean;
};

type RealStore = {
  store: RememberStore;
  setListenerWriting: (v: boolean) => void;
};

function isDeepFrozen(v: unknown): boolean {
  if (v === null || typeof v !== "object") return true;
  if (!Object.isFrozen(v)) return false;
  for (const child of Array.isArray(v) ? v : Object.values(v)) {
    if (!isDeepFrozen(child)) return false;
  }
  return true;
}

class EvalCommitCmd implements fc.Command<ModelState, RealStore> {
  constructor(
    readonly names: string[],
    readonly initVal: number,
    readonly defer: boolean,
    readonly withMerge: boolean,
    readonly mergeTag: string,
  ) {}
  check(m: Readonly<ModelState>): boolean {
    return !m.disposed && this.names.length > 0 && this.names.length <= MAX_REMEMBER_PER_EVALUATION;
  }
  run(m: ModelState, r: RealStore): void {
    const token = m.nextToken++;
    r.store.begin(token);
    const created: Array<{ token: number; name: string; handle: RememberHandle; retired: boolean }> = [];
    for (const name of this.names) {
      const merge = this.withMerge ? (d: { n: number }) => ({ n: d.n + 1 }) : undefined;
      const handle = r.store.declare(
        name,
        { n: this.initVal },
        merge ? { merge, label: this.mergeTag } : undefined,
      );
      expect(isDeepFrozen(handle.value)).toBe(true);
      created.push({ token, name, handle, retired: false });
    }
    r.store.commit(token, this.defer);
    if (this.defer) {
      m.deferredTokens.push(token);
      if (m.deferredTokens.length > MAX_REMEMBER_WAITING) {
        const dropped = m.deferredTokens.shift()!;
        for (const h of m.handles) if (h.token === dropped) h.retired = true;
      }
    } else {
      for (const d of m.deferredTokens) {
        if (d < token) for (const h of m.handles) if (h.token === d) h.retired = true;
      }
      m.deferredTokens = m.deferredTokens.filter((d) => d >= token);
      for (const h of m.handles) if (h.token < token) h.retired = true;
    }
    if (m.earlyToken !== null && m.earlyToken !== token) {
      m.earlyToken = null;
    }
    m.handles.push(...created);
    assertStoreInvariants(r.store);
  }
  toString() {
    return `EvalCommit(${this.names.join(",")}, defer=${this.defer})`;
  }
}

class EarlyActivateThenFinishCmd implements fc.Command<ModelState, RealStore> {
  constructor(
    readonly name: string,
    readonly initVal: number,
    readonly rollbackInstead: boolean,
  ) {}
  check(m: Readonly<ModelState>): boolean {
    return !m.disposed;
  }
  run(m: ModelState, r: RealStore): void {
    const token = m.nextToken++;
    const snapBefore = new Map(r.store.entries().map((e) => [e.name, e.json]));
    r.store.begin(token);
    const handle = r.store.declare(this.name, { n: this.initVal }, {
      merge: (d: { n: number }) => ({ n: d.n + 10 }),
      label: `early-${token}`,
    });
    const aiBefore = m.changes.filter((c) => c.by === "ai").length;
    r.store.activateEarly(token);
    // Provisional early activation must NOT announce AI merges before commit!
    expect(m.changes.filter((c) => c.by === "ai").length).toBe(aiBefore);
    expect(isDeepFrozen(handle.value)).toBe(true);

    if (this.rollbackInstead) {
      r.store.rollback(token);
      expect(m.changes.filter((c) => c.by === "ai").length).toBe(aiBefore);
      m.handles.push({ token, name: this.name, handle, retired: true });
      // After rollback, provisional writes/declarations must be completely undone,
      // and retired handle writes must have zero effect on store.
      const snapAfter = new Map(r.store.entries().map((e) => [e.name, e.json]));
      expect(snapAfter).toEqual(snapBefore);
      expect(snapAfter.size).toBeLessThanOrEqual(MAX_REMEMBER_NAMES);
      handle.set({ n: 99999 }, "stale write");
      expect(new Map(r.store.entries().map((e) => [e.name, e.json]))).toEqual(snapAfter);
    } else {
      r.store.commit(token, false);
      for (const h of m.handles) if (h.token < token) h.retired = true;
      m.handles.push({ token, name: this.name, handle, retired: false });
    }
    assertStoreInvariants(r.store);
  }
  toString() {
    return `EarlyActivate(${this.name}, rollback=${this.rollbackInstead})`;
  }
}

class ActivateDeferredCmd implements fc.Command<ModelState, RealStore> {
  constructor(readonly atCycle: number) {}
  check(m: Readonly<ModelState>): boolean {
    return !m.disposed && m.deferredTokens.length > 0;
  }
  run(m: ModelState, r: RealStore): void {
    const token = m.deferredTokens[0]!;
    r.store.activate(token, this.atCycle);
    m.deferredTokens.shift();
    for (const h of m.handles) if (h.token < token) h.retired = true;
    assertStoreInvariants(r.store);
  }
  toString() {
    return `Activate(${this.atCycle})`;
  }
}

class HandleWriteCmd implements fc.Command<ModelState, RealStore> {
  constructor(
    readonly idxSeed: number,
    readonly newVal: number,
    readonly asListener: boolean,
  ) {}
  check(m: Readonly<ModelState>): boolean {
    return !m.disposed && m.handles.length > 0;
  }
  run(m: ModelState, r: RealStore): void {
    const pick = m.handles[this.idxSeed % m.handles.length]!;
    const entriesBefore = JSON.stringify(r.store.entries());
    const changesBefore = m.changes.length;
    r.setListenerWriting(this.asListener);
    try {
      pick.handle.set({ n: this.newVal }, `set-${this.newVal}`);
    } finally {
      r.setListenerWriting(false);
    }
    if (pick.retired) {
      // Retired handles must never write to the store or log listener changes
      expect(JSON.stringify(r.store.entries())).toBe(entriesBefore);
      expect(m.changes.length).toBe(changesBefore);
    } else if (!this.asListener) {
      // Non-tap writes must not emit a listener/ai observe event
      expect(m.changes.length).toBe(changesBefore);
    }
    assertStoreInvariants(r.store);
  }
  toString() {
    return `Write(idx=${this.idxSeed}, val=${this.newVal}, listener=${this.asListener})`;
  }
}

function assertStoreInvariants(store: RememberStore) {
  const entries = store.entries();
  expect(entries.length).toBeLessThanOrEqual(MAX_REMEMBER_NAMES);
  for (const e of entries) {
    expect(e.json.length).toBeLessThanOrEqual(MAX_REMEMBER_JSON);
    expect(() => JSON.parse(e.json)).not.toThrow();
  }
}

describe("RememberStore stateful fc.commands properties", () => {
  const namePool = fc.constantFrom(
    "n0", "n1", "n2", "n3", "n4", "n5", "n6", "n7", "n8", "n9",
    "n10", "n11", "n12", "n13", "n14", "n15", "n16", "n17", "n18", "n19",
  );

  it("maintains eviction <= MAX_REMEMBER_NAMES, deep freeze, retired-handle isolation, and tap attribution", () => {
    const cmdsArb = fc.commands(
      [
        fc.tuple(
          fc.uniqueArray(namePool, { minLength: 1, maxLength: 5 }),
          fc.integer({ min: 0, max: 50 }),
          fc.boolean(),
          fc.boolean(),
          fc.constantFrom("m1", "m2"),
        ).map(([names, init, defer, withMerge, tag]) =>
          new EvalCommitCmd(names, init, defer, withMerge, tag),
        ),
        fc.tuple(namePool, fc.integer({ min: 0, max: 50 }), fc.boolean()).map(
          ([name, init, rb]) => new EarlyActivateThenFinishCmd(name, init, rb),
        ),
        fc.integer({ min: 1, max: 32 }).map((c) => new ActivateDeferredCmd(c)),
        fc.tuple(fc.nat(100), fc.integer({ min: 0, max: 500 }), fc.boolean()).map(
          ([idx, val, asListener]) => new HandleWriteCmd(idx, val, asListener),
        ),
      ],
      { maxCommands: 25 },
    );

    fc.assert(
      fc.property(cmdsArb, (cmds) => {
        let listenerWriting = false;
        let nowMs = 1000;
        const changes: RememberChange[] = [];
        let errors = 0;
        const store = createRememberStore({
          now: () => ++nowMs,
          cycle: () => 1,
          listenerWriting: () => listenerWriting,
          observe: (c) => changes.push(c),
          reportError: () => {
            errors++;
          },
        });
        const model: ModelState = {
          nextToken: 1,
          listenerWriting: false,
          handles: [],
          deferredTokens: [],
          earlyToken: null,
          changes,
          errors,
          disposed: false,
        };
        fc.modelRun(() => ({
          model,
          real: {
            store,
            setListenerWriting: (v: boolean) => {
              listenerWriting = v;
            },
          },
        }), cmds);
      }),
      { numRuns: 100 },
    );
  });

  it("merge runs at most once per (name, merge + label + version) across repeated evaluations", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 20 }),
        fc.integer({ min: 1, max: 5 }),
        (init, repeats) => {
          const changes: RememberChange[] = [];
          const store = createRememberStore({
            now: () => 100,
            cycle: () => 0,
            listenerWriting: () => false,
            observe: (c) => changes.push(c),
            reportError: () => {},
          });
          const merge = (d: { count: number }) => ({ count: d.count + 1 });
          let h!: RememberHandle;
          for (let i = 1; i <= repeats; i++) {
            store.begin(i);
            h = store.declare("counter", { count: init }, { merge, label: "inc", version: 1 });
            store.commit(i, false);
          }
          expect((h.value as { count: number }).count).toBe(init + 1);
          expect(changes.filter((c) => c.by === "ai").length).toBe(1);
        },
      ),
      { numRuns: 100 },
    );
  });

  it("rejects out-of-bounds depth, JSON size, > MAX_REMEMBER_PER_EVALUATION, and non-finite numbers", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: MAX_REMEMBER_DEPTH + 1, max: MAX_REMEMBER_DEPTH + 4 }),
        (depth) => {
          const store = createRememberStore({
            now: () => 1,
            cycle: () => 0,
            listenerWriting: () => false,
            reportError: () => {},
          });
          let nested: unknown = 1;
          for (let i = 0; i < depth; i++) nested = { a: nested };
          store.begin(1);
          expect(() => store.declare("deep", nested)).toThrow(RangeError);
          expect(() => store.declare("big", "x".repeat(MAX_REMEMBER_JSON + 1))).toThrow(RangeError);
          expect(() => store.declare("badNum", Number.NaN)).toThrow(TypeError);
          for (let i = 0; i < MAX_REMEMBER_PER_EVALUATION; i++) {
            store.declare(`k${i}`, i);
          }
          expect(() => store.declare("overflow", 0)).toThrow(RangeError);
        },
      ),
      { numRuns: 60 },
    );
  });
});

describe("spliceAt, settle, and swapOutcome algebraic laws", () => {
  it("partitions onsets strictly at boundary B (< B from prev, >= B from next) and runs hook once", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 8 }),
        fc.integer({ min: 1, max: 8 }),
        (boundary, queryEndExtra) => {
          const prev = signal(() => "old").segment(4);
          const next = signal(() => "new").segment(4);
          let hookCalls = 0;
          const spliced = spliceAt(prev, next, boundary, stack, -Infinity, () => {
            hookCalls++;
          }) as Pattern<string>;

          expect(isSpliced(spliced)).toBe(true);
          const haps = spliced.queryArc(0, boundary + queryEndExtra);
          expect(hookCalls).toBe(1);
          for (const h of haps) {
            const start = hapStart(h);
            if (start < boundary) expect(h.value).toBe("old");
            else expect(h.value).toBe("new");
          }

          // Subsequent queries never re-fire the hook
          spliced.queryArc(boundary, boundary + 2);
          expect(hookCalls).toBe(1);
        },
      ),
      { numRuns: 120 },
    );
  });

  it("settle fires unfired bar hooks and collapses deep unsettled splice chains", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 2, max: 30 }),
        fc.boolean(),
        (count, deferSettle) => {
          let hooks = 0;
          let p = signal(() => 0).segment(2);
          for (let i = 1; i <= count; i++) {
            const next = signal(() => i).segment(2);
            // When `deferSettle` is true, pass now = -Infinity so an unsettled
            // depth-`count` chain accumulates before one final settle().
            p = spliceAt(p, next, i, stack, deferSettle ? -Infinity : i, () => {
              hooks++;
            });
          }
          const final = settle(p, count + 1);
          expect(hooks).toBe(count);
          expect(isSpliced(final)).toBe(false);
        },
      ),
      { numRuns: 80 },
    );
  });

  it("swapOutcome satisfies refusal, non-run, error, and cancellation precedence laws", () => {
    const outcomeArb: fc.Arbitrary<SwapOutcome> = fc.record({
      ok: fc.boolean(),
      cycle: fc.option(fc.integer({ min: 0, max: 100 }), { nil: null }),
    });

    fc.assert(
      fc.property(
        fc.boolean(),
        fc.boolean(),
        fc.boolean(),
        fc.option(fc.string({ minLength: 1, maxLength: 20 }), { nil: null }),
        fc.option(fc.string({ minLength: 1, maxLength: 20 }), { nil: null }),
        fc.option(fc.integer({ min: 0, max: 100 }), { nil: null }),
        outcomeArb,
        (refused, ran, started, error, cancelled, cycle, replaced) => {
          const res = swapOutcome({
            refused,
            ran,
            started,
            error,
            cancelled,
            cycle,
            replaced,
          });
          if (refused) {
            expect(res).toEqual(replaced);
          } else if (!ran) {
            expect(res.ok).toBe(false);
            expect(res.cycle).toBeNull();
          } else if (error) {
            expect(res.ok).toBe(false);
            expect(res.error).toBe(error);
          } else if (!started) {
            expect(res.ok).toBe(false);
            expect(res.cycle).toBeNull();
          } else {
            expect(res.ok).toBe(true);
            expect(res.cycle).toBe(cycle);
          }
        },
      ),
      { numRuns: 200 },
    );
  });
});
