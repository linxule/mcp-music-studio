// The styles (src/strudel-styles.ts): complete pieces that a model copies the build of. They have to run,
// to sound, to have a form, and to be what topic "genres" says of them.
import { describe, expect, it } from "vitest";
import { missing } from "../src/ears/sounds";
import { STRUDEL_GUIDES } from "../src/strudel-guide";
import { STRUDEL_STYLES } from "../src/strudel-styles";
import { listenTo } from "./helpers/ears";

const about = new Map(STRUDEL_GUIDES.genres.split("\n- ").slice(1).flatMap((it) => { const id = /\(id (\w+)\)/.exec(it)?.[1]; return id ? [[id, it.split("\n\n")[0]!]] : []; }));

it("topic genres names every one, and no other", () => {
  expect([...about.keys()].sort()).toEqual(STRUDEL_STYLES.map((s) => s.id).sort());
});

describe.each(STRUDEL_STYLES.map((s) => [s.id, s.code] as const))("%s", (id, code) => {
  const heard = listenTo(code);
  it("has all its sounds, and nothing that is known to go wrong", async () => {
    const { heard: { parts }, text } = await heard;
    expect(parts.flatMap((p) => p.notes).filter((n) => missing(n.sound))).toEqual([]);
    // A guess may stand: two voices of a trio may rub for a moment.
    expect(text.split("somebody listens:\n")[1]?.split("\nWho plays:")[0]!.split("\n").filter((l) => !l.includes("A guess")) ?? []).toEqual([]);
  });
  it("goes somewhere", async () => {
    const { text } = await heard;
    if (id === "ambient") expect(text).toMatch(/5-bar loop[^]*7-bar loop[^]*8-bar loop/);
    else if (id === "piano") expect(text).toMatch(/"tune".*different bars/);
    else expect(text.split("Form, by bars: ")[1]!.split(" | ").length).toBeGreaterThanOrEqual(3);
  });
  it("plays the drums, and at a tempo, that are said to make the style", async () => {
    const { text } = await heard, said = about.get(id)!;
    for (const [grid] of said.matchAll(/\[[x. ]{19}\]/g)) expect(text).toContain(grid);
    const [, from, to] = /(\d+)-(\d+)/.exec(said) ?? [], bpm = Number(/; (\d+) BPM/.exec(text)![1]);
    if (from) { expect(bpm).toBeGreaterThanOrEqual(Number(from)); expect(bpm).toBeLessThanOrEqual(Number(to)); }
  });
  it("can be copied: nothing in it needs more than the code", () => expect(code).not.toMatch(/samples\(|\$\{|document\./));
});
