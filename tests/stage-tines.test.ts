// What is plucked and springs back: the tines of a kalimba, and the teeth of a music box with the pins that lift them.
import { describe, expect, it } from "vitest";
import type { Sound } from "../src/score/sounds";
import { kalimba, kalimbas, tuning } from "../src/stage/figures/kalimba";
import { noteName } from "../src/stage/figures";
import { inSpace } from "../src/stage/hold";
import type { Renderer } from "../src/stage/ink/ink";
import { placed, type Pose } from "../src/stage/ink/space";
import { figureOf, instrumentOf } from "../src/stage/instruments";
import { Scene } from "../src/stage/scene";
import { playersFrom, type Player } from "../src/stage/stage-model";
import { wordsOf } from "../src/stage/words";

const player = (program: number, pitches: readonly number[], fifths?: number): Player => {
  const sounds = pitches.map((pitch, i): Sound => ({ id: i, voice: 0, program, pitch, at: i * 0.5, hold: 0.5, release: 0.2, gain: 1, fades: 1 }));
  return { ...playersFrom(sounds)[0]!, fifths };
};
const keyed = (who: Player) => figureOf(who).figure.parts.filter((p) => /^k\d+$/.test(p.key ?? "")).sort((a, b) => a.box.min[0] - b.box.min[0]);
const names = (who: Player) => { const words = wordsOf(figureOf(who).figure); return keyed(who).map((p) => words.find((w) => w.key === p.key)!.text).join(" "); };

const CHROMATIC = Array.from({ length: 14 }, (_, i) => 59 + i);

describe("a kalimba", () => {
  it("has its longest tine in the middle, and the scale going left and right of it in turn, as on the makers' stickers", () => {
    expect(names(player(108, [60, 88]))).toBe("D B G E C A F D C E G B D F A C E");
    expect(keyed(player(108, [60, 88])).map((p) => Number(p.key!.slice(1)))).toEqual([86, 83, 79, 76, 72, 69, 65, 62, 60, 64, 67, 71, 74, 77, 81, 84, 88]);
    // Under the middle C there are four more, down to F.
    expect(names(player(108, [59, 72]))).toBe("D B G E C A F D B G F A C E G B D F A C E");
  });

  it("has on each tine the name that the note has in this key", () => {
    expect(names(player(108, [61, 88], 3))).toBe("D B G♯ E C♯ A F♯ D C♯ E G♯ B D F♯ A C♯ E");
    expect(names(player(108, [60, 87], -3))).toBe("D B♭ G E♭ C A♭ F D C E♭ G B♭ D F A♭ C E♭");
  });

  it("has a tine's true name on it wherever that is tuned, and lowers the C sharp rather than making a B sharp", () => {
    expect(names(player(108, [61, 72], 2))).toBe("D B G E C A F♯ D C♯ E G B D F♯ A C♯ E");
    expect(names(player(108, [67, 68, 88], 3))).toBe("D B G♯ E C♯ A G D C♯ E G♯ B D F♯ A C♯ E");
    const sounds = (name: string) => ({ C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 })[name[0]!]! + { "": 0, "♯": 1, "♭": -1 }[name.slice(1)]!;
    for (let fifths = -7; fifths <= 7; fifths++) for (let p = 53; p < 88; p++) for (const piece of [[p], [p, p + 1]]) {
      const who = player(108, piece, fifths), tines = keyed(who).map((t) => Number(t.key!.slice(1)));
      expect(names(who).split(" ").map((name) => (sounds(name) + 12) % 12), `${piece} in ${fifths}`).toEqual(tines.map((t) => t % 12));
    }
  });

  it("calls a tine that was tuned for the piece what the caption calls the note, with a key and without", () => {
    for (const fifths of [undefined, ...Array.from({ length: 15 }, (_, i) => i - 7)]) for (let p = 54; p < 88; p++) {
      const plain = tuning(player(108, [60, 72], fifths)), who = player(108, p < 60 ? [p] : [p, 60], fifths), words = wordsOf(figureOf(who).figure);
      const [key] = figureOf(who).figure.light([p]);
      if (!plain.includes(p)) expect(words.find((w) => w.key === key)!.text, `${p} in ${fifths}`).toBe(noteName(p, fifths).replace(/-?\d+$/, ""));
    }
    expect(names(player(108, [60, 70, 72], -1)).split(" ")).toContain("B♭");
  });

  it("has names that do not touch their neighbours', where they are wider than a tine", () => {
    for (let fifths = -7; fifths <= 7; fifths++) for (const [piece, key] of [[[59, 72], "k"], [CHROMATIC, "k"], [CHROMATIC, "u"]] as const) {
      const who = player(108, piece, fifths), words = wordsOf(figureOf(who).figure), row = words.filter((w) => w.key.startsWith(key)).sort((a, b) => a.at[0] - b.at[0]);
      expect(row).toHaveLength(21);
      // As the page's letters are, measured in Chromium and WebKit: a letter 0.75 of its size wide, with a sign 1.75, and 0.91 high.
      const wide = (w: (typeof row)[number]) => (w.text.length > 1 ? 1.75 : 0.75) * w.size;
      for (const next of [1, 2]) row.slice(next).forEach((w, i) => { const v = row[i]!, beside = Math.abs(w.at[0] - v.at[0]) - (wide(w) + wide(v)) / 2, over = Math.abs(w.at[1] - v.at[1]) - 0.91 * w.size; expect(Math.max(beside, over), `${v.text} ${w.text} in ${fifths}, ${key}`).toBeGreaterThan(0.03); });
    }
  });

  it("has tines as long as their notes want them: twice as long, two octaves lower", () => {
    const tines = keyed(player(108, [53, 88])), bridge = 5.6, free = new Map(tines.map((p) => [Number(p.key!.slice(1)), p.box.max[1] - bridge]));
    for (const [pitch, long] of free) expect(long ** 2 * 2 ** ((pitch - 60) / 12), `${pitch}`).toBeCloseTo(5.2 ** 2, 6);
    expect(free.get(53)! / free.get(77)!).toBeCloseTo(2, 6);
    for (let k = 0; k + 1 < tines.length; k++) expect(tines[k + 1]!.box.min[0]).toBeGreaterThan(tines[k]!.box.max[0]);
  });

  it("lights in every key the one tine that sounds the note, and no other", () => {
    for (let fifths = -7; fifths <= 7; fifths++) {
      // The key's own seven notes, wherever they are.
      const scale = Array.from({ length: 36 }, (_, i) => 53 + i).filter((p) => (((p * 7) % 12) + 12 - (((fifths % 12) + 12) % 12) + 13) % 12 < 7);
      expect(scale.length).toBeGreaterThan(20);
      const who = player(108, scale, fifths), { figure } = figureOf(who);
      // The furthest keys have one note too many at an end, F flat above the highest and E sharp below the lowest: they need the second row.
      expect(tuning(who)[0], `${fifths}`).toBe(fifths === -7 || fifths > 5); expect(new Set(tuning(who).slice(1)).size).toBe(21);
      for (const p of scale) expect(figure.light([p]).map(figure.pitchOf), `${p} in ${fifths}`).toEqual([p]);
      // Out of reach it is the same note an octave or more away.
      for (const p of [24, 36, 100]) for (const key of figure.light([p])) expect(Math.abs(figure.pitchOf(key)! - p) % 12).toBe(0);
    }
  });

  it("has a tine tuned to a note outside of the key if the piece leaves it free, and otherwise a second row", () => {
    // A minor: the G is wanted sharp in this octave, and not in the other.
    expect(tuning(player(108, [69, 68, 69, 79]))).toContain(68);
    expect(tuning(player(108, [69, 68, 69, 79]))).toContain(79);
    expect(tuning(player(108, [69, 68, 69, 79]))).not.toContain(67);
    const both = figureOf(player(108, [67, 68, 69])).figure;
    expect([67, 68, 69].map((p) => both.light([p]))).toEqual([["k67"], ["u68"], ["k69"]]);
    // At the ends too: not the tine an octave away.
    const lit = (pitches: number[], fifths: number) => { const { figure } = figureOf(player(108, pitches, fifths)); return pitches.map((p) => figure.light([p]).join()); };
    for (const sharps of [2, 3]) {
      expect(lit([60, 62, 66, 69], sharps)).toEqual(["k60", "k62", "k66", "k69"]);
      expect(lit([60, 61, 62], sharps)).toEqual(["k60", "u61", "k62"]);
    }
    expect(lit([60, 76, 88], -3)).toEqual(["k60", "k76", "k88"]); expect(lit([76, 87, 88], -3)).toEqual(["k76", "u87", "k88"]);
    for (let fifths = -7; fifths <= 7; fifths++) for (let p = 53; p <= 88; p++) expect(lit([p], fifths), `${p} alone in ${fifths}`).toEqual([`k${p}`]);
    expect(kalimba(0, ...tuning(player(108, [60, 88]))).light([60, 64, 67])).toEqual(["k60", "k64", "k67"]);
  });

  it("has over each tine of its second row the one a semitone lower, nearer to the player, and every note there is", () => {
    for (const [low, tines] of [[53, 21], [60, 17]] as const) {
      const all = Array.from({ length: 89 - low }, (_, i) => low + i), { figure } = figureOf(player(108, all)), of = (key: string) => figure.parts.find((p) => p.key === key)!.box;
      expect(all.map((p) => figure.light([p]).map(figure.pitchOf))).toEqual(all.map((p) => [p]));
      expect(figure.light(all)).toHaveLength(all.length);
      const upper = figure.parts.filter((p) => /^u\d+$/.test(p.key ?? ""));
      expect(upper).toHaveLength(tines);
      for (const { key, box } of upper) {
        const under = of(`k${Number(key!.slice(1)) - 1}`);
        expect([box.min[0], box.max[0]]).toEqual([under.min[0], under.max[0]]);
        expect(under.max[1] - box.max[1]).toBeGreaterThan(2); expect(under.max[1] - box.max[1]).toBeLessThan(2.4);
        // Clear of it, and of the bar over it.
        const bar = Math.max(...figure.parts.filter((p) => !p.key && p.box.max[2] - p.box.min[2] < 0.6 && p.box.min[2] > under.max[2] - 0.1 && p.box.max[2] < box.min[2]).map((p) => p.box.max[2]));
        expect(box.min[2]).toBeGreaterThan(bar); expect(bar).toBeGreaterThan(under.max[2]);
      }
    }
  });
});

/** Where everything is in a scene, for each limb. */
const poses = (scene: Scene, t: number, calm = false) => { const at = new Map<number, Pose>(); scene.show({ pose: (_: number, k: number, p: Pose) => at.set(k, p), light: () => {} } as unknown as Renderer, t, false, undefined, calm); return at; };

describe("a music box", () => {
  const tune = [60, 64, 67, 72, 71, 67, 65, 62, 64, 60];
  it("has a tooth for every semitone, the bass at the left and longer, and lights it and the crank", () => {
    for (const notes of [[60, 72], [50, 90], [24, 100]]) {
      const { figure } = figureOf(player(10, notes)), teeth = keyed(player(10, notes)), pitches = teeth.map((p) => Number(p.key!.slice(1)));
      expect(pitches).toEqual(pitches.map((_, i) => pitches[0]! + i));
      for (let k = 0; k + 1 < teeth.length; k++) { expect(teeth[k]!.box.max[1]).toBeGreaterThan(teeth[k + 1]!.box.max[1]); expect(teeth[k + 1]!.box.min[0]).toBeGreaterThan(teeth[k]!.box.max[0]); }
      for (const p of pitches) expect(figure.light([p])).toEqual([`k${p}`, "crank"]);
    }
  });

  it("turns once in a piece, and has each of its notes as a pin that is at the note's tooth when it begins", () => {
    const who = player(10, tune, 0), scene = new Scene([who], 2), seat = scene.seats[0]!, cylinder = seat.figure.parts.find((p) => p.limb === "cylinder")!, limb = seat.limbs.get("cylinder")!;
    expect(cylinder.strokes).toHaveLength(tune.length);
    who.notes.forEach((n, i) => {
      const tooth = seat.figure.parts.find((p) => p.key === `k${n.pitch}`)!, pin = cylinder.strokes[i]!.pts[1]!, far = (t: number) => {
        const [x, y, z] = placed(poses(scene, t).get(limb)!, inSpace(pin)), [a, b, c] = placed(seat.body, inSpace([(tooth.box.min[0] + tooth.box.max[0]) / 2, tooth.box.min[1], tooth.box.max[2]]));
        return [Math.hypot(x - a, y - b, z - c), z - c] as const;
      };
      expect(far(n.start)[0], `${n.pitch}`).toBeLessThan(0.4);
      // It comes from below and goes on upwards.
      expect(far(n.start - 0.2)[1]).toBeLessThan(-0.4); expect(far(n.start + 0.2)[1]).toBeGreaterThan(0.2);
    });
    // Its key is the piece's, at whatever speed: only a new piece, and not a new tempo, brings another box.
    const slower = { ...who, notes: who.notes.map((n) => ({ ...n, start: n.start * 1.37, end: n.end * 1.37 })) };
    expect(figureOf(slower).key).toBe(figureOf(who).key);
  });

  it("stands still where nothing may move, and goes on for as long as a pattern does", () => {
    const scene = new Scene([player(10, tune, 0)], 2), k = scene.seats[0]!.limbs.get("cylinder")!;
    expect(poses(scene, 1, true).get(k)).toEqual(poses(scene, 2.2, true).get(k));
    expect(poses(scene, 1).get(k)).not.toEqual(poses(scene, 2.2).get(k));
    const { round } = instrumentOf({ program: 10, low: 60 }), pattern = player(10, tune);
    expect(round!("cylinder", 90, pattern)).toBeCloseTo(1.5);
    expect(round!("k60", 90, pattern)).toBeUndefined();
    expect(kalimbas.round).toBeUndefined();
  });

  it("lifts a tooth before its note and lets it go when it sounds", () => {
    const scene = new Scene([player(10, tune, 0)], 2), seat = scene.seats[0]!, tooth = seat.figure.parts.find((p) => p.key === "k64")!, tip = inSpace([tooth.box.min[0], tooth.box.min[1], tooth.box.max[2]]);
    const high = (t: number) => placed(poses(scene, t).get(seat.limbs.get("k64")!)!, tip)[2] - placed(seat.body, tip)[2];
    expect(high(0.3)).toBeCloseTo(0, 3); expect(high(0.499)).toBeGreaterThan(0.25); expect(high(0.9)).toBeCloseTo(0, 1);
  });
});
