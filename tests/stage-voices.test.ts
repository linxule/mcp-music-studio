/** Singers: every note stands where it is written, one voice takes it who can sing it, and a chord is shared out as in a choir. */
import { describe, expect, it } from "vitest";
import { singers, whoSings } from "../src/stage/figures/voices";
import { vocoder } from "../src/stage/figures/vocoder";
import { noteName } from "../src/stage/figures/common";
import { sub, type Vec3 } from "../src/stage/solids";
import { figureOf } from "../src/stage/instruments";
import { Camera, shotOf } from "../src/stage/camera";
import { placed, seenAt } from "../src/stage/ink/space";
import { pick } from "../src/stage/pick";
import { Scene } from "../src/stage/scene";
import { inSpace } from "../src/stage/hold";
import { playersFrom } from "../src/stage/stage-model";
import { range } from "./helpers/stage-harness";

/** The New Harvard Dictionary of Music, and what the lowest line of their clef is: E4 in the treble, an octave below for a tenor, G2 in the bass. */
const VOICES = { B: ["E2", "C4", "G2"], R: ["G2", "E4", "G2"], T: ["B2", "G4", "E3"], A: ["F3", "D5", "E4"], M: ["A3", "F5", "E4"], S: ["C4", "A5", "E4"] } as const;
const pitch = (name: string) => Array.from({ length: 128 }, (_, p) => p).find((p) => noteName(p) === name)!;
/** Which letter, counted from C0: that alone says on which line a note is. */
const letter = (p: number, fifths?: number) => { const name = noteName(p, fifths); return "CDEFGAB".indexOf(name[0]!) + 7 * Number(name.slice(-1)); };
const line = (pitches: readonly number[], program = 52) => playersFrom(pitches.map((p, i) => ({ id: i, voice: 0, program, pitch: p, at: i, hold: 0.95, release: 0.2, gain: 1, fades: 1 })))[0]!;
const chord = (pitches: readonly number[], program = 52) => playersFrom(pitches.map((p, i) => ({ id: i, voice: 0, program, pitch: p, at: 0, hold: 1, release: 0.2, gain: 1, fades: 1 })))[0]!;

describe("the notes on a singer's desk", () => {
  it.each(Object.entries(VOICES).flatMap(([voice, range]) => [-5, 0, 6].map((fifths) => [voice, fifths, range] as const)))("%s: from its lowest note to its highest, each on its line, with %i sharps in the key", (voice, fifths, [low, high, first]) => {
    const f = singers(voice, fifths), notes = range(pitch(low), pitch(high));
    const page = f.parts.filter((p) => p.mat === "paper"), heads = new Map(f.parts.filter((p) => p.mat === "cell").map((p) => [f.pitchOf(p.key!)!, p.decals[0]!.o]));
    expect([...heads.keys()].sort((a, b) => a - b)).toEqual(notes);
    // The staves, each by its lines: how far a head is above the lowest, along the page, in halves of a space.
    const staves = page.map((p) => p.strokes.map((s) => s.pts[0]!)).filter((lines) => lines.length === 5), upTo = (a: Vec3, b: Vec3) => { const d = sub(b, a); return Math.sign(d[2]) * Math.hypot(d[1], d[2]); };
    expect(staves).toHaveLength(4);
    const space = upTo(staves[0]![0]!, staves[0]![1]!), written = (p: number) => f.parts.find((q) => q.mat === "hollow" && f.pitchOf(q.key ?? "") === p)!.faces;
    for (const [p, at] of heads) {
      const lines = staves.map((s) => (2 * upTo(s[0]!, at)) / space);
      expect(lines.some((l) => Math.abs(l - (letter(p, fifths) - letter(pitch(first)))) < 0.05), `${noteName(p)}: ${lines.map((l) => l.toFixed(2))}`).toBe(true);
      // A stem, what lines it needs beyond the staff, and of a sharp or a natural four strokes, of a flat five. A natural stands wherever the note just before is the same letter with a flat.
      const strokes = written(p).filter((q) => q.pts.length === 4).length, on = letter(p, fifths) - letter(pitch(first)), beyond = Math.max(0, Math.floor(-on / 2), Math.floor(on / 2) - 4);
      const name = noteName(p, fifths), sign = name.length > 2 ? name[1]! : p > pitch(low) && noteName(p - 1, fifths).startsWith(`${name[0]}♭`) ? "♮" : "";
      expect(strokes, name + sign).toBe(1 + beyond + ({ "♯": 4, "♮": 4, "♭": 5 }[sign] ?? 0));
      // It stands clear of the note before it, sign and all; only the lines beyond the staff may meet.
      const reach = (n: number) => written(n).map((q) => q.pts.map((v) => v[0])).filter((xs) => Math.max(...xs) - Math.min(...xs) < 2).flat();
      if ((p - pitch(low)) % 6) expect(Math.min(...reach(p)) - Math.max(...reach(p - 1)), name).toBeGreaterThan(0.08);
    }
  });
});

describe("a choir", () => {
  const all = singers("BTAS"), sung = (keys: readonly string[]) => keys.filter((k) => k.includes("f")).map((k) => [Number(k[1]), all.pitchOf(k)]);
  it("gives each note to one voice, who can sing it, and lights that microphone", () => {
    for (let p = pitch("E2"); p <= pitch("A5"); p++) {
      const keys = all.light([p]), [[who, sounds]] = sung(keys) as [[number, number]], [low, high] = Object.values(VOICES)[[0, 2, 3, 5][who]!]!;
      expect(keys).toEqual([`s${who}`, keys[1]]); expect(sounds).toBe(p);
      expect(p >= pitch(low) && p <= pitch(high), noteName(p)).toBe(true);
      for (const key of keys) expect(all.parts.some((q) => q.key === key), key).toBe(true);
    }
  });
  it.each([[["C3", "G3", "E4", "C5"]], [["G3", "B3", "D4", "G4"]], [["F2", "C4", "F4", "A4"]], [["A3", "C4", "E4", "A4"]]])("shares out %s from the bass to the soprano", (names) => {
    expect(sung(all.light(names.map(pitch).reverse()))).toEqual(names.map((name, i) => [i, pitch(name)]));
  });
  it("divides a voice when there are more notes than voices, or all are too high for the others, and brings what nobody sings nearer by octaves", () => {
    expect(sung(all.light(["C3", "E3", "G3", "C4", "E4", "G4"].map(pitch))).map(([, p]) => noteName(p!))).toEqual(["C3", "E3", "G3", "C4", "E4", "G4"]);
    expect(sung(all.light(["F5", "A5"].map(pitch)))).toEqual([[3, pitch("F5")], [3, pitch("A5")]]);
    expect([sung(all.light([pitch("C7")]))[0]![1], sung(all.light([pitch("C1")]))[0]![1]]).toEqual([pitch("C5"), pitch("C3")]);
  });
  it("is made of whoever the part needs", () => {
    const [C4, G5, E2] = [60, 79, 40];
    expect(whoSings(line([C4, 67, G5]), true)).toBe("SSS");
    expect(whoSings(line([C4, 67, G5]), false)).toBe("S");
    expect(whoSings(line([E2, 50]), false)).toBe("B");
    expect(whoSings(line([E2, G5]), true)).toBe("BTAS");
    expect(whoSings(chord([60, 64, 67]), true)).toBe("AMS");
    expect(whoSings(chord([45, 52, 57]), true)).toBe("BRT");
    expect(whoSings(chord([48, 55, 64, 72]), true)).toBe("BTAS");
    // Whoever sings alone does not sing a chord.
    expect(whoSings(chord([60, 64, 67], 53), false)).toBe("AMS");
    // A section sings as one: three microphones, one light.
    const { figure } = figureOf(line([C4, 67, G5]));
    expect(figure.parts.filter((p) => p.key === figure.light([67])[0])).toHaveLength(3);
  });
});

it.each([["one", line([60, 72], 53)], ["women", chord([60, 64, 67])], ["men", chord([45, 52, 57])], ["all four", chord([48, 55, 64, 72])]])("each note can be pressed where one sings along: %s", (_, player) => {
  const { seats } = new Scene([player], 1.7), seat = seats[0]!, camera = new Camera(seats, [player]);
  camera.aspect = 1.7; camera.go(0, false, seat.hands);
  const shot = shotOf(camera.view(0, false));
  for (const p of seat.figure.parts.filter((p) => p.mat === "cell")) {
    const [x, y] = seenAt(shot, 1.7, placed(seat.body, inSpace(p.decals[0]!.o)));
    expect(Math.max(Math.abs(x), Math.abs(y)), p.key).toBeLessThan(1);
    expect(pick(seats, shot, 1.7, x, y)?.key, p.key).toBe(p.key);
  }
  // A microphone gives a note from the middle of its voice.
  expect(seat.figure.light([seat.figure.pitchOf("s0")!])).toContain("s0");
});

it("a voice that a keyboard makes is played on its keys", () => {
  const f = vocoder(48, 72, 48, 72);
  for (let p = 48; p <= 72; p++) expect(f.light([p])).toEqual([`k${p}`]);
  expect(figureOf(line([60], 54)).figure.kind).toBe("keys");
});
