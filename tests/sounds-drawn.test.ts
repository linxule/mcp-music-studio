// Whoever plays a sound of our shelf stands on the Stage with what it is, and goes into a file as that.
import { describe, expect, it } from "vitest";
import { Band } from "../src/lanes/band";
import { unsaid, wordFor } from "../src/lanes/words";
import strudelSounds from "../src/shared/data/strudel-sounds.json";
import { instrumentOf } from "../src/stage/instruments";
import { kindOf } from "../src/strudel/sounds/kinds";
import { layerOf } from "../src/strudel/sounds/playing";
import { ROOMS, shelf, THINGS } from "../src/strudel/sounds/shelf";
import { played } from "../src/strudel/tracks";
import { listenTo } from "./helpers/ears";
import { run } from "./helpers/lanes";
import { tracksOf } from "./helpers/tracks";

/** What each is: the figure that plays it, and its General MIDI program in a file. */
const IS: Record<string, [figure: string, program: number]> = {
  boom_bass: ["keys", 38], darkbass: ["ebass", 33], rhodes: ["epiano", 4], parlour: ["upright", 3], comboorgan: ["organ", 16], zither: ["dulcimer", 15], twang: ["guitar", 26], erhu: ["violin", 110],
  hang: ["steelpan", 114], glasses: ["bells", 112], aah: ["choir", 52], ooh: ["voice", 53], angelpad: ["keys", 89], tabla: ["drums", 128], jawharp: ["kalimba", 108], mouth: ["voice", 53], staplegun: ["drums", 128],
};
/** Recordings of something that nobody plays. At a pitch they are on somebody's keys, like every sound that is not known. */
const NOBODY = ["drumloop", "workshop", "frogs", "wolves", "elk", "solarwind"];
const things = Object.keys(THINGS).filter((name) => !ROOMS.has(name)), byNumber = (name: string) => Array.isArray(shelf[name]);
const band = async (code: string) => new Band().players((await run(code)).reading.page(0).lanes, 2);
const file = async (code: string) => played((await tracksOf(code, 2)).tracks, 0, 2);

describe("the shelf on the Stage", () => {
  it("has a player for everything on it that somebody plays", () => expect([...Object.keys(IS), ...NOBODY].sort()).toEqual([...things].sort()));

  it.each(Object.entries(IS))("%s", async (name, [figure, program]) => {
    const tune = await band(`$: note("c2 e2").s("${name}")`), beat = await band(`$: s("${name}*2")`);
    for (const players of [tune, beat]) expect(players.map((p) => instrumentOf(p).kind)).toEqual([figure]);
    expect((await file(`$: note("c2 e2").s("${name}")`)).voices.map((v) => v.program)).toEqual([program]);
    // The synthesizer is for what is one.
    if (figure === "keys") expect(THINGS[name]!.say).toMatch(/synth/);
    expect(wordFor(name, true).word).toMatch(/^[a-z][a-z ]{0,11}$/);
  });
  it.each(NOBODY)("%s is heard, and nobody stands there for it", async (name) => {
    expect(await band(`$: s("${name}")`)).toEqual([]);
    expect(wordFor(name, false)).toEqual({ word: name, program: null });
  });

  it("without a note, the key that goes down is the one that is heard", async () => {
    for (const name of things.filter((name) => !byNumber(name))) {
      const { pitch } = layerOf(shelf[name]!, { pitch: null, variant: 0, controls: {} });
      expect(unsaid(name), name).toBe(pitch);
      expect((await band(`$: s("${name}")`))[0]!.notes[0]!.pitch, name).toBe(pitch);
      expect((await file(`$: s("${name}")`)).voices[0]!.notes[0]!.pitch, name).toBe(pitch);
    }
  });
  it("what is asked for by its number is on no note: no file has one for it, and nobody is told to write one", async () => {
    for (const name of ["angelpad", "jawharp", "mouth"]) {
      expect(await file(`$: s("${name}:1*4")`), name).toMatchObject({ voices: [], silent: [wordFor(name, false).word] });
      expect((await listenTo(`$: s("${name}:1*4")\n$: s("bd*4")`)).faults, name).not.toContain("note");
    }
    expect((await listenTo(`$: s("rhodes*4")\n$: s("bd*4")`)).faults).toContain("note");
  });
});

it("a grand and an electric piano in one piece are two that stand there, and both hands on one of them are one", async () => {
  const kinds = async (...sounds: string[]) => (await band(sounds.map((s, i) => `$: note("c${3 + i}").s("${s}")`).join("\n"))).map((p) => `${p.label} ${instrumentOf(p).kind}`);
  expect(await kinds("gm_piano", "gm_epiano1", "parlour")).toEqual(["piano grand", "piano epiano", "piano upright"]);
  expect(await kinds("gm_church_organ", "comboorgan")).toEqual(["organ pipe organ", "organ organ"]);
  expect(await kinds("piano", "steinway", "gm_epiano1", "gm_epiano1")).toEqual(["piano grand", "piano epiano"]);
});

/** What somebody would call it (kinds.ts), and who may stand there for that. The first that fits says it. */
const CALLED: [word: string, figures: string[]][] = [
  ["harmonica", ["harmonica"]], ["recorder", ["recorder"]], ["ocarina", ["ocarina"]], ["soprano sax", ["soprano sax"]], ["sax", ["sax"]], ["organ", ["pipe organ", "organ", "reed organ"]],
  ["clavinet", ["clavinet"]], ["electric piano", ["epiano", "grand", "keys"]], ["piano", ["grand", "upright"]], ["kalimba", ["kalimba"]], ["harp", ["harp"]], ["plucked", ["dulcimer", "koto", "guitar"]],
];
it("recordings of others are drawn as what people call them", () => {
  const seen = new Set<string>();
  for (const name of (strudelSounds as unknown as { samples: string[] }).samples) {
    const [word, figures] = CALLED.find(([word]) => !Object.hasOwn(THINGS, name) && kindOf(name)?.includes(word)) ?? [], { program } = wordFor(name, true);
    if (!word) continue;
    seen.add(word);
    expect(figures, `${name}, ${word}`).toContain(program === null ? null : instrumentOf({ program, low: 60 }).kind);
  }
  expect([...seen].sort()).toEqual(CALLED.map(([word]) => word).sort());
  expect(["sax", "saxello", "alto_sax"].map((name) => wordFor(name, true).program)).toEqual([66, 64, 65]);
});
