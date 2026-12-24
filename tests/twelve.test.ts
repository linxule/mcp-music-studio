import { readdirSync, statSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { evalStrudel } from "../src/shared/strudel-eval";
import type { Hap } from "../src/strudel/engine";
import { noteOf } from "../src/strudel/piece";
import { aboutSound, findSounds } from "../src/strudel/sounds/find";
import { makerOf, shelf } from "../src/strudel/sounds/shelf";
import { SOURCES, type Source, sourceOf } from "../src/strudel/sounds/sources";
import { TWELVE } from "../src/strudel/sounds/twelve";
import { soundsInFull, soundsLine, soundsOf } from "../src/strudel/sounds/used";

/** Every note of one round, as the player reads it. */
async function notesOf(code: string, cycles: number) {
  const { pattern, error } = await evalStrudel(code) as { pattern?: { queryArc(a: number, b: number): Hap[] }; error?: unknown };
  expect(error).toBeFalsy();
  return pattern!.queryArc(0, cycles).map((hap) => noteOf(hap, null, false)!);
}

describe("the twelve", () => {
  it("are twelve, each with a name of its own", () => {
    expect(TWELVE.length).toBe(12);
    expect(new Set(TWELVE.flatMap(({ id, title }) => [id, title])).size).toBe(24);
  });

  // They stand in public under the owner's name.
  it.each(TWELVE)("$title plays, and all it plays may be used, by somebody who is named", async ({ code, cycles }) => {
    const sounds = soundsOf(await notesOf(code, cycles));
    expect(sounds.length).toBeGreaterThan(0);
    for (const sound of sounds) {
      const name = sound.replace(/:\d+$/, ""), maker = makerOf(name) ?? aboutSound(sound)?.source;
      expect(maker, sound).toBeTruthy();
      const { licence, link, by } = sourceOf(maker!);
      expect(licence, sound).not.toBeNull();
      // Nothing that forbids to earn with it, or to change it.
      expect(licence, sound).not.toMatch(/\bNC\b|\bND\b/);
      expect(soundsInFull(sounds).some((line) => line.includes(by) && line.includes(link)), sound).toBe(true);
    }
    expect(soundsLine(sounds)).toMatch(/^Sounds: /);
  });

  // Made by scripts/sounds/listen.mjs; when the code of a piece changes, they are made again.
  it("are there to be listened to, each in a file under its name", () => {
    const folder = new URL("../worker/static/listen/1/", import.meta.url);
    expect(readdirSync(folder).sort()).toEqual(TWELVE.map(({ id }) => `${id}.mp3`).sort());
    // 160 kilobits a second: the size tells the length, and with it whether the file is of this code.
    for (const { id, cycles, rings, code } of TWELVE) {
      const seconds = statSync(new URL(`${id}.mp3`, folder)).size / 20_000, [, perMinute, over = "1"] = /^setcpm\(([\d.]+)(?:\/(\d+))?\)/m.exec(code)!;
      expect(Math.abs(seconds - rings - (cycles * 60 * Number(over)) / Number(perMinute)), id).toBeLessThan(0.15);
    }
  });

  it("show what most of the shelf is made of", async () => {
    const makers = new Set((await Promise.all(TWELVE.map(async ({ code, cycles }) => soundsOf(await notesOf(code, cycles))))).flat().map((sound) => makerOf(sound.replace(/:\d+$/, ""))).filter(Boolean));
    expect(makers.size).toBeGreaterThan(9);
  });
});

/** Terms that take back what a licence gives. "For all commercial and non-commercial use" is none of them. */
const TAKES_BACK = /(?<!commercial (?:and|or) )\bnon-?commercial|\bnc\b|\bnd\b|\bsa\b|no-?deriv|share-?alike|(?:personal|private|educational|research) use|not be (?:sold|used|shared|redistributed)|all rights reserved/i;

/** What the words of a maker have to name, for each licence that is let onto the shelf. */
const WORDS: Record<string, RegExp> = {
  "CC0 1.0": /\bCC0\b|royalty-free for all commercial/i,
  "CC BY 3.0": /\bCC[- ]BY\b|Creative Commons Attribution|licenses\/by\//,
  "CC BY 4.0": /\bCC[- ]BY\b|Creative Commons Attribution|licenses\/by\/|public domain/,
  Unlicense: /released into the public domain/,
  MIT: /\bMIT\b/,
  "public domain": /public domain/,
};

const MAKERS = [...new Set(Object.keys(shelf).map((name) => makerOf(name)!))];

/** What is wrong with the terms of a source, in words; nothing when it may be on the shelf. */
function amiss({ licence, says, where, credit }: Source): string | null {
  if (!licence || !(licence in WORDS)) return "its licence is not one of those we take";
  if (!says || !where?.startsWith("https://")) return "nobody has read what its maker wrote";
  if (TAKES_BACK.test(says)) return "its maker takes back what the licence gives";
  if (!WORDS[licence]!.test(says)) return "its maker's words speak of something else";
  return licence.startsWith("CC BY") && !credit ? "its maker is to be named" : null;
}

describe("the licences of the shelf", () => {
  it("are all such that a piece with them may be sold and changed, by the words of the makers themselves", () => {
    expect(MAKERS.length).toBeGreaterThan(20);
    expect(MAKERS.map((id) => [id, amiss(SOURCES[id])]).filter(([, wrong]) => wrong)).toEqual([]);
  });

  // The room of Ely Cathedral was on the shelf for a day: its record said one thing and its text another.
  it("are not believed from a tag", () => {
    const ely: Source = { title: "Ely", by: "somebody", licence: "CC BY 4.0", link: "https://zenodo.org/", credit: true };
    expect(amiss(ely)).toMatch(/nobody has read/);
    expect(amiss({ ...ely, where: ely.link, says: "licensed under a Creative Commons Attribution-NonCommercial-ShareAlike 4.0 International License" })).toMatch(/takes back/);
    expect(amiss({ ...ely, where: ely.link, says: "CC BY-NC-SA 4.0" })).toMatch(/takes back/);
    expect(amiss({ ...ely, where: ely.link, says: "Creative Commons Attribution 4.0" })).toBeNull();
    expect(amiss({ ...ely, licence: "CC BY-NC-SA 4.0" })).toMatch(/not one of those/);
  });

  it("are known for the General MIDI variants that have one, and those come first", () => {
    expect(aboutSound("gm_epiano1:1")).toMatchObject({ source: "fluid", licensed: true });
    expect(aboutSound("gm_epiano1:0")).toMatchObject({ source: "gm", licensed: false });
    const [first] = findSounds("muted trumpet").sounds;
    expect(first!.licensed).toBe(true);
  });
});
