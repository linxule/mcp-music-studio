/**
 * Property-based tests for ABC transposition, instrument/style prototype safety,
 * ABC -> Strudel conversion, and ABC tune description.
 *
 * Historical bug-fix commits covered:
 * - 3d219e8: protect grace notes, refuse keyless tunes, verify output (transposeAbcDetailed)
 * - 52bd294: swing range, real transposition, drumIntro, and title rendering
 * - cca61db: own-property lookups for user-supplied names (findInstrument, STYLE_PRESETS)
 * - 163f3bc: Z-rests, cross-bar tie accidentals, first mid-bar chord (convertAbcToStrudel)
 * - efa6070: describeAbc counts Z-rests and per-voice inline switches
 * - ab9f88c / 1d117cc / 1891878 / 482eb05 / 0c28276: GM programs & Strudel conversion
 */
import ABCJS from "abcjs";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { transposeAbcDetailed } from "../../src/abc-transpose";
import { describeAbc } from "../../src/abc-edit";
import {
  findInstrument,
  isStyleName,
  STYLE_PRESETS,
} from "../../src/music-logic";
import { convertAbcToStrudel } from "../../src/shared/abc-to-strudel";
import { staticCheckStrudel } from "../../src/shared/strudel-static-check";

const DIATONIC_BASE = [0, 2, 4, 5, 7, 9, 11] as const;
const LETTER_DEGREE: Record<string, number> = { c: 0, d: 1, e: 2, f: 3, g: 4, a: 5, b: 6 };
const ACC_OFFSET: Record<string, number> = {
  dblflat: -2,
  flat: -1,
  natural: 0,
  sharp: 1,
  dblsharp: 2,
};

function keyAccMap(accidentals: Array<{ acc?: string; note?: string }> | undefined): Map<number, number> {
  const m = new Map<number, number>();
  for (const a of accidentals ?? []) {
    const deg = a.note ? LETTER_DEGREE[a.note.toLowerCase()] : undefined;
    const off = a.acc ? ACC_OFFSET[a.acc] : undefined;
    if (deg !== undefined && off !== undefined && off !== 0) m.set(deg, off);
  }
  return m;
}

function extractTuneMidis(parsed: ABCJS.TuneObjectArray): {
  notes: number[];
  graces: number[];
} {
  const notes: number[] = [];
  const graces: number[] = [];
  for (const tune of parsed as unknown as Array<Record<string, any>>) {
    for (const line of (tune.lines as any[]) ?? []) {
      for (const staff of (line.staff as any[]) ?? []) {
        let keyAcc = keyAccMap(staff.key?.accidentals);
        for (const voice of (staff.voices as any[]) ?? []) {
          let measureAcc = new Map<number, number>();
          const toMidi = (p: Record<string, any>) => {
            const step = Number(p.pitch);
            const deg = ((step % 7) + 7) % 7;
            const oct = Math.floor(step / 7);
            if (typeof p.accidental === "string" && p.accidental in ACC_OFFSET) {
              measureAcc.set(step, ACC_OFFSET[p.accidental]!);
            }
            const acc = measureAcc.get(step) ?? keyAcc.get(deg) ?? 0;
            return 60 + oct * 12 + DIATONIC_BASE[deg]! + acc;
          };
          for (const el of voice as Array<Record<string, any>>) {
            if (el.el_type === "bar") {
              measureAcc = new Map<number, number>();
            } else if (el.el_type === "key") {
              keyAcc = keyAccMap(el.accidentals);
            }
            for (const g of (el.gracenotes as Array<Record<string, any>> | undefined) ?? []) {
              if (typeof g.pitch === "number") graces.push(toMidi(g));
            }
            for (const p of (el.pitches as Array<Record<string, any>> | undefined) ?? []) {
              if (typeof p.pitch === "number") notes.push(toMidi(p));
            }
          }
        }
      }
    }
  }
  return { notes, graces };
}

const MOVABLE_KEYS = ["C", "G", "F", "Db", "Gb", "D dorian"] as const;
const ALL_KEYS = [...MOVABLE_KEYS, "none"] as const;
const GM_PROGRAMS = [0, 1, 24, 32, 40, 56, 65, 73] as const;

const barTokenArb = fc.constantFrom(
  "C D E F",
  "^F G A B",
  "_B A G F",
  "[CEG]2 [DFA]2",
  "{^F}G A B c",
  "{AG}F E D C",
  '"Cmaj7"C2 E2',
  '"Dm7"D2 "G7"G2',
  "c2 z2",
);

const movableTuneArb = fc
  .record({
    key: fc.constantFrom(...MOVABLE_KEYS),
    inlineKey: fc.constantFrom(...MOVABLE_KEYS),
    useInlineKey: fc.boolean(),
    gm: fc.constantFrom(...GM_PROGRAMS),
    barsLine1: fc.array(barTokenArb, { minLength: 2, maxLength: 3 }),
    barsLine2: fc.array(barTokenArb, { minLength: 2, maxLength: 3 }),
    zRestBars: fc.integer({ min: 0, max: 3 }),
  })
  .map(({ key, inlineKey, useInlineKey, gm, barsLine1, barsLine2, zRestBars }) => {
    const zPart = zRestBars > 0 ? `Z${zRestBars} | ` : "";
    const inlinePart = useInlineKey ? `[K:${inlineKey}] ` : "";
    const abc = [
      "X:1",
      "T:Prop Tune",
      "M:4/4",
      "L:1/4",
      "Q:1/4=120",
      `%%MIDI program ${gm}`,
      `K:${key}`,
      `${barsLine1.join(" | ")} |`,
      `${zPart}${inlinePart}${barsLine2.join(" | ")} |`,
    ].join("\n");
    return { abc, expectedBars: barsLine1.length + zRestBars + barsLine2.length };
  });

describe("transposeAbcDetailed properties", () => {
  it("steps = 0 is exact identity with null warning", () => {
    fc.assert(
      fc.property(movableTuneArb, ({ abc }) => {
        const res = transposeAbcDetailed(abc, 0);
        expect(res.warning).toBeNull();
        expect(res.abc).toBe(abc);
      }),
      { numRuns: 60 },
    );
  });

  it("keyless tunes (K:none) always fall back to warning + %%MIDI transpose without mangling notation", () => {
    fc.assert(
      fc.property(
        fc.array(barTokenArb, { minLength: 2, maxLength: 4 }),
        fc.integer({ min: -12, max: 12 }).filter((n) => n !== 0),
        (bars, steps) => {
          const abc = `X:1\nM:4/4\nL:1/4\nK:none\n${bars.join(" | ")} |\n`;
          const res = transposeAbcDetailed(abc, steps);
          expect(res.warning).not.toBeNull();
          expect(res.abc).toContain(`%%MIDI transpose ${steps}`);
          // Original notes remain untouched after K:none
          expect(res.abc).toContain(bars.join(" | "));
        },
      ),
      { numRuns: 60 },
    );
  });

  it("movable-key multi-line tunes with grace groups, chords, and inline [K:...] shift every note and grace by exact steps or cleanly fall back", () => {
    fc.assert(
      fc.property(
        movableTuneArb,
        fc.integer({ min: -12, max: 12 }).filter((n) => n !== 0),
        (tune, steps) => {
          const before = ABCJS.parseOnly(tune.abc);
          const beforeMidis = extractTuneMidis(before);
          const beforeGraceGroups = (tune.abc.match(/\{[^}]*\}/g) ?? []).length;

          const res = transposeAbcDetailed(tune.abc, steps);
          const after = ABCJS.parseOnly(res.abc);
          expect(after.length).toBeGreaterThan(0);

          if (res.warning === null) {
            const afterMidis = extractTuneMidis(after);
            expect(afterMidis.notes).toEqual(beforeMidis.notes.map((m) => m + steps));
            expect(afterMidis.graces).toEqual(beforeMidis.graces.map((m) => m + steps));
            // Braces around grace groups are never dropped or unbalanced
            const afterGraceGroups = (res.abc.match(/\{[^}]*\}/g) ?? []).length;
            expect(afterGraceGroups).toBe(beforeGraceGroups);
            expect((res.abc.match(/\{/g) ?? []).length).toBe(
              (res.abc.match(/\}/g) ?? []).length,
            );
          } else {
            expect(res.abc).toContain(`%%MIDI transpose ${steps}`);
          }
        },
      ),
      { numRuns: 80 },
    );
  });

  it("resets voice and key state across X: tune headers when transposing multi-tune ABC with grace notes", () => {
    const multiTune = [
      "X:1",
      "T:First Tune",
      "M:4/4",
      "L:1/4",
      "K:D",
      "V:1",
      "{^F}G A B c |",
      "",
      "X:2",
      "T:Second Tune",
      "M:4/4",
      "L:1/4",
      "K:C",
      "V:1",
      "{F}G A B c |",
    ].join("\n");

    const before = ABCJS.parseOnly(multiTune);
    const beforeMidis = extractTuneMidis(before);
    const res = transposeAbcDetailed(multiTune, 2);
    expect(res.warning).toBeNull();
    const after = ABCJS.parseOnly(res.abc);
    const afterMidis = extractTuneMidis(after);
    expect(afterMidis.notes).toEqual(beforeMidis.notes.map((m) => m + 2));
    expect(afterMidis.graces).toEqual(beforeMidis.graces.map((m) => m + 2));
    expect((res.abc.match(/\{[^}]*\}/g) ?? []).length).toBe(2);
  });
});

describe("own-property lookup safety", () => {
  const protoKeys = [
    "__proto__",
    "constructor",
    "toString",
    "valueOf",
    "hasOwnProperty",
    "toLocaleString",
    "isPrototypeOf",
  ];

  it("findInstrument and isStyleName never resolve Object.prototype keys", () => {
    fc.assert(
      fc.property(
        fc.constantFrom(...protoKeys),
        fc.constantFrom("", " ", "\t"),
        (key, pad) => {
          const q = `${pad}${key}${pad}`;
          expect(findInstrument(q)).toBeUndefined();
          expect(isStyleName(q)).toBe(false);
          expect(Object.hasOwn(STYLE_PRESETS, q)).toBe(false);
        },
      ),
      { numRuns: 60 },
    );
  });
});

describe("convertAbcToStrudel & describeAbc properties", () => {
  it("convertAbcToStrudel passes staticCheckStrudel and preserves Z-rest bar counts", () => {
    fc.assert(
      fc.property(
        fc.constantFrom(...ALL_KEYS),
        fc.constantFrom(...GM_PROGRAMS),
        fc.array(barTokenArb, { minLength: 1, maxLength: 3 }),
        fc.integer({ min: 1, max: 4 }),
        fc.array(barTokenArb, { minLength: 1, maxLength: 3 }),
        (key, gm, beforeBars, zCount, afterBars) => {
          const abc = [
            "X:1",
            "T:Convert Prop",
            "M:4/4",
            "L:1/4",
            "Q:1/4=120",
            `%%MIDI program ${gm}`,
            `K:${key}`,
            `${beforeBars.join(" | ")} | Z${zCount} | ${afterBars.join(" | ")} |`,
          ].join("\n");

          const expectedBars = beforeBars.length + zCount + afterBars.length;
          const shape = describeAbc(abc);
          expect(shape.bars).toBe(expectedBars);

          const res = convertAbcToStrudel({ abcNotation: abc }, ABCJS.parseOnly);
          expect(res.ok).toBe(true);
          if (!res.ok) return;
          expect(staticCheckStrudel(res.code)).toBeNull();
          expect(res.bars.length).toBe(expectedBars);
        },
      ),
      { numRuns: 80 },
    );
  });

  it("describeAbc counts per-voice inline [V:...] bars without summing across voices", () => {
    fc.assert(
      fc.property(
        fc.array(barTokenArb, { minLength: 1, maxLength: 4 }),
        fc.array(barTokenArb, { minLength: 1, maxLength: 4 }),
        (v1Bars, v2Bars) => {
          const abc = [
            "X:1",
            "M:4/4",
            "L:1/4",
            "K:C",
            `[V:1] ${v1Bars.join(" | ")} | [V:2] ${v2Bars.join(" | ")} |`,
          ].join("\n");
          const shape = describeAbc(abc);
          expect(shape.bars).toBe(Math.max(v1Bars.length, v2Bars.length));
        },
      ),
      { numRuns: 80 },
    );
  });
});
