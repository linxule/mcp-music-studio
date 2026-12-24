import { describe, expect, it } from "vitest";
import strudelSounds from "../src/shared/data/strudel-sounds.json";
import { searchStrudel } from "../src/shared/strudel-search";
import { INSTRUMENTS } from "../src/strudel/instrument-names";
import { aboutSound, findSounds } from "../src/strudel/sounds/find";
import { kindOf, PLAIN } from "../src/strudel/sounds/kinds";
import { shelf } from "../src/strudel/sounds/shelf";
import { SOURCES } from "../src/strudel/sounds/sources";
import { STROKES } from "../src/strudel/sounds/strokes";

const writes = (text: string, options = {}) => findSounds(text, options).sounds.map(({ write }) => write);

describe("the index of sounds", () => {
  it("has every recording the player knows, with a word for it", () => {
    const names = [...strudelSounds.samples, ...strudelSounds.gm, ...INSTRUMENTS.map(({ name, taken }) => (taken ? `studio_${name}` : name))];
    expect(names.length).toBeGreaterThan(990);
    expect(names.filter((name) => !kindOf(name))).toEqual([]);
    expect(names.filter((name) => !aboutSound(name))).toEqual([]);
  });

  it("knows which instruments sound octaves above what is written", () => {
    // Looked at a second way, too: a "g#3" of `kawai` has nothing at 208 Hz, 53 dB under what it has at 415.
    expect(["kawai", "sax", "marimba", "kalimba", "folkharp"].map((s) => aboutSound(s)!.shift)).toEqual([12, 12, 12, 12, 12]);
    expect(["piano", "steinway", "harp", "fmpiano", "gm_flute"].map((s) => aboutSound(s)!.shift)).toEqual([0, 0, 0, 0, 0]);
  });

  it("reads a sound as Strudel does: any capitals, a short bank name, round again after the last", () => {
    expect(aboutSound("TR808_bd:3")!.write).toBe("RolandTR808_bd:3");
    expect(aboutSound("rolandtr808_BD")!.write).toBe("RolandTR808_bd:0");
    expect(aboutSound("bd:9")!.write).toBe("bd:1");
    expect(aboutSound("nothing_like_it")).toBeNull();
  });

  it("measures what the names say: a closed hat is shorter than an open one and brighter than its kick", () => {
    const of = (kit: string, drum: string) => aboutSound(`${kit}_${drum}`)!;
    for (const kit of ["RolandTR808", "RolandTR909", "LinnDrum", "RolandTR606", "OberheimDMX"]) {
      expect(of(kit, "hh").seconds, kit).toBeLessThan(of(kit, "oh").seconds);
      expect(of(kit, "hh").bright, kit).toBeGreaterThan(2 * of(kit, "bd").bright);
    }
  });
});

describe("finding a sound by words", () => {
  it("knows it by any of its names, and the longest name first", () => {
    // The first and the fourth were struck softly, the fourth so that nobody hears it beside others: they come after those that are heard.
    expect(writes("thumb piano").slice(0, 5)).toEqual(expect.arrayContaining(["kalimba2", "kalimba3", "kalimba5"]));
    expect(writes("thumb piano", { most: 12 })).toContain("kalimba");
    expect(aboutSound("kalimba4")!.words).toContain("hardly audible");
    expect(findSounds("electric piano").sounds.every(({ kind }) => /electric|synthetic|Rhodes|Wurlitzer|Pianet|FM piano/.test(kind))).toBe(true);
    expect(findSounds("wooden").sounds.length).toBe(8);
  });

  it("knows a machine by a part of its name", () => {
    // Ours comes first, and theirs is still there for those who want it.
    expect(writes("808 kick")[0]).toMatch(/^boom_bd/);
    expect(writes("tr808 kick", { most: 20 }).filter((write) => write.startsWith("RolandTR808_bd")).length).toBeGreaterThan(5);
    expect(writes("clap from the linn").every((write) => /linn/i.test(write))).toBe(true);
  });

  it("judges a character among its own kind", () => {
    const [first] = findSounds("long clap").sounds;
    // Longer than nearly every clap, and shorter than any gong.
    expect(first!.kind).toBe("clap");
    expect(first!.seconds).toBeLessThan(aboutSound("gong")!.seconds);
  });

  it("finds the samplers when it is asked for dust", () => {
    const old = /^dust_|SP12|DMX|Linn|Drumulator|RZ1|SK1|707|505|626|MPC60|HR16|RX5|LM8953|T3|DPM48/;
    const found = findSounds("a dusty kick", { most: 12 }).sounds;
    expect(found[0]!.write).toMatch(/^dust_/);
    expect(found.filter(({ write }) => old.test(write)).length).toBeGreaterThan(5);
    // A drum in a room leaves something behind as well. That is not dust.
    expect(found.filter(({ write }) => /^(trio|garage|brushes|seventies|body|junk|ghana)_/.test(write))).toEqual([]);
  });

  it("puts a sound that may be used before one of which nobody knows", () => {
    expect(findSounds("cowbell").sounds[0]!.licensed).toBe(true);
    expect(Object.values(SOURCES).filter(({ licence }) => licence === null).length).toBe(4);
    expect([aboutSound("brk")!.licensed, aboutSound("bd")!.licensed, aboutSound("numbers:3")!.licensed, aboutSound("crow")!.licensed]).toEqual([false, true, true, false]);
  });

  it("finds what we chose by what one would say, and says what is to be known of it", () => {
    for (const [asked, wanted] of Object.entries({ "wolves": "wolves:0", "choir": "aah", "saloon piano": "parlour", "staple gun": "staplegun:0", "jazz ride": "trio_rd:0", "sub bass": "boom_bass:0", "hand drum": "tabla:0", "handpan": "hang" })) {
      const found = findSounds(asked).sounds;
      expect(found.map(({ write }) => write), asked).toContain(wanted);
      expect(found.find(({ write }) => write === wanted)!.about, asked).toBeTruthy();
    }
    expect(aboutSound("bd")!.about).toBeNull();
  });

  it("finds a kit as a kit: by its music, by a machine it is like, by what we say of it", () => {
    const kits = (text: string) => findSounds(text).kits.map(({ write }) => /\("(\w+)"\)/.exec(write)![1]);
    for (const [asked, wanted] of Object.entries({
      "a drum kit for reggae": "trio", "a drum kit for techno": "punch", "techno": "punch", "jazz drums": "trio", "trash": "junk", "lo-fi hip hop kit": "dust", "808 drum machine": "boom", "a warm grainy kit": "dust",
      "big rusty rock kit": "garage", "latin percussion": "hands", "Beijing opera": "opera", "something for sci-fi, drums": "sun", "bossa nova drum kit": "tin", "R&B drums": "boom", "drum and bass kit": "dust",
    })) expect(kits(asked)[0], asked).toBe(wanted);
    // No single drum in its place; and the kit is not offered to who wants one drum.
    expect(findSounds("a drum kit for reggae")).toMatchObject({ sounds: [], unread: [] });
    for (const one of ["jazz ride", "808 kick", "metal crash", "steel drums", "taiko drums"]) expect(kits(one), one).toEqual([]);
    expect(writes("jazz ride")[0]).toMatch(/^trio_rd/);
    expect(writes("techno kick")[0]).toMatch(/^punch_bd/);
    expect(kits("a drum kit").length).toBeGreaterThan(3);
    // The old machines are found by name, and are not said to be free.
    expect(findSounds("LinnDrum kit").kits).toEqual([expect.objectContaining({ write: '.bank("LinnDrum")', licensed: false, words: null })]);
  });

  it("says so to a model that asks, kits before sounds", () => {
    expect(searchStrudel("a drum kit for reggae")).toMatch(/^## Kits that fit, best first\n[^]*?\n- \.bank\("trio"\)/);
    expect(searchStrudel("trash")).toMatch(/^## Kits that fit[^]*\.bank\("junk"\)[^]*## Sounds that fit[^]*s\("junk_/);
    expect(searchStrudel("二胡")).toMatch(/^## Sounds that fit[^]*s\("erhu"\)/);
    expect(searchStrudel("LinnDrum kit")).toContain("Nobody has said that its samples may be used");
  });

  it("knows what a stroke is, and not only where it stands in its kit", () => {
    for (const [asked, wanted] of Object.entries({ "conga percussion": /^hands_(lt|mt|ht)/, "conga": /^hands_/, "breaking glass": /^junk_cr:1$/, "door slam": /^junk_bd:2$/, "claves": /_perc:0$|_rim$/, "guiro": /^(tin|dust)_perc:/, "brush snare": /^garage_sd:2$/, "small gong": /^opera_/, "circular saw": /^workshop:2$/ }))
      expect(writes(asked)[0], asked).toMatch(wanted);
    // The clave of a rhythm box is no conga.
    expect(aboutSound("boom_perc:0")!.kind).toBe("claves");
    expect(findSounds("conga", { most: 30 }).sounds.some(({ kind }) => /clave/.test(kind))).toBe(false);
    for (const [name, strokes] of Object.entries(STROKES)) expect(strokes.length, name).toBe(Object.values(shelf[name]!).length);
  });

  it("takes glass for a thing when no other is named, and for brightness when one is", () => {
    const glass = findSounds("something glassy and slow").sounds;
    expect(glass.slice(0, 3).every(({ kind }) => /glass/.test(kind))).toBe(true);
    expect(findSounds("glassy electric piano").sounds.every(({ kind }) => /piano|Rhodes/.test(kind))).toBe(true);
  });

  it("names the nearest there is when an instrument is not here, and a guitar for a guitar", () => {
    expect(findSounds("guzheng").sounds.map(({ kind }) => kind)).toEqual(expect.arrayContaining(["koto", "dan tranh"]));
    expect(findSounds("pipa").sounds[0]!.kind).toBe("shamisen");
    expect(findSounds("steel guitar")).toMatchObject({ unread: [], sounds: expect.arrayContaining([expect.objectContaining({ kind: "steel-string guitar" })]) });
    expect(findSounds("guitar").sounds.some(({ kind }) => /bass/.test(kind))).toBe(false);
    // Its files are there and good; for a while they were read wrongly and measured as silence.
    for (const guitar of ["gm_acoustic_guitar_steel:0", "gm_acoustic_guitar_steel:6"]) expect(aboutSound(guitar)!.loud, guitar).toBeGreaterThan(-25);
    expect(aboutSound("framedrum:0")!.words).toEqual(["as good as silent"]);
  });

  it("takes a word alone for the plain thing, whatever stands beside it, and the special kind only when it is said", () => {
    for (const asked of ["piano", "soft piano recorded felt", "sad song piano", "dark quiet piano", "a gentle piano"]) expect(writes(asked)[0], asked).toBe("piano");
    for (const asked of ["honky-tonk piano", "saloon piano", "ragtime piano", "ragtime"]) expect(writes(asked)[0], asked).toBe("parlour");
    for (const [asked, wanted] of Object.entries({ "sad guitar": "guitar", "twang guitar": "twang", "distorted guitar": "gm_distortion_guitar:0", "808 bass": "boom_bass:0", "electric piano": "rhodes", "cowbell": "boom_cb:0", "ride bell": "trio_rd:1", "jaw harp": "jawharp:0" })) expect(writes(asked)[0], asked).toBe(wanted);
  });

  it("has for the plain thing only what may be used, is in tune, is heard, and sounds where it is written", () => {
    for (const [word, names] of Object.entries(PLAIN)) {
      expect(writes(word)[0], word).toMatch(new RegExp(`^${names[0]}(?::0)?$`));
      for (const name of names) {
        const it = aboutSound(name)!;
        expect([it.licensed, it.shift, it.sour, it.loud > -26], name).toEqual([true, 0, 0, true]);
      }
    }
  });

  it("reads any script, and says what it did not understand", () => {
    expect(writes("二胡")).toEqual(["erhu"]);
    expect(findSounds("陶笛 二胡").unread).toEqual(["陶笛"]);
    expect(findSounds("барабан")).toEqual({ kits: [], sounds: [], unread: ["барабан"], named: [] });
    expect(findSounds("une grosse caisse claire").unread).toEqual(["une", "grosse", "caisse", "claire"]);
    expect(writes("cajón")[0]).toBe("hands_bd");
  });

  it("knows how loud the wolves get, though they take their time", () => {
    for (const long of ["wolves:0", "solarwind:0", "solarwind:3", "angelpad:0", "workshop:3"]) expect(aboutSound(long)!.loud, long).toBeGreaterThanOrEqual(-19);
  });

  it("says which words it did not know, and finds nothing for nothing", () => {
    expect(findSounds("a smoky sax").unread).toEqual(["smoky"]);
    expect(findSounds("smoky xyzzy")).toEqual({ kits: [], sounds: [], unread: ["smoky", "xyzzy"], named: [] });
    expect(findSounds("")).toEqual({ kits: [], sounds: [], unread: [], named: [] });
    expect(findSounds("darker", { like: "nothing_like_it" }).unread).toEqual(["nothing_like_it"]);
  });
});
