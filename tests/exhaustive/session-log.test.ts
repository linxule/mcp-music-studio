// The session log, run through every short sequence of what can happen to it. The functions are the real ones;
// the expected state is a plain list of what happened.
import { describe, expect, it } from "vitest";
import {
  appendEvents,
  coerceEvents,
  describeSession,
  ingestWidgetBatch,
  newSession,
  queuePattern,
  sessionBytes,
  SESSION_MAX_BYTES,
  SESSION_MAX_EDIT_BODIES,
  SESSION_MAX_EVENTS,
  type SessionData,
} from "../../src/shared/session";
import { everySequence, LONG } from "./every";

const ID = "abcdefghijklmnop";
const tap = { t: "tap" as const, cycle: 1, x: 0.5, y: 0.5 };
/** A tool read: the model sees the text, and everything so far is read. */
const read = (data: SessionData): string => {
  const text = describeSession(data, 0);
  data.readSeq = data.seq;
  return text;
};

describe("what the model reads is what the listener did", () => {
  // One step may be 400 taps: that is how a sequence this short reaches the log's cap.
  const steps = ["tap", "edit", "pass", "flood", "read"] as const;

  it("every sequence of up to 5 taps, edits, Passes, floods and reads", LONG, () => {
    for (const sequence of everySequence(steps, 5)) {
      const data = newSession(ID, 0);
      let unread: string[] = [];
      let flooded = false;
      sequence.forEach((step, i) => {
        if (step === "read") {
          read(data);
          unread = [];
          flooded = false;
          return;
        }
        if (step === "flood") {
          appendEvents(data, Array(SESSION_MAX_EVENTS).fill(tap), 0);
          flooded = true;
        } else if (step === "edit") ingestWidgetBatch(data, [{ t: "edit", cycle: 1, code: "x".repeat(i + 1) }], 0);
        else ingestWidgetBatch(data, [step === "tap" ? tap : { t: "pass", cycle: 1 }], 0);
        unread.push(step);
      });
      const at = sequence.join(" ");
      const seqs = data.events.map((e) => e.seq);
      expect(seqs, at).toEqual([...new Set(seqs)].sort((a, b) => a - b));
      expect(data.events.length, at).toBeLessThanOrEqual(SESSION_MAX_EVENTS);
      expect(data.events.filter((e) => e.t === "edit" && e.code !== null).length, at).toBeLessThanOrEqual(SESSION_MAX_EDIT_BODIES);

      const lines = read(data).split("\n");
      if (unread.includes("pass")) expect(lines.some((l) => l.includes("passed the turn to you")), at).toBe(true);
      if (flooded) continue;
      // One line per edit and Pass, and one per run of taps, in the order they happened.
      const told = lines.flatMap((l) => (l.includes("tapped") ? ["tap"] : l.includes("edited the code") ? ["edit"] : l.includes("passed the turn") ? ["pass"] : []));
      expect(told, at).toEqual(unread.filter((s, i) => s !== "tap" || unread[i - 1] !== "tap"));
    }
  });

  it("stays inside one storage value, and keeps an unread Pass, whatever is thrown at it", LONG, () => {
    const heavy = "\u0001".repeat(70_000); // six bytes a character once stored
    for (const sequence of everySequence(["edit", "update", "pass", "reports"] as const, 3)) {
      const data = newSession(ID, 0, { seed: heavy });
      for (const step of sequence) {
        if (step === "update") queuePattern(data, heavy, 1, 0);
        else if (step === "reports") for (let i = 0; i < 7; i++) appendEvents(data, coerceEvents(Array(64).fill({ t: "report", text: heavy })), 0);
        else ingestWidgetBatch(data, [{ t: step, cycle: 1, code: heavy }], 0);
      }
      const at = sequence.join(" ");
      expect(sessionBytes(data), at).toBeLessThanOrEqual(SESSION_MAX_BYTES);
      expect(data.events.some((e) => e.t === "pass"), at).toBe(sequence.includes("pass"));
    }
  });
});

it("an answer counts only for an update that was sent, and a newer one is never undone: every sequence of up to 5", LONG, () => {
  for (const sequence of everySequence(["update", "newest", "older", "never sent", "flood"] as const, 5)) {
    const data = newSession(ID, 0);
    let answered = 0;
    for (const step of sequence) {
      if (step === "update") queuePattern(data, "x", 4, 0);
      else if (step === "flood") appendEvents(data, Array(SESSION_MAX_EVENTS).fill(tap), 0);
      else {
        const rev = data.rev + { newest: 0, older: -1, "never sent": 5 }[step];
        ingestWidgetBatch(data, [{ t: "scheduled", rev, boundary: 4 }, { t: "applied", rev, ok: true, cycle: rev }], 0);
        if (rev > 0 && rev <= data.rev) answered = Math.max(answered, rev);
      }
    }
    if (!data.rev) continue;
    const text = describeSession(data, 0);
    const at = sequence.join(" ");
    expect(text.includes(`latest update (rev ${data.rev}) applied at cycle ${data.rev}.0`), at).toBe(answered === data.rev);
    expect(text, at).not.toContain(`rev ${data.rev + 5} `);
  }
});

it("a player's older state never replaces its newer one, whoever wrote in between: every sequence of up to 6", LONG, () => {
  for (const sequence of everySequence(["A sends", "A's last again", "A's one before", "B sends", "B's one before"] as const, 6)) {
    const data = newSession(ID, 0);
    const sent: Record<string, number> = { A: 0, B: 0 };
    let kept: string | undefined;
    for (const step of sequence) {
      const client = step[0]!;
      const seq = step.endsWith("sends") ? ++sent[client]! : sent[client]! - (step.endsWith("before") ? 1 : 0);
      if (seq < 1) continue;
      const json = JSON.stringify(`${client}${seq}`);
      ingestWidgetBatch(data, [{ t: "rememberState", client, seq, list: [{ name: "v", json, text: null, rev: seq }] }], 0);
      if (step.endsWith("sends")) kept = json;
    }
    expect(data.remembered?.list[0]?.json, sequence.join(", ")).toBe(kept);
  }
});
