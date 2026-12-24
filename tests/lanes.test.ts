// Which line of the code each note comes from (src/lanes), on what people and models really write: every piece in the
// gallery, every example in the guides, and the awkward ones by hand.
import { parse } from "acorn";
import { describe, expect, it } from "vitest";
import { Band } from "../src/lanes/band";
import { readCode } from "../src/lanes/code";
import { litAt, MOST_LANES, PAGE } from "../src/lanes/lanes";
import { muteEdit } from "../src/lanes/mute";
import { wordFor } from "../src/lanes/words";
import { STRUDEL_GALLERY } from "../src/strudel-gallery";
import { STRUDEL_GUIDES } from "../src/strudel-guide";
import strudelSounds from "../src/shared/data/strudel-sounds.json";
import { extractBlocks, parses } from "./guide-blocks";
import { run } from "./helpers/lanes";

const piece = (id: string) => STRUDEL_GALLERY.find((p) => p.id === id)!.code;
const examples = Object.entries(STRUDEL_GUIDES).flatMap(([topic, text]) => extractBlocks(topic, text).filter((b) => parses(b.code)));
/** Every lane by its name, with the first and the last word of the code it stands under. */
async function lanesOf(code: string, cycle = 0) {
  const { reading } = await run(code);
  while (reading.ahead());
  return reading.page(cycle).lanes.map((l) => ({ name: l.name, under: code.slice(l.from, l.to), notes: l.notes.length, silent: l.silent, rows: l.rows }));
}
const names = async (code: string) => (await lanesOf(code)).map((l) => l.name);

describe("the code's statements", () => {
  it.each([...STRUDEL_GALLERY.map((p) => [p.id, p.code] as const), ...examples.map((b) => [`${b.topic}:${b.line}`, b.code] as const), ["a tune in backticks", "const tune = `<\n  [c4 e4] [d4]\n  [e4]>`\nnote(tune)"] as const])("%s: where JavaScript ends them", (_, code) => {
    let ast: any;
    try { ast = parse(code, { ecmaVersion: 2022, allowAwaitOutsideFunction: true }); } catch { return; }
    const want = ast.body.filter((s: any) => s.type !== "EmptyStatement").flatMap((s: any) => (s.type === "VariableDeclaration" ? s.declarations.map((d: any, i: number) => code.slice(i ? d.start : s.start, d.end)) : [code.slice(s.start, s.end).replace(/;$/, "").trim()]));
    expect(readCode(code).statements.map((s) => code.slice(s.from, s.to))).toEqual(want);
  });
});

describe("the lanes of real pieces", () => {
  it("are called what their author called them", async () => {
    expect(await names(piece("still-water"))).toEqual(["kick", "snare", "hats", "ride", "bass", "keys", "pad", "lead"]);
    expect(await names(piece("lullaby"))).toEqual(["piano", "moon", "sea", "keys", "bass", "kick", "hats"]);
  });
  it("are called what is heard where nobody named them", async () => {
    expect(await names(piece("two-decks"))).toEqual(["kick", "clap", "hat", "saw", "kick", "snare", "hat", "piano", "sine"]);
    expect(await names(piece("signal-corruption"))).toEqual(["drums", "hat", "clap", "noise", "saw", "square"]);
  });
  it("are all there for a film in five scenes, and each that rests says from when, or until when", async () => {
    const { reading } = await run(piece("first-light"));
    while (reading.ahead());
    const all = [0, 12, 24, 36].map((at) => reading.page(at).lanes);
    expect(all[0]!.length).toBeGreaterThan(20);
    expect(all[0]!.length).toBeLessThan(MOST_LANES);
    for (const lane of all.flat()) {
      if (lane.notes.length) expect([lane.next, lane.last]).toEqual([null, null]);
      else expect(lane.next ?? lane.last, lane.name).not.toBeNull();
    }
  });
  it("say the very bar, not the page it is on", async () => {
    const { reading } = await run('a: s("<bd!6 ~!26>")\nb: s("<~!5 hh ~!26>")\nc: s("cp")');
    while (reading.ahead());
    const say = (at: number) => reading.page(at).lanes.map(({ name, next, last }) => `${name} ${next} ${last}`);
    expect(say(0)).toEqual(["a null null", "b 5 null", "c null null"]);
    expect(say(12)[0]).toBe("a 32 5");
    expect(say(12)[1]).toBe("b 37 5");
  });
  it("hold every note of every example in the guides, each once", async () => {
    let notes = 0, ran = 0;
    for (const { code } of examples) {
      const it = await run(code).catch(() => null);
      if (!it) continue;
      const heard = it.pattern.queryArc(0, PAGE).filter((h: any) => h.hasOnset() && h.value && typeof h.value === "object").length;
      const lanes = it.reading.page(0).lanes;
      expect(lanes.reduce((n, l) => n + l.notes.length, 0), code).toBe(heard);
      ran++;
      notes += heard;
    }
    expect(ran).toBeGreaterThan(60);
    expect(notes).toBeGreaterThan(1500);
  });
});

describe("awkward code", () => {
  const under = async (code: string) => (await lanesOf(code)).map((l) => [l.name, l.under]);
  it("labels, one of them silent", async () => {
    expect(await lanesOf(`$: s("bd*4")\n_keys: note("c e").s("gm_epiano1")\n$: s("hh*8")`)).toMatchObject([{ name: "kick", silent: false, notes: 16 }, { name: "keys", silent: true, notes: 8 }, { name: "hat", silent: false }]);
  });
  it("two lines that play the same constant, and the all() that changes them", async () => {
    expect(await under(`const riff = note("c4 e4")\n$: riff.s('piano')\n$: riff.s('gm_flute')\nall(x => x.add(note("0,12")))`)).toEqual([["piano", "$: riff.s('piano')"], ["flute", "$: riff.s('gm_flute')"]]);
  });
  it("a pad whose only characters are in constants it shares", async () => {
    const code = `const CHORDS = "<[c3,e3] [d3,f3]>"\nconst duck = "[0.3 1]*4"\nconst keys = note(CHORDS).struct("x ~ x").s('piano')\nconst pad = note(CHORDS).s('sawtooth').velocity(duck)\nstack(keys, pad)`;
    expect(await under(code)).toEqual([["keys", `const keys = note(CHORDS).struct("x ~ x").s('piano')`], ["pad", `const pad = note(CHORDS).s('sawtooth').velocity(duck)`]]);
  });
  it("no characters at all to go by", async () => {
    expect(await names(`$: note(seq(60, 64)).s('sawtooth')\n$: s('bd').fast(4)`)).toEqual(["saw", "kick"]);
    expect(await names(`stack(\n  note(60).s('sine'),\n  s('bd'),\n)`)).toEqual(["sine", "kick"]);
  });
  it("a spread in the middle, and a label in a loop", async () => {
    expect(await under(`stack(\n  s("bd"),\n  ...[60, 64].map((n) => note(n).s('sine')),\n  s("hh*2"),\n)`)).toEqual([["kick", `s("bd")`], ["sine", `...[60, 64].map((n) => note(n).s('sine'))`], ["hat", `s("hh*2")`]]);
    expect(await names(`for (const n of [48, 52]) {\n  $: note(n).s('piano')\n}\n$: s("hh*4")`)).toEqual(["piano", "hat"]);
  });
  it("a part that comes in after thirteen cycles has its lane from the start", async () => {
    expect(await lanesOf(`$: s("hh*8")\n$: s("<~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ bd*4>")`)).toMatchObject([{ name: "hat" }, { name: "kick", notes: 0 }]);
  });
  it("a note longer than the page is on every page it lasts through", async () => {
    const { reading } = await run(`note("c2").slow(16).s("gm_cello")`);
    for (const cycle of [0, 5, 11, 15.9]) expect(reading.page(cycle).lanes[0]!.notes).toMatchObject([{ from: 0, to: 16 }]);
  });
  it("nothing that sounds: no notes, a bare signal, a rest, a mistake at query time", async () => {
    for (const code of [`s("~")`, `sine.range(1, 5)`, `silence`, `note("c").fmap(x => { throw new Error("late") })`]) expect(await lanesOf(code), code).toEqual([]);
  });
  it("thousands of notes are read up to a limit, and the page says where", async () => {
    const { reading } = await run(`$: s("hh*2000")\n$: s("bd*4")`);
    const page = reading.page(0);
    expect(page.until).toBeLessThan(PAGE);
    expect(page.lanes.reduce((n, l) => n + l.notes.length, 0)).toBeLessThan(6000);
    expect(page.lanes.map((l) => l.name)).toEqual(["hat", "kick"]);
  });
  it("signals are read where they are cut into notes", async () => {
    expect(await lanesOf(`note(sine.range(40, 80).segment(16)).s("saw").lpf(sine.range(200, 2000))`)).toMatchObject([{ name: "saw", notes: 64 }]);
  });
});

describe("code that is changed while it plays", () => {
  const pad = `$: note("<c3 e3>").slow(4).s("gm_pad_warm")`, lit = (page: { lanes: { name: string; notes: any[] }[] }, t: number) => page.lanes.filter((l) => litAt(l.notes, t).length).map((l) => l.name);
  it("a pad that was sounding still sounds; a new one waits for its next beginning", async () => {
    const before = (await run(pad)).reading.page(4);
    const same = (await run(`${pad}\n$: s("bd*4")`)).reading.after(before, 5.5);
    expect(lit(same.page(5.5), 5.6)).toEqual(["pad", "kick"]);
    const other = (await run(`${pad.replace("c3", "d3").replace("e3", "f3")}\n$: s("bd*4")`)).reading.after(before, 5.5);
    expect(lit(other.page(5.5), 5.6)).toEqual(["kick"]);
    expect(lit(other.page(8), 8.1)).toEqual(["pad", "kick"]);
  });
});

// Both found by chance, in tests/properties/lanes.prop.test.ts.
describe("a long note", () => {
  const code = `stack(arrange([1, s("p1*2")], [2, s("p2*2")], [1, note("c2").slow(6).s('p3')]), s("p4*2"))`;
  it("is lit for as long as it sounds, over more than one page, also where its section is long over", async () => {
    const { reading, again } = await run(code), lit = (r: typeof reading, t: number) => r.page(t).lanes.flatMap((l) => litAt(l.notes, t)).some((n) => n.sound === "p3");
    // It begins in bar 4 and lasts six.
    const times = [2.9, 3.1, 5, 7.9, 8.1, 8.9, 9.1], want = [false, true, true, true, true, true, false];
    expect(times.map((t) => lit(reading, t))).toEqual(want);
    // And for whoever comes from somewhere else.
    expect(times.map((t) => lit(again(), t))).toEqual(want);
  });
});

describe("a function that two parts use", () => {
  it("is not silenced for one of them", async () => {
    const code = `const voice = (sound, line) => note(line).s(sound)\nconst k2 = s("p3*2")\nconst k1 = stack(stack(k2, voice('p4', "c4 ~ e4")))\nstack(\n  stack(stack(s("p1*2")), voice('p2', "c4 ~ e4")),\n  k1,\n)`;
    const { reading } = await run(code), lane = reading.page(0).lanes.find((l) => l.name === "voice")!;
    expect([...new Set(lane.notes.map((n) => n.sound))]).toEqual(["p2"]);
    expect(muteEdit(reading.code, lane)).toBeNull();
    // Where all of it is in the lane, it is.
    const own = (await run(code.replace("k2, voice('p4', \"c4 ~ e4\")", "k2"))).reading;
    expect(muteEdit(own.code, own.page(0).lanes.find((l) => l.name === "voice")!)).toMatchObject({ insert: ".hush()" });
  });
});

describe("words for sounds", () => {
  it("every sound the player has gets a word that fits a margin, and every drum a place on the kit", () => {
    const { samples, synths, gm } = strudelSounds as unknown as Record<string, string[]>;
    for (const sound of [...samples!, ...synths!, ...gm!]) expect(wordFor(sound, true).word, sound).toMatch(/^[a-z][a-z0-9 -]{0,17}$/i);
    for (const sound of samples!.filter((s) => /_(bd|sd|hh|oh|cp|cr|rd|rim|lt|mt|ht|sh|cb|tb|perc)$/.test(s))) expect(wordFor(sound, false), sound).toMatchObject({ program: 128 });
  });
  it("instruments by their names", () => {
    expect(["gm_acoustic_bass", "gm_epiano1", "gm_vibraphone", "steinway", "sawtooth", "RolandTR909_bd", "vibraphone_soft"].map((s) => wordFor(s, true).word)).toEqual(["bass", "piano", "vibes", "piano", "saw", "kick", "vibes"]);
    // Strudel's triangle is a synth, and what plays when nobody names a sound; the one that is struck is `triangles`.
    expect([wordFor("triangle", true), wordFor("triangles", false)]).toMatchObject([{ word: "triangle", program: 82 }, { word: "triangle", program: 128 }]);
    expect(["violin", "cello_pizz", "studio_piano", "upright_bass", "strings"].map((s) => wordFor(s, true))).toMatchObject([{ word: "violin", program: 40 }, { word: "cello", program: 42 }, { word: "piano", program: 0 }, { word: "bass", program: 32 }, { word: "strings", program: 48 }]);
    expect(wordFor("say_1f", false).program).toBeNull();
    expect(wordFor("crow", false).program).toBeNull();
  });
});

describe("the band", () => {
  it("one drummer for every line of drums, one pianist for both hands, two flutes for two", async () => {
    const { reading } = await run(`$: s("bd*4")\n$: s("hh*8")\n$: note("c4 e4").s("piano")\n$: note("c2").s("piano")\n$: note("c5").s("gm_flute")\n$: note("e5").s("gm_flute")\n$: s("crackle")`);
    const players = new Band().players(reading.page(0).lanes, 2);
    expect(players.map((p) => [p.label, p.figure, p.parts.length])).toEqual([["drums", "drums", 2], ["piano", "grand", 2], ["flute", "flute", 1], ["flute", "flute", 1]]);
    expect(players[0]!.notes.slice(0, 3)).toMatchObject([{ pitch: 36, start: 0, end: 0.5 }, { pitch: 42, start: 0, end: 0.25 }, { pitch: 42, start: 0.25 }]);
  });
  it("calls whoever has a line to themselves as the line is called, and those who share one by what they play", async () => {
    const called = async (code: string, page = 0) => { const { reading } = await run(code), band = new Band(); for (let k = 0; k < page; k++) band.players(reading.page(k * 4).lanes, 2); return band.players(reading.page(page * 4).lanes, 2).map((p) => p.label); };
    expect(await called(`stack(s("bd*4").bank("punch"), note("c3 e3 g3 b3").s("piano"))`)).toEqual(["drums", "piano"]);
    expect(await called(`all: stack(s("bd*4"), note("c3").s("piano"), note("c2").s("gm_acoustic_bass"))`)).toEqual(expect.arrayContaining(["drums", "piano", "bass"]));
    expect(await called(`tune: note("c5 e5").s("gm_flute")\nbeat: s("bd*4, hh*8")`)).toEqual(["tune", "beat"]);
    // The second of them comes in later.
    expect(await called(`$: note("c5 e5").s("<piano piano piano piano gm_flute>")`, 1)).toEqual(["piano", "flute"]);
  });
  it("stands there while it rests, as wide as it has been", async () => {
    const { reading } = await run(`$: note("<c4 e4 g4 b4 c6 ~ ~ ~ ~ ~ ~ ~>").s("piano")`), band = new Band();
    band.players(reading.page(0).lanes, 2);
    band.players(reading.page(4).lanes, 2);
    expect(band.players(reading.page(8).lanes, 2)).toMatchObject([{ low: 60, high: 84, notes: [] }]);
  });
  it("a violin that plucks has its bow in the air, and is the same violin", async () => {
    const { reading } = await run(`$: note("c5 e5").s("<violin violin_pizz>")\n$: note("c3").s("gm_pizzicato_strings")\n$: note("c2").s("gm_cello")`);
    const players = new Band().players(reading.page(0).lanes, 2);
    expect(players.map((p) => p.program)).toEqual([40, 45, 42]);
    expect(players[0]!.notes.map((n) => Boolean(n.plucked)).slice(0, 4)).toEqual([false, false, true, true]);
    expect(players[1]!.notes.every((n) => n.plucked)).toBe(true);
    expect(players[2]!.notes.some((n) => n.plucked)).toBe(false);
  });
});
