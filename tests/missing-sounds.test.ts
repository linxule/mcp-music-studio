// What the player says of sounds that nobody hears: the page shows how it is now, the model hears each thing once, and a player that has stopped says nothing.
import fc from "fast-check";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cancelMissingSoundReport, initMissingSounds, noteFetchedSound, noteMissingSound, noteProblem, noteUnfetchedSound, resetMissingSounds, stopMissingSounds } from "../src/strudel-app/missing-sounds";

let line: string, told: string[], playing: boolean;
beforeEach(() => {
  vi.useFakeTimers();
  line = ""; told = []; playing = true;
  initMissingSounds({ setStatus: (text, type) => { line = type === "error" ? text : ""; }, reportToModel: (text) => void told.push(text), playing: () => playing, calm: () => { line = ""; } });
  resetMissingSounds();
});
afterEach(() => { cancelMissingSoundReport(); vi.useRealTimers(); });
const pass = () => vi.advanceTimersByTime(1000);
/** As the page does it. */
const stop = () => { playing = false; if (stopMissingSounds()) line = ""; };

describe("a sound that nobody hears", () => {
  it("is said with the others, and once: the page keeps all of them, the model gets the news", () => {
    noteUnfetchedSound("bd"); noteMissingSound("nosuch"); noteUnfetchedSound("bd");
    pass();
    expect(line).toBe("Playing — sound not found: nosuch; could not be fetched, so silent: bd");
    noteUnfetchedSound("sd"); noteUnfetchedSound("bd");
    pass();
    expect(line).toBe("Playing — sound not found: nosuch; could not be fetched, so silent: bd, sd");
    expect(told).toHaveLength(2);
    expect(told[1]).toContain("fetched: sd.");
    expect(told[1]).not.toContain("bd");
  });

  it("that comes after all is taken off the line, and the model hears it once", () => {
    noteUnfetchedSound("bd"); noteUnfetchedSound("sd");
    pass();
    noteFetchedSound("bd"); noteFetchedSound("bd");
    pass();
    expect(line).toBe("Playing — could not be fetched, so silent: sd");
    expect(told.at(-1)).toBe("Strudel widget: these sounds could be fetched after all, and are heard from now on: bd.");
    noteFetchedSound("sd");
    pass();
    expect([line, told.length]).toEqual(["", 3]);
  });

  it("that comes before anybody was told is not mentioned", () => {
    noteUnfetchedSound("bd"); noteFetchedSound("bd");
    pass();
    expect([line, told]).toEqual(["", []]);
  });

  it("is no matter once the music has stopped, whether it was about to be said or stands there", () => {
    noteUnfetchedSound("bd");
    stop();
    pass();
    expect([line, told]).toEqual(["", []]);
    playing = true;
    noteUnfetchedSound("bd");
    pass();
    noteFetchedSound("bd");
    stop();
    expect([line, told.length]).toEqual(["", 1]);
    playing = true;
    noteUnfetchedSound("bd"); noteProblem("no such thing");
    pass();
    stop();
    expect(line).toBe("no such thing");
    noteUnfetchedSound("sd");
    pass();
    expect([line, told.length]).toEqual(["no such thing", 2]);
  });

  it("whatever happens, and in whatever order", () => {
    const names = ["bd", "sd", "hh"], event = fc.oneof({ weight: 5, arbitrary: fc.tuple(fc.constantFrom("lost", "found"), fc.constantFrom(...names)) }, { weight: 3, arbitrary: fc.constant(["pass", ""] as const) }, { weight: 1, arbitrary: fc.constantFrom(["stop", ""] as const, ["run", ""] as const) });
    fc.assert(fc.property(fc.array(event, { maxLength: 30 }), (events) => {
      playing = true; line = ""; told.length = 0;
      resetMissingSounds();
      let silent = new Set<string>(), reports = 0;
      for (const [what, name] of [...events, ["pass", ""] as const]) {
        if (what === "lost") { noteUnfetchedSound(name); if (playing) silent.add(name); }
        else if (what === "found") { noteFetchedSound(name); silent.delete(name); }
        else if (what === "stop") { stop(); silent = new Set(); }
        else if (what === "run") { playing = true; line = ""; resetMissingSounds(); silent = new Set(); reports = told.length; }
        else {
          pass();
          // After five reports of one run nothing new is said; what was said is still put right.
          if (told.slice(reports).filter((text) => text.includes("could not be")).length < 5) expect(new Set(/silent: (.*)$/.exec(line)?.[1]!.split(", "))).toEqual(silent);
          expect(playing || line === "").toBe(true);
          expect(told.every((text) => /: \S/.test(text))).toBe(true);
        }
      }
    }), { numRuns: 1000, examples: [[[["lost", "hh"], ["pass", ""], ["found", "hh"], ["stop", ""]]]] });
  });
});
