// Whoever has sat down keeps the seat, whatever happens to the piece (found by a stranger: one's next letters struck the drums).
import { beforeAll, describe, expect, it } from "vitest";
import { Band } from "../src/lanes/band";
import type { Edit } from "../src/lanes";
import { addLines } from "../src/pattern/new-line";
import { otherSound } from "../src/pattern/other-sound";
import { successors } from "../src/pattern/seats";
import { run } from "./helpers/lanes";

beforeAll(async () => { await run('s("bd")'); }, 180_000);

/** As the player does it: it reads ahead before it shows a page. */
const pageOf = async (code: string, cycle = 0) => { const { reading } = await run(code); while (reading.ahead()); return reading.page(cycle); };
const changed = (code: string, edits: readonly Edit[]) => [...edits].sort((a, b) => b.from - a.from).reduce((text, e) => text.slice(0, e.from) + e.insert + text.slice(e.to), code);
/** Who has the seat of the player of `program` after `code` has become `next`: their program, and the words of their part. */
async function seat(code: string, next: string | ((page: ReturnType<Awaited<ReturnType<typeof run>>["reading"]["page"]>) => string), program: number, which = 0, cycle = 0) {
  const before = await pageOf(code, cycle), were = new Band().players(before.lanes, 2), text = typeof next === "string" ? next : next(before), now = await pageOf(text, cycle);
  const are = new Band().players(now.lanes, 2), who = were.filter((p) => p.program === program)[which]!, id = successors(were, before, are, now).get(who.id) ?? who.id, heir = are.find((p) => p.id === id);
  return heir && { program: heir.program, says: now.lanes.filter((l) => heir.parts.includes(l.id)).map((l) => text.slice(l.from, l.to)).join(" + ") };
}
const STACK = `stack(\n  s("bd*4"),\n  note("c3 e3 g3 e3").s("gm_acoustic_guitar_nylon")\n)`, LABELS = `drums: s("bd*4")\nkeys: note("c3 e3 g3 e3").s("gm_epiano1")`;

describe("whoever has sat down keeps the seat", () => {
  it("in a bare stack, after what they played is kept, and after it is taken back", async () => {
    const kept = (page: { reading: { code: Parameters<typeof addLines>[0] } }) => changed(page.reading.code.text, addLines(page.reading.code, [`note("c4 e4").s("gm_acoustic_guitar_nylon")`])!);
    const after = await seat(STACK, kept, 24);
    expect(after?.program).toBe(24);
    expect(after?.says).toContain("c3 e3 g3 e3");
    const text = kept(await pageOf(STACK));
    expect((await seat(text, STACK, 24))?.says).toContain("c3 e3 g3 e3");
  });
  it("after they have chosen another instrument, with labels and without, and back again", async () => {
    for (const [code, program] of [[STACK, 24], [LABELS, 4]] as const) {
      const other = (page: { lanes: readonly { from: number; to: number; sounds: readonly { sound: string }[] }[]; reading: { code: Parameters<typeof otherSound>[0] } }) => changed(code, otherSound(page.reading.code, page.lanes.filter((l) => l.sounds.some((n) => n.sound.startsWith("gm_"))), 12)!);
      expect((await seat(code, other, program))?.program).toBe(12);
      expect((await seat(other(await pageOf(code)), code, 12))?.program).toBe(program);
    }
  });
  it("when somebody else writes a line before theirs, and there is another of the same instrument", async () => {
    const two = (more: string) => `stack(\n  ${more}note("c3 e3").s("gm_flute"),\n  note("g4 a4").s("gm_flute")\n)`;
    expect((await seat(two(""), two(`note("b5").s("gm_flute"),\n  `), 73, 0))?.says).toContain("c3 e3");
    expect((await seat(two(""), two(`note("b5").s("gm_flute"),\n  `), 73, 1))?.says).toContain("g4 a4");
  });
  it("while their part rests", async () => {
    const flute = (more: string) => `stack(${more}s("bd*4"), note("<c5 ~ ~ ~ ~ ~ ~ ~ ~ ~ ~ ~>").s("gm_flute"))`;
    expect((await seat(flute(""), flute(`note("c2").s("gm_acoustic_bass"), `), 73, 0, 4))?.says).toContain("c5 ~");
  });
  it("and gets up when the part is gone, unless the same instrument is there", async () => {
    expect(await seat(LABELS, `drums: s("bd*4")`, 4)).toBeUndefined();
    expect((await seat(LABELS, `drums: s("bd*4")\nstrings: note("c4").s("gm_epiano1")`, 4))?.program).toBe(4);
  });
});
