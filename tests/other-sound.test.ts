// Another instrument for a part: the code says so, that part plays the same notes on it, and the others go on as they were.
import { beforeAll, describe, expect, it } from "vitest";
import { readCode, type Edit, type Lane } from "../src/lanes";
import { otherSound, soundIn } from "../src/pattern/other-sound";
import { STRUDEL_GALLERY } from "../src/strudel-gallery";
import { STRUDEL_GUIDES } from "../src/strudel-guide";
import { extractBlocks, parses } from "./guide-blocks";
import { run } from "./helpers/lanes";

beforeAll(async () => { await run('s("bd")'); }, 180_000);
const FLUTE = 73;
const changed = (code: string, edits: readonly Edit[]) => [...edits].sort((a, b) => b.from - a.from).reduce((text, e) => text.slice(0, e.from) + e.insert + text.slice(e.to), code);
const plain = (lane: Lane) => lane.notes.map((n) => `${n.from.toFixed(4)} ${n.pitch?.toFixed(2)}`);

describe("another sound", () => {
  it("is written where the first one stood, and its bank goes with it", () => {
    const flute = (code: string) => { const read = readCode(code), edits = otherSound(read, [read.statements.at(-1)!], FLUTE); return edits && changed(code, edits); };
    expect(flute('keys: note("c4 e4").s("gm_epiano1").room(0.4)')).toBe('keys: note("c4 e4").s("gm_flute").room(0.4)');
    expect(flute(`note("c4").sound( 'sawtooth' )`)).toBe(`note("c4").sound( 'gm_flute' )`);
    expect(flute('s("piano:2").bank("studio").note("c4 e4")')).toBe('s("gm_flute").note("c4 e4")');
  });
  it("is not offered where the code has no one place for it", () => {
    for (const code of ['note("c4").s("<piano flute>")', 'note("c4").s(which)', 'stack(note("c4").s("piano"), note("e4").s("flute"))', 'note("c4") // .s("piano")', `note("s('piano')")`, 'note("c4").fms("piano")', "note('c4').s(`piano`).superimpose(x => x.s('flute'))"])
      expect(soundIn(readCode(code), { from: 0, to: code.length }), code).toBeNull();
  });
  it("leaves the notes and everybody else alone, in every piece that we have", async () => {
    const pieces = [...STRUDEL_GALLERY.map((p) => p.code), ...Object.entries(STRUDEL_GUIDES).flatMap(([topic, text]) => extractBlocks(topic, text).filter((b) => parses(b.code)).map((b) => b.code))];
    let tried = 0;
    for (const code of pieces) {
      const before = (await run(code).catch(() => null))?.reading.page(0);
      if (!before) continue;
      const read = readCode(code);
      for (const [i, lane] of before.lanes.entries()) {
        if (!lane.notes.some((n) => n.pitch !== null && n.gain > 0)) continue;
        const edits = otherSound(read, [lane], FLUTE);
        if (!edits) continue;
        const next = changed(code, edits), after = (await run(next)).reading.page(0).lanes;
        expect(after, next).toHaveLength(before.lanes.length);
        expect(new Set(after[i]!.notes.map((n) => n.sound)), next).toEqual(new Set(["gm_flute"]));
        after.forEach((other, k) => { expect(plain(other), next).toEqual(plain(before.lanes[k]!)); if (k !== i) expect(other.notes.map((n) => n.sound)).toEqual(before.lanes[k]!.notes.map((n) => n.sound)); });
        tried++;
      }
    }
    expect(tried).toBeGreaterThan(40);
  });
});
