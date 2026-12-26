import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { SECTIONS as BOWED_SECTIONS, sectionOf as bowedSectionOf } from "../src/stage/figures/bowed";
import { brassOf as brassFigureOf } from "../src/stage/figures/brass";
import { INSTRUMENTS, instrumentOf } from "../src/stage/instruments";
import { SECTIONS, STAGE_ROSTER, brassOf, rosterOf, sectionOf } from "../src/stage/roster";

describe("src/stage/roster parity with src/stage/instruments", () => {
  it("stays under 2.5 KB and imports nothing from ./figures/*", () => {
    const source = readFileSync(fileURLToPath(new URL("../src/stage/roster.ts", import.meta.url)), "utf8");
    expect(Buffer.byteLength(source, "utf8")).toBeLessThan(2500);
    expect(source).not.toMatch(/from\s+["']\.\/figures/);
  });

  it("matches every instrument entry in INSTRUMENTS (kind, programs, together, under)", () => {
    expect(STAGE_ROSTER).toHaveLength(INSTRUMENTS.length);
    const byKind = (a: { kind: string }, b: { kind: string }) => a.kind.localeCompare(b.kind);
    const actual = STAGE_ROSTER.map((entry) => ({
      kind: entry.kind,
      programs: [...entry.programs].sort((a, b) => a - b),
      together: Boolean(entry.together),
      under: Boolean(entry.under),
    })).sort(byKind);
    const expected = INSTRUMENTS.map((inst) => ({
      kind: inst.kind,
      programs: Object.keys(inst.programs).map(Number).sort((a, b) => a - b),
      together: Boolean(inst.together),
      under: Boolean(inst.under),
    })).sort(byKind);
    expect(actual).toEqual(expected);
  });

  it("matches instrumentOf across all GM programs 0..128", () => {
    for (let program = 0; program <= 128; program++) {
      for (const [low, high] of [[36, 48], [60, 72], [48, 84]] as const) {
        const roster = rosterOf({ program, low, high });
        const inst = instrumentOf({ program, low, high });
        expect(roster.kind, `program=${program} [${low},${high}]`).toBe(inst.kind);
        expect(Boolean(roster.together), `program=${program} together`).toBe(Boolean(inst.together));
        expect(Boolean(roster.under), `program=${program} under`).toBe(Boolean(inst.under));
      }
    }
  });

  it("matches bowed SECTIONS and sectionOf across pitch spans and voice labels", () => {
    expect([...SECTIONS]).toEqual([...BOWED_SECTIONS]);
    const labels = ["", "Strings", "Violin", "Vln I", "Viola", "Vla", "Cello", "Vc", "Double Bass", "Contrabass", "Piano"];
    const lows = [24, 28, 35, 36, 47, 48, 54, 55, 60, 72];
    const highs = [40, 60, 72, 73, 88, 89, 96, 97, 105, 106, 115];

    for (const low of lows) {
      for (const high of highs) {
        if (high < low) continue;
        for (const called of [null, 40, 41, 42, 43, 48, 0]) {
          expect(sectionOf(low, high, called), `sectionOf(${low},${high},${called})`).toBe(
            bowedSectionOf(low, high, called),
          );
        }
        for (const program of SECTIONS) {
          for (const label of labels) {
            const r = rosterOf({ program, low, high, label });
            const i = instrumentOf({ program, low, high, label });
            expect(r.kind, `p=${program} [${low},${high}] "${label}"`).toBe(i.kind);
            expect(Boolean(r.together)).toBe(Boolean(i.together));
            expect(Boolean(r.under)).toBe(Boolean(i.under));
          }
        }
      }
    }
  });

  it("matches brassOf and program 61 across trombone/trumpet ranges", () => {
    const lows = [30, 40, 51, 52, 55, 60];
    const highs = [50, 65, 76, 77, 78, 84];
    for (const low of lows) {
      for (const high of highs) {
        if (high < low) continue;
        expect(brassOf(low, high), `brassOf(${low},${high})`).toBe(brassFigureOf(low, high));
        const r = rosterOf({ program: 61, low, high });
        const i = instrumentOf({ program: 61, low, high });
        expect(r.kind, `program=61 [${low},${high}]`).toBe(i.kind);
        expect(Boolean(r.together)).toBe(Boolean(i.together));
        expect(Boolean(r.under)).toBe(Boolean(i.under));
      }
    }
  });
});
