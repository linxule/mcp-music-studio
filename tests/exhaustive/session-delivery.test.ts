// The player's side of a session over a network that loses, delays and refuses requests: the real client, the
// real log, and every short sequence of what a listener and a network can do.
import { expect, it } from "vitest";
import { SessionClient } from "../../src/session-client";
import { ingestWidgetBatch, newSession } from "../../src/shared/session";
import { everySequence, LONG } from "./every";

const steps = ["change", "edit", "tap", "pass", "wait", "next is lost", "next is slow", "next gets a 503"] as const;

/** Fake time: `run(ms)` fires the timers that fall due, in order, and lets promises settle after each. */
function clockwork() {
  let now = 0;
  let timers: Array<{ at: number; fn: () => void }> = [];
  const settle = async () => {
    for (let i = 0; i < 12; i++) await Promise.resolve();
  };
  return {
    now: () => now,
    setTimeout: (fn: () => void, ms: number) => {
      const timer = { at: now + ms, fn };
      timers.push(timer);
      return timer;
    },
    clearTimeout: (timer: unknown) => void (timers = timers.filter((t) => t !== timer)),
    settle,
    run: async (ms: number) => {
      const end = now + ms;
      await settle();
      for (;;) {
        const due = timers.filter((t) => t.at <= end).sort((a, b) => a.at - b.at)[0];
        if (!due) break;
        timers = timers.filter((t) => t !== due);
        now = due.at;
        due.fn();
        await settle();
      }
      now = end;
    },
  };
}

it("everything the listener does reaches the log once, in the order it happened: every sequence of up to 5", LONG, async () => {
  for (const sequence of everySequence(steps, 5)) {
    const time = clockwork();
    const data = newSession("abcdefghijklmnop", 0);
    let network: "fine" | "lost" | "slow" | "503" = "fine";
    const client = new SessionClient("https://example.test", data.id, {
      ...time,
      fetch: async (_url, init) => {
        const how = network;
        network = "fine";
        if (how === "lost") throw new TypeError("network");
        if (how === "503") return new Response(null, { status: 503 });
        if (how === "slow") await new Promise<void>((resolve) => time.setTimeout(resolve, 700));
        ingestWidgetBatch(data, JSON.parse(String(init!.body)).events, time.now());
        return { ok: true, status: 200, json: async () => ({}) } as Response;
      },
      clock: () => ({ cycle: 0, cps: 0.5, state: "playing" }),
      apply: async () => ({ ok: true, cycle: 0 }),
    });
    const happened: string[] = [];
    for (const [i, step] of sequence.entries()) {
      if (step === "wait") await time.run(300);
      else if (step.startsWith("next")) network = step === "next is lost" ? "lost" : step === "next is slow" ? "slow" : "503";
      else {
        happened.push(step);
        if (step === "change") client.remembered({ name: "drums", by: "listener", text: "", cycle: i });
        else if (step === "edit") client.log({ t: "edit", cycle: i, code: "x", chars: 1 }, true);
        else if (step === "tap") client.log({ t: "tap", cycle: i, x: 0, y: 0 });
        else void client.pass(i);
        await time.settle();
      }
    }
    await time.run(60_000);
    const logged = data.events.flatMap((e) => (e.t === "remember" ? Array(e.count ?? 1).fill("change") : [e.t]));
    expect(logged, sequence.join(", ")).toEqual(happened);
  }
});
