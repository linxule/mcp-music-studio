/**
 * Property-based tests for harmony analysis, Strudel scale validation,
 * and enharmonic invariance.
 *
 * Historical bug-fix commits covered:
 * - 94422ee: emit real tonal scale names from scale-for-chord
 * - ecdb870: lydian / lydian augmented for altered major sevenths
 * - 1891878: analyze-harmony emits code Strudel can play
 */
import fc from "fast-check";
import { Chord, ChordType, Note } from "tonal";
import { describe, expect, it } from "vitest";
import strudelScaleFixture from "../fixtures/strudel-scale-names.json";
import {
  analyzeHarmonyResult,
  IREAL_VOICING_SUFFIXES,
  irealChordSymbol,
} from "../../src/shared/harmony";
import { buildAnalyzeHarmonyResult } from "../../src/shared/tool-defs";

const STRUDEL_SCALE_NAMES = new Set<string>(strudelScaleFixture.names);

const ROOTS = [
  "C",
  "C#",
  "Db",
  "D",
  "D#",
  "Eb",
  "E",
  "F",
  "F#",
  "Gb",
  "G",
  "G#",
  "Ab",
  "A",
  "A#",
  "Bb",
  "B",
] as const;

const CHORD_QUALITIES = [
  "",
  "m",
  "7",
  "maj7",
  "m7",
  "m7b5",
  "dim7",
  "dim",
  "aug",
  "sus4",
  "sus2",
  "6",
  "m6",
  "9",
  "maj9",
  "m9",
  "maj7#5",
  "maj7#11",
  "7alt",
  "7b9",
  "7#9",
  "7#11",
  "7b13",
  "mMaj7",
] as const;

const ENHARMONIC_PAIRS: ReadonlyArray<readonly [string, string]> = [
  ["C#", "Db"],
  ["D#", "Eb"],
  ["F#", "Gb"],
  ["G#", "Ab"],
  ["A#", "Bb"],
];

const CHORD_FORMS = ["", "m", "7", "maj7", "m7", "m7b5", "dim7"] as const;

describe("harmony scale-for-chord & Strudel scale fixture properties", () => {
  it("every scale name emitted by scale-for-chord exists in tests/fixtures/strudel-scale-names.json", () => {
    fc.assert(
      fc.property(
        fc.array(
          fc.tuple(fc.constantFrom(...ROOTS), fc.constantFrom(...CHORD_QUALITIES)).map(
            ([r, q]) => `${r}${q}`,
          ),
          { minLength: 1, maxLength: 4 },
        ),
        (chords) => {
          const res = analyzeHarmonyResult({ task: "scale-for-chord", chords });
          expect(res.ok).toBe(true);
          const toolRes = buildAnalyzeHarmonyResult({ task: "scale-for-chord", chords });
          expect(toolRes.isError).toBeUndefined();

          const scaleCalls = [...res.text.matchAll(/\.scale\("([^"]+)"\)/g)];
          expect(scaleCalls.length).toBe(chords.length);
          for (const m of scaleCalls) {
            const arg = m[1]!;
            const colon = arg.indexOf(":");
            expect(colon).toBeGreaterThan(0);
            const scalePart = arg.slice(colon + 1);
            // Strudel maps "C4:lydian:augmented" to "lydian augmented"
            const spaceName = scalePart.replace(/:/g, " ");
            expect(STRUDEL_SCALE_NAMES.has(spaceName)).toBe(true);
          }
        },
      ),
      { numRuns: 200 },
    );
  });

  it("irealChordSymbol only emits suffixes present in IREAL_VOICING_SUFFIXES", () => {
    fc.assert(
      fc.property(
        fc.constantFrom(...ROOTS),
        fc.constantFrom(...CHORD_QUALITIES),
        (root, qual) => {
          const sym = irealChordSymbol(`${root}${qual}`);
          if (sym === null) return;
          // Strip root (letter + optional accidentals) and optional /bass
          const main = sym.split("/")[0]!;
          const m = /^[A-G][b#]*(.*)$/.exec(main);
          expect(m).not.toBeNull();
          expect(IREAL_VOICING_SUFFIXES.has(m![1]!)).toBe(true);
        },
      ),
      { numRuns: 200 },
    );
  });
});

describe("harmony enharmonic invariance properties", () => {
  it("detect-key returns identical tonic chroma and mode across enharmonic chord respellings", () => {
    fc.assert(
      fc.property(
        fc.array(
          fc.tuple(
            fc.constantFrom(...ENHARMONIC_PAIRS),
            fc.constantFrom(...CHORD_FORMS),
          ),
          { minLength: 1, maxLength: 4 },
        ),
        (items) => {
          const sharpChords = items.map(([pair, q]) => `${pair[0]}${q}`);
          const flatChords = items.map(([pair, q]) => `${pair[1]}${q}`);

          const resSharp = analyzeHarmonyResult({ task: "detect-key", chords: sharpChords });
          const resFlat = analyzeHarmonyResult({ task: "detect-key", chords: flatChords });
          expect(resSharp.ok).toBe(true);
          expect(resFlat.ok).toBe(true);

          const m1 = /^Best key:\s+([A-G][b#]?)\s+(major|minor)/.exec(resSharp.text);
          const m2 = /^Best key:\s+([A-G][b#]?)\s+(major|minor)/.exec(resFlat.text);
          expect(m1).not.toBeNull();
          expect(m2).not.toBeNull();
          expect(Note.chroma(m1![1]!)).toBe(Note.chroma(m2![1]!));
          expect(m1![2]).toBe(m2![2]);
        },
      ),
      { numRuns: 150 },
    );
  });

  it("detect-chord produces identical pitch-class sets across enharmonic note respellings", () => {
    fc.assert(
      fc.property(
        fc.array(
          fc.tuple(
            fc.constantFrom(...ENHARMONIC_PAIRS),
            fc.integer({ min: 3, max: 5 }),
          ),
          { minLength: 3, maxLength: 4 },
        ),
        (items) => {
          // Deduplicate pitch classes so Chord.detect sees at least 2 distinct pitch classes
          const sharpNotes = items.map(([pair, oct]) => `${pair[0]}${oct}`);
          const flatNotes = items.map(([pair, oct]) => `${pair[1]}${oct}`);
          const distinctChromas = new Set(sharpNotes.map((n) => Note.chroma(n)));
          if (distinctChromas.size < 2) return;

          const r1 = analyzeHarmonyResult({ task: "detect-chord", notes: sharpNotes });
          const r2 = analyzeHarmonyResult({ task: "detect-chord", notes: flatNotes });
          expect(r1.ok).toBe(true);
          expect(r2.ok).toBe(true);

          const head1 = r1.text.split("\n")[0]!;
          const head2 = r2.text.split("\n")[0]!;
          if (head1.startsWith("No standard chord")) {
            expect(head2.startsWith("No standard chord")).toBe(true);
          } else {
            const sym1 = head1.split(" ")[0]!;
            const sym2 = head2.split(" ")[0]!;
            const c1 = Chord.get(sym1);
            const c2 = Chord.get(sym2);
            const set1 = new Set(c1.notes.map((n) => Note.chroma(n)));
            const set2 = new Set(c2.notes.map((n) => Note.chroma(n)));
            expect(set1).toEqual(set2);
          }
        },
      ),
      { numRuns: 150 },
    );
  });
});

describe("the scale offered for a chord", () => {
  // Every chord type tonal knows, at every root: a finite list, so all of it.
  const answers = ChordType.all().flatMap((type) => ROOTS.map((root) => `${root}${type.aliases[0]}`)).map((symbol) => {
    const { ok, text } = analyzeHarmonyResult({ task: "scale-for-chord", chords: [symbol] });
    const [, name, notes] = /→ \S+ ([^:]+): (.+)/.exec(text) ?? [];
    return { symbol, ok, name: name!, notes: notes?.split(" ") ?? [], steps: /n\("([^"]+)"\)/.exec(text)![1]!, code: /\.scale\("([^"]+)"\)/.exec(text)![1]! };
  });
  const chromas = (notes: readonly string[]) => new Set(notes.map((n) => Note.chroma(n)));

  it("contains every note the chord names", () => {
    const missing = answers.flatMap(({ symbol, name, notes }) => {
      const chord = Chord.get(symbol);
      const scale = chromas(notes);
      const fifth = Note.chroma(Note.transpose(chord.tonic!, "5P"));
      const lost = chord.notes.filter((n) => !scale.has(Note.chroma(n)) && !(name === "altered" && Note.chroma(n) === fifth));
      return lost.length ? [`${symbol} → ${name} lacks ${lost}`] : [];
    });
    expect(answers.length).toBeGreaterThan(1900);
    expect(answers.every((a) => a.ok)).toBe(true);
    expect(missing).toEqual([]);
  });

  it("sounds the same notes in Strudel, which brings its own theory library", async () => {
    const { mini } = await import("@strudel/mini");
    const { n } = await import("@strudel/core");
    await import("@strudel/tonal");
    const seen = new Set<string>();
    for (const { code, steps, notes, name } of answers.filter((a) => a.code.startsWith("C:"))) {
      if (seen.has(name)) continue;
      seen.add(name);
      const haps = n(mini(steps)).scale(mini(code)).firstCycle();
      expect(chromas(haps.map((h: { value: { note: string } }) => h.value.note)), code).toEqual(chromas(notes));
    }
    expect(seen.size).toBeGreaterThan(15);
  });
});
