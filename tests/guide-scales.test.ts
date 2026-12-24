import { describe, expect, it } from "vitest";
import { Scale } from "tonal";
import strudelScales from "./fixtures/strudel-scale-names.json";
import { STRUDEL_GUIDES } from "../src/strudel-guide";
import { ABC_GUIDES } from "../src/abc-guide";

/**
 * Every `.scale("...")` name in the guides must resolve in tonal.
 *
 * @strudel/tonal's getScale() is literally:
 *
 *   scaleName = scaleName.replaceAll(':', ' ');
 *   const scale = Scale.get(scaleName);
 *   if ((empty && isNote(scaleName)) || (empty && !tonic)) logger(...error);
 *   throw new Error(`Invalid scale name "${scaleName}"`);
 *
 * so a camel-case name such as "melodicMinor", "minPent", "wholetone",
 * "bebopMajor" or "hex" is NOT a scale — tonal returns an empty scale, the
 * pattern throws inside query, and the layer produces no notes at all.
 * Multi-word scales must be spelled with colons: "melodic:minor".
 */

/** The exact transform @strudel/tonal applies before Scale.get(). */
const toTonal = (name: string) => name.replaceAll(":", " ");

/**
 * Strudel is made with an older tonal than ours, so a name is only safe to
 * teach if BOTH accept it. scripts/sync-strudel.mjs writes down what that one knows.
 */
const bundleScaleNames = new Set(strudelScales.names as string[]);

/** Drop the tonic, leaving the scale type the way both tables spell it. */
const scaleTypeOf = (name: string) => {
  const parsed = Scale.get(toTonal(name));
  return parsed.type;
};

const isKnownScale = (name: string) => {
  const parsed = Scale.get(toTonal(name));
  if (parsed.empty) return false;
  // tonal renames a scale now and then and keeps the old name as an alias; Strudel's bundle has its own tonal.
  return [parsed.type, ...parsed.aliases].some((name) => bundleScaleNames.has(name));
};

const SCALE_CALL = /\.scale\(\s*(["'])([^"'\n]*)\1/g;

interface Mention {
  readonly where: string;
  readonly name: string;
}

function collectScales(): Mention[] {
  const out: Mention[] = [];
  for (const [source, guides] of [
    ["strudel", STRUDEL_GUIDES],
    ["abc", ABC_GUIDES],
  ] as const) {
    for (const [topic, text] of Object.entries(guides)) {
      for (const m of text.matchAll(SCALE_CALL)) {
        // strip mini-notation alternation: .scale("<C:major D:dorian>")
        for (const raw of m[2].replace(/[<>[\]{}]/g, " ").split(/\s+/)) {
          const name = raw.trim();
          if (name.length > 0) out.push({ where: `${source}:${topic}`, name });
        }
      }
    }
  }
  return out;
}

/** Scale names that topic `patterns` lists. These are what an agent actually copies from. */
const collectProseScaleNames = (): Mention[] =>
  STRUDEL_GUIDES.patterns.split("Scale names:")[1]!.split("\n\n")[0]!.split(/\s+/).filter((w) => /^[A-G]:/.test(w)).map((name) => ({ where: "strudel:patterns", name }));

const calls = collectScales();
const prose = collectProseScaleNames();

describe("guide scale names resolve in tonal", () => {
  it("finds .scale() calls in the guides", () => {
    expect(calls.length).toBeGreaterThan(3);
  });

  it("every .scale(\"...\") name is a real tonal scale", () => {
    const bad = calls.filter((m) => !isKnownScale(m.name)).map((m) => `${m.where}: ${m.name}`);
    expect([...new Set(bad)]).toEqual([]);
  });

  it("every scale name listed in prose is a real tonal scale", () => {
    expect(prose.length).toBeGreaterThan(20);
    const bad = prose.filter((m) => !isKnownScale(m.name)).map((m) => `${m.where}: ${m.name}`);
    expect([...new Set(bad)]).toEqual([]);
  });

  it("documents the camel-case names that silently produce no notes", () => {
    // Regression guard: these are the spellings the guide used to teach.
    for (const dead of [
      "minPent",
      "hex",
      "bebopMajor",
      "melodicMinor",
      "harmonicMinor",
      "whole",
      "wholetone",
      "neapolitan",
    ]) {
      expect(isKnownScale(dead), `${dead} unexpectedly resolves`).toBe(false);
    }
    // ...and their working spellings.
    for (const live of [
      "minor:pentatonic",
      "melodic:minor",
      "harmonic:minor",
      "whole:tone",
      "bebop:major",
      "half-whole:diminished",
    ]) {
      expect(isKnownScale(live), `${live} should resolve`).toBe(true);
    }
    // The dead spellings may still appear as explicit "do not use this"
    // callouts, but never inside a .scale() call — that is what `calls` covers.
    const inCalls = calls.map((m) => m.name);
    for (const dead of ["melodicMinor", "harmonicMinor", "bebopMajor", "minPent", "wholetone"]) {
      expect(inCalls).not.toContain(dead);
    }
  });

  it("a tonic with an octave still resolves (Strudel's C4:minor form)", () => {
    expect(isKnownScale("C4:minor")).toBe(true);
    expect(isKnownScale("C4:minor:pentatonic")).toBe(true);
    expect(scaleTypeOf("C4:whole:tone")).toBe("whole tone");
  });

  it("knows a scale by its new spelling, and by the one that Strudel 1.3.0 had", () => {
    expect(isKnownScale("neapolitan:major")).toBe(true);
    expect(bundleScaleNames.has("neapolitan major")).toBe(true);
    expect(bundleScaleNames.has("neopolitan major")).toBe(true);
  });
});
