// The player's side of a session over a network that loses, delays and refuses requests: the real client, the
// real log, and every short sequence of what a listener and a network can do.
import fc from "fast-check";
import { expect, it } from "vitest";
import { SessionClient } from "../../src/session-client";
import { ingestWidgetBatch, newSession } from "../../src/shared/session";
import { everySequence, LONG } from "./every";

const steps = ["change", "edit", "tap", "pass", "wait", "next is lost", "next is slow", "next gets a 503", "next arrives and hangs"] as const;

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
    let network: "fine" | "lost" | "slow" | "503" | "hangs" = "fine";
    const client = new SessionClient("https://example.test", data.id, {
      ...time,
      fetch: async (_url, init) => {
        const how = network;
        network = "fine";
        if (how === "lost") throw new TypeError("network");
        if (how === "503") return new Response(null, { status: 503 });
        if (how === "slow") await new Promise<void>((resolve) => time.setTimeout(resolve, 700));
        const { events, client: player } = JSON.parse(String(init!.body));
        ingestWidgetBatch(data, events, time.now(), player);
        // Its answer never comes, so the player gives up and sends all of it again.
        if (how === "hangs") await new Promise((_, giveUp) => init!.signal!.addEventListener("abort", giveUp));
        return { ok: true, status: 200, json: async () => ({}) } as Response;
      },
      clock: () => ({ cycle: 0, cps: 0.5, state: "playing" }),
      apply: async () => ({ ok: true, cycle: 0 }),
    });
    const NEXT_FAULTS = {
      "next is lost": "lost",
      "next is slow": "slow",
      "next gets a 503": "503",
      "next arrives and hangs": "hangs",
    } as const;
    const isNextFault = (s: (typeof steps)[number]): s is keyof typeof NEXT_FAULTS => s in NEXT_FAULTS;
    const happened: string[] = [];
    for (const [i, step] of sequence.entries()) {
      if (step === "wait") await time.run(300);
      else if (isNextFault(step)) network = NEXT_FAULTS[step];
      else {
        happened.push(step);
        if (step === "change") client.remembered({ name: "drums", by: "listener", text: "", cycle: i });
        else if (step === "edit") client.log({ t: "edit", cycle: i, code: "x", chars: 1 }, true);
        else if (step === "tap") client.log({ t: "tap", cycle: i, x: 0, y: 0 });
        else void client.pass(i);
        await time.settle();
      }
    }
    await time.run(120_000);
    const logged = data.events.flatMap((e) => (e.t === "remember" ? Array(e.count ?? 1).fill("change") : [e.t]));
    expect(logged, sequence.join(", ")).toEqual(happened);
  }
});

// A frame that is closing can only leave requests behind that say `keepalive`, and a browser gives all of those together 64 KiB.
it("a player that is closed leaves nothing unsaid that there is room for, and never repeats itself", LONG, async () => {
  const [small, big, lonely, huge] = ["é".repeat(300), "x".repeat(9_000), "x".repeat(24_000), "x".repeat(70_000)];
  // A little of everything, or more code than one last request has room for.
  const listeners = [fc.array(fc.constantFrom("tap", "tap", "tap", small, big, lonely, huge), { maxLength: 40 }), fc.array(fc.constantFrom("tap", small, big, big, big), { minLength: 8, maxLength: 20 })] as const;
  let late = 0;
  await fc.assert(fc.asyncProperty(fc.oneof(...listeners), fc.integer({ min: 0, max: 350 }), fc.constantFrom([0, 0], [5_000, 0], [5_000, 8_000]), async (some, taps, [one, closing]) => {
    const time = clockwork();
    const data = newSession("abcdefghijklmnop", 0);
    let [open, left] = [true, 64 * 1024];
    const received = new Set<number>();
    const client = new SessionClient("https://example.test", data.id, {
      ...time,
      fetch: async (_url, init) => {
        const size = new TextEncoder().encode(String(init!.body)).length;
        if (init!.keepalive && size > left) throw new TypeError("over the keepalive quota");
        if (init!.keepalive) left -= size;
        const takes = open ? one : closing;
        if (takes) await new Promise<void>((resolve) => time.setTimeout(resolve, takes!));
        if (init!.keepalive) left += size;
        else if (!open) throw new TypeError("the frame is gone");
        const { events, client: player } = JSON.parse(String(init!.body));
        for (const { cycle } of events) received.add(cycle);
        ingestWidgetBatch(data, events, time.now(), player);
        return { ok: true, status: 200, json: async () => ({}) } as Response;
      },
      clock: () => ({ cycle: 0, cps: 0.5, state: "playing" }),
      apply: async () => ({ ok: true, cycle: 0 }),
    });
    const happened: { cycle: number; size: number }[] = [];
    for (const what of [...some, ...Array<string>(taps).fill("tap")]) {
      const cycle = happened.length;
      if (what === "tap") client.log({ t: "tap", cycle, x: 0, y: 0 });
      else client.log({ t: "edit", cycle, code: what, chars: what.length }, true);
      happened.push({ cycle, size: new TextEncoder().encode(what).length + 90 });
      if (cycle === 0) await time.settle();
    }
    open = false;
    client.stop();
    await time.run(60_000);
    const logged = data.events.map((e) => (e as { cycle: number }).cycle);
    // Whatever reached the server is in the log, once. (What had to be left out of the last request may come after it.)
    expect([...logged].sort((a, b) => a - b)).toEqual([...received].sort((a, b) => a - b));
    if (logged.some((cycle, i) => cycle < logged[i - 1]!)) late++;
    // All of it, when there is room beside what was already on its way; and always the last thing that is not a page of code.
    if (happened.reduce((sum, e) => sum + e.size, 0) < 40_000) expect(logged, `of ${happened.map((e) => e.size)}${one ? `, taking ${one} and ${closing}` : ""}: ${happened.map((e) => e.cycle).filter((c) => !logged.includes(c))}`).toEqual(happened.map((e) => e.cycle));
    const last = happened.findLast((e) => e.size < 10_000);
    if (last) expect(logged).toContain(last.cycle);
  // One edit too big to go on without its frame, and nothing after it: chance hardly ever comes up with that.
  }), { numRuns: 500, examples: [[[lonely], 0, [5_000, 0]], [[lonely, "tap"], 0, [5_000, 0]]] });
  // The last request overtook the one before it, and had left some of that out: this really happened here.
  expect(late).toBeGreaterThan(15);
});
