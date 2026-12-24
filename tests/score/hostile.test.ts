import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { arrange } from "../../src/score/arrange.js";
import { checkScore } from "../../src/score/check.js";
import { perform } from "../../src/score/perform.js";
import { drawScore, readScore } from "../../src/score/read.js";
import { soundsOf } from "../../src/score/sounds.js";
import { abc2svg } from "../../src/generated/abc2svg.js";
import { soon } from "../soon.js";

// A score arrives in a link from a stranger, and this reader runs in the server
// as well as the page. The parser can evaluate script written in the score; the
// payload below only sets a flag, and the flag must stay down.
const flag = globalThis as { __scoreRan?: number };
const payload = "globalThis.__scoreRan=(globalThis.__scoreRan||0)+1";
afterEach(() => { delete flag.__scoreRan; });

describe("a hostile score", () => {
  it.each([
    ["written plainly", `%%beginjs\n${payload}\n%%endjs\n`],
    ["as an information line", `I:beginjs\n${payload}\nI:endjs\n`],
    ["after changing the directive prefix", `%%ss-pref %!\n%!beginjs\n${payload}\n%!endjs\n`],
    ["with odd spacing", `%%  beginjs  \n${payload}\n%%  endjs\n`],
    ["never closed", `%%beginjs\n${payload}\n`],
  ])("runs nothing: script %s", (_how, block) => {
    readScore(`X:1\nT:t\n${block}K:C\nCDEF|\n`);
    readScore(`${block}X:1\nT:t\nK:C\nCDEF|\n`);
    readScore(`X:1\nT:t\nK:C\nCD|\n${block}EF|\n`);
    expect(flag.__scoreRan).toBeUndefined();
  });

  it("runs nothing whatever the prefix, block name, case and place", () => {
    for (const prefix of ["%%", "%!", "I:", "% %", "%%%"]) for (const name of ["beginjs", "BeginJS", "beginjs ", "beginps", "beginsvg", "beginml"])
      for (const change of ["", "%%ss-pref %!\n", "%%ss-pref !%\n", "I:ss-pref %!\n"]) for (const inBody of [true, false]) {
        const block = `${change}${prefix}${name}\n${payload}\n${prefix}${name.replace(/begin/i, "end")}\n`;
        readScore(inBody ? `X:1\nK:C\nC|\n${block}D|\n` : `X:1\n${block}K:C\nCD|\n`);
        expect(flag.__scoreRan, block).toBeUndefined();
      }
  });

  it("still reads text blocks and the music around a removed one", () => {
    const score = readScore(`X:1\nK:C\n%%begintext\nhello\n%%endtext\nCD|\n%%beginjs\n${payload}\n%%endjs\nEF|\n`);
    expect(score.voices[0]!.notes.map((n) => n.pitches[0])).toEqual([60, 62, 64, 65]);
  });

  it.each(["C/0", "[CE]/0", "z/0", "C2/0"])("answers a length of %s with a problem, not a crash or a hang", (note) => {
    const score = readScore(`X:1\nK:C\n${note} D|\n`);
    expect(score.problems.length).toBeGreaterThan(0);
  });
});

// Found by reading some 100,000 scores made of random pieces of ABC, each under a time limit.
describe("a broken score", () => {
  // What tripped the engine is written there each time, with where it was.
  beforeAll(() => { vi.spyOn(console, "debug").mockImplementation(() => {}); });
  afterAll(() => { vi.restoreAllMocks(); });
  const read = (abc: string) => { const { score, page } = drawScore(abc, 400); return { notes: score.voices.map((v) => v.notes.length), says: score.problems.map((p) => p.message).join(" "), page }; };

  it("comes back", () => {
    for (const abc of ["A/0.", "A/0", "X:1\nK:C\n[K:G]d|\n%%transpose 2\nd|\n", "X:1\nK:C\nCDEF|\nK:G\n%%transpose 2\nGABc|\n"]) read(abc);
    expect(read("X:1\nK:C\n[K:G]d|\n%%transpose 2\nd|\n").says).toMatch(/belongs in the header/);
  });

  it("cannot make the engine search for a pattern that never ends", () => {
    const [pattern, long] = ["(a+)+$", `${"a".repeat(60)}b`];
    for (const word of ["select", "tune", "voice"])
      for (const before of [`%%${word} ${pattern}\n`, `I:${word} ${pattern}\n`, `  %%${word} ${pattern}\n%%scale 1\n%%end\n`, `%%${word} ((a*)*)*b\n`]) {
        soon(500, () => {
          readScore(`${before}X:1\nT:${long}\nK:C\nV:${long} name="${long}"\nCDEF|\n`);
          readScore(`X:1\nT:${long}\n${before}K:C\nV:1 name="${long}"\nCDEF|\n`);
        }, before);
      }
  });

  it("cannot change the sign of a directive, so that the next one is not known", () => {
    const long = `${"a".repeat(60)}b`;
    for (const change of ["%%ss-pref $", "I:ss-pref $", " %%abcm2ps $", "%%\tss-pref   $%"]) for (const word of ["select", "tune", "voice"])
      soon(500, () => readScore(`${change}\n%$${word} (a+)+$\nX:1\nT:${long}\nK:C\nV:1 name="${long}"\nCDEF|\n`), `${change} ${word}`);
    for (const gap of ["\u2028", "\r", "\u00a0"]) soon(500, () => readScore(`%%select${gap}(a+)+$\nX:1\nT:${long}\nK:C\nCDEF|\n`), JSON.stringify(gap));
  });

  it("comes back, whatever number stands where", () => {
    const numbers = ["99999999", String(2 ** 28), "1" + "0".repeat(30), "9".repeat(400)];
    const places = ["C#", "C/#", "z#", "x#", "Z#", "[CE]#", "[C#E]", "{g#}C", "C#>D", "C,,#", "(#CDE", "(3:#:3CDE", "(3:2:#CDE", "[M:#/4]zC", "[M:4/#]zC", "[L:1/#]C", "[L:#]C", "[Q:1/4=#]C", "[Q:#/4=1]C", "y#C", "|:C|[1-# D:|", "[K:C octave=#]C"];
    const lines = ["M:#/4", "L:#/1", "L:1/#", "Q:1/4=#", "m:~n=C#", "%%transpose #", "%%scale #", "%%barsperstaff #", "%%MIDI program #", "%%MIDI drum d #", "%%MIDI gchord f#", "V:1 stafflines=#", "V:1 octave=#"];
    const all = numbers.flatMap((n) => [...places.map((place) => `X:1\nL:1/4\nK:C\n${place.replace("#", n)}|\n`), ...lines.map((line) => `X:1\n${line.replace("#", n)}\nK:C\n"Am"~C2 z|\n`)]);
    // Two that are ordinary by themselves, one inside the chord and one after it.
    for (const a of [1, 8192, 2 ** 28]) for (const b of [1, 4096]) all.push(...[`[C${a}]${b}`, `[C/ ${a}E]/${b}`, `[C${a}/ 0]${b}`].map((chord) => `X:1\nL:1/1\nK:C\n${chord}|\n`));
    // Whatever would never end is given up after a twentieth of a second.
    let slowest = "", most = 0;
    for (const abc of all) {
      const began = performance.now();
      readScore(abc);
      if (performance.now() - began > most) [most, slowest] = [performance.now() - began, abc];
    }
    soon(1000, () => read(slowest), slowest);
    // What is only text stays as it is written.
    expect(readScore('X:1\nT:12345678901\nL:1/4\nK:C\n"^12345678901"C4|\n')).toMatchObject({ title: "12345678901", voices: [{ notes: [{ text: ["12345678901"] }] }] });
  });

  it("cannot call what the engine has under a name", () => {
    const names = Object.keys(abc2svg).filter((name) => typeof abc2svg[name] === "function");
    expect(names.length).toBeGreaterThan(5);
    const plain = JSON.stringify(readScore("X:1\nK:C\nCDEF|\n").voices[0]!.notes.map((n) => n.pitches));
    for (const name of [...names, "constructor", "toString"]) for (const what of ["", " 1", " a b", " 99999999"]) {
      soon(500, () => read(`X:1\n%%loadjs ${name}${what}\nK:C\nCDEF|\n`), `${name}${what}`);
      expect(JSON.stringify(readScore("X:1\nK:C\nCDEF|\n").voices[0]!.notes.map((n) => n.pitches)), name).toBe(plain);
    }
  });

  it("comes back, whatever is in it thousands of times", () => {
    for (const heap of ["\n", " \n", "%\n", "&C", "&z", "C&", "(", ")-", " ", "[V:1]C", "V:1\n", "\"Am\"", "!p!", "{g}", "\\"])
      for (const [before, after] of [["K:C\nC|\n", "D|\n"], ["T:a", "b\nK:C\nC|\n"], ["K:C\nC|\nw:a", "b\n"]] as const)
        soon(500, () => checkScore(readScore(`X:1\nL:1/4\n${before}${heap.repeat(20_000 / heap.length)}${after}`)), `${JSON.stringify(heap)} after ${JSON.stringify(before)}`);
    const { voices, problems } = readScore(`X:1\nL:1/4\nK:C\n${"C&".repeat(600)}C|\n`);
    expect([voices, problems.map((p) => p.message).join()]).toEqual([[], expect.stringMatching(/more than 500 voices/)]);
  });

  it("leaves nothing behind for the next one, whatever its names are", () => {
    const names = [...Object.getOwnPropertyNames(Object.prototype), "prototype", "length", "push"], words = ["map", "voicemap", "voice", "tune", "deco", "MIDI", "staves", "score", "textfont", "titlefont", "setfont-1", "writefields", "infoname", "user", "lock"];
    const everybody = [Object.prototype, Array.prototype, Function.prototype, String.prototype, Object, Array, String, ...Object.values(Object.getOwnPropertyDescriptors(Object.prototype)).flatMap((d) => (typeof d.value === "function" ? [d.value as object] : []))];
    const all = () => everybody.map((it) => Reflect.ownKeys(it).map(String).join()).join("\n"), plain = () => JSON.stringify(readScore('X:1\nM:4/4\nL:1/4\nK:C\nV:1\nC D !p!E "Am"F |\nw:la la la la\n'), (_, v: unknown) => (typeof v === "bigint" ? String(v) : v));
    const before = all(), same = plain();
    for (const name of [...names, "\\u005f_proto__"]) {
      const lines = [...words.flatMap((word) => [`%%${word} ${name} C D`, `%%${word} C ${name} D`]), ...[..."ABCDFGHIMNOPQRSTUVWZmrsw"].flatMap((field) => [`${field}:${name} ${name}=1`, `${field}:C=${name}`]), `K:C ${name}=2 map=${name}`];
      for (const line of lines) { read(`X:1\nT:t\n${line}\nK:C\nV:1\nC !${name}!D|\n`); read(`X:1\nT:t\nK:C\nC|\n${line}\n!${name}(!C D!${name})!|\n`); }
      expect(all(), name).toBe(before);
    }
    expect(plain()).toBe(same);
  });

  it("is refused, and quickly, if it asks for more music than anyone writes", () => {
    // The last two are small on the page: 99 times through 8,000 notes, and through 500 short sections.
    for (const abc of ["Z99999999|", "Z9999|".repeat(5000), "C|".repeat(12_000), `|:${"CDEF".repeat(2000)}|[1-99 C4:|]`, "|:C|[1-99 C4:|]\n".repeat(500), `|:${"Z99|".repeat(20)}|[1-99 C4:|]`]) {
      const { voices, problems } = soon(2000, () => readScore(`X:1\nL:1/8\nM:4/4\nK:C\n${abc}\n`), abc.slice(0, 30));
      expect(problems.map((p) => p.message).join()).toMatch(/more than 5,000 bars or 50,000 notes with its repeats/);
      expect(voices).toEqual([]); // nothing to start on, for anyone who does not read the problem
    }
    expect(soundsOf(perform(readScore("X:1\nL:1/4\nQ:1/4=60\nK:C\n!trill!C99999999|!//!D99999999|\n"))).length).toBeLessThan(2000);
    expect(readScore(`X:1\nK:C\n${")".repeat(20_000)}\n`).problems.length).toBeLessThanOrEqual(101);
  });

  // Steps that search the whole tune for every bar took 17 seconds for the third of these.
  it.each(["C8|", "~C", "|:CDEF GABc|1 c8:|2 C8||\n", '"C"C4"G7"G4|\n%%MIDI program 3\n', "%%MIDI gchord fz\n%%MIDI drum d 36 90\nC8|\n", "!D.C.!|C8", "C-", "{gab}C", "[Q:1/4=90]C8|", "!p!C", "HC", "!trill!C8|", "HC[Q:1/4=90]", "!f!HC!p!TC", "|:[Q:1/4=90]C[Q:1/4=80]D:|", "|:C|1 D:|2 E|]"])(
    "is read, checked and played in a moment, however long: %s", (piece) => {
      // A few hundred milliseconds, usually.
      soon(3000, () => {
        const score = readScore(`X:1\nM:4/4\nL:1/8\nK:C\n${piece.repeat(piece.length < 8 ? 9000 : 2400)}\n`);
        checkScore(score);
        soundsOf(arrange(score, { style: "rock", swing: 60, countIn: 1 }));
      });
    });

  it("comes back when one letter stands for a page, in every voice and every time it is there", () => {
    const [every, page] = [`${Array.from({ length: 400 }, (_, i) => i + 1).join()}`, "ab".repeat(15_000)];
    for (const body of [`m:~n=~${"h".repeat(30_000)}\nK:C\nD~C${",".repeat(30_000)}|`, `U:T="^${page}"\nK:C\n${"TC".repeat(15_000)}|`, `U:T=[I:MIDI beat ${page}]\nK:C\n${"T".repeat(30_000)}C|`,
      ...["| ", '"A"', "(3"].map((sign) => `K:C\nV:${every}\n${sign.repeat(20_000)}C|`), `K:C\nV:${every}\nC|\n${"w:a\n".repeat(15_000)}`, `K:C\n${Array.from({ length: 60 }, (_, i) => `[V:v${i}]C|`).join("")}${"[V:v1]C|".repeat(1000)}`])
      soon(3000, () => readScore(`X:1\n${body}\n`), body.slice(0, 40));
  });

  it("is not what a long verse is, nor a voice that is left out", () => {
    // Lyrics may go on in as many lines as they need, each as long as it is.
    const verse = (n: number) => Array.from({ length: n }, () => "la").join(" "), notes = "CDEF|".repeat(70);
    const score = readScore(`X:1\nM:4/4\nL:1/4\nK:C\n${notes}\nw:${verse(20)}\n+:${verse(260)}\n`);
    expect(score.voices[0]!.notes.filter((n) => n.lyrics.length).length).toBe(280);
    const some = Array.from({ length: 60 }, (_, i) => `[V:v${i}]C|`).join("");
    for (const rounds of [1, 10, 200]) expect(() => readScore(`X:1\nK:C\n${some}${"[V:v1]C|".repeat(rounds)}\n`)).not.toThrow();
  });

  it("is played in a moment too, whatever its metre is and what it asks of its band", () => {
    const metres = ["M:9999999/4", "M:9999999/8", "M:4/4.5/8", "M:1000/1"], patterns = [`%%MIDI gchord ${"c".repeat(30_000)}`, "%%MIDI drumbars 1.5\n%%MIDI drum d 36 90", "%%MIDI drumbars 0\n%%MIDI drum dz/0d 36 38 90 70", "%%MIDI gchord f0c0", `%%MIDI gchord f${"9".repeat(400)}`];
    for (const head of [...metres, ...patterns]) for (const style of ["rock", undefined] as const)
      soon(3000, () => soundsOf(arrange(readScore(`X:1\nL:1/4\n${head}\nK:C\n"C"${"C|".repeat(2000)}\n`), { ...(style ? { style } : {}), countIn: 1 })), `${head.slice(0, 40)} ${style}`);
    // Whoever adds an ornament to everything is played without, once there are more strokes than anybody hears.
    const graces = soon(3000, () => soundsOf(arrange(readScore(`X:1\nK:C\n|:{${"g".repeat(20_000)}}C${":".repeat(98)}|\n`))));
    expect(graces.length).toBeLessThan(400_000);
  });

  it("keeps its music when a tuplet is never finished, in one voice or two", () => {
    expect(read("X:1\nL:1/8\nK:C\nV:1\n(3CD|\nV:2\nCDEF|\n").notes).toEqual([2, 4]);
    expect(read("X:1\nL:1/8\nK:C\n(5::3AB&B|\n").notes).toEqual([2, 1]);
    expect(read("X:1\nL:1/8\nK:C\nV:1\n(3AGZ4\nV:2\nB|\n").notes[1]).toBe(1);
  });

  it("can be transposed even if its key names no key", () => {
    for (const key of ["", "perc", "clef=bass"]) expect(readScore(`X:1\n%%transpose 3\nK:${key}\nC|\n`).voices[0]!.notes[0]!.pitches[0]! % 12).toBe(3);
  });

  it("is drawn without its slurs if one of them cannot be placed", () => {
    const { page, says } = read("X:1\nL:1/4\nK:C\n(B\n|2|\n");
    expect(says).toMatch(/without its slurs/);
    expect(page.join("").match(/<rect class="n/g)).toHaveLength(1);
  });
});
