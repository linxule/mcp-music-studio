// Own sounds (`mine`, `my_*`): leaf naming, ear recognition, validation reading, and guide examples.
import { describe, expect, it } from "vitest";
import { isOwnName, nameFor } from "../src/core/own-name";
import { isOurs, missing } from "../src/ears/sounds";
import { buildPlayLiveResult } from "../src/mcp/tool-defs";
import { evalStrudel } from "../src/sealed/strudel-eval";
import { staticCheckStrudel } from "../src/sealed/strudel-static-check";
import { STRUDEL_GUIDES } from "../src/strudel-guide";
import { validateStrudelInProcess } from "./helpers/strudel-validate-core";

const validate = (code: string) => validateStrudelInProcess(code, { cycles: 4, timeoutMs: 20_000 });
const ownLines = (reading: string | undefined) =>
  (reading ?? "").split("\n").filter((line) => line.includes("listener's device"));

describe("src/core/own-name", () => {
  it("recognizes mine and my_<word>, case-insensitively, and rejects near-misses", () => {
    for (const yes of ["mine", "MINE", "Mine", "my_door", "my_kitchen_door_2", "MY_BELL", "my_1"]) {
      expect(isOwnName(yes), yes).toBe(true);
    }
    for (const no of ["", "miner", "myth", "my", "my_", "bd", "RolandTR808_bd", "RolandTR909_mine", "mine:2", "my door"]) {
      expect(isOwnName(no), no).toBe(false);
    }
  });

  it("picks mine first, then my_<title>, then numbered suffixes without colliding", () => {
    expect(nameFor("Kitchen door.wav", () => false)).toBe("mine");
    const taken = new Set(["mine"]);
    const first = nameFor("Kitchen door.wav", (n) => taken.has(n));
    expect(first).toBe("my_kitchen_door");
    taken.add(first);
    const second = nameFor("Kitchen door.wav", (n) => taken.has(n));
    expect(second).toBe("my_kitchen_door_2");
    taken.add(second);
    expect(nameFor("Kitchen door.wav", (n) => taken.has(n))).toBe("my_kitchen_door_3");

    // Does not double-prefix my_ and falls back cleanly on non-ASCII titles.
    expect(nameFor("my_bell.mp3", (n) => n === "mine")).toBe("my_bell");
    expect(nameFor("声音.m4a", (n) => n === "mine")).toBe("my_sound");
    expect(nameFor("A very long recording title that goes well past twenty four chars.wav", (n) => n === "mine")).toMatch(/^my_[a-z0-9_]{1,24}$/);
  });
});

describe("src/ears/sounds — own sound recognition", () => {
  it("recognizes unbanked own names in isOurs() and missing()", () => {
    for (const name of ["mine", "MINE", "my_bell", "my_kitchen_door_2", "MY_CLAP"]) {
      expect(isOurs(name), name).toBe(true);
      expect(missing(name), name).toBeNull();
    }
  });

  it("still rejects near-misses, banked own names, and leaves typo suggestions untouched", () => {
    for (const near of ["miner", "myth", "my", "my_"]) {
      expect(isOurs(near), near).toBe(false);
      expect(missing(near), near).toEqual({ sound: near });
    }
    // Own names are not injected into `known`, so typos like "mien" never suggest "mine".
    expect(missing("mien")).toEqual({ sound: "mien" });

    // Own sounds do not live inside drum banks or the studio bank.
    expect(isOurs("RolandTR909_mine")).toBe(false);
    expect(missing("mine", "RolandTR909")).toMatchObject({ sound: "RolandTR909:mine", instead: expect.stringContaining("bd") });
    expect(missing("my_bell", "boom")).toMatchObject({ sound: "boom:my_bell" });
    expect(missing("mine", "studio")).toMatchObject({ sound: "studio:mine" });
  });
});

describe("real validation paths (sealed validator + static check)", () => {
  it.each([
    's("mine")',
    'note("c4 e4 g4").s("my_bell")',
    's("mine:2")',
    's("mine").slice(4, "0 2 1 3")',
    's("mine").splice(4, "0 2 1 3")',
    's("mine").slice([0, .25, .52, .78], "0 2 1 3")',
    'stack(s("my_door ~ mine ~"), s("bd*4"))',
  ])("accepts %s without a false missing-sound error in both static check and sealed validation", async (code) => {
    expect(staticCheckStrudel(code)).toBeNull();
    const evaluated = await evalStrudel(code);
    expect(evaluated.error).toBeUndefined();

    const result = await validate(code);
    expect(result.ok).toBe(true);
    expect(result.eventsPerCycle).toBeGreaterThan(0);
    expect(result.unregistered).toEqual([]);

    const toolText = (buildPlayLiveResult({ code }, result).content[0] as { text: string }).text;
    expect(toolText).not.toContain("no such sound");
  });

  it("still flags near-misses and banked own names as unregistered", async () => {
    for (const [code, bad] of [
      ['s("miner")', "miner"],
      ['s("myth")', "myth"],
      ['s("my")', "my"],
      ['s("mine").bank("RolandTR909")', "RolandTR909:mine"],
    ] as const) {
      const result = await validate(code);
      expect(result.ok, code).toBe(true);
      expect(result.unregistered, code).toContain(bad);
      expect(ownLines(result.reading), code).toEqual([]);
    }
  });
});

describe("reading line for own sounds", () => {
  it("adds one plain-spoken line naming a single own sound", async () => {
    const result = await validate('s("mine*4")');
    const lines = ownLines(result.reading);
    expect(lines).toHaveLength(1);
    const [line] = lines;
    expect(line).toContain('"mine"');
    expect(line).toMatch(/recording plays there/);
    expect(line).toMatch(/knock or tone stands in/);
    expect(line!.length).toBeLessThanOrEqual(200);
  });

  it("deduplicates case-insensitively and lists multiple names on one line", async () => {
    const dedup = await validate('s("mine MINE")');
    const [single] = ownLines(dedup.reading);
    expect(single).toContain('"mine" is a sound on the listener\'s device');

    const pair = await validate('stack(s("mine*4"), note("c3 e3 g3").s("my_bell"))');
    const [both] = ownLines(pair.reading);
    expect(both).toContain('"mine"');
    expect(both).toContain('"my_bell"');
    expect(both!.length).toBeLessThanOrEqual(200);
  });

  it("caps the list at 3 names followed by an ellipsis and stays at most 200 chars even for long names", async () => {
    const many = await validate('stack(s("mine"), s("my_door"), s("my_bell"), s("my_clap"), s("my_glass"))');
    const lines = ownLines(many.reading);
    expect(lines).toHaveLength(1);
    const [line] = lines;
    expect(line).toContain('"mine"');
    expect(line).toContain('"my_door"');
    expect(line).toContain('"my_bell"');
    expect(line).toContain("…");
    expect(line).not.toContain("my_clap");
    expect(line).not.toContain("my_glass");
    expect(line!.length).toBeLessThanOrEqual(200);

    const longNames = Array.from({ length: 5 }, (_, i) => `s("my_${"x".repeat(50)}_${i}")`).join(", ");
    const longResult = await validate(`stack(${longNames})`);
    const [longLine] = ownLines(longResult.reading);
    expect(longLine).toBeDefined();
    expect(longLine).toContain("…");
    expect(longLine!.length).toBeLessThanOrEqual(200);
    expect((longLine!.match(/"/g) ?? []).length % 2).toBe(0);
  });

  it("notices an own sound that only enters in a later section", async () => {
    const result = await validate('arrange([4, s("bd*4")], [4, s("my_door*2")])');
    const [line] = ownLines(result.reading);
    expect(line).toContain('"my_door"');
  });

  it("omits the line when the piece carries the sound inline via samples()", async () => {
    const unpitched = await validate("samples({ mine: 'data:audio/wav;base64,UklGRg==' })\ns(\"mine*4\")");
    expect(ownLines(unpitched.reading)).toEqual([]);

    const pitched = await validate("samples({ mine: { c4: 'data:audio/wav;base64,UklGRg==' } })\nnote(\"c3 e3 g3\").s(\"mine\")");
    expect(ownLines(pitched.reading)).toEqual([]);

    const quotedKey = await validate("samples({ 'my_door': 'data:audio/wav;base64,UklGRg==' })\ns(\"my_door*2\")");
    expect(ownLines(quotedKey.reading)).toEqual([]);
  });

  it("mentions only the own sounds not defined inline, and ignores comments or external sample URLs", async () => {
    const partial = await validate("samples({ mine: 'data:audio/wav;base64,UklGRg==' })\nstack(s(\"mine*4\"), s(\"my_door*2\"))");
    const [partialLine] = ownLines(partial.reading);
    expect(partialLine).toContain('"my_door"');
    expect(partialLine).not.toContain('"mine"');

    const external = await validate("samples('github:tidalcycles/dirt-samples')\ns(\"mine*4\")");
    expect(ownLines(external.reading)[0]).toContain('"mine"');

    const commented = await validate("// samples({ mine: 'data:audio/wav;base64,UklGRg==' })\ns(\"mine*4\")");
    expect(ownLines(commented.reading)[0]).toContain('"mine"');
  });

  it("adds no own-sounds line for ordinary pieces", async () => {
    const result = await validate('stack(s("bd*4"), note("c3 e3 g3").s("piano"))');
    expect(ownLines(result.reading)).toEqual([]);
  });
});

describe("Strudel guide — own sounds", () => {
  it("teaches names, cuts, pitched playback, and inline carrying in topic 'sounds'", () => {
    const sounds = STRUDEL_GUIDES.sounds;
    expect(sounds).toContain('s("mine")');
    expect(sounds).toContain('s("my_door');
    expect(sounds).toContain("my_<title>");
    expect(sounds).toContain('s("mine").slice(4, "0 2 1 3")');
    expect(sounds).toContain('note("c3 e3 g3").s("mine")');
    expect(sounds).toContain("samples({ mine: 'data:audio/wav;base64,...' })");
    expect(sounds).toContain("samples({ mine: { c4: 'data:audio/wav;base64,...' } })");
    expect(sounds).toContain("strudel.cc");
    expect(sounds).toMatch(/knock or tone/);
  });
});
