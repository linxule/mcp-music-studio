/** What the model is told about the ABC it sent. */
import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { readScore } from "../src/score/read";
import { playSheetMusicResult } from "../src/server-logic";

const FIXTURES = new URL("./fixtures/abc/", import.meta.url);
const answer = (abcNotation: string, args: { instrument?: string } = {}) => {
  const result = playSheetMusicResult({ abcNotation, ...args }, readScore(abcNotation));
  return { error: result.isError === true, text: (result.content[0] as { text: string }).text };
};
const tune = (body: string, head = "") => `X:1\nM:4/4\nL:1/4\nQ:1/4=60\n${head}K:C\n${body}\n`;

describe("the answer to play-sheet-music", () => {
  it.each(readdirSync(FIXTURES).filter((f) => /^0.*\.abc$/.test(f)))("accepts %s, with nothing to check", (file) => {
    const { error, text } = answer(readFileSync(new URL(file, FIXTURES), "utf8"));
    expect(error).toBe(false);
    expect(text).not.toContain("Check these");
  });

  it("refuses words that are no tune", () => {
    expect(answer("hello")).toEqual({ error: true, text: expect.stringContaining("That is not ABC notation: line 1") });
  });

  it("refuses notation it cannot read, and says where", () => {
    const { error, text } = answer(readFileSync(new URL("10-invalid-input.abc", FIXTURES), "utf8"));
    expect(error).toBe(true);
    expect(text).toMatch(/ABC notation has errors:\nLine \d+: /);
  });

  it.each([["a header alone", "X:1\nT:Nothing\nK:C\n"], ["bar lines alone", "X:1\nK:C\n||||"], ["nothing", ""]])("refuses %s", (_what, abc) => {
    expect(answer(abc)).toMatchObject({ error: true, text: expect.stringContaining("no notes or rests") });
  });
  it("accepts silence, which is notation too", () => expect(answer(tune("zzzz|")).error).toBe(false));

  it("says how much music it read, as it will be played", () => {
    expect(answer(tune("|:CDEF|GABc:|")).text).toContain("Read as 2 bars, 0:16, played by Acoustic Grand Piano.");
    expect(answer("X:1\nL:1/4\nQ:1/4=60\nK:C\nV:1\nCDEF|\nV:2\nC,4|\n").text).toContain("Read as 2 voices, 1 bar, 0:04, played by Acoustic Grand Piano and Acoustic Grand Piano.");
    const quartet = 'X:1\nL:1/4\nQ:1/4=60\nK:C\nV:1 name="Vln I"\nCDEF|\nV:2 name="Cello"\nC,4|\nV:3\n%%MIDI channel 10\nC,4|\n';
    expect(answer(quartet).text).toContain("played by Violin, Cello and drum kit.");
    expect(answer(quartet, { instrument: "Flute" }).text).toContain("played by Flute, Cello and drum kit.");
  });

  it("points out what a listener will notice: a bar that does not add up, voices that part", () => {
    expect(answer(tune("CDEF|CDE|FGAB|c4|]")).text).toMatch(/Check these.*\n- bar 2 is a quarter note too short/);
    expect(answer("X:1\nM:4/4\nL:1/4\nK:C\nV:1\nCDEF|GABc|c4|\nV:2\nC,4|C,3|C,4|\n").text).toMatch(/voices are apart from there on/);
    const many = answer(tune(Array.from({ length: 20 }, () => "CDE|").join(""))).text;
    expect(many.match(/^- /gm)).toHaveLength(9);
    expect(many).toMatch(/and \d+ more$/m);
  });

  it("names marks that are printed and not played, and only those", () => {
    expect(answer(tune("CDEF|!thumb!G4|]")).text).toMatch(/- printed but not played: !thumb!/);
    expect(answer(tune('"Chorus"CDEF|"G7"G4|]')).text).toMatch(/- written where a chord goes, but not chords: "Chorus"$/m);
    expect(answer(tune("CDEF|G4!D.S.!|]")).text).toMatch(/- cannot be followed: D\.S\. without a segno/);
    expect(answer(tune("!segno!CDEF|!trill!G4!D.S.!|]")).text).toMatch(/0:16,/);
    expect(answer(tune("!p!CDEF|~G2 !turn!A2|!fermata!c4|]")).text).not.toContain("not played");
  });

  it("says when there is more than one tune", () => {
    expect(answer("X:1\nK:C\nCDEF|\n\nX:2\nK:G\nGABc|").text).toMatch(/2 tunes found.*only the first is rendered/);
    expect(answer(tune("CDEF|")).text).not.toContain("tunes found");
  });

  it("says when the score's own instrument wins, and how a loose name was understood", () => {
    expect(answer(tune("CDEF|", "%%MIDI program 40\n"), { instrument: "Flute" }).text).toMatch(/"%%MIDI program 40" \(Violin, GM program 40\) sets the first voice.*to hear Flute/);
    expect(answer(tune("CDEF|", "%%MIDI program 73\n"), { instrument: "Flute" }).text).not.toContain("takes precedence");
    expect(answer(tune('V:1 name="Cello"\nCDEF|'), { instrument: "piano" }).text).toMatch(/the voice's name, "Cello", \(Cello, GM program 42\) sets the first voice.*Write "%%MIDI program 0" under that voice to hear Acoustic Grand Piano/);
    expect(answer(tune("CDEF|"), { instrument: "sax" }).text).toContain('Instrument: Soprano Sax (requested "sax")');
    expect(answer(tune("CDEF|"), { instrument: "Violin" }).text).not.toContain("Instrument:");
  });
});
