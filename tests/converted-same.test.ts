/** "Lossless" is a claim: what the pattern plays is held against what the sheet player plays, in seconds and semitones. */
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { ABC_GUIDES } from "../src/abc-guide";
import { perform } from "../src/score/perform";
import { readScore } from "../src/score/read";
import { convertAbcToStrudel } from "../src/shared/abc-to-strudel";
import { evalStrudel } from "../src/shared/strudel-eval";
import { met } from "./helpers/met";

const convert = (abc: string) => convertAbcToStrudel({ abcNotation: abc }, readScore(abc));
const row = (all: { start: number; end: number; pitch: number }[]) => all.sort((a, b) => a.start - b.start || a.pitch - b.pitch).map(({ start, end, pitch }) => `${start.toFixed(2)}-${end.toFixed(2)} ${pitch}`);
function played(abc: string): string[] {
  const all = perform(readScore(abc)).voices.flatMap((v) => v.notes.flatMap((n) => n.pitches.map((pitch) => ({ start: n.start, end: n.start + n.written, pitch }))));
  return row(all);
}
async function patterned(code: string, bars: number): Promise<string[]> {
  const { piece, error } = await evalStrudel(code);
  if (!piece) throw error;
  const { cps } = piece.tempo(0, 1)[0]!;
  // The chords are the band's, beside the tune.
  return row(piece.notes(0, bars, { most: 5000, ms: 5000 }).notes.filter((n) => n.sound !== "gm_epiano1").map((n) => ({ start: n.from / cps, end: n.to / cps, pitch: n.pitch! })));
}

const METRES: Record<string, number> = { "4/4": 8, "3/4": 6, "6/8": 6, "2/4": 4, "C|": 8, "5/4": 10, none: 8 };
/** Eighths of a bar, as notes that add up to it. */
const filled = (eighths: number) => fc.array(fc.tuple(fc.constantFrom("C", "E", "G", "c", "z", "[CE]"), fc.integer({ min: 1, max: 4 })), { minLength: 1, maxLength: 8 }).map((notes) => {
  let left = eighths, out = "";
  for (const [note, length] of [...notes, ["D", 8] as const, ["F", 8] as const]) { const n = Math.min(left, length); if (n) out += `${note}${n} `; left -= n; }
  return out;
});
const tune = fc.constantFrom(...Object.keys(METRES)).chain((metre) => {
  const full = METRES[metre]!, bar = fc.oneof({ weight: 9, arbitrary: fc.constant(full) }, { weight: 1, arbitrary: fc.integer({ min: 1, max: full + 3 }) }).chain(filled);
  const voice = fc.array(bar, { minLength: 1, maxLength: 5 });
  return fc.tuple(fc.constantFrom("", "", "Q:1/4=100\n", "Q:3/8=61\n", "Q:1/8=133\n"), fc.constantFrom("", "", "", "h", "!dolce!"), fc.oneof({ weight: 3, arbitrary: voice.map((v) => [v]) }, { weight: 1, arbitrary: fc.tuple(voice, voice) }))
    .map(([tempo, stray, voices]) => ({ metre, tempo, stray, abc: `X:1\nM:${metre}\nL:1/8\n${tempo}K:C\n${voices.map((bars, i) => `${voices.length > 1 ? `V:${i + 1}\n` : ""}${i ? "" : stray}${bars.join("|")}|]\n`).join("")}` }));
});

describe("what is called lossless", () => {
  it("is played by the pattern as the score plays it", async () => {
    let lossless = 0, untimed = 0, several = 0, lossy = 0;
    await fc.assert(fc.asyncProperty(tune, async ({ abc, tempo, stray }) => {
      const it = convert(abc);
      if (!it.ok) { expect(it.error).toMatch(/no playable notes|no music/i); return; }
      expect(it.text.includes("Lossless"), abc).toBe(!it.dropped.length);
      if (it.dropped.length) { lossy++; return; }
      lossless++;
      if (!tempo) untimed++;
      if (it.voiceCount > 1) several++;
      expect(stray).toBe("");
      expect(await patterned(it.code, it.bars.length), `${abc}\n${it.code}`).toEqual(played(abc));
    }), { numRuns: 500 });
    met({ lossless, untimed, several, lossy });
  }, 60_000);

  it("in our own guide too", async () => {
    let lossless = 0;
    for (const tune of Object.values(ABC_GUIDES).flatMap((text) => text.split(/^(?=X:)/m).slice(1).map((x) => x.split(/\n\s*\n|\n```/)[0]!))) {
      const it = convert(tune);
      if (!it.ok || it.dropped.length) continue;
      lossless++;
      expect(await patterned(it.code, it.bars.length), tune).toEqual(played(tune));
    }
    met({ lossless });
  });
});

describe("what is not the same is said", () => {
  const text = (abc: string) => { const it = convert(abc); return it.ok ? it.text : it.error; };
  it("which bars are not as long as the others", () => {
    const said = text('X:1\nM:4/4\nL:1/4\nK:C\nC D E F | G A B | c d e f g | G2 G2 | C4 |]');
    expect(said).toContain("Not the same as in the score: bar 2 is 3/4 long and bar 3 is 5/4 long, and each is made one cycle, as long as a bar of 4/4.");
    expect(said).not.toContain("Lossless");
    expect(text("X:1\nM:4/4\nL:1/4\nK:C\nV:1\nC D E F | F G A | C4 |]\nV:2\nC4 | C4 | C4 |]")).toContain("voice 1: bar 2 is 3/4 long");
  });
  it.each([
    ["6/8", "CDE FGA | CDE F | CDE FGA | C6 |]", "bar 2 is 4/8 long and is made one cycle, as long as a bar of 6/8."],
    ["12/8", "CDE FGA CDE FGA | CDE FGA | CDE FGA CDE FGA |]", "bar 2 is 6/8 long and is made one cycle, as long as a bar of 12/8."],
    ["C", "C4 E4 | C4 E2 | C8 |]", "bar 2 is 3/4 long and is made one cycle, as long as a bar of 4/4."],
    ["C|", "C4 E4 | C4 E2 | C4 | C8 |]", "bar 2 is 3/4 long and bar 3 is 1/2 long, and each is made one cycle, as long as a bar of 2/2."],
    ["3/4", "C2 E2 G2 | C2 E2 G2 A2 | C6 |]", "bar 2 is 4/4 long and is made one cycle, as long as a bar of 3/4."],
    ["6/8", "CDE FGA | CDE F/ | CDE FGA |]", "bar 2 is 7/16 long and is made one cycle, as long as a bar of 6/8."],
  ])("in %s they are counted as the tune counts: %s", (metre, bars, says) => {
    expect(text(`X:1\nM:${metre}\nL:1/8\nK:C\n${bars}`)).toContain(says);
  });
  it("a tempo that nobody wrote is the score's, and said to be", () => {
    const it = convert("X:1\nM:3/4\nL:1/4\nK:C\nC D E | F G A | C3 |]");
    expect(it).toMatchObject({ ok: true, dropped: [], code: expect.stringMatching(/^setcps\(180\/60\/3\) \/\/ 3\/4\n/) });
    expect((it as { text: string }).text).toContain("The tune has no tempo. The sheet player takes 180 quarter notes a minute then, and so does setcps(180/60/3)");
  });
  it("what could not be read", () => {
    expect(text("X:1\nM:4/4\nL:1/4\nK:C\n!dolce!C D E F | C4 |]")).toContain('Not the same as in the score: Line 5: Unknown decoration "dolce"');
  });
  it.each(["hello", "please write me a waltz", "Ode to Joy in D major", "Twinkle twinkle little star"])("%j is no tune", (words) => {
    const it = convert(words);
    expect(it).toMatchObject({ ok: false, error: expect.stringMatching(/^That is not ABC notation: line 1 has characters that are no notes \("/) });
  });
  it("a few bars without a header are a tune", () => {
    expect(convert("C D E F | G A B c |")).toMatchObject({ ok: true });
  });
});
