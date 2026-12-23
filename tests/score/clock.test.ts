import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { readScore } from "../../src/score/read.js";

const fixture = (name: string) =>
  readFileSync(new URL(`../fixtures/score/${name}`, import.meta.url), "utf8");

interface Reference {
  wholeSeconds: number;
  events: { v: number; bar: number; on: [number, number]; dur: [number, number]; pitches?: number[]; rest?: boolean; graceNote?: boolean; decos: string[]; text: string[]; program: number }[];
}
/** The page's spelling of three marks the composer named differently. */
const SPELLED: Record<string, string> = { staccato: "dot", umarcato: "marcato", accent: ">" };

describe("the score clock against an independent implementation", () => {
  // The reference events were computed in Python from the composer's own tree
  // (three-deep tuplets, 492 notes); nothing here shares code with them.
  const reference = JSON.parse(fixture("shattered-line-2.events.json")) as Reference;
  const score = readScore(fixture("shattered-line-2.abc"));
  const ours = score.voices.flatMap((v) => v.notes).filter((n) => n.pitches.length);
  const theirs = reference.events.filter((e) => !e.rest && !e.graceNote);

  it("reads the piece without a complaint", () => {
    expect(score.problems).toEqual([]);
    expect(ours).toHaveLength(492);
  });

  it("puts every note at exactly the same fraction, pitch and marking", () => {
    const flat = (x: { v: number; bar: number; on: string; dur: string; pitches: number[]; marks: string[]; text: string[] }) => x;
    expect(ours.map((n) => flat({
      v: n.voice, bar: n.bar, on: `${n.at.n}/${n.at.d}`, dur: `${n.dur.n}/${n.dur.d}`,
      pitches: [...n.pitches].sort((a, b) => a - b), marks: [...n.marks].sort(), text: n.text,
    }))).toEqual(theirs.map((e) => flat({
      v: e.v, bar: e.bar, on: e.on.join("/"), dur: e.dur.join("/"),
      pitches: [...e.pitches!].sort((a, b) => a - b), marks: e.decos.map((d) => SPELLED[d] ?? d).sort(), text: e.text,
    })));
  });

  it("knows the tempo", () => expect(score.tempo[0]!.secondsPerWhole).toBe(reference.wholeSeconds));

  it("points every note at the characters that wrote it", () => {
    for (const n of ours) expect(score.abc.slice(n.span.start, n.span.end)).toMatch(/^(?:[\^=]?(?:1\/2|3\/2)?[A-Ga-g]|\[)/);
  });
});
