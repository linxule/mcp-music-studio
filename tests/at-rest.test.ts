// A player that nobody sees or hears is only its page. Run through every short sequence of what can happen to one.
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { atRest, watchSight } from "../src/at-rest";
import { everySequence, LONG } from "./exhaustive/every";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

/** The clock of the sound, as a browser has it: it tells later that it goes or stands. */
class Clock extends EventTarget {
  state = "suspended";
  currentTime = 0;
  private is(state: string) { setTimeout(() => { if (this.state === state) return; this.state = state; if (state === "running") this.currentTime = 1; this.dispatchEvent(new Event("statechange")); }, 5); }
  suspend() { this.is("suspended"); }
  resume() { this.is("running"); }
}
const RINGS_MS = 4000;

/** A player: it plays when somebody presses, and rings on for a while after it was stopped. */
function player() {
  const clock = new Clock(), told: (() => void)[] = [], did: string[] = [];
  let away = false, plays = false, rings = 0, wrong = "";
  const sounds = () => clock.state === "running" && (plays || Date.now() < rings);
  vi.stubGlobal("AnalyserNode", class { constructor(readonly context: Clock) {} getFloatTimeDomainData(heard: Float32Array) { heard[100] = sounds() ? 0.1 : 0; } });
  const rest = atRest({
    sight: { get away() { return away; }, onTurn: (tell) => (told.push(tell), () => {}) },
    context: () => clock as unknown as AudioContext,
    out: () => ({ context: clock, connect() {} }) as unknown as AudioNode,
    plays: () => plays,
    leave() { did.push("leave"); if (!away || sounds() || (plays && clock.currentTime)) wrong ||= "it lets go of what somebody sees or hears"; },
    back() { did.push("back"); if (away) wrong ||= "it comes back for nobody"; },
  });
  const turn = (now: boolean) => { if (away === now) return; away = now; for (const tell of told) tell(); };
  return {
    clock, did, get wrong() { return wrong; }, get away() { return away; }, get plays() { return plays; },
    scrollAway: () => turn(true),
    lookAgain: () => turn(false),
    /** What a press does in both players: the clock goes, and then it plays. */
    press() { rest(); clock.resume(); plays = true; rest(); },
    stop() { if (plays && clock.state === "running") rings = Date.now() + RINGS_MS; plays = false; rest(); },
    /** A key on the Stage: it sounds, and nothing plays. */
    strike() { rest(); clock.resume(); rings = Date.now() + RINGS_MS; },
    /** The tool was called, and the browser lets nobody hear it. */
    unheard() { plays = true; rest(); },
    async pass(ms: number) {
      for (let t = 0; t < ms; t += 250) {
        const heard = sounds();
        await vi.advanceTimersByTimeAsync(250);
        if (heard && (plays || Date.now() < rings) && clock.state !== "running") wrong ||= "it falls silent in the middle of a sound";
      }
    },
  };
}

type Step = "scrollAway" | "lookAgain" | "press" | "stop" | "strike" | "unheard" | "a moment" | "a while";
it("nothing is lost that somebody sees or hears, and all else is given back and stands still: every sequence of 4", LONG, async () => {
  for (const steps of everySequence<Step>(["scrollAway", "lookAgain", "press", "stop", "strike", "a moment", "a while"], 4)) {
    // Shorter ones are the beginnings of these.
    if (steps.length < 4) continue;
    const p = player(), why = steps.join(", ");
    p.unheard();
    for (const step of steps) step === "a moment" ? await p.pass(1500) : step === "a while" ? await p.pass(20_000) : p[step]();
    await p.pass(25_000);
    expect(p.wrong, why).toBe("");
    const heard = p.plays && p.clock.state === "running";
    // A piece that was pressed plays on, wherever its player is. Nobody asks again and again whether a clock goes. It stands where
    // nobody looks, and goes on where somebody does: WebKit needs a second to set going one that has stood for half a minute.
    if (steps.lastIndexOf("press") > steps.lastIndexOf("stop")) expect(heard, why).toBe(true);
    if (!heard) expect([p.clock.state, vi.getTimerCount()], why).toEqual([!p.away && p.clock.currentTime ? "running" : "suspended", 0]);
    if (p.away) { if (!heard) expect(p.did.at(-1), why).toBe("leave"); } else if (!heard) expect(p.did.at(-1), why).not.toBe("leave");
  }
});

it("keeps what it needs when the system stops the music for a telephone call, wherever its page is meanwhile", async () => {
  for (const [away, back] of [[true, true], [false, true], [true, false]]) {
    const p = player();
    p.press();
    await p.pass(5000);
    p.clock.suspend();
    if (away) p.scrollAway();
    vi.advanceTimersByTime(20_000);
    if (back) p.lookAgain();
    vi.advanceTimersByTime(1000);
    p.clock.resume();
    vi.advanceTimersByTime(1000);
    expect([p.did.includes("leave"), p.clock.state, p.wrong]).toEqual([false, "running", ""]);
  }
});

it("whoever was made out of sight gets ready as soon as somebody looks, and nobody does who is only scrolled past", async () => {
  const p = player();
  p.scrollAway();
  await p.pass(1500);
  p.lookAgain();
  p.scrollAway();
  await p.pass(1500);
  expect(p.did).not.toContain("back");
  p.lookAgain();
  await p.pass(1500);
  expect(p.did).toEqual(["back"]);
});

it("knows that a page is not seen when its tab is behind another or its frame is out of the window, and says so once", () => {
  let frame!: (seen: { isIntersecting: boolean }[]) => void;
  const page = Object.assign(new EventTarget(), { hidden: false, documentElement: {} }), said: boolean[] = [];
  vi.stubGlobal("document", page);
  vi.stubGlobal("IntersectionObserver", class { constructor(tell: typeof frame) { frame = tell; } observe() {} });
  const sight = watchSight(), end = sight.onTurn(() => said.push(sight.away)), tab = (hidden: boolean) => { page.hidden = hidden; page.dispatchEvent(new Event("visibilitychange")); };
  frame([{ isIntersecting: true }]);
  frame([{ isIntersecting: true }, { isIntersecting: false }]);
  tab(true);
  tab(false);
  expect([sight.away, said]).toEqual([true, [true]]);
  frame([{ isIntersecting: true }]);
  tab(true);
  expect(said).toEqual([true, false, true]);
  end();
  tab(false);
  expect(said).toHaveLength(3);
});
