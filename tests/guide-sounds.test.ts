import { describe, expect, it } from "vitest";
import { STRUDEL_GUIDES } from "../src/strudel-guide";
import { ABC_GUIDES } from "../src/abc-guide";
import strudelSounds from "../src/shared/data/strudel-sounds.json";
import { missing } from "../src/ears/sounds";
import { loudnessOf, octavesOf } from "../src/ears/sounds";
import { STUDIO_BANK } from "../src/strudel/instrument-names";
import { KITS, shelfSounds } from "../src/strudel/sounds/shelf";

/**
 * Every sound and bank name the guides tell an agent to use must actually be
 * registered by the engine (src/strudel/sound.ts). superdough throws
 * "sound <name> not found" for an unknown name, which silently mutes that
 * layer — so a wrong name in the guide is a pattern that renders and plays
 * nothing, with no error the agent can see.
 *
 * Data: src/shared/data/strudel-sounds.json (regenerate with
 * `node scripts/sync-strudel.mjs`).
 *
 * Escape hatch: a guide line containing the literal text "needs samples()" is
 * exempt — it documents a bank/sound that requires an explicit samples() load
 * and says so to the reader.
 */

const NEEDS_SAMPLES_MARKER = "needs samples()";

/** Sounds a guide may name as a fill-in-the-blank rather than a real sound. */
const PLACEHOLDERS = new Set([
  "gm_",
  "gm_instrument_name",
  "MachineName",
  "sample",
  "samplename",
]);

/** Lines the guide itself flags as counter-examples ("WRONG:  s(\"c3 e3\")"). */
const isCounterExample = (line: string) => /^WRONG\b/.test(line.trim());

const registeredSounds = new Set<string>([
  ...(strudelSounds.samples as string[]),
  ...(strudelSounds.synths as string[]),
  ...strudelSounds.gm,
]);
const registeredBanks = new Set<string>([...(strudelSounds.drumBanks as string[]), ...KITS.map((k) => k.name)]);

/** `s("...")`, `sound("...")`, `.s("...")` — the sound-source setters. */
const SOUND_CALL = /(?:^|[^\w.])(?:\.)?(?:s|sound)\(\s*(["'])([^"'\n]*)\1/g;
/** `.bank("...")` */
const BANK_CALL = /\.bank\(\s*(["'])([^"'\n]*)\1/g;

/**
 * Reduce one mini-notation word to the bare sound name.
 * Strips grouping/alternation brackets, repetition and elongation operators,
 * euclid arguments, sample indices, and the probability suffix.
 */
function bareName(word: string): string {
  return word
    .replace(/\([^)]*\)?/g, "") // euclid args: bd(3,8)
    .replace(/[<>[\]{}(),~]/g, "") // grouping / alternation / rest / stack
    .replace(/[*!/@%][\d.]*/g, "") // *4  !3  /2  @3  %4
    .replace(/\?[\d.]*/g, "") // bd?  bd?0.3
    .replace(/:.*$/, "") // bd:1  bd:0:0.3
    .replace(/^\.+|\.+$/g, "")
    .trim();
}

function tokensIn(pattern: string): string[] {
  return pattern
    .split(/[\s|]+/)
    .map(bareName)
    .filter((t) => t.length > 0 && !/^[\d.]+$/.test(t));
}

interface Mention {
  readonly topic: string;
  readonly name: string;
  readonly line: string;
}

function collect(guides: Record<string, string>, source: string): { sounds: Mention[]; banks: Mention[] } {
  const sounds: Mention[] = [];
  const banks: Mention[] = [];
  for (const [topic, text] of Object.entries(guides)) {
    for (const line of text.split("\n")) {
      if (line.includes(NEEDS_SAMPLES_MARKER) || isCounterExample(line)) continue;
      const label = `${source}:${topic}`;
      for (const m of line.matchAll(SOUND_CALL)) {
        for (const name of tokensIn(m[2])) sounds.push({ topic: label, name, line: line.trim() });
      }
      for (const m of line.matchAll(BANK_CALL)) {
        for (const name of tokensIn(m[2])) banks.push({ topic: label, name, line: line.trim() });
      }
    }
  }
  return { sounds, banks };
}

const strudel = collect(STRUDEL_GUIDES, "strudel");
const abc = collect(ABC_GUIDES, "abc");
const allSounds = [...strudel.sounds, ...abc.sounds];
const allBanks = [...strudel.banks, ...abc.banks];

const describeMention = (m: Mention) => `${m.topic}: ${m.name}  <-  ${m.line}`;

describe("guide sound names are registered by prebake()", () => {
  it("extracts sound names from both guides", () => {
    expect(allSounds.length).toBeGreaterThan(50);
    expect(allBanks.length).toBeGreaterThan(5);
  });

  it("every s()/sound()/.s() name is a registered sample, GM soundfont, or synth", () => {
    // A score is a sound under the name that the guide gives it there.
    const scores = Object.values(STRUDEL_GUIDES).flatMap((text) => [...text.matchAll(/score\('(\w+)'/g)].map(([, name]) => name!));
    const unknown = allSounds
      .filter((m) => missing(m.name) && !PLACEHOLDERS.has(m.name) && !scores.includes(m.name))
      .map(describeMention);
    expect([...new Set(unknown)]).toEqual([]);
  });

  it("every .bank() name is a real drum machine bank or alias", () => {
    const unknown = allBanks
      .filter((m) => !registeredBanks.has(m.name) && m.name !== STUDIO_BANK && !PLACEHOLDERS.has(m.name))
      .map(describeMention);
    expect([...new Set(unknown)]).toEqual([]);
  });

  it("only references real gm_* soundfont names", () => {
    const canonical = new Set(strudelSounds.gm);
    const mentioned = new Set<string>();
    for (const text of [...Object.values(STRUDEL_GUIDES), ...Object.values(ABC_GUIDES)]) {
      for (const m of text.matchAll(/gm_[a-z0-9_]*/g)) mentioned.add(m[0]);
    }
    const unknown = [...mentioned].filter((n) => !canonical.has(n) && !PLACEHOLDERS.has(n));
    expect(unknown).toEqual([]);
  });

  // The lists of topic "sounds": what an agent copies from. The section's words, without those that explain.
  const section = (from: string, to: string) => STRUDEL_GUIDES.sounds.split(from)[1]!.split(to)[0]!;
  const absent = (names: string[], bank?: string) => names.filter((name) => missing(name, bank));

  /** `  keys     rhodes wurlitzer (what it is)`: the names in lines like this, without what explains them. */
  const listed = (text: string) => text.split("\n").filter((line) => /^ {2}[a-z]+ {2,}\S/.test(line)).flatMap((line) => line.replace(/^ {2}[a-z]+ {2,}/, "").replace(/\([^)]*\)/g, " ").split(/[\s,]+/)).filter((word) => /^\w+$/.test(word));

  it("the drums that are always there are, and every kit of ours has the ones it is said to have", () => {
    const plain = section("Plain ", "; their").split(" "), every = section("Every kit answers to every drum: ", ", each").split(" ");
    expect(plain.length).toBeGreaterThan(12);
    expect(absent(plain)).toEqual([]);
    expect(every.length).toBeGreaterThan(13);
    for (const kit of KITS) expect(absent(every, kit.name), kit.name).toEqual([]);
  });

  it("our kits are named, and no others", () => {
    const names = [...section("## Kits", "There are several").matchAll(/^ {2}((?:[a-z]+ · )*[a-z]+) {2,}/gm)].flatMap(([, name]) => name!.split(" · "));
    expect(names.sort()).toEqual(KITS.map((k) => k.name).sort());
    expect(section("## Kits: ", " of ours")).toBe("ten");
  });

  it("the instruments of ours are there, and the rooms", () => {
    const text = section("## Instruments of ours, for s()\n", "search-music-docs"), [things, rooms] = text.split("  rooms ");
    const names = listed(things!);
    expect(names.length).toBeGreaterThan(20);
    expect(absent(names)).toEqual([]);
    for (const [, room] of rooms!.matchAll(/\.ir\('(\w+)'\)/g)) expect(Object.keys(shelfSounds)).toContain(room);
  });

  it("the machines are banks", () => {
    const names = [...STRUDEL_GUIDES.sounds.matchAll(/\.bank\("([A-Z]\w+)"\)/g)].map(([, name]) => name!);
    expect(names.length).toBeGreaterThan(1);
    expect(names.filter((name) => !registeredBanks.has(name))).toEqual([]);
  });

  it("the recorded players answer to their names", () => {
    const [plain, studio] = section("## Recorded players\n", "\n\n").split('.bank("studio"): ');
    const names = plain!.split("\n").flatMap((line) => line.split(/,| (?=\w+_pizz)|\band\b/)).flatMap((part) => /^\s*([a-z]\w{3,})/.exec(part)?.[1] ?? []).filter((w) => w !== "with");
    expect(names.length).toBeGreaterThan(18);
    expect(absent(names)).toEqual([]);
    expect(absent(studio!.replace(".", "").split(" "), STUDIO_BANK)).toEqual([]);
  });

  it("VCSL's are loaded, and those that are said to play an octave higher do", () => {
    const text = section("VCSL, instruments from the whole world", "Many play an octave"), names = [...listed(text.replace(/, mridangam/, " ")), ...section("mridangam (", ")").split(" ")];
    expect(names.length).toBeGreaterThan(20);
    expect(absent(names)).toEqual([]);
    // The sentence after the list, name by name: whoever is not in it plays what is written.
    const row = (kind: string) => listed(new RegExp(`^ {2}${kind} .*$`, "m").exec(text)![0]);
    const said = section("everything plucked but harp, ", "; clavisynth two").split(/,\s*|\s+and\s+/).map((n) => n.trim());
    const octave = new Set([...row("winds").filter((n) => n !== "didgeridoo"), ...row("plucked").filter((n) => n !== "harp"), ...said]);
    expect(said).toHaveLength(8);
    for (const name of listed(text.replace(/, mridangam/, " "))) expect(octavesOf(name), name).toBe(name === "clavisynth" ? 24 : octave.has(name) ? 12 : 0);
  });

  it("at a gain of 2 the ones it names stand beside a kick, and the others are for the kit hands", () => {
    const said = section("recorded far too quietly. ", "where they are at their level"), [two, kit] = said.split(" take a gain of 2 beside a");
    const names = (text: string) => text.match(/[a-z_]{5,}/g)!.filter((word) => registeredSounds.has(word));
    expect(names(two!)).toHaveLength(3);
    for (const name of names(two!)) { const level = loudnessOf(name)! + 6; expect(level, name).toBeGreaterThan(-25); expect(level, name).toBeLessThan(-15); }
    expect(names(kit!)).toHaveLength(7);
    for (const name of names(kit!)) expect(loudnessOf(name)! + 12, name).toBeLessThan(-22);
    for (const name of ["marimba", "glockenspiel", "timpani"]) { expect(loudnessOf(name)!, name).toBeLessThan(-40); expect(loudnessOf(`studio_${name}`)!, name).toBeGreaterThan(-22); }
  });
});

describe("strudel-sounds fixture", () => {
  it("has the banks and sounds the guides rest on", () => {
    // 71 distinct bank prefixes in tidal-drum-machines.json + 67 short aliases
    expect(new Set(strudelSounds.drumBanks).size).toBe(138);
    expect(registeredBanks.has("RolandTR808")).toBe(true);
    expect(registeredBanks.has("BossDR660")).toBe(false);
    // Dirt-Samples.json on dough-samples is a 9-entry subset, not the full library
    expect(registeredSounds.has("casio")).toBe(true);
    expect(registeredSounds.has("arpy")).toBe(false);
    // vcsl orchestral/percussion pack is loaded
    expect(registeredSounds.has("marimba")).toBe(true);
    expect(registeredSounds.has("steinway")).toBe(true);
  });
});
