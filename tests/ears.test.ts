// What the model is told about its pattern (src/ears): facts as facts, and only what is likely to go wrong as wrong.
import { describe, expect, it } from "vitest";
import { rhythm } from "../src/ears/words";
import { missing } from "../src/ears/sounds";
import { STRUDEL_GALLERY } from "../src/strudel-gallery";
import { listenTo } from "./helpers/ears";

const piece = (id: string) => STRUDEL_GALLERY.find((p) => p.id === id)!.code;
const text = async (code: string) => (await listenTo(code)).text;
const line = async (code: string, starts: string) => (await text(code)).split("\n").find((l) => l.startsWith(starts));

describe("a part", () => {
  it("drums, as a drummer would say them", async () => {
    expect(await line(`$: s("bd*4")\n$: s("~ cp ~ cp")\n$: s("hh*8")\n$: s("[~ oh]*4")\n$: s("rim(3,8)")`, "- kick")).toBe("- kick every beat; clap beats 2 and 4; hat 8ths; open hat off-beats; rim [x... ..x. .... x...]; the same every bar");
  });
  it("a bass under its own name, how high it goes and when it comes back", async () => {
    expect(await line(`const bass = note("<c2 eb2 g1 [f1 g1]>").s("sawtooth")\nstack(bass, s("bd*4"))`, "- \"bass\"")).toBe("- \"bass\" (saw): f1-eb2, beat 1; 4-bar loop");
  });
  it("what an author put on one line, player by player", async () => {
    const said = await text(`stack(s("bd*4"), s("hh*8"), note("c2*2").s("sawtooth"), note("<[c4,eb4,g4] [bb3,d4,f4]>").s("gm_epiano1"))`);
    expect(said).toContain("- drums: kick every beat, hat 8ths; same every bar");
    expect(said).toContain("- saw: only c2, beats 1 and 3");
    expect(said).toContain("- piano: bb3-g4, chords of 3, beat 1; 2-bar loop");
  });
  it("a plain note() is Strudel's own synth, and no percussion", async () => {
    expect(await line(`note("c4 e4 g4 b4")`, "- triangle")).toBe("- triangle: c4-b4, every beat; same every bar");
  });
  it("a filter that opens over eight bars moves, and an accent in every bar does not", async () => {
    expect(await line(`note("c3*8").s("sawtooth").lpf(sine.range(300, 3000).slow(8))`, "- saw")).toMatch(/lpf 300-3000 over 8 bars$/);
    expect(await line(`s("hh*8").gain("[.8 .4]*4")`, "- hat")).toBe("- hat: 8ths; same every bar");
  });
  it("one that is late, or swings, still plays the same", async () => {
    expect(await line(`s("hh*8").swingBy(1/3, 4)`, "- hat")).toBe("- hat: 8ths, shuffled; same every bar");
    expect(await line(`s("hh*16").swingBy(1/6, 8)`, "- hat")).toBe("- hat: 16ths, swung; same every bar");
    expect(await line(`s("hh*8").late(rand.range(0, .01))`, "- hat")).toBe("- hat: 8ths, loose; same every bar");
  });
  it("a break in another order is another bar", async () => {
    expect(await line(`s("brk").splice(8, "<[0 1 2 3 4 5 6 7] [0 1 2 3 4 5 2 2]>")`, "- brk")).toContain("2-bar loop");
  });
  it("one that is turned down all the way is not heard", async () => {
    const { heard } = await listenTo(`$: s("bd*4")\n$: s("hh*8").gain(0)\n_quiet: s("cp*2")`);
    expect(heard.parts.map((p) => p.name)).toEqual(["kick"]);
  });
});

// Kimi's twelve on this branch, 23 December: each statement that was wrong, and one like it that is right.
describe("what is said is so", () => {
  const said = async (code: string) => (await text(code)).split("\n");
  it("who leaves has left, and nobody is a part of the form", async () => {
    expect(await said(`arrange([2,s("bd*4")],[2,s("cp*2")],[4,s("~")])`)).toContain("Form, by bars: 1-2 kick | 3-4 clap | 5-8 silence; then again from the start (16 s).");
  });
  it("a bar that is masked is no bar like the others", async () => {
    expect(await line(`s("bd*4, hh*8").mask("<1 1 0 1>")`, "- drums")).toContain("one bar, which rests in 1 of 4");
    expect(await line(`s("bd*4, hh*8").mask("<1 1 1 1>")`, "- drums")).toContain("same every bar");
  });
  it("silence before the music is an intro", async () => {
    expect(await said(`arrange([20,s("~")],[4,stack(s("bd*4"),note("c3 e3 g3 e3").s("piano"))])`)).toContain("Form, by bars: 1-20 silence | 21-24 drums and piano; then again from the start (48 s).".replace("drums", "kick"));
    expect(await text(`s("~")`)).toBe("");
  });
  it("one wrong part does not take the key with it", async () => {
    const tune = `note("c4 d4 e4 g4 a4 f4 e4 b3").s("piano")`;
    expect(await line(`stack(${tune}, note("c#2").s("sawtooth"))`, "Key")).toBe("Key: C major, by the notes; outside it c# (saw).");
    expect(await line(`stack(${tune}, note("c2").s("sawtooth"))`, "Key")).toBe("Key: C major, by the notes.");
  });
  it("whoever is turned down is said to be, and gives nobody his name", async () => {
    const lines = await said(`stack(s("bd*4, hh*8"), note("c2 e2 g2").s("sawtooth").gain(0))`);
    expect(lines).toContain("- drums: kick every beat, hat 8ths; same every bar");
    expect(lines).toContain("Turned all the way down: saw.");
  });
  it("notes between the steps are not called by chords they are not", async () => {
    const lines = await said(`freq("<[261.626,329.628,391.995] [261.626,339.4,391.995]>").s("sine")`);
    expect(lines.join()).not.toMatch(/Chords|Key/);
    expect(lines.join()).toContain("a tuning of its own");
    expect(await line(`note("<[c4,e4,g4] [c4,f4,g4]>").s("sine")`, "Chords")).toBe("Chords: C Csus4, one a bar.");
  });
  it.each([
    [`setcps(120/60/3.5)\ns("bd(3,7), hh*7")`, "7 steps to it, 240 a minute"], [`setcps(120/60/4)\ns("bd*4, hh*8")`, "120 BPM with four beats to it"],
    [`setcps(120/60/3)\nstack(s("bd ~ ~"), s("~ hh hh"), note("c2 g2 g2").s("sine"))`, "120 BPM with three beats to it"], [`setcps(120/60/4)\ns("bd*4, hh*12")`, "120 BPM with four beats to it"],
  ])("the metre is the one that is played: %s", async (code, metre) => expect((await said(code))[0]).toContain(metre));
  it("in three, the beats are counted in three", async () => {
    expect(await line(`setcps(120/60/3)\nstack(note("c2 ~ ~").s("sine"), note("~ [c4,e4] [c4,e4]").s("piano"))`, "- piano")).toContain("two notes at once, beats 2 and 3");
  });
  it("the order in which controls are written changes nothing", async () => {
    const both = await Promise.all(["'note:velocity':'c4:.5','note:pan':'e4:.2'", "'note:pan':'e4:.2','note:velocity':'c4:.5'"].map((keys) => text(`pure({s:'sawtooth',${keys}})`)));
    expect(both[0]).toContain('"note:pan"');
    expect(both[0]).toBe(both[1]);
  });
  it("of many, the bass and the tune are named", async () => {
    const pads = Array.from({ length: 9 }, (_, i) => `const pad${i} = note("[c${3 + (i % 2)},e4,g4]").s("gm_pad_warm").pan(${i / 9})`).join("\n");
    const code = `${pads}\nconst bass = note("c2 g1").s("sine")\nconst tune = note("e5 g5 a5 b5").s("violin")\narrange([4, s("hh*8")], [4, stack(${Array.from({ length: 9 }, (_, i) => `pad${i}`).join(", ")}, bass, tune)])`;
    const form = await line(code, "Form");
    expect(form).toMatch(/"bass", "tune" and 6 more|"bass".*"tune" and \d more/);
    expect(await line(code, '- "bass"')).toBeDefined();
  });
});

describe("the whole", () => {
  it("a loop is said to be one, as a fact", async () => {
    const said = await text(`setcps(.5)\nstack(\n  s("bd*4"),\n  note("<c2 g1>").s("sawtooth").gain(.5)\n)`);
    expect(said).toContain("It all comes back after 2 bars (4 s); nobody comes in or drops out.");
    expect(said).not.toContain("go wrong");
  });
  it("the form of a real track, and how long it is", async () => {
    expect(await line(piece("still-water"), "Form")).toBe('Form, by bars: 1-8 "hats", "keys", "pad" and "lead" | 9-24 + "kick", "snare" and "bass", - "pad" | 25-40 + "ride" and "pad", new notes for "lead" | 41-48 "keys", "pad" and "lead"; then again from the start (1:51).');
  });
  it("the same drummer in every section is one drummer", async () => {
    const said = await text(`arrange(\n  [4, stack(\n    s("hh*8"),\n    note("c4*2").s("piano"))],\n  [4, stack(\n    s("bd*4"),\n    note("e4*4").s("piano"))]\n)`);
    expect(said).toContain("- piano: c4-e4, beats 1 and 3; 8-bar loop");
    expect(said).toContain("Form, by bars: 1-4 hat and piano | 5-8 + kick, - hat, new notes for piano; then again");
  });
  it("key and chords by the names musicians use", async () => {
    const said = await text(`stack(\n  note("<[e4,g4,b4] [c4,e4,g4] [f4,a4,c5] [f4,g4,b4]>").s("piano"),\n  note("<c2 a1 d2 g1>").s("gm_acoustic_bass")\n)`);
    expect(said).toContain("Key: C major");
    expect(said).toContain("Chords: Cmaj7 Am7 Dm7 G7, one a bar.");
  });
  it("a chord that was written down keeps its name, whatever is left out of it or lies under it", async () => {
    expect(await line(`stack(chord("<Fm9 Db^9 C7#9>").voicing().struct("x(3,8)").s("gm_epiano1"), note("<f1 c2>*4").s("sawtooth"))`, "Chords")).toBe("Chords: Fm9 Dbmaj9 C7#9, one a bar.");
  });
  it("a wrong note is told as what it is: outside", async () => {
    expect(await line(`stack(\n  note("c4 d4 e4 f4 g4 a4 b4 c5").s("piano"),\n  note("<c2!7 f#2>").s("gm_cello")\n)`, "Key")).toBe("Key: C major, by the notes; outside it f# (cello).");
  });
  it("the tempo as people say it", async () => {
    expect(await text(`setcps(130/60/4)\ns("bd*4")`)).toContain("1 bar = 1 cycle = 1.8 s; 130 BPM with four beats to it");
  });
  it("when there is too much to read, it says so", async () => {
    const { text: said, heard } = await listenTo(`$: s("hh*400").pan(rand)\n$: s("bd*4")`, { ms: 60 });
    expect(heard.cut).toBe(true);
    if (heard.parts.length) expect(said).toContain("where reading stopped");
  });
});

describe("rhythm", () => {
  it.each([
    [[0, .25, .5, .75], "every beat"], [[.25, .75], "beats 2 and 4"], [[0], "beat 1"], [[.125, .375, .625, .875], "off-beats"],
    [[0, 3 / 16, 3 / 8, 5 / 8, 3 / 4], "[x..x ..x. ..x. x...]"], [[0, 1 / 3, 1 / 2], "[x.. .x. x.. ...] (triplets)"], [[0, 1 / 5, 2 / 5], "3 a bar, on a grid of 5"], [[], ""],
    [[0, 5 / 32, 1 / 4, 13 / 32], "[x.x. x.x. .... ....], swung"], [[0, 1 / 6, 1 / 4, 5 / 12], "[x.x. x.x. .... ....], shuffled"], [[1 / 6], "[..x. .... .... ....], shuffled"], [[0, 1 / 16 + 0.01, 1 / 8, 3 / 16 + 0.01], "[xxxx .... .... ....], swung"], [[0.004, 0.13, 0.247], "[x.x. x... .... ....], loose"],
  ])("%j: %s", (places, said) => expect(rhythm(places)).toBe(said));
});

describe("what is likely to go wrong", () => {
  const BEAT = `s("bd*4, ~ cp, hh*8")`;
  it.each([
    ["note", `"f5:.9 e5:.6".as('note:velocity').s('piano')`, `"f5:.9 e5:.6".as("note:velocity").s('piano')`],
    ["note", `s("sawtooth*4")`, `s("bd*4, white*2, gong")`],
    ["muffled", `s("bd ~ sd ~").lpf(1)`, `s("bd ~ sd ~").lpf(100)`],
    ["muffled", `note("c4 e4 g4").s("sawtooth").lpf(1).lpdepth(0)`, `note("c4 e4 g4").s("sawtooth").lpf(1).lpsync(4).lpdepth(5)`],
    ["note", `note(chord("<Dm Am>").voicing()).s("violin")`, `chord("<Dm Am>").voicing().s("violin")`],
    ["steps", `s("snare_modern").n("[~ ~ ~ ~ 16 ~ ~ 9 ~ 8 ~ ~ 15 ~ ~ 10]")`, `n("[~ ~ ~ ~ 16 ~ ~ 9 ~ 8 ~ ~ 15 ~ ~ 10]").s("snare_modern")`],
    ["steps", `stack(s("bd*4"), s("piano").note("c4 e4 g4 e4"))`, `stack(s("bd*4"), s("piano*4").note("c4 e4 g4 e4"))`],
    ["steps", `s("piano").note("c4 e4 g4 e4")`, `s("piano").note("c4 e4 g4 e4").struct("x*4")`],
    ["below", `note("c3 e3").s("sine").gain("1 -1")`, `note("c3 e3").s("sine").gain("1 0")`],
    ["octave", `stack(note("[c4,e4,g4]").s("piano"), note("c4").s("sine"), note("c4 d4 e4 g4").s("gm_flute"))`, `stack(note("[c4,e4,g4]").s("piano"), note("c2").s("sine").distort(1), note("c4 d4 e4 g4").s("gm_flute"))`],
    ["tempo", `setcps(120/60)\ns("bd*4, hh*8")`, `setcps(300/60/4)\ns("bd*4, hh*8")`],
    ["drowned", `stack(s("bd*4"), note("c5 e5 g5 e5").s("marimba"))`, `stack(s("bd*4"), note("c5 e5 g5 e5").s("marimba").bank("studio"))`],
    ["drowned", `stack(s("bd*4"), s("hh*8").gain(.1))`, `stack(s("bd*4"), s("hh*8"))`],
    ["drowned", `stack(s("bd*4"), s("clave*4"))`, `stack(s("bd*4").mask("<1 0>"), s("clave*4"))`],
    ["drowned", `stack(s("bd*4"), note("c4 e4").s("sawtooth").gain(.02))`, `stack(s("bd*4"), note("c4 e4").s("sawtooth").distort(3).gain(.02))`],
    ["muffled", `note("c4 e4").s("sawtooth").lpf(90)`, `note("c4 e4").s("sawtooth").lpf(90).lpenv(4)`],
    ["attack", `note("c4*8").s("sawtooth").attack(1)`, `note("c4").s("sawtooth").attack(1)`],
    ["mud", `stack(\n  note("c2").s("sawtooth"),\n  note("d2").s("gm_cello")\n)`, `stack(\n  note("c2").s("sawtooth"),\n  note("g3").s("gm_cello")\n)`],
    ["mud", `note("[c2,e2,g2]").s("piano")`, `note("[c2,g2,e4]").s("piano")`],
    ["rub", `stack(\n  note("c4").s("gm_flute"),\n  note("c#4").s("gm_oboe")\n)`, `stack(\n  note("g2 b3").s("piano"),\n  note("[g3,b3,f4]").s("piano"),\n  note("ab4").s("gm_oboe")\n)`],
    ["tempo", `setcps(120/60)\ns("bd*4")`, `setcps(2)\ns("bd")`],
    ["echo", `stack(\n  s("cp*2").delay(.5).delaytime(.25),\n  note("c4*2").s("piano").delay(.5).delaytime(.5)\n)`, `stack(\n  s("cp*2").delay(.5).delaytime(.25),\n  note("c4*2").s("piano").delay(.5).delaytime(.5).orbit(2)\n)`],
    ["echo", `setcps(.52)\nstack(${BEAT}, note("c4").s("piano").delay(.5).delaytime(.28))`, `setcps(.52)\nstack(${BEAT}, note("c4").s("piano").delay(.5).delaysync(3/16))`],
    ["duck", `stack(\n  s("bd*4").duckorbit(2),\n  note("c3").s("sawtooth")\n)`, `stack(\n  s("bd*4").duckorbit(2),\n  note("c3").s("sawtooth").orbit(2)\n)`],
    ["duck", `stack(\n  s("bd*4").duckorbit(1),\n  note("c3").s("sawtooth")\n)`, `stack(\n  s("bd*4").duckorbit(2),\n  note("c3").s("sawtooth").orbit(2)\n)`],
    ["sub", `note("e1 g1").s("sine")`, `stack(\n  note("e1 g1").s("sine"),\n  note("e2 g2").s("sawtooth")\n)`],
    ["kicks", `stack(\n  s("bd*4"),\n  s("bd ~").bank("RolandTR808")\n)`, `stack(\n  s("bd ~"),\n  s("~ bd").bank("RolandTR808")\n)`],
    ["thirds", `stack(s("bd*4, hh*16"), note("<[c3 e3 g3 e3]!7 [c3 e3 [g3 a3 b3] e3]>").s("piano"))`, `stack(s("bd*4, hh*16"), note("<[c3 e3 g3 e3]!7 [c3 e3 [g3 a3 b3] e3]>").s("piano"), note("<c2!7 [c2 c2 [g2 a2 b2] e2]>").s("cello"), note("<c5!7 [c5 e5 [g5 a5 b5] e5]>").s("violin"))`],
    ["thirds", `stack(\n  s("bd*4, hh*16"),\n  s("<[cp ~ cp cp]!7 [cp [~ ~ cp] cp cp]>")\n)`, `stack(\n  s("bd*4, hh*16"),\n  s("<[cp ~ cp cp]!7 [cp cp*3 cp cp]>")\n)`],
    ["range", `note("c9 e9").s("sine")`, `note("c6 e6").s("sine")`],
    ["unheard", `s("bd*4").amp(.5)`, `s("bd*4").gain(.5)`],
    ["voices", `note("c4*32").s("sawtooth").release(20)`, `note("c4*32").s("sawtooth").release(.2)`],
  ])("%s", async (kind, wrong, right) => {
    expect((await listenTo(wrong)).faults).toContain(kind);
    expect((await listenTo(right)).faults).not.toContain(kind);
  });
});

describe("sounds that are not there", () => {
  it.each([["kick", undefined, "bd"], ["gm_electric_piano_1", undefined, "gm_epiano1"], ["gm_violins", undefined, "gm_violin"], ["accordion", undefined, "gm_accordion"], ["snare", "RolandTR808", "sd"], ["bd", "RolandTR99", ".bank('RolandTR909')"], ["cb", "RolandTR909", "one of its own: bd cp cr hh ht lt mt oh rd rim sd"]])("%s in %s: %s", (s, bank, instead) => expect(missing(s, bank)?.instead).toBe(instead));
  it("and ones that are", () => { for (const [s, bank] of [["bd"], ["BD"], ["gm_flute"], ["say_12ab"], ["bd", "tr909"], ["bd", "RolandTR909"], ["bd", "Linn"], ["RolandTR909_bd"], ["violin"], ["piano", "studio"], ["bd", "boom"], ["dust_bd:3".split(":")[0]!]] as [string, string?][]) expect(missing(s, bank), s).toBeNull(); });
  it("one that a machine has not got, and one that every kit of ours has", () => {
    expect(missing("cp", "KorgMinipops")).toMatchObject({ sound: "KorgMinipops:cp", instead: expect.stringContaining("bd") });
    expect(missing("cp", "tin")).toBeNull();
  });
  it("what sounds an octave above its note is heard there, and told as it is written", async () => {
    expect(await line(`note("c4 e4 g4 c5").s("kalimba")`, "- kalimba")).toContain("c4-c5, sounds an octave higher");
    expect(await line(`note("c4 e4 g4 c5").s("steinway")`, "- piano")).not.toContain("octave");
  });
  it.each([
    ["moogbass", ["sawtooth", "gm_synth_bass_1", "gm_synth_bass_2"]], ["moog_bass", ["sawtooth", "gm_synth_bass_1", "gm_synth_bass_2"]], ["MoogBass2", ["sawtooth", "gm_synth_bass_1", "gm_synth_bass_2"]], ["reese", ["sawtooth", "gm_synth_bass_1", "gm_synth_bass_2"]],
    ["bass1", ["darkbass", "upright_bass", "boom_bass"]], ["analogkick", ["boom_bd", "punch_bd", "tin_bd"]], ["superhat", ["boom_hh"]], ["warm_pad", ["gm_pad_warm"]], ["laser", ["sun_perc"]], ["vocals", ["aah", "ooh"]], ["synth_lead", ["sawtooth"]], ["moog", ["sawtooth"]], ["kickdrum", ["boom_bd"]], ["drum", ["bd"]],
  ])("%s is not there, and what it is called after is", (name, near) => {
    const said = missing(name)!.instead!;
    for (const one of near) expect(said).toMatch(new RegExp(`\\b${one}\\b`));
    // Whatever is suggested is there.
    for (const one of said.split(/, | or /)) expect(missing(one.replace(/:\d+$/, "")), one).toBeNull();
    expect(said.split(/, | or /).length).toBeLessThanOrEqual(3);
  });
  it("a name of a thousand parts is looked at no longer than another", () => {
    const began = performance.now();
    for (let i = 0; i < 64; i++) missing(`moogbass${i}_${"kickbasspad".repeat(100)}`);
    expect(performance.now() - began).toBeLessThan(2000);
  });
  it("nothing is suggested for what is like nothing", () => { for (const sound of ["definitely_not_a_sound", "superduper"]) expect(missing(sound)).toEqual({ sound }); });
});
