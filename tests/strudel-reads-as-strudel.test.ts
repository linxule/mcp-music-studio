import fc from "fast-check";
import { describe, expect, it } from "vitest";
// @ts-ignore -- no types published
import { mini2ast } from "@strudel/mini";
// @ts-ignore -- no types published
import { transpiler } from "@strudel/transpiler";
import "../src/strudel/abc-strings"; // our player knows sheet music in a pattern, and so must the check
import { STRUDEL_GALLERY } from "../src/strudel-gallery";
import { STRUDEL_GUIDES } from "../src/strudel-guide";
import { staticCheckStrudel } from "../src/shared/strudel-static-check";
import { extractBlocks } from "./guide-blocks";

/** What Strudel itself says of a text, on our own pieces: it builds what it reads. */
function strudelSays(code: string): string | null {
  const { log, warn } = console;
  console.log = console.warn = () => {};
  try { transpiler(code); return null; } catch (e) { const { name, message } = e as Error; return name === "Error" ? message : `${name}: ${message}`; } finally { Object.assign(console, { log, warn }); }
}
/**
 * The same, with the line of the code. Strudel's parser counts it when it is given the code; for what is quoted in tidal`…` Strudel
 * does not give it, and so counts within the quotes, where nobody finds the mistake.
 */
function strudelSaysWhere(code: string): string | null {
  const says = strudelSays(code), tidal = says?.startsWith("[mini]") && /\btidal\s*`([^`]*)`/.exec(code);
  if (!tidal) return says;
  const from = tidal.index + tidal[0].length - 1 - tidal[1]!.length;
  for (const { 0: quoted, index } of tidal[1]!.matchAll(/"[^"]*"?/g)) try { mini2ast(`"${quoted.replaceAll('"', "")}"`, from + index, code); } catch (e) { return (e as Error).message; }
  return says;
}
const PIECES = [
  ...STRUDEL_GALLERY.map((piece) => piece.code),
  ...Object.entries(STRUDEL_GUIDES).flatMap(([topic, guide]) => extractBlocks(topic, guide).map((block) => block.code)),
  "const { bars } = await score('duo', `X:1\nV:1 name=\"Violin\"\nK:Am\n[V:1] A c e d |`)\ns('duo')", 'score("duo", "X:1\\nK:C\\nC D [E")', "const tune = `X:1\nK:C\nCDE|=F`; score('a', tune)", 'score("a", () => s("bd [hh"))', "score('a', `K:C\n${s(\"bd [hh\")}`)", "score('a', String.raw`K:C\n${s(\"bd [hh\")}`)", '"X:1 [ no tune"',
  'tidal`d1 $ s "bd*2 <hh cp>"`', "s(`bd ${1} [hh`)", "/* mini-off */ s(\"not [ notation\") /* mini-on */", "// mini-off\ns(\"not [ notation\")", 's("a").K(saw(110))', "$: s('bd')\n_x: s('hh')", "", "let a = 1", 's("bd", "[hh")', 'f({ "a": "b [c" })',
];

describe("reading a pattern", () => {
  it("finds a mistake where Strudel finds it, and none where it finds none", () => {
    expect(PIECES.length).toBeGreaterThan(40);
    for (const code of PIECES) expect(staticCheckStrudel(code)?.message ?? null, code.slice(0, 200)).toBe(strudelSaysWhere(code));
  });

  it("names the line of the code, also in tidal`…`, where Strudel counts from the quotation mark", () => {
    const code = '\n\ntidal`d1 $ s "bd"\n  # n "0\n <1"`';
    expect(strudelSays(code)).toMatch(/^\[mini\] parse error at line 2: /);
    expect(staticCheckStrudel(code)?.message).toMatch(/^\[mini\] parse error at line 5: /);
  });

  it("…also when somebody has typed over it", () => {
    let wrong = 0, right = 0;
    fc.assert(fc.property(fc.constantFrom(...PIECES.filter((code) => code && code.length < 3000)), fc.nat(), fc.constantFrom("", '"', "'", "`", "[", "]", "<", ">", "(", ")", "{", "}", ",", "~", " ", "\n", "x", "!", "\\"), fc.boolean(), (code, at, sign, over) => {
      const i = at % code.length, typed = code.slice(0, i) + sign + code.slice(i + Number(over));
      const theirs = strudelSaysWhere(typed), ours = staticCheckStrudel(typed)?.message ?? null;
      // What cannot be read says where. The rest is well-formed and cannot be built ("hh*x", "bd(9,8)", "5 3 4!-2"): the player says so, we promise nothing.
      if (theirs && !/^\[mini\]|^SyntaxError: .*\(\d+:\d+\)$/s.test(theirs)) return;
      if (theirs === null) right++; else wrong++;
      expect(ours, typed).toBe(theirs);
    }), { numRuns: 1500, examples: [['tidal`d1 $ s "bd*2 <hh cp>"`', 13, "\n", true], ['s("5 3 4 -2")', 8, "!", true]] });
    expect(Math.min(wrong, right)).toBeGreaterThan(100);
  });

  it("reads \"..\" as Strudel does: the same words for few of them, the same verdict for many", () => {
    const { text } = fc.letrec<{ text: string }>((tie) => ({
      text: fc.oneof({ maxDepth: 4 }, fc.constantFrom("a", "0", "bd", "~", "..", ".", "a..", "-", "_", "$", "[", ">", "a(", "(", ")", "a ..["),
        fc.tuple(tie("text"), fc.constantFrom(" ", "..", " .. ", " ..", "*", ":", "@", ", ", " . ", "(3,8)", "..(3,8) "), tie("text")).map((it) => it.join("")),
        fc.tuple(fc.constantFrom("[]", "<>", "{}", "()"), tie("text")).map(([[open, shut], it]) => open! + it + shut!)),
    }));
    const strudel = (it: string) => { try { mini2ast(`"${it}"`, 2, `s("${it}")`); return null; } catch (e) { return (e as Error).message; } };
    let few = 0, fine = 0, broken = 0;
    fc.assert(fc.property(text, (it) => {
      const places = it.match(/\.\.\s*[[<{]/g)?.length ?? 0, many = "0 ..[1] ".repeat(14) + it;
      if (places && places <= 8) few++;
      if (places <= 8 && it.length < 1900) expect(staticCheckStrudel(`s("${it}")`)?.message ?? null, it).toBe(strudel(it));
      if (strudel(many) === null) fine++; else broken++;
      expect(staticCheckStrudel(`s("${many}")`) === null, many).toBe(strudel(many) === null);
    }), { numRuns: 3000 });
    expect(Math.min(few, fine, broken)).toBeGreaterThan(100);
  });

  it("knows a range where only a range can stand, however many others there are", () => {
    for (const rhythm of ["bd(3 .. [5 7],8)", "bd(3,8 .. <9 16>)", "bd(3 .. [5 .. [7]],8)"]) expect(staticCheckStrudel(`s("${"0 ..[1] ".repeat(20)}${rhythm}")`), rhythm).toEqual(staticCheckStrudel(`s("${rhythm}")`));
  });

  // Measured against an ordinary text of full length on the same machine: a text may be read eight times over
  // (MOST_READING), and the rest is room for a busy machine. One that doubles takes minutes.
  const time = (code: string) => { const began = performance.now(); staticCheckStrudel(code); return performance.now() - began; };
  const best = (code: string) => Math.min(time(code), time(code), time(code));
  const slowest = () => 40 * Math.max(5, best(`s("${"a,".repeat(32_000)}")`));

  it("does not take twice as long for one level more, whatever stands inside whatever", () => {
    const most = slowest();
    for (const before of ["", "a ", "a .. ", "a..", ".. ", "a*", "a/", "a!", "a@", "a:", "a? ", "a . ", "a, ", "a | ", "~ ", "a _ ", "^", "- ", "a%", "0 .. 3 "])
      for (const open of ["[", "<", "{", "(", "a(3,", "[^", "a .. <", "a .. {"]) for (const end of ["", "a", "$", "]"]) expect(time(`s("${(before + open).repeat(60)}${end}")`), before + open).toBeLessThan(most);
    for (const ranges of [1, 2, 3, 4, 6, 8, 12, 20, 60]) expect(time(`s("${"0 ..<".repeat(ranges)}${"a,".repeat(32_000)}")`), `${ranges} ranges`).toBeLessThan(most);
    for (const line of ["X:1\n", "X:", "\n", " ", "K:", "X:1 ", " X:1\n "]) expect(time(`s(\`${line.repeat(64_000 / line.length)}\`)`), JSON.stringify(line)).toBeLessThan(most);
  });

  it("takes the time that the text is long, whatever it says", () => {
    const deep = (open: string, close: string, n = 40) => open.repeat(n) + "1" + close.repeat(n);
    const most = slowest();
    for (const code of ['s("bd(1000000000,1000000001)")', 'tidal`d1 $ s "bd(3,1000000000)"`', "s(`bd(3,1000000000)`)", `s("${"bd(3,4000) ".repeat(3000)}")`, 's("bd*1000000000")', 's("bd!1000000000")', 's("0 .. 1000000000")',
      deep("K(", ")"), deep("(K)(", ")"), deep("x?.K(", ")"), deep("K(()=>{return ", "})"), `s('a')${".K(x)".repeat(3000)}`]) { expect(staticCheckStrudel(code), code.slice(0, 60)).toBeNull(); expect(time(code), code.slice(0, 60)).toBeLessThan(most); }
    for (const open of ["[", "<", "(", "{", "`", "${", "K(", "s(", "a=>", "-", "[[<", "!"]) for (const code of [`s("${open.repeat(20000)}")`, open.repeat(20000), `tidal\`"${open.repeat(5000)}"\``]) expect(time(code), code.slice(0, 20)).toBeLessThan(most); // …and it answers instead of throwing
  });
});
