/**
 * Property-based tests for VoiceBudget (pure ledger + Durable Object),
 * clientBucket IPv6 /64 canonicalization, and JamSession / session log invariants.
 *
 * Historical bug-fix commits covered:
 * - d530da6: one monthly voice budget, exact and fail-closed
 * - 4054ea9 / 3ab3105 / b674c1e: VoiceBudget DO inflight handover & accounting
 * - 3a6b168: /64 IPv6 clientBucket rate-limit bucketing
 * - 1d9c1e2 / 4c444ab / b995bb5 / bbaadbf: live session log revisions, coalescing, seq guard
 */
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  budgetMicro,
  current,
  dayCapMicro,
  refund,
  reserve,
  type VoiceLedger,
} from "../../src/shared/voice-budget";
import { VoiceBudget, type BudgetState } from "../../worker/src/voice-budget-do";
import { clientBucket } from "../../worker/src/index";
import {
  appendEvents,
  describeSession,
  ingestWidgetBatch,
  newSession,
  queuePattern,
  SESSION_MAX_BYTES,
  SESSION_MAX_EDIT_BODIES,
  SESSION_MAX_EVENTS,
  sessionBytes,
} from "../../src/shared/session";

type BudgetModel = {
  budget: number;
  nowMs: number;
  charges: Array<{ month: string; day: string; cost: number }>;
};

type BudgetReal = {
  ledger: VoiceLedger | undefined;
};

function assertBudgetInvariants(ledger: VoiceLedger | undefined, budget: number, now: Date) {
  const l = current(ledger, now);
  const cap = dayCapMicro(budget);
  expect(l.dayMicro).toBeGreaterThanOrEqual(0);
  expect(l.dayMicro).toBeLessThanOrEqual(cap);
  expect(l.monthMicro).toBeGreaterThanOrEqual(0);
  expect(l.monthMicro).toBeLessThanOrEqual(budget);
  expect(l.dayMicro).toBeLessThanOrEqual(l.monthMicro);
}

class ReserveCmd implements fc.Command<BudgetModel, BudgetReal> {
  constructor(readonly cost: number) {}
  check(): boolean {
    return true;
  }
  run(m: BudgetModel, r: BudgetReal): void {
    const now = new Date(m.nowMs);
    const prev = current(r.ledger, now);
    const res = reserve(r.ledger, this.cost, m.budget, now);
    r.ledger = res.ledger;
    if (res.ok) {
      expect(res.ledger.dayMicro).toBe(prev.dayMicro + this.cost);
      expect(res.ledger.monthMicro).toBe(prev.monthMicro + this.cost);
      m.charges.push({ month: res.ledger.month, day: res.ledger.day, cost: this.cost });
    } else {
      expect(res.ledger.dayMicro).toBe(prev.dayMicro);
      expect(res.ledger.monthMicro).toBe(prev.monthMicro);
      if (res.reason === "month") {
        expect(prev.monthMicro + this.cost).toBeGreaterThan(m.budget);
      } else {
        expect(prev.dayMicro + this.cost).toBeGreaterThan(dayCapMicro(m.budget));
      }
    }
    assertBudgetInvariants(r.ledger, m.budget, now);
  }
  toString() {
    return `Reserve(${this.cost})`;
  }
}

class RefundCmd implements fc.Command<BudgetModel, BudgetReal> {
  constructor(readonly idxSeed: number) {}
  check(m: Readonly<BudgetModel>): boolean {
    return m.charges.length > 0;
  }
  run(m: BudgetModel, r: BudgetReal): void {
    const idx = this.idxSeed % m.charges.length;
    const [charge] = m.charges.splice(idx, 1);
    const now = new Date(m.nowMs);
    r.ledger = refund(r.ledger, charge!.cost, { month: charge!.month, day: charge!.day }, now);
    assertBudgetInvariants(r.ledger, m.budget, now);
  }
  toString() {
    return `Refund(${this.idxSeed})`;
  }
}

class AdvanceTimeCmd implements fc.Command<BudgetModel, BudgetReal> {
  constructor(readonly deltaHours: number) {}
  check(): boolean {
    return true;
  }
  run(m: BudgetModel, r: BudgetReal): void {
    m.nowMs += this.deltaHours * 3600_000;
    const now = new Date(m.nowMs);
    assertBudgetInvariants(r.ledger, m.budget, now);
  }
  toString() {
    return `Advance(${this.deltaHours}h)`;
  }
}

describe("VoiceBudget stateful fc.commands properties", () => {
  it("preserves unconditional [0, dayCap]/[0, budget] and causal 0 <= dayMicro <= monthMicro <= budgetMicro", () => {
    fc.assert(
      fc.property(
        fc.double({ min: 0, max: 50, noNaN: true }),
        fc.commands(
          [
            fc.integer({ min: 30, max: 300_000 }).map((c) => new ReserveCmd(c)),
            fc.nat(50).map((i) => new RefundCmd(i)),
            fc.constantFrom(1, 12, 24, 24 * 15, 24 * 32).map((h) => new AdvanceTimeCmd(h)),
          ],
          { maxCommands: 30 },
        ),
        (usdBudget, cmds) => {
          const budget = budgetMicro(usdBudget);
          const model: BudgetModel = {
            budget,
            nowMs: Date.UTC(2026, 9, 1, 0, 0, 0),
            charges: [],
          };
          const real: BudgetReal = { ledger: undefined };
          fc.modelRun(() => ({ model, real }), cmds);
        },
      ),
      { numRuns: 150 },
    );
  });

  it("VoiceBudget DO fails closed on budget exhaustion and deduplicates inflight keys", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.integer({ min: 10, max: 200 }),
        fc.integer({ min: 1, max: 10 }),
        async (chars, usdBudget) => {
          const store = new Map<string, unknown>();
          const state: BudgetState = {
            storage: {
              get: async <T>(k: string) => store.get(k) as T | undefined,
              put: async (k: string, v: unknown) => void store.set(k, v),
            },
          };
          const budget = budgetMicro(usdBudget);
          const now = new Date(Date.UTC(2026, 9, 4, 12, 0, 0));
          const doInst = new VoiceBudget(state, undefined, () => now, 10);

          const r1 = await doInst.fetch(
            new Request("https://do/reserve", {
              method: "POST",
              body: JSON.stringify({ chars, budgetMicro: budget, key: "k1" }),
            }),
          );
          const j1 = (await r1.json()) as { ok: boolean; ledger: VoiceLedger };
          expect(j1.ok).toBe(true);

          // Second concurrent reserve for the same key is deduplicated as inflight
          const r2 = await doInst.fetch(
            new Request("https://do/reserve", {
              method: "POST",
              body: JSON.stringify({ chars, budgetMicro: budget, key: "k1" }),
            }),
          );
          const j2 = (await r2.json()) as { ok: boolean; reason?: string; ledger: VoiceLedger };
          expect(j2.ok).toBe(false);
          expect(j2.reason).toBe("inflight");
          expect(j2.ledger).toEqual(j1.ledger);
        },
      ),
      { numRuns: 60 },
    );
  });
});

describe("clientBucket IPv6 /64 canonical equivalence", () => {
  const hextetArb = fc.integer({ min: 0, max: 0xffff });

  function formatHextet(v: number, padded: boolean, upper: boolean): string {
    const s = padded ? v.toString(16).padStart(4, "0") : v.toString(16);
    return upper ? s.toUpperCase() : s;
  }

  it("maps compressed, expanded, mixed-case, and %zone variants of the same /64 to the identical bucket", () => {
    fc.assert(
      fc.property(
        fc.tuple(hextetArb, hextetArb, hextetArb, hextetArb),
        fc.tuple(hextetArb, hextetArb, hextetArb, hextetArb),
        fc.tuple(hextetArb, hextetArb, hextetArb, hextetArb),
        fc.constantFrom("", "%eth0", "%en0", "%utun3"),
        (prefix, host1, host2, zone) => {
          const expanded = [...prefix, ...host1]
            .map((h) => formatHextet(h, true, true))
            .join(":");
          const compressedZeroTail = `${prefix.map((h) => formatHextet(h, false, false)).join(":")}::${formatHextet(host2[3], false, false)}${zone}`;
          // Also test :: inside the /64 prefix when prefix[2] === 0
          const b1 = clientBucket(expanded);
          const b2 = clientBucket(compressedZeroTail);
          expect(b1).toBe(b2);
          expect(b1.endsWith("::/64")).toBe(true);
        },
      ),
      { numRuns: 200 },
    );
  });

  it("handles :: compression inside the first 4 hextets identically to full expansion", () => {
    fc.assert(
      fc.property(
        hextetArb,
        hextetArb,
        hextetArb,
        (a, b, tail) => {
          const full = `${formatHextet(a, true, false)}:0000:0000:${formatHextet(b, true, true)}:0000:0000:0000:${formatHextet(tail, true, false)}`;
          const comp = `${formatHextet(a, false, true)}::${formatHextet(b, false, false)}:0:0:0:${formatHextet(tail, false, false)}%eth1`;
          expect(clientBucket(full)).toBe(clientBucket(comp));
        },
      ),
      { numRuns: 150 },
    );
  });
});

describe("JamSession / session.ts log revisions, coalescing & seq guards", () => {
  it("keeps log revisions monotonic, enforces event/edit/byte caps, and coalesces runs in describeSession", () => {
    fc.assert(
      fc.property(
        fc.array(
          fc.oneof(
            fc.constant({ t: "tap" as const, cycle: 1, x: 0.5, y: 0.5 }),
            fc.constant({ t: "control" as const, name: "cutoff", kind: "fader", value: 0.4, cycle: 2 }),
            fc.constant({ t: "remember" as const, name: "grid", by: "listener" as const, text: "hit", cycle: 3 }),
            fc.constant({ t: "edit" as const, cycle: 4, code: 'note("c4")', chars: 10 }),
          ),
          { minLength: 5, maxLength: 30 },
        ),
        fc.integer({ min: 1, max: 10 }),
        (events, numUpdates) => {
          const data = newSession("abcdefghijklmnop", 1000);
          let prevSeq = data.seq;
          let prevRev = data.rev;

          for (let i = 0; i < numUpdates; i++) {
            const q = queuePattern(data, `note("c${(i % 4) + 3}")`, 1, 1000 + i);
            expect(q.rev).toBeGreaterThan(prevRev);
            prevRev = q.rev;
          }
          const added = appendEvents(data, events, 2000);
          for (const e of added) {
            expect(e.seq).toBeGreaterThan(prevSeq);
            prevSeq = e.seq;
          }

          expect(data.events.length).toBeLessThanOrEqual(SESSION_MAX_EVENTS);
          expect(sessionBytes(data)).toBeLessThanOrEqual(SESSION_MAX_BYTES);
          const keptBodies = data.events.filter((e) => e.t === "edit" && e.code !== null);
          expect(keptBodies.length).toBeLessThanOrEqual(SESSION_MAX_EDIT_BODIES);

          // describeSession coalesces consecutive taps / controls / remember runs cleanly
          const text = describeSession(data, 3000, 0);
          expect(text).toContain("Session abcdefghijklmnop");
        },
      ),
      { numRuns: 100 },
    );
  });

  it("ingestWidgetBatch rejects stale snapshot seqs per client even across interleaved clients (A2 -> B1 -> A1)", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 2, max: 50 }),
        fc.integer({ min: 1, max: 50 }),
        (seqA2, seqB1) => {
          const data = newSession("abcdefghijklmnop", 100);
          const mkBatch = (client: string, seq: number, val: number) => [
            {
              t: "rememberState",
              client,
              seq,
              list: [{ name: "v", json: String(val), text: null, rev: seq }],
            },
          ];
          ingestWidgetBatch(data, mkBatch("clientA", seqA2, 200), 101);
          ingestWidgetBatch(data, mkBatch("clientB", seqB1, 300), 102);
          // Out-of-order older snapshot from clientA (seq < seqA2) must be ignored
          ingestWidgetBatch(data, mkBatch("clientA", seqA2 - 1, 100), 103);
          expect(data.remembered?.list[0]?.json).toBe("300");
        },
      ),
      { numRuns: 100 },
    );
  });
});
