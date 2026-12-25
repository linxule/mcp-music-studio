// search-music-docs: Strudel's reference and our how-tos, kept with us. The questions are as composers
// ask them; most were written by models that did not know what is in here.
import { Client, InMemoryTransport } from "@modelcontextprotocol/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createServer } from "../server";
import { UNHEARD } from "../src/ears/faults";
import reference from "../src/shared/data/strudel-reference.json";
import { ASKED, HOW_TO } from "../src/shared/strudel-asked";
import { searchStrudel, STRUDEL_REFERENCE_VERSION } from "../src/shared/strudel-search";
import { validateStrudelInProcess } from "../src/shared/strudel-validate-core";
import { createMusicServer } from "../worker/src/index";
import pkg from "../package.json";
import others from "../src/shared/data/strudel-names.json";
import { strudelNames } from "./helpers/names";
import { soon } from "./soon.js";

afterEach(() => vi.restoreAllMocks());

/** What an answer has to show, and how soon: with `|`, any of them. The first result is what a reader takes. */
const QUESTIONS: [question: string, shows: string, first?: true][] = [
  ["how to swing hi-hats", ".swingBy(", true],
  ["how to swing a techno beat", ".swing", true],
  ["make the hi-hats swing, shuffle feel on sixteenth notes", ".swingBy(1/3, 4)"],
  ["sidechain ducking between kick and bass", "duckorbit(2)", true],
  ["duck the pad and bass every time the kick hits", "duckorbit", true],
  ["slowly open the filter over 8 bars", ".slow(8)", true],
  ["FM synthesis with envelope", ".fmdecay"],
  ["cut a drum break into slices and play them in a new order", ".splice(", true],
  ["play chord symbols like Dm7 G7 Cmaj7 with smooth voice leading", ".voicing(", true],
  ["which chord symbols are supported, half diminished and 7b9 give no sound", "m7b5", true],
  ["arpeggiate a chord", ".arp(", true],
  ["randomly leave out some hi-hat hits so each bar is a little different", ".degradeBy(", true],
  ["spread 5 hits as evenly as possible over 16 steps and rotate the starting point", ".euclidRot("],
  ["thick detuned saw pad with a slow fade in", "supersaw", true],
  ["reverb size and tail length", ".roomsize(", true],
  ["two parts with different reverb settings affect each other, how to separate them", ".orbit(2)", true],
  ["changing room on one layer changes the reverb of the other layers too", ".orbit(2)", true],
  ["delay that is synced to the tempo", ".delaysync(", true],
  ["load my own samples from github", "github:", true],
  ["random melody changes every cycle, how to keep the same random phrase looping for 4 bars", ".ribbon(", true],
  ["make a piano part sound human, small differences in timing and loudness", ".velocity(", true],
  ["arrange intro, verse and chorus with a different number of bars each", "arrange(", true],
  ["bring the instruments in one after another, bass silent for the first 8 bars", ".mask(", true],
  ["what kinds of distortion are there", "chebyshev"],
  ["distort makes it much louder, how to bring the volume back down after distortion", "2:.4"],
  ["laser zap sound, pitch falling quickly penv pdecay", "pdecay"],
  ["three against four polyrhythm between two parts", "rim*3", true],
  ["mute or solo one pattern", "_bass:", true],
  ["only the last pattern plays when I write several, how to play them all at once", "$:", true],
  ["clicks at the start and end of synth notes", ".release(.05)", true],
  ["add a harmony line a third above the melody that stays in the key", ".scaleTranspose(", true],
  ["play a drum fill only every fourth bar", ".lastOf(", true],
  ["303 slide glide from one note to the next portamento", ".pattack(", true],
  ["can the tempo slow down gradually at the end of a piece, ritardando", ".cps(", true],
  ["one bar of 7/8 between bars of 4/4, time signature", "7/8", true],
  ["open hi-hat keeps ringing over the closed hi-hat, is there a choke or cut group", ".cut(", true],
  ["second voice plays the same melody two beats later and a fifth higher", ".off(1/2", true],
  ["tuning that isn't 12 equal, slendro, give the steps in cents or ratios", "62.4", true],
  ["crescendo over 16 bars then drop back to quiet", ".slow(16)", true],
  ["fade out the whole piece at the end and then stop playing", "silence", true],
  // Two of the five that the old search answered better, on questions nobody had tuned to; the others are above and below.
  ["pulse wave duty cycle pw pwm", ".pwrate("],
  ["acidenv is not defined", `"acidenv" is not in the reference`, true],
  ["chord().voicing() keep the top note near a certain pitch, anchor mode", "anchor", true],
  ["bass line that follows the roots of the chord symbols", "rootNotes", true],
  // What one does to a sound, though a sound is called after it.
  ["distortion", "distort", true],
  ["reverse", ".rev(", true],
  ["mute", "hush"],
  ["mute", "Mute or solo a part"],
  ["tremolo effect", ".tremolo(", true],
  ["echo effect", ".echo(", true],
  ["leslie effect", ".leslie(", true],
  ["hi-hat rolls", ".ply("],
  ["staccato", ".clip(", true],
  ["slower", ".slow(", true],
  ["chop a break sample", ".chop(", true],
  ["muted trumpet", "gm_muted_trumpet", true],
  ["a smoky sax", 's("', true],
  ["sad saxophone", 's("sax")', true],
  ["dreamy pad", "pad", true],
  ["why does the bass sound muddy", "A clear low end", true],
  ["my mix is muddy", "A clear low end"],
  // They work and the reference has no entry for them.
  ["onFrame(", "onFrame(", true],
  ["say(", "say(", true],
  [".delaytime(.2)", "in seconds", true],
  ["harpsichord sound", "harpsichord", true],
  ["a dusty kick", "_bd", true],
  ["short bright clap", "_cp", true],
  ["darbuka or frame drum samples in the default sample set", "darbuka", true],
  ["bass line that follows the roots of the chord symbols", ".rootNotes(", true],
  ["pulse wave duty cycle pw pwm", ".pw(", true],
  ["warbly pitch like an old cassette tape", "perlin", true],
];

describe("composers' questions", () => {
  it.each(QUESTIONS)("%s", (question, shows, first) => {
    const answer = searchStrudel(question);
    expect(first ? answer.split("\n\n## ")[0] : answer).toContain(shows);
    expect(answer.length).toBeLessThanOrEqual(3700);
  });

  it("a function by its name, in any spelling, comes first", () => {
    for (const { name, also = [] } of reference.entries as { name: string; also?: string[] }[]) {
      for (const called of [name, ...also].filter((n) => n.length > 2)) {
        const titles = searchStrudel(`${called}()`).split("\n").filter((l) => l.startsWith("## "));
        expect(titles.some((t) => t.toLowerCase().match(/\w+/g)!.includes(called.toLowerCase())), called).toBe(true);
      }
    }
  });

  it("a name that Strudel does not have is said to be none", () => {
    expect(searchStrudel("acidenv is not defined")).toMatch(/^"acidenv" is not in the reference of Strudel [\d.]+/);
    expect(searchStrudel(".wobble(4) on a bass")).toMatch(/^"wobble" is not/);
    expect(searchStrudel("swingBy(1/3, 4) arguments")).not.toMatch(/is not in/);
  });

  it("what does nothing in this player is said to do nothing", () => {
    for (const name of ["leslie", "squiz", "accelerate", "chorus"]) expect(searchStrudel(`${name}()`).split("\n\n")[0], name).toContain("Does nothing in this player");
    const silent = (reference.entries as { name: string; not?: string }[]).filter((e) => Object.hasOwn(UNHEARD, e.name) && !e.not);
    expect(silent).toEqual([]);
  });

  it("sounds are offered to who asks for a sound, and to nobody else", () => {
    for (const other of ["how to swing hi-hats", "sidechain ducking between kick and bass", "piano notes get cut off", "bass line that follows the roots", "leslie()", "load my own samples from github"]) expect(searchStrudel(other), other).not.toContain("Sounds that fit");
    for (const sound of ["darbuka", "deep 808 kick", "vinyl crackle", "violin"]) expect(searchStrudel(sound), sound).toMatch(/^## Sounds that fit/);
  });

  it("nobody is told that what the player has is somebody's own", async () => {
    expect(others, "run scripts/sync-strudel-names.mjs").toEqual(await strudelNames());
    for (const name of [".delaytime(.2)", ".cps(.5)", ".dict('lefthand')", ".zcrush(2)", "say('a')", "sing('a')", "score('a')", "initHydra()", ".penv(2)"]) expect(searchStrudel(name), name).not.toContain("is not in the reference");
    expect(searchStrudel(".wobbleBass(4)")).toMatch(/^"wobbleBass" is not in the reference/);
  });
  it("the break of 1969 is not offered", () => { for (const q of ["break", "a break sample", "drum break sounds"]) expect(searchStrudel(q)).not.toContain('s("brk")'); });
  it("nothing found is an answer too", () => {
    for (const nothing of ["", "zzyzx", "如何做饭", "🎹"]) expect(searchStrudel(nothing)).toMatch(/^Nothing in Strudel's reference/);
    expect(searchStrudel("connect my gamepad")).toContain("Input Devices, https://strudel.cc/learn/input-devices/");
  });

  it.each([["moogbass", "sawtooth, gm_synth_bass_1:1 or gm_synth_bass_2:1"], ["superhat", "boom_hh, boom_oh or punch_hh"], ["arpy", "gm_kalimba"], ["superpiano", "piano"]])("a sound that nobody has, %s: what is near it", (query, near) => {
    expect(searchStrudel(query)).toMatch(new RegExp(`^The player has no sound called "[a-z]+"\\. Near it: ${near}\\.`));
  });
  it("and what is near nothing is not said to be", () => {
    for (const nothing of ["zzyzx", "superduper", "how do I cook rice", "x"]) expect(searchStrudel(nothing), nothing).not.toContain("Near it");
  });

  it("a long question costs no more than a moment", () => {
    searchStrudel("warm up");
    soon(400, () => { for (const long of ["swing ".repeat(80), ".a(".repeat(160), "(".repeat(500), "a b c d e f g ".repeat(35)]) searchStrudel(long.slice(0, 500)); });
  });
});

describe("what it is made of", () => {
  it("is the reference of the Strudel that the player plays", () => expect(STRUDEL_REFERENCE_VERSION).toBe(pkg.devDependencies["@strudel/webaudio"]));

  it("carries no paths of whoever packed it", () => expect(JSON.stringify(reference)).not.toMatch(/\/Users\/|\/home\/|file:\/\//));

  it("every word that leads to a function leads to one that is there", () => {
    const names = new Set(reference.entries.map((e) => e.name));
    expect(Object.keys(ASKED).filter((name) => !names.has(name))).toEqual([]);
  });

  it.each(HOW_TO.flatMap(({ says, code }) => (code ? [[says.split("\n")[0]!, code]] : [])))("%s: its code runs and sounds", async (_says, code) => {
    const v = await validateStrudelInProcess(code, { cycles: 8, timeoutMs: 8000 });
    expect(v.error).toBeUndefined();
    expect(v.eventsPerCycle).toBeGreaterThan(0);
    expect([v.unregistered ?? [], v.unknownChords ?? [], v.idleSum ?? false]).toEqual([[], [], false]);
  });
});

it("both servers give the same answer, and ask nobody", async () => {
  const fetched = vi.spyOn(globalThis, "fetch");
  const answers = await Promise.all([createServer(), createMusicServer({} as never)].map(async (server) => {
    const [here, there] = InMemoryTransport.createLinkedPair(), client = new Client({ name: "test", version: "1.0.0" });
    await Promise.all([client.connect(here), server.connect(there as never)]);
    const { content } = await client.callTool({ name: "search-music-docs", arguments: { query: "sidechain" } });
    await client.close();
    return (content as { text: string }[])[0]!.text;
  }));
  expect(answers[0]).toContain("duckorbit");
  expect(answers[1]).toBe(answers[0]);
  expect(fetched).not.toHaveBeenCalled();
});
