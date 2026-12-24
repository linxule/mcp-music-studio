import { expect, it } from "vitest";
import { findInstrument, resolveInvocationSettings } from "../src/music-logic";
import { playSheetMusicResult } from "../src/server-logic";
import { readScore } from "../src/score/read";
import { searchStrudel } from "../src/shared/strudel-search";

it("an instrument is found by the word that people have for it", () => {
  for (const [asked, is] of [["saxophone", "Alto Sax"], ["tenor saxophone", "Tenor Sax"], ["harp", "Orchestral Harp"], ["harps", "Orchestral Harp"], ["violins", "Violin"], ["cellos", "Cello"], ["flutes", "Flute"], ["strings", "String Ensemble"], ["horn", "French Horn"], ["harpsi", "Harpsichord"], ["sax", "Soprano Sax"], ["glass harp", undefined], ["brass", "Brass Section"], ["bass", "Acoustic Bass"], ["tubular bells", "Tubular Bells"], ["steel drums", "Steel Drums"]] as const) expect(findInstrument(asked), asked).toBe(is);
});
it("drums are no instrument for a melody, and are told where they belong", () => {
  for (const asked of ["drums", "Drum kit", "percussion"]) expect(resolveInvocationSettings({ instrument: asked }).warning, asked).toMatch(/voice of their own.*topic "drums"/);
});
it("words under the notes are printed, and whoever asked for a song is told so", () => {
  const said = (abc: string) => (playSheetMusicResult({ abcNotation: abc }, readScore(abc)).content[0] as { text: string }).text;
  expect(said("X:1\nM:4/4\nK:C\nC D E F|\nw: Row, row, row your|")).toContain("printed under the notes, not sung");
  expect(said("X:1\nM:4/4\nK:C\nC D E F|")).not.toContain("not sung");
  for (const asked of ["sing", "vocals", "lyrics", "singing", "singer", "a voice that sings my words"]) expect(searchStrudel(asked), asked).toMatch(/sing\(/);
});
