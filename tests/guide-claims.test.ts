// Sentences of the music topics that an example alone would not prove. Each was wrong once, or is easily thought otherwise.
import { describe, expect, it } from "vitest";
import { evalStrudel } from "../src/sealed/strudel-eval";
import { STRUDEL_GUIDES } from "../src/strudel-guide";

/** `bar:pitch or sound` of all that begins there. */
async function played(code: string, from: number, to: number, control?: string): Promise<string[]> {
  const { piece, error } = await evalStrudel(code);
  if (!piece) throw error;
  return piece.notes(from, to, { most: 200, ms: 5000 }).notes.map((n) => `${+n.from.toFixed(3)}:${control ? n.controls[control] : n.pitch ?? n.sound}`);
}
const guide = Object.values(STRUDEL_GUIDES).join("\n").replace(/\s+/g, " ");

describe("what the guide says is so", () => {
  it('"?0.2" leaves out a fifth, and ".2" is no number', async () => {
    expect(guide).toContain('"?0.2" a fifth (with the 0)');
    const hats = await played('s("hh*8?0.2")', 0, 20);
    expect(hats.length).toBeGreaterThan(105);
    expect(hats.length).toBeLessThan(150);
    expect(guide).not.toMatch(/"[^"]*\?\.\d/);
  });
  it("a value in a backtick pattern vanishes with all that follows it", async () => {
    expect(guide).toContain("it vanishes, and everything after it.");
    expect(await played('const x = "e4"\nnote(`c4 ${x} g4 a4`)', 0, 1)).toEqual(["0:60"]);
  });
  it("rhythm comes from the left", async () => {
    expect(await played('s("piano").n("0 3 5 7")', 0, 1)).toHaveLength(1);
    expect(await played('n("0 3 5 7").s("piano")', 0, 1)).toHaveLength(4);
  });
  it("a held note takes the first step of a gain, and struck as often it takes them all", async () => {
    expect(guide).toContain("A note asks for its .gain() and .lpf() once, as it begins");
    for (const [control, name] of [["gain", "gain"], ["lpf", "cutoff"]]) {
      expect(await played(`note("c4").${control}("1 .3 1 .3")`, 0, 1, name)).toEqual(["0:1"]);
      expect(await played(`note("c4").struct("x*4").${control}("1 .3 1 .3")`, 0, 1, name)).toEqual(["0:1", "0.25:0.3", "0.5:1", "0.75:0.3"]);
    }
  });
  it("in arrange a section goes on where it stopped, and pickRestart begins anew", async () => {
    expect(guide).toContain("when it comes again, goes on where it stopped");
    expect(await played('arrange([2, note("<c4 d4 e4 f4>")], [2, s("bd")])', 0, 8)).toEqual(["0:60", "1:62", "2:bd", "3:bd", "4:64", "5:65", "6:bd", "7:bd"]);
    expect(await played('"<verse@2 chorus@2>".pickRestart({ verse: note("<c4 d4 e4 f4>"), chorus: s("bd") })', 0, 8)).toEqual(["0:60", "1:62", "2:bd", "3:bd", "4:60", "5:62", "6:bd", "7:bd"]);
  });
  it("a bar that is an eighth short stays so", async () => {
    expect(guide).toContain("arrange([1, a], [7/8, b.fast(8/7)])");
    expect((await played('arrange([1, note("c4")], [7/8, s("bd ~ ~ ~ ~ ~ ~").fast(8/7)])', 0, 6)).map((n) => n.split(":")[0])).toEqual(["0", "1", "1.875", "2.875", "3.75", "4.75", "5.625"]);
  });
  it("the last control wins, and .mul() keeps the balance", async () => {
    expect(await played('stack(s("bd").postgain(.8), s("hh").postgain(.4)).postgain(.5)', 0, 1, "postgain")).toEqual(["0:0.5", "0:0.5"]);
    expect(await played('stack(s("bd").postgain(.8), s("hh").postgain(.4)).mul(postgain(.5))', 0, 1, "postgain")).toEqual(["0:0.4", "0:0.2"]);
  });
  it("linger holds a quarter of a line that is the same every bar", async () => {
    expect(await played('note("c4 d4 e4 f4").linger("<1 .25>")', 1, 2)).toEqual(["1:60", "1.25:60", "1.5:60", "1.75:60"]);
  });
});
