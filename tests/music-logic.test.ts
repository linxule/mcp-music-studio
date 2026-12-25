import { describe, expect, it } from "vitest";
import {
  DEFAULT_INSTRUMENT,
  DEFAULT_STYLE,
  DRUM_INTRO_MAX,
  INSTRUMENTS,
  SWING_MAX,
  SWING_STRAIGHT,
  findInstrument,
  injectTempoHeader,
  isSoundFontName,
  isStyleName,
  normalizeDrumIntro,
  normalizeSwing,
  prepareToolInput,
  resolveInvocationSettings,
} from "../src/music-logic";
import { ABC_GUIDES } from "../src/abc-guide";
import { GM_FOLDERS } from "../src/sound/gm";

const BASE_ABC = `X:1
T:Test Tune
M:4/4
L:1/4
K:C
C D E F |`;

describe("client music helpers", () => {
  it("resets instrument and style between tool invocations", () => {
    const firstInvocation = prepareToolInput({
      abcNotation: BASE_ABC,
      instrument: "alto sax",
      style: "jazz",
    });

    expect(firstInvocation.instrument).toBe("Alto Sax");
    expect(firstInvocation.style).toBe("jazz");

    const secondInvocation = prepareToolInput({
      abcNotation: BASE_ABC,
    });

    expect(secondInvocation.instrument).toBe(DEFAULT_INSTRUMENT);
    expect(secondInvocation.style).toBe(DEFAULT_STYLE);
  });

  it("replaces an existing Q header when tempo is provided", () => {
    const withTempoHeader = `X:1
T:Tempo Test
M:4/4
L:1/4
Q:1/4=90
K:C
C D E F |`;

    const prepared = prepareToolInput({
      abcNotation: withTempoHeader,
      tempo: 140,
    });

    expect(prepared.abcNotation).toContain("Q:1/4=140");
    expect(prepared.abcNotation).not.toContain("Q:1/4=90");
    expect(prepared.abcNotation?.match(/^Q:/gm)).toHaveLength(1);
  });

  it("injects the tempo header directly after the K line", () => {
    const injected = injectTempoHeader(BASE_ABC, { tempo: 128 });

    expect(injected).toContain("K:C\nQ:1/4=128\nC D E F |");
  });

  it("no longer emits %%MIDI transpose, which moved only the audio", () => {
    // `%%MIDI transpose` shifted the MIDI stream while the notation and K:
    // stayed put. Transposition is now a notation rewrite (transposeAbc).
    const injected = injectTempoHeader(BASE_ABC, { tempo: 128 });
    expect(injected).not.toContain("%%MIDI transpose");

    const prepared = prepareToolInput({ abcNotation: BASE_ABC, transpose: 3 });
    expect(prepared.abcNotation).not.toContain("%%MIDI transpose");
    // The shift is handed to the renderer instead of baked into the ABC here.
    expect(prepared.transpose).toBe(3);
  });

  it("supports fuzzy instrument matching for extracted helper tests", () => {
    expect(findInstrument("alto sax")).toBe("Alto Sax");
  });
});

// -----------------------------------------------------------------------------
// General MIDI instrument table
// -----------------------------------------------------------------------------
//
// The table used to hold 30 names while the tool description called it "the full
// list" and the guide printed all 128 — so "Banjo" silently played a piano.

describe("INSTRUMENTS covers General MIDI", () => {
  it("maps every GM program 0-127 exactly once", () => {
    const programs = Object.values(INSTRUMENTS);
    expect(programs.length).toBe(128);
    expect([...programs].sort((a, b) => a - b)).toEqual(
      Array.from({ length: 128 }, (_, i) => i),
    );
  });

  it("gives every name the recordings of that instrument", () => {
    const words = (name: string) => name.toLowerCase().replace(/[-()+]/g, "").split(/[ _]+/).filter(Boolean);
    for (const [name, program] of Object.entries(INSTRUMENTS)) {
      const [asked, played] = [words(name), words(GM_FOLDERS[program]!)];
      expect(asked.filter((w) => !played.includes(w)), `${name} plays ${GM_FOLDERS[program]}`).toEqual([]);
      expect(played.filter((w) => !asked.includes(w) && !/^\d$/.test(w)), `${name} plays ${GM_FOLDERS[program]}`).toEqual([]);
    }
  });

  it("keeps the historical names (saved widget selections must not break)", () => {
    for (const [name, program] of Object.entries({
      "Acoustic Grand Piano": 0,
      "Electric Piano": 4,
      "Church Organ": 19,
      "Acoustic Guitar (Nylon)": 24,
      "Electric Guitar (Clean)": 27,
      "String Ensemble": 48,
      "Alto Sax": 65,
      "Flute": 73,
      "Pan Flute": 75,
      "Steel Drums": 114,
    })) {
      expect(INSTRUMENTS[name]).toBe(program);
    }
  });

  it("the instruments guide lists all 128, as two tool descriptions promise", () => {
    const rows = [...ABC_GUIDES.instruments.matchAll(/(?:^|\| )(\d{1,3}) ([^|\n]+?)(?= \||\n)/gm)].map(([, program, name]) => [Number(program), name]);
    expect(rows).toEqual(Object.entries(INSTRUMENTS).map(([name, program]) => [program, name]).sort((a, b) => Number(a[0]) - Number(b[0])));
    expect(rows).toHaveLength(128);
  });

  it("resolves every name the instruments guide advertises", () => {
    // The guide topic lists "NN Name | NN Name" rows. An agent that reads the
    // guide and passes one of those names back must get that exact program.
    const rows = [...ABC_GUIDES.instruments.matchAll(/(?:^|\| )(\d{1,3}) ([^|\n]+)/gm)];
    expect(rows.length).toBeGreaterThan(50);
    for (const [, program, rawName] of rows) {
      const name = rawName!.trim();
      const resolved = findInstrument(name);
      expect(resolved, `guide name "${name}"`).toBeDefined();
      expect(INSTRUMENTS[resolved!], `guide name "${name}"`).toBe(Number(program));
    }
  });
});

describe("findInstrument", () => {
  it.each([
    ["banjo", "Banjo", 105],
    ["Banjo", "Banjo", 105],
    ["Sitar", "Sitar", 104],
    ["xylophone", "Xylophone", 13],
    ["kalimba", "Kalimba", 108],
    ["harpsichord", "Harpsichord", 6],
    // Fuzzy, but deterministic: the LOWEST GM program among the matches.
    ["sax", "Soprano Sax", 64],
    ["piano", "Acoustic Grand Piano", 0],
    ["slap bass", "Slap Bass 1", 36],
    // Alias for a program whose canonical key here is spelled differently.
    ["Electric Piano 1", "Electric Piano", 4],
    ["String Ensemble 1", "String Ensemble", 48],
    ["Hammond Organ", "Drawbar Organ", 16],
  ])("resolves %j to %s (GM %i)", (query, expected, program) => {
    expect(findInstrument(query as string)).toBe(expected);
    expect(INSTRUMENTS[expected as string]).toBe(program);
  });

  it("returns undefined rather than a silent piano for a non-instrument", () => {
    expect(findInstrument("kazoo")).toBeUndefined();
    expect(findInstrument("theremin")).toBeUndefined();
    expect(findInstrument("   ")).toBeUndefined();
  });
});

describe("resolveInvocationSettings surfaces the resolution", () => {
  it("says nothing when the name matched exactly", () => {
    const settings = resolveInvocationSettings({ instrument: "banjo" });
    expect(settings.instrument).toBe("Banjo");
    expect(settings.warning).toBeUndefined();
  });

  it("reports a fuzzy match", () => {
    const settings = resolveInvocationSettings({ instrument: "sax" });
    expect(settings.instrument).toBe("Soprano Sax");
    expect(settings.requestedInstrument).toBe("sax");
    expect(settings.warning).toContain("Soprano Sax");
    expect(settings.warning).toContain("GM program 64");
  });

  it("reports the fallback for an unknown name", () => {
    const settings = resolveInvocationSettings({ instrument: "kazoo" });
    expect(settings.instrument).toBe(DEFAULT_INSTRUMENT);
    expect(settings.requestedInstrument).toBe("kazoo");
    expect(settings.warning).toContain("Unknown instrument");
    expect(settings.warning).toContain("kazoo");
  });

  it("carries the resolution through prepareToolInput", () => {
    const prepared = prepareToolInput({ abcNotation: BASE_ABC, instrument: "kazoo" });
    expect(prepared.instrument).toBe(DEFAULT_INSTRUMENT);
    expect(prepared.warning).toContain("Unknown instrument");
  });
});

// -----------------------------------------------------------------------------
// swing
// -----------------------------------------------------------------------------
//
// abcjs's addSwing() (src/synth/create-synth.js) returns early for swing <= 50
// and clamps above 75, so the old 0-100 "33 = light swing" schema recommended
// values that did nothing at all. These tests pin the real contract.

describe("normalizeSwing", () => {
  it("treats the straight point and everything below it as no swing", () => {
    expect(normalizeSwing(SWING_STRAIGHT)).toBeUndefined();
    expect(normalizeSwing(49)).toBeUndefined();
    expect(normalizeSwing(33)).toBeUndefined();
    // The old schema's "0 = straight" callers keep working rather than
    // tripping a validation error.
    expect(normalizeSwing(0)).toBeUndefined();
    expect(normalizeSwing(-10)).toBeUndefined();
  });

  it("passes through what is really swing", () => {
    expect(normalizeSwing(51)).toBe(51);
    expect(normalizeSwing(60)).toBe(60); // 3:2
    expect(normalizeSwing(66)).toBe(66); // triplet
    expect(normalizeSwing(SWING_MAX)).toBe(SWING_MAX);
  });

  it("clamps above the maximum instead of rejecting", () => {
    expect(normalizeSwing(100)).toBe(SWING_MAX);
    expect(normalizeSwing(1000)).toBe(SWING_MAX);
  });

  it("ignores absent and non-finite values", () => {
    expect(normalizeSwing(undefined)).toBeUndefined();
    expect(normalizeSwing(Number.NaN)).toBeUndefined();
    expect(normalizeSwing(Number.POSITIVE_INFINITY)).toBeUndefined();
  });

  it("is left out of a prepared call unless it would be heard", () => {
    const swing = (value: number) => prepareToolInput({ abcNotation: BASE_ABC, swing: value }).swing;
    expect([swing(33), swing(66), swing(90)]).toEqual([undefined, 66, SWING_MAX]);
  });
});

// -----------------------------------------------------------------------------
// drumIntro
// -----------------------------------------------------------------------------

describe("normalizeDrumIntro", () => {
  it("drops zero and negatives, which mean no count-in", () => {
    expect(normalizeDrumIntro(0)).toBeUndefined();
    expect(normalizeDrumIntro(-2)).toBeUndefined();
    expect(normalizeDrumIntro(undefined)).toBeUndefined();
    expect(normalizeDrumIntro(Number.NaN)).toBeUndefined();
  });

  it("keeps whole bars and clamps at the maximum", () => {
    expect(normalizeDrumIntro(1)).toBe(1);
    expect(normalizeDrumIntro(2)).toBe(2);
    expect(normalizeDrumIntro(2.9)).toBe(2);
    expect(normalizeDrumIntro(99)).toBe(DRUM_INTRO_MAX);
  });

  it("is left out of a prepared call when there is none", () => {
    const countIn = (value: number) => prepareToolInput({ abcNotation: BASE_ABC, drumIntro: value }).countIn;
    expect([countIn(2), countIn(0)]).toEqual([2, undefined]);
  });
});

// =============================================================================
// Codex review #17 — a user-supplied string must never index an object through
// its prototype.
//
// Repro before the fix: `INSTRUMENT_ALIASES["constructor"]` resolved through
// Object.prototype to the `Object` constructor, and findInstrument returned it
// as if it were an instrument name. resolveInvocationSettings then called
// `.toLowerCase()` on a function and threw
// `TypeError: instrument.toLowerCase is not a function` — a nonsense
// instrument name became a crash instead of the honest "no such instrument".
// =============================================================================

describe("prototype keys are not instruments (Codex #17)", () => {
  const PROTOTYPE_KEYS = [
    "constructor",
    "Constructor",
    "toString",
    "hasOwnProperty",
    "valueOf",
    "isPrototypeOf",
  ];

  it("findInstrument never returns an inherited property", () => {
    for (const key of PROTOTYPE_KEYS) {
      const found = findInstrument(key);
      expect(typeof found === "undefined" || typeof found === "string").toBe(
        true,
      );
      if (typeof found === "string") {
        expect(Object.hasOwn(INSTRUMENTS, found)).toBe(true);
      }
    }
  });

  it("resolveInvocationSettings survives them instead of throwing", () => {
    for (const key of PROTOTYPE_KEYS) {
      const settings = resolveInvocationSettings({ instrument: key });
      expect(typeof settings.instrument).toBe("string");
      expect(Object.hasOwn(INSTRUMENTS, settings.instrument)).toBe(true);
    }
  });

  it("isStyleName and isSoundFontName reject them", () => {
    for (const key of PROTOTYPE_KEYS) {
      expect(isStyleName(key)).toBe(false);
      expect(isSoundFontName(key)).toBe(false);
    }
  });

  it("prepareToolInput keeps a usable style/instrument for them", () => {
    const prepared = prepareToolInput({
      abcNotation: BASE_ABC,
      instrument: "constructor",
      style: "toString",
    });
    expect(Object.hasOwn(INSTRUMENTS, prepared.instrument)).toBe(true);
    expect(prepared.style).toBe(DEFAULT_STYLE);
  });
});
