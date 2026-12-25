/** @file The bagpipe and the shanai: what can be counted and measured on them, and that every note lights what a player closes for it. */
import { describe, expect, it } from "vitest";
import { arrange } from "../src/score/arrange";
import { readScore } from "../src/score/read";
import { soundsOf, type Sound } from "../src/score/sounds";
import { bagpipes } from "../src/stage/figures/bagpipe";
import { shanais } from "../src/stage/figures/shanai";
import { figureOf, instrumentOf } from "../src/stage/instruments";
import type { Renderer } from "../src/stage/ink/ink";
import { Scene } from "../src/stage/scene";
import { dot, type Part, type Vec3 } from "../src/stage/solids";
import { playersFrom } from "../src/stage/stage-model";

const middle = ({ box }: Part): Vec3 => [0, 1, 2].map((k) => (box.min[k]! + box.max[k]!) / 2) as unknown as Vec3;
const far = (a: Vec3, b: Vec3) => Math.hypot(...a.map((v, k) => v - b[k]!));

describe("the bagpipe", () => {
  const pipe = bagpipes.build(), of = (key: string) => pipe.parts.filter((p) => p.key === key), closed = (p: number) => pipe.light([p]).filter((key) => key !== "blow").join("");
  /** The holes from the top, and the note that each is named after: what one hears when it is the first that is open. The last is the vents. */
  const HOLES = [["T", 81], ["1", 79], ["2", 78], ["3", 76], ["4", 74], ["5", 73], ["6", 71], ["P", 69], ["", 67]] as const;

  it("is what program 109 is", () => expect(instrumentOf({ program: 109, low: 67 })).toBe(bagpipes));

  it("sounds each of its nine notes from the first hole that is open", () => {
    for (const [hole, note] of HOLES) expect(HOLES.find(([key]) => !key || !closed(note).includes(key))![0], `${note}`).toBe(hole);
    // C and F natural are the C♯ and the F♯, lowered by what is closed under them.
    for (const [natural, sharp] of [[72, 73], [77, 78]] as const) {
      const first = (p: number) => HOLES.find(([key]) => !closed(p).includes(key))![0];
      expect(first(natural)).toBe(first(sharp));
      expect(closed(natural)).not.toBe(closed(sharp));
    }
  });

  it("plays a tune that is written an octave low as a whole, so that its highest note is its highest here too", () => {
    // Amazing Grace, from A3 to A4.
    const tune = [57, 62, 66, 62, 66, 64, 62, 59, 57, 57, 62, 66, 62, 66, 64, 69], { figure } = figureOf(playersFrom(tune.map((pitch, id): Sound => ({ id, voice: 0, program: 109, pitch, at: id, hold: 0.9, release: 0.1, gain: 1, fades: 1 })))[0]!);
    const fingers = (p: number) => figure.light([p]).join("");
    expect([57, 59, 62, 64, 66, 69].map(fingers)).toEqual([69, 71, 74, 76, 78, 81].map((p) => pipe.light([p]).join("")));
    expect(fingers(69)).toBe("blow3456");
    for (const key of ["blow", ..."T123456P"]) expect(figure.pitchOf(key), key).toBe(pipe.pitchOf(key)! - 12);
  });

  it("is fingered covered, as pipers learn it", () => {
    expect([67, 69, 71, 73, 74, 76, 78, 79, 81].map(closed)).toEqual(["T123456P", "T123456", "T12345", "T1234P", "T123P", "T12456", "T1456", "T456", "3456"]);
  });

  it("shows no fingers for a note that it has not, and takes what is too low or too high from the nearest octave", () => {
    for (const none of [68, 70, 75, 80]) expect(pipe.light([none])).toEqual(["blow"]);
    expect([55, 90].map(closed)).toEqual([67, 78].map(closed));
    expect(pipe.light([])).toEqual([]);
  });

  it("lights a drone for the drones' own notes, and the chanter for the rest", () => {
    expect(pipe.light([57])).toEqual(["tenor"]);
    expect(pipe.light([45])).toEqual(["bass"]);
    expect(pipe.light([45, 57, 76]).join(" ")).toBe("tenor bass blow T 1 2 4 5 6".replace("tenor bass", "bass tenor"));
    expect([of("tenor").length, of("bass").length]).toEqual([2, 1]);
  });

  it("sounds its drones along with the tune, though nobody blows a chord", () => {
    const sounds = (program: number, ...pitches: number[]) => {
      const notes = pitches.map((pitch): Sound => ({ id: pitch, voice: 0, program, pitch, at: 0, hold: 2, release: 0.2, gain: 1, fades: 1 })), scene = new Scene(playersFrom(notes), 2);
      scene.show({ dpr: 1, foot: 0, pose() {}, light() {} } as unknown as Renderer, 1);
      return [...scene.seats[0]!.struck.keys()].sort().join(" ");
    };
    expect(sounds(109, 45, 57, 73, 76)).toBe("1 2 4 5 6 T bass blow tenor");
    expect(sounds(111, 62, 66, 69)).toBe("1 1h 2 2h blow");
  });

  describe("in a tune", () => {
    /** Each player's notes, one after the other, with what lights for them. */
    const lit = (abc: string) => {
      const performance = arrange(readScore(`X:1\nM:3/4\nL:1/8\nQ:1/4=80\n%%MIDI program 109\nK:D\n${abc}`), {});
      return playersFrom(soundsOf(performance), undefined, performance.voices).map((player) => player.notes.map(({ pitch }) => `${pitch} ${figureOf(player).figure.light([pitch]).join("")}`));
    };
    const LOW_A = "57 blowT123456", TENORS = "57 tenor", BASS = "45 bass";
    const GRACE = "A,2|D4 (FD)|F4 E2|D4 B,2|A,4 A,2|D4 (FD)|F4 E2|A6-|A4 F2|A4 (FD)|F4 E2|D4 B,2|A,4 A,2|D4 (FD)|F4 E2|D6|]";
    const lows = (notes: string[]) => [...new Set(notes.filter((n) => /^(45|57) /.test(n)))].sort();

    it("plays on the chanter what is written an octave low: Amazing Grace, from A3 to A4", () => {
      const [notes] = lit(GRACE);
      expect(notes!.slice(0, 14).map((n) => Number(n.slice(0, 2)))).toEqual([57, 62, 66, 62, 66, 64, 62, 59, 57, 57, 62, 66, 62, 66]);
      for (const n of notes!) expect(n).toContain("blow");
      expect(lows(notes!)).toEqual([LOW_A]);
      // Nor do grace notes make drones of them, nor a chord at the end.
      expect(lows(lit(GRACE.replaceAll("A,", "{d}A,"))[0]!)).toEqual([LOW_A]);
      expect(lows(lit(GRACE.replace("D6|]", "[A,D]6|]"))[0]!)).toEqual([LOW_A]);
    });

    it("lights the drones for what is held under it, and for a voice of their own", () => {
      expect(lit("V:1\nA2|d4 (fd)|f4 e2|d6|]\nV:2\n[A,,A,]2|[A,,A,]6|[A,,A,]6|[A,,A,]6|]").map(lows)).toEqual([[], [BASS, TENORS]]);
      expect(lit("[A,,A,A]2|[A,,A,d]4 [A,,A,f][A,,A,d]|[A,,A,f]4 [A,,A,e]2|]").map(lows)).toEqual([[BASS, TENORS]]);
      // Even if they begin alone, as in a band.
      expect(lit("[A,,A,]6|A2 d2 e2 & [A,,A,]6|f2 e2 d2 & [A,,A,]6|]").map(lows)).toEqual([[BASS, TENORS]]);
      // The bass under a tune that has the other's note.
      expect(lit("A,2 D2 F2 & A,,6|E2 A,2 D2 & A,,6|]").map(lows)).toEqual([[BASS, LOW_A]]);
    });
  });

  it("has a shoulder wherever a thick joint ends, all of it looking the same way", () => {
    for (const wood of [...of("bass"), ...of("tenor"), ...pipe.parts.filter((p) => p.mat === "ebony" && !p.key)]) {
      const steps = new Map<number, Vec3[]>();
      for (const { n, strip } of wood.faces) if (strip) (steps.get(strip[0]) ?? steps.set(strip[0], []).get(strip[0])!).push(n);
      // Around a joint they look to all sides; on a shoulder, along it.
      for (const [first, ...rest] of steps.values()) if (rest.every((n) => Math.abs(dot(n, first!)) > 0.9)) for (const n of rest) expect(dot(n, first!)).toBeGreaterThan(0);
    }
  });

  it("plays under a finger a note for which that finger is down", () => {
    const keys = new Set(pipe.parts.flatMap((p) => p.key ?? []));
    expect([...keys].sort().join(" ")).toBe("1 2 3 4 5 6 P T bass blow tenor");
    for (const key of keys) expect(pipe.light([pipe.pitchOf(key)!]), key).toContain(key);
    expect(new Set([...keys].map((key) => pipe.pitchOf(key))).size).toBe(keys.size);
  });

  it("has seven holes in front, one under the other, and the thumb's behind, above them", () => {
    const [thumb, ...front] = HOLES.slice(0, 8).map(([key]) => middle(of(key)[0]!));
    for (let i = 1; i < front.length; i++) expect(front[i]![2]).toBeLessThan(front[i - 1]![2] - 1.8);
    expect(far(front[0]!, front[6]!)).toBeCloseTo(16.2, 0);
    expect(thumb![2]).toBeGreaterThan(front[0]![2]);
    expect(thumb![1]).toBeLessThan(front[0]![1] - 2);
  });

  it("is on the left of whoever plays it: from the mouth outward the bass drone, then the tenors, all of them leaning back", () => {
    const { held } = pipe, bass = of("bass")[0]!, tenors = of("tenor");
    const tops = [held![0], bass.box.max[0], ...tenors.map((p) => p.box.max[0])];
    expect(tops).toEqual([...tops].sort((a, b) => a - b));
    for (const p of [bass, ...tenors]) expect(p.box.min[1]).toBeLessThan(held![1] - 20);
    // The bass is an octave lower, and longer by a joint.
    expect(far(bass.box.min, bass.box.max) / far(tenors[0]!.box.min, tenors[0]!.box.max)).toBeGreaterThan(1.5);
    for (const other of ["bass", "tenor"]) for (const p of of(other)) expect(p.box.min[2]).toBeGreaterThan(middle(of("T")[0]!)[2]);
  });
});

describe("the shanai", () => {
  const horn = shanais.build(), closed = (p: number) => horn.light([p]).filter((key) => key !== "blow"), hole = (key: string) => horn.parts.find((p) => p.key === key)!;

  it("is what program 111 is", () => expect(instrumentOf({ program: 111, low: 62 })).toBe(shanais));

  it("has D under six fingers, and a step more for each that is lifted", () => {
    const whole = (p: number) => closed(p).filter((key) => key.length === 1).join("");
    expect([60, 62, 64, 66, 67, 69, 71, 73].map(whole)).toEqual(["1234567", "123456", "12345", "1234", "123", "12", "1", ""]);
    expect([62, 66, 73].map((p) => closed(p + 12))).toEqual([62, 66, 73].map(closed));
  });

  it("closes the holes from the top without a gap, and for what is between two notes half of the last", () => {
    for (let p = 60, last = 0; p <= 85; p++) {
      const keys = closed(p), n = keys.filter((key) => key.length === 1).length, half = keys.filter((key) => key[1] && !keys.includes(key[0]!)).length;
      expect(keys.sort(), `${p}`).toEqual([...Array.from({ length: n }, (_, i) => [`${i + 1}`, `${i + 1}h`]).flat(), ...(half ? [`${n + 1}h`] : [])]);
      // A finger more, or half of one, is lower.
      if (p !== 60 && p !== 74) expect(n + half / 2).toBeLessThan(last);
      last = n + half / 2;
    }
    expect([40, 98].map(closed)).toEqual([64, 74].map(closed));
  });

  it("plays under a finger a note for which that finger is down", () => {
    for (const key of new Set(horn.parts.flatMap((p) => p.key ?? []))) expect(horn.light([horn.pitchOf(key)!]), key).toContain(key);
  });

  it("is as long as a shehnai in D, its holes 3.5 cm apart", () => {
    expect(horn.size[2]).toBeCloseTo(51, 0);
    expect(horn.size[0]).toBeCloseTo(7.5, 0);
    for (let i = 1; i < 7; i++) expect(far(middle(hole(`${i}`)), middle(hole(`${i + 1}`)))).toBeCloseTo(3.5, 1);
    // Two halves are one hole, and nothing of it lies on the other.
    for (let i = 1; i < 8; i++) { const [a, b] = [hole(`${i}`).box, hole(`${i}h`).box]; expect(Math.min(Math.abs(a.min[2] - b.max[2]), Math.abs(a.max[2] - b.min[2]))).toBeLessThan(0.01); }
  });
});
