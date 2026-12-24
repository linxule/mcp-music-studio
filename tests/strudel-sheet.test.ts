/** A pattern as sheet music: the reader must find on the page what the pattern plays. */
import { met } from "./helpers/met";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { isChord } from "../src/score/band";
import { drawScore, readScore, type Score } from "../src/score/read";
import { DRUMS } from "../src/sound/gm";
import { barLength, WHOLE, writeBar, type Slot } from "../src/strudel/bar";
import { countOf, loopOf, quartersOf, type Count } from "../src/strudel/count";
import { convertAbcToStrudel } from "../src/shared/abc-to-strudel";
import { keySaid, nameOf, Speller } from "../src/strudel/key";
import { STRUDEL_GALLERY } from "../src/strudel-gallery";
import { toAbc } from "../src/strudel/to-abc";
import { played } from "../src/strudel/tracks";
import { tracksOf } from "./helpers/tracks";

const FOUR: Count = { top: 4, bottom: 4, bars: 1 };

/** Every note on the page with what is tied to it: when, how long, which. In ticks. */
function onPage(score: Score) {
  const ticks = ({ n, d }: { n: bigint; d: bigint }) => (Number(n) * WHOLE) / Number(d);
  return score.voices.flatMap((voice) => {
    const notes: { at: number; long: number; pitch: number; program: number }[] = [], held = new Map<number, (typeof notes)[number]>();
    for (const note of voice.notes) {
      const now = new Map<number, (typeof notes)[number]>();
      note.pitches.forEach((pitch, i) => {
        const before = held.get(pitch), it = before ?? { at: ticks(note.at), long: 0, pitch, program: note.program };
        it.long += ticks(note.dur);
        if (!before) notes.push(it);
        if (note.tied[i]) now.set(pitch, it);
      });
      held.clear();
      for (const [pitch, it] of now) held.set(pitch, it);
    }
    return notes;
  });
}
const sorted = (notes: { at: number; long: number; pitch: number; program: number }[]) => [...new Set(notes.map((n) => `${Math.round(n.at)} ${n.program === DRUMS ? "drum" : Math.round(n.long)} ${n.pitch} ${n.program}`))].sort();

async function sheet(code: string, to: number, count = FOUR) {
  const { piece, tracks } = await tracksOf(code, to);
  const { abc, left } = toAbc({ tracks, from: 0, to, tempo: piece.tempo(0, to), count });
  const score = readScore(abc), cycle = (quartersOf(count) * WHOLE) / 4;
  const wanted = played(tracks, 0, to).voices.flatMap((v) => v.notes.map((n) => ({ at: n.from * cycle, long: (Math.min(n.to, to) - n.from) * cycle, pitch: n.pitch, program: v.program })));
  return { abc, left, score, wanted: sorted(wanted), found: sorted(onPage(score)) };
}

/** Mini-notation such as people write: divided, held, resting, in turns, in chords. */
const step = fc.constantFrom("c4", "e4", "g4", "bb4", "a3", "f#5", "eb2", "d5", "~", "[c4,e4,g4]", "[d3,a4]");
const row = (item: fc.Arbitrary<string>, ...more: string[]) =>
  fc.array(fc.tuple(item, fc.constantFrom("", "", "", "@2", "@3", "*2", "*3", "!2", ...more)).map((x) => x.join("")), { minLength: 1, maxLength: 5 }).map((all) => all.join(" "));
const inTurn = fc.array(step, { minLength: 2, maxLength: 3 }).map((all) => `<${all.join(" ")}>`);
const phrase = row(fc.oneof({ weight: 3, arbitrary: step }, inTurn, row(fc.oneof({ weight: 5, arbitrary: step }, row(step).map((p) => `[${p}]`))).map((p) => `[${p}]`)), "(3,8)", "(5,8)");
const METRES: Count[] = [FOUR, FOUR, { top: 3, bottom: 4, bars: 1 }, { top: 6, bottom: 8, bars: 1 }, { top: 5, bottom: 4, bars: 1 }, { top: 2, bottom: 4, bars: 1 }, { top: 4, bottom: 4, bars: 2 }, { top: 7, bottom: 8, bars: 1 }];

describe("a pattern as sheet music", () => {
  it("has every note, when it is played, for as long as it is held", async () => {
    let [exact, tuplets, ties, lines, all] = [0, 0, 0, 0, 0];
    await fc.assert(fc.asyncProperty(fc.array(phrase, { minLength: 1, maxLength: 3 }), fc.constantFrom(...METRES), fc.constantFrom("", ".slow(2)", ".slow(3/2)"), fc.constantFrom("violin", "gm_piano", "sawtooth", "contrabass_pizz"), async (phrases, count, slow, sound) => {
      // The last two are played by one player, as two lines.
      const parts = phrases.length > 2 ? [phrases[0], phrases.slice(1).join(", ")] : phrases;
      const code = `stack(\n${parts.map((p) => `  note("${p}")${slow}.s("${sound}")`).join(",\n")}\n)`;
      const { abc, left, score, wanted, found } = await sheet(code, 2, count);
      all++;
      expect(score.problems, abc).toEqual([]);
      if (left.length) return void expect(left.join()).toMatch(/between the beats|exact length|too quick|held on/);
      exact++;
      if (/\(\d/.test(abc)) tuplets++;
      if (abc.includes("-")) ties++;
      if (abc.includes("&")) lines++;
      expect(found, `${code}\n${abc}`).toEqual(wanted);
    }), { numRuns: 300, examples: [[["c4!2 a3@3 <[d3,a4] c4 c4>(5,8) [c4 c4 eb2 c4]*2"], { top: 5, bottom: 4, bars: 1 }, ".slow(3/2)", "gm_piano"]] });
    expect(exact / all).toBeGreaterThan(0.4);
    met({ tuplets, ties, lines });
  });
});

describe("a change of tempo", () => {
  /** On a beat, within one, within a triplet or a quintuplet, or nowhere in particular; in cycles of a 4/4 bar. */
  const moment = fc.oneof({ weight: 6, arbitrary: fc.constantFrom(8, 12, 16, 20).chain((d) => fc.integer({ min: 1, max: 2 * d - 1 }).map((n) => n / d)) }, { weight: 1, arbitrary: fc.double({ min: 0.01, max: 1.99, noNaN: true }) });
  const changes = fc.uniqueArray(fc.tuple(moment, fc.integer({ min: 40, max: 480 })), { minLength: 1, maxLength: 6, selector: ([at]) => Math.round(at * 1e4) });

  it("is on the page where it happens, and takes nothing from the notes, or the reader is told", async () => {
    let [exact, within, tied, twice] = [0, 0, 0, 0];
    await fc.assert(fc.asyncProperty(fc.array(phrase, { minLength: 0, maxLength: 2 }), changes, async (phrases, turns) => {
      const code = phrases.length ? `stack(${phrases.map((p) => `note("${p}").s("violin")`).join(", ")})` : 'note("~ ~ ~ <~ c4>").s("violin")';
      const { tracks } = await tracksOf(code, 2);
      if (!tracks.some((t) => t.notes.length)) return;
      const tempo = [{ at: 0, cps: 0.5 }, ...turns.map(([at, bpm]) => ({ at, cps: bpm / 240 })).sort((a, b) => a.at - b.at)];
      const { abc, left } = toAbc({ tracks, from: 0, to: 2, tempo, count: FOUR }), score = readScore(abc);
      expect(score.problems, abc).toEqual([]);
      if (left.some((why) => /tempo/.test(why))) return;
      exact++;
      const paces = score.tempo.map((t) => ({ at: (4 * Number(t.at.n)) / Number(t.at.d), bpm: Math.round(240 / t.secondsPerWhole) }));
      const wanted = tempo.filter(({ cps }, i) => cps !== tempo[i - 1]?.cps).map(({ at, cps }) => ({ at: 4 * at, bpm: Math.round(240 * cps) }));
      expect(paces.map((t) => [t.at.toFixed(4), t.bpm]), abc).toEqual(wanted.map((t) => [t.at.toFixed(4), t.bpm]));
      if (turns.some(([at]) => at % 1)) within++;
      if (/-\[Q/.test(abc)) tied++;
      if (new Set(turns.map(([at]) => Math.floor(at))).size < turns.length) twice++;
      if (left.length) return;
      const notes = played(tracks, 0, 2).voices.flatMap((v) => v.notes.map((n) => ({ at: n.from * WHOLE, long: (Math.min(n.to, 2) - n.from) * WHOLE, pitch: n.pitch, program: v.program })));
      expect(sorted(onPage(score)), `${code}\n${abc}`).toEqual(sorted(notes));
    }), { numRuns: 300, examples: [
      [["[c4*3]@2 c4"], [[0.05, 40], [5 / 12, 40], [0.125, 41]]], [["c4(5,8) c4*3 <c4 c4>"], [[17 / 12, 40]]], [["c4*3 c4@2"], [[1.4, 40], [7 / 6, 41], [0.125, 40]]],
      [["c4 c4*3 <c4 c4> c4 c4@2"], [[13 / 12, 40], [1.4, 41]]],
    ] });
    expect(Math.min(exact, within, tied, twice), [exact, within, tied, twice].join()).toBeGreaterThan(30);
  });

  it("in a pattern's own words: Kimi's, half way through a bar", async () => {
    const { abc, left } = await sheet('note("c4*4").s("violin").cps(sequence(2, .5).late(.49))', 2);
    expect(left).toEqual([]);
    expect(abc.split("\n").filter((line) => /^(Q|\[V)/.test(line))).toEqual(["Q:1/4=120", "[V:1] C2 C2 [Q:1/4=480]C2 C2|[Q:1/4=120]C2 C2 [Q:1/4=480]C2 C2|]"]);
  });

  it("a drum is not held over it, and more than a reader can follow are one to a beat, which is said", async () => {
    const { tracks } = await tracksOf('s("bd sd")', 1), page = (tempo: { at: number; cps: number }[]) => toAbc({ tracks, from: 0, to: 1, tempo: [{ at: 0, cps: 0.5 }, ...tempo], count: FOUR });
    expect(page([{ at: 0.125, cps: 1 }])).toMatchObject({ abc: expect.stringMatching(/\] F ?\[Q:1\/4=240\]z/), left: [] });
    // What is held over it is one note, with one sign; and of two at one place the later holds.
    const held = await tracksOf('note("c4 e4").gain(.3).s("violin")', 1), over = toAbc({ tracks: held.tracks, from: 0, to: 1, tempo: [{ at: 0, cps: 0.5 }, { at: 0.2501, cps: 1 }, { at: 0.2502, cps: 0.75 }], count: FOUR });
    expect([over.abc.match(/!\w+!/g)?.length ?? 0, over.abc.match(/\[Q[^\]]*\]/g), over.left]).toEqual([0, ["[Q:1/4=180]"], ["the exact place of 2 changes of tempo"]]);
    const accent = toAbc({ tracks: (await tracksOf('note("c4 [e4@3 f4] g4 a4").gain("1 [.8@3 1.4] .8 .8").s("violin")', 1)).tracks, from: 0, to: 1, tempo: [{ at: 0, cps: 0.5 }, { at: 0.46875, cps: 1 }], count: FOUR });
    expect([accent.abc.match(/!>!/g), accent.left], accent.abc).toEqual([["!>!"], []]);
    const many = page(Array.from({ length: 15 }, (_, i) => ({ at: (i + 1) / 16, cps: 0.51 + i / 100 })));
    expect([many.abc.match(/\[Q/g)!.length, many.left]).toEqual([4, ["11 changes of tempo between the beats"]]);
  });
});

describe("a tune that is made a pattern, and a score again", () => {
  /** What it is, whatever it is called: its bars, and every note with its name, tied ones as one. */
  const tune = (score: Score) => {
    const [voice] = score.voices, notes: string[] = [];
    let held: { text: string; long: number } | null = null;
    for (const n of voice!.notes) {
      const long = (Number(n.dur.n) * WHOLE) / Number(n.dur.d), order = n.pitches.map((p, i) => `${n.letters[i]}${p}`).sort().join(" ");
      if (held && held.text.endsWith(order)) held.long += long;
      else {
        if (held) notes.push(`${held.text} ${held.long}`);
        held = { text: `${(Number(n.at.n) * WHOLE) / Number(n.at.d)} ${order}`, long };
        if (!n.pitches.length) held = null;
      }
      if (!n.tied.some(Boolean) && held) { notes.push(`${held.text} ${held.long}`); held = null; }
    }
    return { bars: voice!.bars.map((b) => b.signature), notes, program: voice!.notes.find((n) => n.pitches.length)!.program, tempo: score.tempo.map((t) => (t.written ? Math.round(240 / t.secondsPerWhole) : null)) };
  };
  const pitch = fc.tuple(fc.constantFrom("", "", "", "", "^", "_", "="), fc.constantFrom("C", "E", "G", "A", "B", "c", "d", "f", "g", "a", "G,", "E,")).map((x) => x.join(""));
  const heads = fc.oneof({ weight: 6, arbitrary: pitch }, { weight: 1, arbitrary: fc.uniqueArray(fc.constantFrom("C", "E", "G", "c", "e"), { minLength: 2, maxLength: 3 }).map((all) => `[${all.join("")}]`) }, { weight: 1, arbitrary: fc.constant("z") });
  /** Bars of so many eighths, filled with what comes. */
  const barOf = (eighths: number) => fc.array(fc.tuple(fc.constantFrom("a", "a", "b", "c", "d", "t", "s"), heads, heads, heads), { minLength: 12, maxLength: 12 }).map((all) => {
    let left = eighths, text = "";
    for (const [kind, a, b, c] of all) {
      const [long, notes] = ({ a: [1, a], b: [2, `${a}2`], c: [3, `${a}3`], d: [4, `${a}4`], t: [2, `(3${a}${b}${c}`], s: [1, `${a}/${b}/`] } as const)[kind];
      if (long > left) continue;
      left -= long;
      text += `${notes} `;
    }
    return left ? `${text}${"E".repeat(left)}` : text;
  });
  const METRE = fc.constantFrom(["4/4", 8], ["3/4", 6], ["6/8", 6], ["2/4", 4], ["9/8", 9], ["12/8", 12], ["5/4", 10], ["7/8", 7], ["2/2", 8]) as fc.Arbitrary<[string, number]>;
  const abcs = METRE.chain(([metre, eighths]) => fc.tuple(fc.constant(metre), fc.array(barOf(eighths), { minLength: 1, maxLength: 5 }), fc.constantFrom("C", "Eb", "F#m", "Ddor", "Bb", "A"), fc.constantFrom("", "Q:1/4=96\n", "Q:1/4=132\n"), fc.constantFrom(0, 40, 73)));

  it("comes home the same", async () => {
    let [home, signed] = [0, 0];
    await fc.assert(fc.asyncProperty(abcs, async ([metre, bars, key, tempo, program]) => {
      const abc = `X:1\nM:${metre}\nL:1/8\n${tempo}K:${key}\n%%MIDI program ${program}\n${bars.join("|")}|]\n`, before = readScore(abc);
      fc.pre(before.voices[0]!.notes.some((n) => n.pitches.length));
      const there = convertAbcToStrudel({ abcNotation: abc }, before);
      if (!there.ok) throw new Error(there.error);
      expect(there.dropped, abc).toEqual([]);
      const { piece, tracks } = await tracksOf(there.code, bars.length), notes = tracks.flatMap((t) => t.notes);
      const back = toAbc({ tracks, from: 0, to: bars.length, tempo: piece.tempo(0, bars.length, cpsIn(there.code)), count: countOf(there.code, notes) });
      const after = tune(readScore(back.abc)), was = tune(before);
      if (!tempo) after.tempo = was.tempo; // Strudel has a tempo of its own for what has none
      expect(back.left).toEqual([]);
      expect(after, `${abc}\n${there.code}\n${back.abc}`).toEqual(was);
      home++;
      if (/[_^=]/.test(back.abc)) signed++;
    }), { numRuns: 300 });
    met({ home, signed });
  });
  /** What `setcps()` would have told the clock. */
  const cpsIn = (code: string) => { const [, a, b, c] = /setcps\((\d+)\/(\d+)\/([\d.]+)\)/.exec(code) ?? []; return a ? Number(a) / Number(b) / Number(c) : undefined; };
});

/** Lengths in eighths; a negative one is a rest. */
const bar = (top: number, bottom: number, ...lengths: number[]) => {
  let at = 0;
  const slots = lengths.map((n): Slot => { const long = Math.round((Math.abs(n) * WHOLE) / 8), slot = { from: at, to: at + long, ...(n > 0 ? { write: () => "c" } : {}) }; at += long; return slot; });
  expect(at, "the bar is full").toBe(barLength({ top, bottom }));
  return writeBar(slots, { top, bottom }, WHOLE / 8);
};

describe("a bar is written as a musician writes it", () => {
  const third = 2 / 3;
  it.each<[string, number, number, number[], string]>([
    ["eighths in fours", 4, 4, [1, 1, 1, 1, 1, 1, 1, 1], "cccc cccc"],
    ["the middle of the bar is seen", 4, 4, [1, 2, 2, 2, 1], "c c2 c- c c2 c"],
    ["but a half note may lie across it", 4, 4, [2, 4, 2], "c2 c4 c2"],
    ["three, three, two", 4, 4, [3, 3, 2], "c3 c- c2 c2"],
    ["five eighths are two notes", 4, 4, [5, 3], "c4- c c3"],
    ["rests show the beats", 4, 4, [1, -7], "cz z2 z4"],
    ["a triplet", 4, 4, [third, third, third, 2, 4], "(3ccc c2 c4"],
    ["long and short of a triplet", 4, 4, [2 * third, third, 2, 4], "(3:2:2c2 c c2 c4"],
    ["a triplet of quarters", 4, 4, [2 * third, 2 * third, 2 * third, 4], "(3c2 c2 c2 c4"],
    ["five in a bar", 4, 4, [1.6, 1.6, 1.6, 1.6, 1.6], "(5:4:5c2 c2 c2 c2 c2"],
    ["a waltz", 3, 4, [4, 2], "c4 c2"],
    ["a jig, by the dotted beat", 6, 8, [2, 1, 1, 1, 1], "c2 c ccc"],
    ["two beats of a jig", 6, 8, [6], "c6"],
    ["across the beat of a jig", 6, 8, [2, 2, 2], "c2 c- c c2"],
    ["five four", 5, 4, [10], "c8- c2"],
  ])("%s", (_, top, bottom, lengths, abc) => expect(bar(top, bottom, ...lengths)).toBe(abc));
});

describe("on the page", () => {
  const page = async (code: string, to = 1, count = FOUR) => { const { abc, left } = await sheet(code, to, count); return { abc, left, lines: abc.split("\n") }; };
  const music = (lines: string[], voice = 1) => lines.filter((l) => l.startsWith(`[V:${voice}]`)).map((l) => l.replace(/^\[V:\d+\] /, "")).join(" ");

  it("drums are one drummer's, on the lines where a drummer looks for them", async () => {
    const { lines, left } = await page('stack(s("bd*2"), s("[~ sd]*2").bank("RolandTR909"), s("hh*8"), s("~ ~ ~ [~ oh]"))');
    expect(lines.filter((l) => l.startsWith("V:"))).toEqual(['V:1 clef=perc name="drums"']);
    expect(lines).toContain("%%MIDI channel 10");
    for (const [place, key] of [["F", 36], ["c", 38], ["g", 42], ["b", 46]]) expect(lines).toContain(`%%MIDI drummap ${place} ${key}`);
    expect(lines).toContain("%%map drums g heads=pshhd");
    expect(music(lines)).toBe("[Fg]g[cg]g [Fg]g[cg][gb]|]");
    expect(left).toEqual([]);
  });

  it("each player has a clef that fits, a piano two hands, and the winds are above the bass", async () => {
    const { lines } = await page('stack(note("e1 g1").s("gm_electric_bass_finger"), note("[c3,e4,g4,c5]").s("gm_piano"), note("c3 e3").s("cello"), note("c4 a3").s("viola"), note("c5 e5").s("flute"), note("e2 b3").s("guitar"))');
    expect(lines.filter((l) => l.startsWith("V:"))).toEqual(['V:1 clef=treble name="flute"', 'V:2 clef=treble-8 name="guitar"', 'V:3 clef=treble name="piano"', "V:4 clef=bass", 'V:5 clef=alto name="viola"', 'V:6 clef=bass name="cello"', 'V:7 clef=bass-8 name="bass"']);
    expect(lines).toContain("%%score 1 2 {3 4} 5 6 7");
  });

  it("the key is the author's when it is said, and heard when it is not; notes keep their names", async () => {
    const key = async (code: string) => (await page(code)).lines.find((l) => l.startsWith("K:"));
    expect(await key('n("0 2 4 7").scale("Eb:minor").s("violin")')).toBe("K:Ebm");
    expect(await key('n("0 1 2 3 4").scale("D:dorian").s("violin")')).toBe("K:Ddor");
    expect(await key('note("[a3,c4,e4] [d4,f4,a4] [e4,g#4,b4] [a3,c4,e4]").s("gm_piano")')).toBe("K:Am");
    expect(await key('note("bb3 d4 f4 eb4 c4 a3 bb3").s("violin")')).toBe("K:Bb");
    expect(music((await page('n("0 1").scale("C:major").add(note("0")).s("violin")')).lines)).toBe("C,4 D,4|]");
    expect(music((await page('note("c4 db4 c#4 d4").s("violin")')).lines)).toMatch(/^=?C2 _D2 \^C2 =?D2\|\]$/);
  });

  it("chords have their names over them, each where it begins, as a band reads them", async () => {
    const { abc } = await sheet('chord("<C^7 C^7 A-7 [Bh7 E7b9]>").voicing().s("gm_epiano1")', 4);
    expect([...abc.matchAll(/"([^"]+)"\[/g)].map(([, name]) => name)).toEqual(["Cmaj7", "Am7", "Bm7b5", "E7b9"]);
    expect(readScore(abc).voices.flatMap((v) => v.notes.flatMap((n) => n.chord ?? [])).every(isChord)).toBe(true);
    const arpeggio = await sheet(`n("0 1 2 3").chord(slowcat('F', 'Bb/D')).voicing().s("gm_piano")`, 2);
    expect(music(arpeggio.abc.split("\n"))).toMatch(/^"F"\S.*\|"Bb\/D"/);
  });

  it("clipped notes are short ones of their full length", async () =>
    expect(music((await page('note("c4*4").s("violin").clip(.4)')).lines)).toBe(".C2 .C2 .C2 .C2|]"));

  it("plucked strings say so", async () => expect(music((await page('note("c4 g4").s("violin_pizz")')).lines)).toBe('"^pizz."C4 G4|]'));

  it("loudness is written where it changes, and what stands out between the beats", async () => {
    const { lines } = await page('note("c4*4").s("violin").gain("<.8 .8 .3 .8>")', 4);
    expect(music(lines)).toBe("C2 C2 C2 C2|C2 C2 C2 C2|!p!C2 C2 C2 C2|!mf!C2 C2 C2 C2|]");
    expect(music((await page('note("c4*8").s("violin").velocity("1 .5 .5 1 1 .5 .5 .5")')).lines)).toBe("CCC!>!C CCCC|]");
  });

  it("a part softer than any sign has one sign, and not one to every bar", async () =>
    expect(music((await page('stack(note("c4*4").s("violin"), note("<c4 d4 e4 f4>").s("flute").gain(.03))', 4)).lines)).toBe("!ppp!C8|D8|E8|F8|]"));

  it("a sawtooth is a bass, a pad or a lead by how it is played, and each has a staff of its own", async () => {
    const { lines } = await page('a: note("<[c4,e4,g4] ~>/2").s("sawtooth")\nb: note("~ ~ c2 d2").slow(4).s("sawtooth")\nc: note("e5 g5").s("sawtooth")', 4);
    expect(lines.filter((l) => /^V:|program/.test(l)).join(" ")).toBe('V:1 clef=treble name="c" %%MIDI program 81 V:2 clef=treble name="a" %%MIDI program 89 V:3 clef=bass-8 name="b" %%MIDI program 38');
  });

  it("what is late on purpose goes to the beat it belongs to, and the reader is told", async () => {
    const { lines, left } = await page('note("c4 e4 g4 c5").s("violin").late(.008)');
    expect(music(lines)).toBe("C2 E2 G2 c2|]");
    expect(left).toEqual(["4 notes between the beats, written on the nearest that can be"]);
  });

  it("what a score cannot say is named", async () => {
    const { left } = await page('stack(note("c4").s("violin").lpf(500).room(.3), s("crow"), note("60.3").s("flute"))');
    expect(left).toEqual(["sounds that are neither notes nor drums (crow)", "what is done to the sound (filters, room)", "the exact pitch of 1 note, written to the nearest quarter-tone"]);
  });

  it("a note that is held into the next bar goes on where it was, though the line above it rests", async () => {
    const { abc, wanted, found } = await sheet('note("[c5 ~]/2, [~ c4@3]/2").s("violin")', 2);
    expect(music(abc.split("\n"))).toBe("c8 & x4 C4-|x8 & C8|]");
    expect(found).toEqual(wanted);
  });

  it("a length that cannot be written is told, too", async () => {
    const { lines, left } = await page('note("c4").s("violin").dur(.37)');
    expect(music(lines)).toBe("C3 z z4|]");
    expect(left).toEqual(["the exact length of 1 note"]);
  });

  it("a sign is written where the reader could think otherwise: after another in the bar, an octave away, or in the line beside", () => {
    const names = (speller: Speller, ...notes: [number, string][]) => notes.map(([pitch, written]) => speller.write(nameOf(pitch, keySaid("G:major")!, written))).join(" ");
    const first = new Speller(keySaid("G:major")!);
    expect(names(first, [66, "f#4"], [65, "f4"], [65, "f4"], [66, "f#4"], [78, "f#5"], [67, "g4"])).toBe("F =F F ^F ^f G");
    expect(names(first.beside(), [66, "f#4"], [67, "g4"])).toBe("^F G");
    expect(names(new Speller(keySaid("G:major")!), [66, "f#4"], [78, "f#5"], [68, "ab4"])).toBe("F f _A");
  });

  it("a loop is repeated, a change of tempo is where it happens, and a part that rests is not drawn", async () => {
    const { piece, tracks } = await tracksOf('stack(note("<c4 d4>/1").s("violin"), note("<~ ~ ~ ~ e4 f4>").s("flute"))', 8);
    const { abc } = toAbc({ tracks, from: 0, to: 8, tempo: [{ at: 0, cps: 0.5 }, { at: 2, cps: 0.625 }], count: FOUR, repeats: true });
    expect(abc).toContain("[V:2] |:C8|D8|C8|D8|");
    expect(abc).toContain("[V:1] |:Z2|[Q:1/4=150]Z2|");
    expect(abc).toContain("%%staffnonote 0");
    expect(abc.trimEnd()).toMatch(/:\|$/);
    expect(piece.notes(0, 8).notes.length).toBe(10);
  });
});

it("the pieces of the gallery are pages that can be read, with every note on them or a word about it", async () => {
  let exact = 0;
  for (const { id, code } of STRUDEL_GALLERY) {
    const count = countOf(code, (await tracksOf(code, 8)).tracks.flatMap((t) => t.notes));
    const { abc, left, score, wanted, found } = await sheet(code, 8, count);
    expect(score.problems, `${id}\n${abc}`).toEqual([]);
    // Drawn, on a desk and on a phone: the reader's own receipt says so if a note is missing on the page.
    for (const width of [900, 360]) expect(drawScore(abc, width).score.problems, `${id} at ${width}`).toEqual([]);
    if (left.some((why) => /note|bar/.test(why))) continue;
    exact++;
    // Two drums that fall together are written once, and so are two players on one note.
    expect(found, id).toEqual(wanted);
  }
  expect(exact).toBeGreaterThan(STRUDEL_GALLERY.length / 2);
});

describe("how a pattern is counted", () => {
  const at = (...from: number[]) => from.map((x, i) => ({ from: x, to: from[i + 1] ?? 1 }));
  const four = at(0, 1 / 4, 1 / 2, 3 / 4), three = at(0, 1 / 3, 2 / 3), jig = at(0, 1 / 3, 1 / 2, 5 / 6);
  it.each<[string, ReturnType<typeof at>, string]>([
    ["setcps(96/60/4)", three, "4/4"], ["setcps(96/60/3)", three, "3/4"], ["setcpm(90/3)", jig, "6/8"], ["setcps(120/60/3) // 6/8", three, "6/8"], ["// 7/8", three, "7/8"],
    ["setcps(130/(60*4))", three, "4/4"], ["setcps(120/240)", three, "4/4"], ["setcps(bpm/60/5)", four, "5/4"], ["setcps(0.5)", four, "4/4"], ["setcps(0.5)", three, "3/4"], ["", at(0, 0.2, 0.4, 0.6, 0.8), "5/4"],
    ['// setcps(1/60/3)\ns("setcpm(1/5)")', four, "4/4"], ["setcps(120/60/8)", four, "4/4 x2"],
  ])("%s", (code, notes, metre) => { const { top, bottom, bars } = countOf(code, notes); expect(`${top}/${bottom}${bars === 1 ? "" : ` x${bars}`}`).toBe(metre); });

  it("a loop is as long as it takes to come round", async () => {
    const long = async (code: string) => loopOf((await tracksOf(code, 64)).piece.notes(0, 64).notes);
    expect(await long('s("bd*4")')).toBe(1);
    expect(await long('stack(s("bd*4"), note("<c e g>"), note("<c d>/2"))')).toBe(12);
    expect(await long('s("hh*8").gain("<.5 .5 .5 .8>")')).toBe(4);
    expect(await long('s("hh*8?")')).toBeNull();
  });
});
