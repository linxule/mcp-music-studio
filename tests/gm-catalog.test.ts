import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  GM_CATALOG,
  GM_DRUMS,
  GM_DRUM_NAMES,
  GM_FOLDERS,
  GM_INSTRUMENTS,
  GM_KIT,
  GM_PROGRAM_SOUNDS,
} from "../src/core/gm-catalog";
import {
  GM_INSTRUMENTS as MUSIC_LOGIC_GM_INSTRUMENTS,
  INSTRUMENTS as MUSIC_LOGIC_INSTRUMENTS,
  instrumentNamed,
} from "../src/music-logic";
import {
  DRUMS as SOUND_DRUMS,
  DRUM_NAMES as SOUND_DRUM_NAMES,
  GM_FOLDERS as SOUND_GM_FOLDERS,
  KIT as SOUND_KIT,
} from "../src/sound/gm";
import { GM_PROGRAM_SOUNDS as SHARED_GM_PROGRAM_SOUNDS } from "../src/shared/gm-sounds";
import {
  INSTRUMENTS as RAW_RECORDED_INSTRUMENTS,
  RECORDED_INSTRUMENTS,
} from "../src/strudel/instrument-names";
import {
  INSTRUMENTS as RAW_STAGE_INSTRUMENTS,
  STAGE_INSTRUMENTS,
} from "../src/stage/instruments";
import { fnv1a32 } from "../src/shared/safe-json";
import { ttsSampleName } from "../src/shared/tts";

/**
 * All 24 General MIDI programs where Strudel's soundfont identifier differs
 * from `gm_${soundfontSlug}`.
 */
const EXPECTED_STRUDEL_OVERRIDES: Readonly<Record<number, string>> = {
  0: "gm_piano",
  1: "gm_piano",
  2: "gm_piano",
  3: "gm_piano",
  4: "gm_epiano1",
  5: "gm_epiano2",
  23: "gm_bandoneon",
  88: "gm_pad_new_age",
  89: "gm_pad_warm",
  90: "gm_pad_poly",
  91: "gm_pad_choir",
  92: "gm_pad_bowed",
  93: "gm_pad_metallic",
  94: "gm_pad_halo",
  95: "gm_pad_sweep",
  96: "gm_fx_rain",
  97: "gm_fx_soundtrack",
  98: "gm_fx_crystal",
  99: "gm_fx_atmosphere",
  100: "gm_fx_brightness",
  101: "gm_fx_goblins",
  102: "gm_fx_echoes",
  103: "gm_fx_sci_fi",
  124: "gm_telephone",
};

describe("src/core/gm-catalog", () => {
  it("lists all 128 melodic GM programs (0..127) in exact program order with unique display names and slugs", () => {
    expect(GM_CATALOG).toHaveLength(128);
    for (let i = 0; i < 128; i++) {
      const entry = GM_CATALOG[i]!;
      expect(entry.program).toBe(i);
      expect(entry.displayName.length).toBeGreaterThan(0);
      expect(entry.soundfontSlug).toMatch(/^[a-z0-9_]+$/);
      expect(entry.strudelSound).toMatch(/^gm_[a-z0-9_]+$/);
    }

    expect(new Set(GM_CATALOG.map((e) => e.program)).size).toBe(128);
    expect(new Set(GM_CATALOG.map((e) => e.displayName)).size).toBe(128);
    expect(new Set(GM_CATALOG.map((e) => e.soundfontSlug)).size).toBe(128);
    expect(GM_CATALOG.some((e) => e.soundfontSlug === "percussion")).toBe(false);
  });

  it("preserves all 24 custom Strudel gm_* spellings and matches the pinned Strudel sound bundle", () => {
    expect(Object.keys(EXPECTED_STRUDEL_OVERRIDES)).toHaveLength(24);

    const actualOverrides: Record<number, string> = {};
    for (const entry of GM_CATALOG) {
      if (entry.strudelSound !== `gm_${entry.soundfontSlug}`) {
        actualOverrides[entry.program] = entry.strudelSound;
      }
    }
    expect(actualOverrides).toEqual(EXPECTED_STRUDEL_OVERRIDES);

    // Programs 0..3 share gm_piano; the remaining 124 programs have 124 distinct gm_* names.
    expect(new Set(GM_PROGRAM_SOUNDS).size).toBe(125);
    expect(GM_PROGRAM_SOUNDS.slice(0, 4)).toEqual([
      "gm_piano",
      "gm_piano",
      "gm_piano",
      "gm_piano",
    ]);
    expect(new Set(GM_PROGRAM_SOUNDS.slice(4)).size).toBe(124);
    expect(GM_PROGRAM_SOUNDS.slice(4)).not.toContain("gm_piano");

    const strudelSoundsPath = fileURLToPath(
      new URL("../src/shared/data/strudel-sounds.json", import.meta.url),
    );
    const bundledGm = new Set(
      (JSON.parse(readFileSync(strudelSoundsPath, "utf8")) as { gm: string[] }).gm,
    );
    for (const entry of GM_CATALOG) {
      expect(
        bundledGm.has(entry.strudelSound),
        `program ${entry.program} (${entry.displayName}) -> ${entry.strudelSound}`,
      ).toBe(true);
    }
  });

  it("defines program 128 as the General MIDI drum kit with its [28, 87] key span, 47 standard drum names, and percussion folder", () => {
    expect(GM_DRUMS).toBe(128);
    expect(GM_KIT).toEqual([28, 87]);
    expect(GM_DRUM_NAMES).toHaveLength(47);
    expect(new Set(GM_DRUM_NAMES).size).toBe(47);
    expect(GM_DRUM_NAMES[0]).toBe("acoustic-bass-drum"); // MIDI key 35
    expect(GM_DRUM_NAMES[46]).toBe("open-triangle"); // MIDI key 81

    expect(GM_FOLDERS).toHaveLength(129);
    expect(GM_FOLDERS.slice(0, 128)).toEqual(GM_CATALOG.map((e) => e.soundfontSlug));
    expect(GM_FOLDERS[GM_DRUMS]).toBe("percussion");
  });

  it("keeps exact backward-compatible derivations in music-logic, sound/gm, shared/gm-sounds, strudel/instrument-names, and stage/instruments", () => {
    expect(MUSIC_LOGIC_INSTRUMENTS).toBe(GM_INSTRUMENTS);
    expect(MUSIC_LOGIC_GM_INSTRUMENTS).toBe(GM_INSTRUMENTS);
    expect(Object.entries(MUSIC_LOGIC_INSTRUMENTS)).toEqual(
      GM_CATALOG.map((e) => [e.displayName, e.program]),
    );
    for (const entry of GM_CATALOG) {
      expect(instrumentNamed(entry.program)).toBe(entry.displayName);
    }

    expect(SOUND_DRUMS).toBe(GM_DRUMS);
    expect(SOUND_KIT).toBe(GM_KIT);
    expect(SOUND_DRUM_NAMES).toBe(GM_DRUM_NAMES);
    expect(SOUND_GM_FOLDERS).toBe(GM_FOLDERS);

    expect(SHARED_GM_PROGRAM_SOUNDS).toBe(GM_PROGRAM_SOUNDS);
    expect(SHARED_GM_PROGRAM_SOUNDS).toEqual(GM_CATALOG.map((e) => e.strudelSound));

    expect(RECORDED_INSTRUMENTS).toBe(RAW_RECORDED_INSTRUMENTS);
    expect(RECORDED_INSTRUMENTS.length).toBeGreaterThan(20);
    expect(STAGE_INSTRUMENTS).toBe(RAW_STAGE_INSTRUMENTS);
    expect(STAGE_INSTRUMENTS.length).toBeGreaterThan(30);
  });

  it("deduplicates ttsSampleName hashing onto fnv1a32 with identical uint32 hex output", () => {
    for (const [voice, text] of [
      ["luna", "still water runs deep"],
      ["orion", "hi. it is me."],
      ["zeus", "café — naïve résumé ♪"],
      ["athena", "x"],
    ] as const) {
      expect(ttsSampleName({ text, voice })).toBe(
        `say_${fnv1a32(`${voice}\u0000${text}`)}`,
      );
      expect(ttsSampleName({ text, voice })).toMatch(/^say_[0-9a-f]{8}$/);
    }
  });
});
