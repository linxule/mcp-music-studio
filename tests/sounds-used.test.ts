import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import index from "../src/strudel/sounds/index.json";
import { aboutSound } from "../src/strudel/sounds/find";
import { KITS, makerOf, shelf, THINGS } from "../src/strudel/sounds/shelf";
import { SOURCES } from "../src/strudel/sounds/sources";
import { soundsInFull, soundsLine, soundsOf } from "../src/strudel/sounds/used";
import { whoseIs } from "../src/strudel/sounds/whose";
import works from "../src/strudel/sounds/works.json";

describe("naming who made the sounds of a piece", () => {
  it("says a kit once, by its name, and leaves out what nobody recorded", () => {
    expect(soundsLine(["trio_bd", "trio_sd", "trio_hh:2", "sawtooth", "rhodes", "mine", "tabla:3", "tabla:5"])).toBe("Sounds: trio by Virtuosity and Austin McMahon; rhodes by Jeff Learman; tabla by OpenPathMusic");
    expect(soundsLine(["sine", "mine"])).toBe("");
    expect(soundsInFull(["sine", "mine"])).toEqual([]);
  });

  it("names the one who made a drum that a kit has borrowed", () => {
    expect(soundsLine(["garage_bd", "garage_cp"])).toBe("Sounds: garage by Karoryfer Lecolds; garage_cp by the FreePats project");
  });

  it("names the very work that a sound is cut from", () => {
    // Three volumes of one collection, each with an address of its own.
    const lines = soundsInFull(["aah", "ooh", "mouth", "jawharp", "junk_bd", "junk_sd:1", "junk_sh"]);
    expect(lines.map((line) => [line.split(":")[0], line.split("/").at(-1)])).toEqual([["aah, ooh, mouth", "Berklee44v5"], ["jawharp, junk_sh", "Berklee44v1"], ["junk", "Berklee44v12"]]);
    // In one line under the player it is one kit by one college.
    expect(soundsLine(["junk_bd", "junk_sh", "aah"])).toBe("Sounds: junk, aah by Berklee College of Music");
  });

  it("credits a maker in the words they asked for", () => {
    expect(soundsInFull(["rhodes"])).toEqual(["rhodes: jRhodes3c, based on jRhodes3d - https://github.com/sfzinstruments/jlearman.jRhodes3d, Jeff Learman, CC BY 4.0, https://github.com/sfzinstruments/jlearman.jRhodes3c"]);
  });

  it("knows a work for everything on the shelf, and fetches none that is not on it", () => {
    const from = new Set(Object.keys(shelf).map((name) => makerOf(name)));
    expect([...from].sort()).toEqual(["shelf", ...Object.keys(works)].sort());
    // get.py takes the addresses from the same list. Nobody writes one down a second time.
    const fetches = readFileSync(new URL("../scripts/sounds/get.py", import.meta.url), "utf8");
    for (const [id, { link }] of Object.entries(works)) expect(fetches.includes(link) || !fetches.includes(id), id).toBe(false);
  });

  it("stands in the notices that go with every copy, each work with its address beside what is cut from it", () => {
    const notices = readFileSync(new URL("../THIRD_PARTY_NOTICES.md", import.meta.url), "utf8"), paragraphs = notices.split(/\n\s*- /);
    for (const [name, id] of [...KITS.map(({ name }) => [name, whoseIs(name)!] as const), ...Object.keys(THINGS).map((name) => [name, makerOf(name)!] as const)]) {
      const { link } = SOURCES[id];
      expect(paragraphs.some((one) => one.includes(`\`${name}\``) && (id === "shelf" || one.includes(`(${link})`))), `${name}: ${link}`).toBe(true);
    }
  });

  it("names the room as well", () => {
    const bell = { sound: "hang", variant: 0, controls: { ir: "concerthall", room: 1 } }, note = { sound: "rhodes", variant: 0, controls: {} };
    expect(soundsLine(soundsOf([bell, note, bell]))).toBe("Sounds: hang by the FreePats project; concerthall by Sebastia V. Amengual Gari and others; rhodes by Jeff Learman");
  });

  it("tells the soundfonts apart that hide behind one General MIDI name", () => {
    expect(soundsLine(["gm_epiano1:1"])).toBe("Sounds: electric piano by Frank Wen");
    expect(soundsLine(["gm_epiano1:0"])).toMatch(/^Sounds: electric piano from General MIDI/);
  });

  it("calls things what people call them", () => {
    expect(soundsLine(["gm_acoustic_bass", "gm_slap_bass_1", "vibraphone_bowed", "studio_harp"])).toMatch(/acoustic bass, slap bass from .*; vibraphone bowed by .*; harp by /);
  });

  it("knows without the search index what the index knows, of every recording there is", () => {
    let all = 0;
    for (const [name, , measures] of index as unknown as [string, string, string][]) for (let i = 0; i < measures.length / 11; i++, all++) {
      const sound = `${name}:${i}`, from = makerOf(name) ?? aboutSound(sound)!.source;
      if (whoseIs(sound) !== (from === "synth" ? null : from)) expect.fail(`${sound} is from ${from}, not from ${whoseIs(sound)}`);
    }
    expect(all).toBeGreaterThan(4700);
    // As Strudel writes and counts them.
    expect([whoseIs("TR808_bd:1"), whoseIs("GM_EPIANO1:1"), whoseIs("gm_epiano1:-1"), whoseIs("Trio_BD"), whoseIs("my_kick"), whoseIs("mine"), whoseIs("toString")]).toEqual(["machines", "fluid", aboutSound("gm_epiano1:-1")!.source, "virtuosity-drums", null, null, null]);
  });

  it("knows the two in other people's packs that are not theirs", () => {
    expect(soundsInFull(["numbers:3"])).toEqual(["numbers: Numbers 0-20, Tim Kahn, CC BY 4.0, https://freesound.org/people/tim.kahn/packs/4372/"]);
    expect(soundsLine(["bd", "brk"])).toBe('Sounds: bd by Mot4i, Switch Angel and Ludens; brk from "Amen, Brother" by The Winstons (1969)');
    expect(soundsInFull(["brk"])).toEqual(['brk: "Amen, Brother" by The Winstons (1969), no licence is known, https://github.com/tidalcycles/uzu-drumkit/tree/main/brk']);
  });

  it("takes the engine's word for whose something is, where the name does not say it", () => {
    expect(soundsLine(["choir_aahs@fluid", "percussion@fluid", "violin"])).toMatch(/^Sounds: choir aahs, percussion by Frank Wen; violin by the University of Iowa/);
  });

  it("counts as Strudel does when a number has a fraction", () => {
    const at = (variant: number) => soundsLine(soundsOf([{ sound: "gm_epiano1", variant, controls: {} }]));
    expect([at(0.5), at(1.4), at(0.4)]).toEqual([at(1), at(1), at(0)]);
    expect(at(1)).toContain("Frank Wen");
  });

  it("does not make up a maker where none is known", () => {
    expect(soundsInFull(["RolandTR909_bd", "gm_epiano1:0"]).every((line) => /, no licence is known, https:/.test(line) && !/several|unknown/.test(line))).toBe(true);
    expect(soundsLine(["RolandTR909_bd", "RolandTR909_hh"])).toBe("Sounds: RolandTR909 from tidal-drum-machines");
  });

  it("gives in full what a licence asks for: the work, its maker, the terms and a link", () => {
    for (const [id, source] of Object.entries(SOURCES).filter(([, it]) => "credit" in it)) {
      const line = soundsInFull([...Object.keys(shelf), "piano", "dhin", "gm_epiano1:1", "numbers"]).find((it) => it.includes(source.title));
      for (const part of [source.by, source.licence!, source.link]) expect(line, id).toContain(part);
    }
  });
});
