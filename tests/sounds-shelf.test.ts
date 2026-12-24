import { met } from "./helpers/met";
import fc from "fast-check";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";
import strudelSounds from "../src/shared/data/strudel-sounds.json";
import { INSTRUMENT_SOUNDS } from "../src/strudel/instrument-names";
import maps from "../src/strudel/maps.json";
import { aboutSound } from "../src/strudel/sounds/find";
import { layerOf } from "../src/strudel/sounds/playing";
import { aboutOf, drumsOf, HELD, KITS, makerOf, midiOf, plain, ROOMS, shelf, SHELF_URL, shelfSounds, takesOf, THINGS } from "../src/strudel/sounds/shelf";
import rounds from "../src/strudel/sounds/rounds.json";
import { SOURCES } from "../src/strudel/sounds/sources";
import { checked, sumOf } from "../scripts/sounds/checked.mjs";

const served = (path: string) => fileURLToPath(new URL(`../worker/static/sounds/1/${path}`, import.meta.url));
const named = [...new Set(Object.values(shelf).flatMap((own) => Object.values(own).flat()).flatMap((written) => takesOf(written).flat()))];

describe("the shelf", () => {
  it("takes no name that a pattern may have used before", () => {
    const { samples, gm, synths, drumBanks } = strudelSounds;
    const old = new Set([...samples, ...gm, ...synths, ...INSTRUMENT_SOUNDS].map((name) => name.toLowerCase()));
    expect(old.size).toBeGreaterThan(1000);
    expect(Object.keys(shelfSounds).filter((name) => old.has(name.toLowerCase()))).toEqual([]);
    // A bank is the beginning of a name, and has short names besides.
    const banks = new Set([...drumBanks, ...Object.keys(maps.aliases), ...Object.values(maps.aliases).flat()].map((name) => name.toLowerCase()));
    expect(KITS.filter(({ name }) => banks.has(name))).toEqual([]);
  });

  // They are not in the repository: scripts/recordings/files.mjs fetches them.
  it.skipIf(!existsSync(served("boom")))("has every file it names and no other, each as it was decoded and measured", () => {
    const there = readdirSync(served(""), { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile() && !["strudel.json", "LICENSE"].includes(entry.name));
    expect(there.map(({ parentPath, name }) => `${parentPath}/${name}`).sort()).toEqual(named.map(served).sort());
    // scripts/sounds/check.py did that, and wrote down which files they were: one that was broken since is another.
    expect(sumOf(served(""), named)).toBe(checked());
  });

  it("knows of everything that is held where it goes round", () => {
    const held = [...HELD].flatMap((name) => Object.values(shelf[name]!).flat());
    expect(Object.keys(rounds).sort()).toEqual(held.sort());
    for (const [file, [from, to]] of Object.entries(rounds)) expect(to! - from!, file).toBeGreaterThan(0.6);
  });

  it("can be loaded by Strudel anywhere from its list", () => {
    const { _base, ...sounds } = JSON.parse(readFileSync(served("strudel.json"), "utf8"));
    expect(sounds).toEqual(shelfSounds);
    // Strudel puts the two together as they are.
    expect(_base).toBe(SHELF_URL);
    expect(_base.endsWith("/")).toBe(true);
    // One recording for each, and only such as are there.
    const plainly = Object.values(shelfSounds).flatMap((own) => Object.values(own).flat());
    expect(plainly.filter((file) => !named.includes(file))).toEqual([]);
  });

  it("has a word for everything, and says who made it", () => {
    const names = Object.keys(shelf);
    expect(names.filter((name) => !aboutOf(name) || !makerOf(name) || !SOURCES[makerOf(name)!])).toEqual([]);
    expect(Object.keys(THINGS).filter((name) => !names.includes(name))).toEqual([]);
    expect(KITS.filter(({ name }) => Object.keys(drumsOf(name)).length < 3)).toEqual([]);
    expect([...HELD, ...ROOMS].filter((name) => !names.includes(name))).toEqual([]);
    // All but the rooms can be found and were heard.
    expect(names.filter((name) => !ROOMS.has(name) && !aboutSound(name))).toEqual([]);
  });

  it("keeps a beat in balance when it changes to one of its kits", () => {
    for (const { name } of KITS) {
      const drums = Object.keys(drumsOf(name));
      expect(drums, name).toEqual(expect.arrayContaining(["bd", "sd", "rim", "cp", "hh", "oh", "cr", "rd", "lt", "mt", "ht", "cb", "sh", "tb", "perc"]));
      for (const drum of drums) for (let i = 0; i < drumsOf(name)[drum]!; i++) {
        const { loud } = aboutSound(`${name}_${drum}:${i}`)!, first = aboutSound(`${name}_${drum}:0`)!;
        // One hit is as loud as the next, and as the one that plays without a bank.
        // `perc` is whatever a kit has besides.
        if (drum !== "perc") expect(Math.abs(loud - first.loud), `${name}_${drum}:${i}`).toBeLessThanOrEqual(3);
        // The opera has four instruments, and no toms among them.
        if (["bd", "sd", ...(name === "opera" ? [] : ["lt", "mt", "ht"])].includes(drum)) expect(Math.abs(loud - aboutSound(drum)!.loud), `${name}_${drum}:${i}`).toBeLessThanOrEqual(2);
      }
    }
  });
});

describe("which recording of the shelf a note plays", () => {
  const seen = { soft: 0, between: 0 };
  const names = fc.constantFrom(...Object.keys(shelf)), any = fc.record({ gain: fc.option(fc.double({ min: 0, max: 2, noNaN: true }), { nil: undefined }), velocity: fc.option(fc.double({ min: 0, max: 1.5, noNaN: true }), { nil: undefined }) });
  const force = ({ gain, velocity }: { gain?: number; velocity?: number }) => ((gain ?? 0.8) / 0.8) * (velocity ?? 1);
  const layersOf = (name: string, variant: number, pitch: number | null, controls: object) => {
    const own = shelf[name]!, picked = layerOf(own, { pitch, variant, controls: controls as Record<string, unknown> });
    const written = Object.values(own).flat().find((it) => takesOf(it).flat().includes(picked.files[0]!))!;
    return { ...picked, written, layer: takesOf(written).findIndex((takes) => takes[0] === picked.files[0]) };
  };

  it("is the nearest where the number has a fraction, and goes round, as Strudel counts", () => {
    const at = (variant: number) => layersOf("tabla", variant, null, {}).variant, last = Object.values(shelf.tabla!).length - 1;
    expect(last).toBeGreaterThan(2);
    expect([0.5, 1.4, -1, last + 1, last + 1.6].map(at)).toEqual([1, 1, last, 0, 1]);
  });

  it("is never a softer one for a harder note, and at strudel.cc the one of an ordinary note", () => {
    fc.assert(fc.property(names, fc.integer({ min: -3, max: 20 }), any, any, (name, variant, a, b) => {
      const [soft, hard] = force(a) <= force(b) ? [a, b] : [b, a];
      const [first, second] = [layersOf(name, variant, null, soft), layersOf(name, variant, null, hard)];
      expect(first.written).toBe(second.written);
      expect(first.layer).toBeLessThanOrEqual(second.layer);
      if (first.layer < second.layer) seen.soft++;
      const ordinary = layersOf(name, variant, null, {});
      expect(Object.values(plain(shelf[name]!)).flat()).toContain(ordinary.files[0]);
    }), { numRuns: 5000 });
  });

  it("is the nearest to the note that is written", () => {
    const tunes = Object.entries(shelf).filter(([, own]) => !Array.isArray(own));
    expect(tunes.length).toBeGreaterThan(10);
    fc.assert(fc.property(fc.constantFrom(...tunes), fc.integer({ min: 0, max: 127 }), ([name, own], pitch) => {
      const all = Object.keys(own).map(midiOf), chosen = layersOf(name, 0, pitch, {}).pitch!;
      expect(all.filter((one) => Math.abs(one - pitch) < Math.abs(chosen - pitch))).toEqual([]);
      expect((own as Record<string, string[]>)[Object.keys(own)[all.indexOf(chosen)]!]).toContain(layersOf(name, 0, pitch, {}).written);
      if (chosen !== pitch && pitch > Math.min(...all) && pitch < Math.max(...all)) seen.between++;
    }), { numRuns: 5000 });
  });

  afterAll(() => {
    met({ soft: seen.soft, between: seen.between });
  });
});
