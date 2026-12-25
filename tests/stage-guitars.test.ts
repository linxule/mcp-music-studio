/** The guitars on the Stage: what a player would count, and which stop lights. */
import { describe, expect, it } from "vitest";
import type { Sound } from "../src/score/sounds";
import { voice } from "../src/score/band";
import { assignStops, bassGuitar, bowed, guitar, harp, jazzGuitar, steelGuitar, type Figure } from "../src/stage/figures";
import { figureOf } from "../src/stage/instruments";
import { LINE_STRIDE, meshOf } from "../src/stage/ink/mesh";
import { Scene, soonOn } from "../src/stage/scene";
import { playersFrom } from "../src/stage/stage-model";
import type { Part, Vec3 } from "../src/stage/solids";

const GUITAR = [40, 45, 50, 55, 59, 64];
const sound = (pitch: number, program: number, at = 0, hold = 1): Sound => ({ id: 1, voice: 0, program, pitch, at, hold, release: 0.5, gain: 1, fades: 1 });
/** As one writes a chord: string by string from the lowest, x where nobody plays. */
const shape = (stops: readonly { string: number; fret: number }[], strings = 6) => Array.from({ length: strings }, (_, i) => stops.find((s) => s.string === i)?.fret ?? "x").join(" ");
const strings = (f: Figure) => f.parts.flatMap((p) => (/^s\d$/.test(p.key ?? "") ? p.strokes : []));
const middle = (p: Part, k: number) => (p.box.min[k]! + p.box.max[k]!) / 2;
/** How far a part reaches to the left and the right at this height. */
const across = (p: Part, z: number): [number, number] => {
  const xs = p.faces.flatMap(({ pts }) => pts.flatMap((a, i) => { const b = pts[(i + 1) % pts.length]!; return a[2] !== b[2] && (a[2] - z) * (b[2] - z) <= 0 ? [a[0] + ((b[0] - a[0]) * (z - a[2])) / (b[2] - a[2])] : []; }));
  return [Math.min(...xs), Math.max(...xs)];
};

const ALL: [string, Figure, number, number][] = [["classical", guitar(false), 6, 19], ["steel-string", steelGuitar(), 6, 20], ["jazz", jazzGuitar(), 6, 20], ["electric", guitar(true), 6, 21], ["bass", bassGuitar(), 4, 20], ["fretless bass", bassGuitar(true), 4, 20]];

describe.each(ALL)("the %s guitar", (name, figure, count, frets) => {
  it("lights the stop that sounds the note, up to its last fret, and whatever one presses sounds", () => {
    const top = figure.pitchOf(`s${count - 1}f${frets}`)!;
    for (let p = figure.pitchOf("s0")!; p <= top; p++) { const [, stop] = figure.light([p]); expect(figure.pitchOf(stop!), stop).toBe(p); }
    expect(figure.light([top + 1])[1]).toBe(figure.light([top - 11])[1]);
    for (const { key } of figure.parts) if (key) expect(figure.pitchOf(key), key).not.toBeNull();
  });

  it("has a button for each string, outside its head, and winds the strings in order", () => {
    // The classical's buttons point back; on its rollers the E strings are nearest the nut, D and G furthest.
    const ends = strings(figure).map((s) => s.pts.at(-1)!), order = count === 4 || name === "electric" ? [...ends.keys()] : [0, 1, 2, 2, 1, 0];
    expect(ends.map((e) => ends.filter((o) => o[2] < e[2] - 1).length / (order.includes(3) ? 1 : 2))).toEqual(order);
    const wooden = figure.parts.filter((p) => p.mat === "maple" || p.mat === "wood"), highest = Math.max(...wooden.map((p) => p.box.max[2]));
    const head = wooden.find((p) => p.box.max[2] === highest)!, buttons = figure.parts.filter((p) => p.mat === (name === "classical" ? "ivory" : "metal") && Math.abs(middle(p, 2) - highest) < 22);
    for (const [i, e] of ends.entries()) {
      const mine = buttons.filter((b) => Math.abs(middle(b, 2) - e[2]) < 1.6 && (i < 3 || count === 4 || name === "electric" ? middle(b, 0) < e[0] : middle(b, 0) > e[0]));
      if (name === "classical") expect(mine.filter((b) => b.box.max[1] < e[1] - 1.5), `string ${i}`).toHaveLength(1);
      else {
        const [left, right] = across(head, e[2]);
        expect(mine.filter((b) => b.box.min[0] < left - 1.5 || b.box.max[0] > right + 1.5), `string ${i}`).toHaveLength(1);
      }
    }
  });

  it("shows its strings on a black board, and nothing stands higher than they lie", () => {
    const wires = strings(figure);
    expect(wires).toHaveLength(count);
    if (figure.parts.some((p) => p.mat === "ebony" && p.decals.some((d) => d.svg.includes('"fret"')))) for (const w of wires) expect(w.cls).toMatch(/ (g-gut|g-heavy)$/);
    const [, bridge, nut] = wires[0]!.pts as Vec3[];
    for (const p of figure.parts) if (p.mat !== "cell" && !p.key) for (const { pts } of p.faces) for (const [x, y, z] of pts)
      if (z > bridge![2] + 0.5 && z < nut![2] - 0.1 && x > bridge![0] - 0.3 && x < wires.at(-1)!.pts[1]![0] + 0.3) expect(y, `${p.mat} at ${z}`).toBeLessThan(bridge![1]);
  });
});

it("a program has the guitar that it is", () => {
  const key = (program: number) => figureOf(playersFrom([sound(50, program)])[0]!).key.trim();
  expect(new Set([24, 25, 26, 27, 33, 35].map(key)).size).toBe(6);
  expect(new Set([27, 28, 29, 30, 31].map(key)).size).toBe(1);
});

it("a fretless bass is stopped on the line, a fretted one behind it", () => {
  const at = (f: Figure) => { const [, bridge, nut] = strings(f)[0]!.pts as Vec3[]; return 12 * Math.log2((nut![2] - bridge![2]) / (f.parts.find((p) => p.key === "s0f7")!.decals[0]!.o[2] - bridge![2])); };
  expect(at(bassGuitar(true))).toBeCloseTo(7, 6);
  expect(at(bassGuitar())).toBeLessThan(6.7);
});

it("from afar the strings leave a black board black and a light one light, and a harp keeps its own", () => {
  // How much room a string says it has: whoever says more than there is covers the board.
  const rooms = (f: Figure) => { const { parts, line, lines } = meshOf(f.parts), view = new DataView(line); return new Set(Array.from({ length: lines }, (_, i) => (/^s\d+$/.test(parts[view.getUint16(i * LINE_STRIDE + 32, true)]!.key ?? "") ? view.getUint16(i * LINE_STRIDE + 34, true) / 100 : 0)).filter(Boolean)); };
  for (const [name, f] of ALL) { const [a, b] = strings(f), apart = (k: number) => b!.pts[k]![0] - a!.pts[k]![0]; expect(Math.max(...rooms(f)), name).toBeLessThanOrEqual(apart(1)); }
  expect([...rooms(harp())]).toEqual([3]);
});

it("an electric guitar has its bridge where it is, and wood round everything that is screwed to its top", () => {
  const f = guitar(true), body = f.parts.filter((p) => p.mat === "body")[0]!, rim = body.faces.reduce((a, b) => (b.pts.length > a.pts.length ? b : a)).pts, tail = Math.min(...rim.map((p) => p[2]));
  const [, bridge, nut] = strings(f)[0]!.pts as Vec3[], fret = (z: number) => 12 * Math.log2((nut![2] - bridge![2]) / (z - bridge![2]));
  expect(bridge![2] - tail).toBeCloseTo(13.7, 1);
  // The upper horn reaches the twelfth fret, and a hand the last one.
  expect(fret(body.box.max[2])).toBeCloseTo(12.3, 0);
  const wood = ([x, , z]: Vec3) => Math.min(...rim.map((a, i) => { const b = rim[(i + 1) % rim.length]!, [u, w] = [b[0] - a[0], b[2] - a[2]], k = Math.min(1, Math.max(0, ((x - a[0]) * u + (z - a[2]) * w) / (u * u + w * w || 1))); return Math.hypot(a[0] + k * u - x, a[2] + k * w - z); }));
  const flat = f.parts.filter((p) => (p.mat === "guard" || p.mat === "metal") && Math.abs(p.box.min[1] - body.box.max[1] - 0.5) < 0.01 && p.box.max[2] < tail + 45);
  expect(flat.length).toBeGreaterThan(2);
  for (const p of flat) for (const { pts } of p.faces) for (const q of pts) expect(wood(q), `${p.mat} at ${q}`).toBeGreaterThan(1);
});

it("the classical head is whole: its crown sits on both cheeks", () => {
  const crown = guitar(false).parts.filter((p) => p.mat === "wood").sort((a, b) => b.box.max[2] - a.box.max[2])[0]!, front = crown.faces.reduce((a, b) => (b.pts.length > a.pts.length ? b : a)).pts;
  const low = Math.min(...front.map((p) => p[2])), corners = front.filter((p) => p[2] < low + 0.01).map((p) => p[0] - 21).sort((a, b) => a - b);
  expect([corners[0], corners.at(-1)]).toEqual([expect.closeTo(-3.25, 6), expect.closeTo(3.25, 6)]);
});

describe("which strings", () => {
  it("shows a chord as a guitarist holds it, those of our own band too", () => {
    const of = (name: string) => shape(assignStops(voice(name)!.notes, GUITAR, 19));
    expect([of("G"), of("Bb"), of("Bm"), of("Eb"), of("C"), of("Am")]).toEqual(["x x 5 4 3 x", "6 5 3 x x x", "7 5 4 x x x", "x 6 5 3 x x", "x 3 2 0 x x", "5 3 2 x x x"]);
    // What is written out string by string stays what it is.
    for (const s of ["0 2 2 1 0 0", "3 2 0 0 0 3", "x 3 2 0 1 0", "1 3 3 2 1 1", "x 2 4 4 3 2", "x x 0 2 3 2"]) expect(shape(assignStops(s.split(" ").flatMap((f, i) => (f === "x" ? [] : GUITAR[i]! + Number(f))), GUITAR, 19))).toBe(s);
  });

  it("a bow takes two strings beside each other, for every interval up to an octave", () => {
    for (const kind of ["violin", "viola", "cello"] as const) {
      const f = bowed(kind), low = f.pitchOf("s0")!, top = f.pitchOf("s3")!;
      for (let a = low; a < top + 2; a++) for (let d = 1; d <= 12; d++) {
        const on = f.light([a, a + d]).flatMap((k) => (/^s\d$/.test(k) ? Number(k[1]) : []));
        if (on.length === 2) expect(Math.abs(on[0]! - on[1]!), `${kind}: ${a} and ${a + d}`).toBe(1);
      }
    }
    expect(shape(assignStops([57, 69], [55, 62, 69, 76], 14, { long: 32.8, bows: true }), 4)).toBe("2 7 x x");
    expect(shape(assignStops([69, 84], [55, 62, 69, 76], 14, { long: 32.8, bows: true }), 4)).toBe("x x 0 8");
  });

  it.each([[40, 14], [41, 14], [42, 16], [43, 14], [35, 14], [106, 14]])("on a neck without frets (%i) no two notes are further apart than a hand of %i cm reaches, if they lie nearer elsewhere, under a bow on neighbours", (program, hand) => {
    const { figure } = figureOf(playersFrom([sound(60, program, 0)])[0]!), stops = figure.parts.flatMap(({ key = "", box }) => { const [, string, stop] = /^s(\d+)f(\d+)$/.exec(key) ?? []; return stop ? [{ key, string, open: stop === "0", pitch: figure.pitchOf(key)!, z: (box.min[2] + box.max[2]) / 2 }] : []; });
    const pitches = [...new Set(stops.map((s) => s.pitch))], apart = (a: (typeof stops)[number], b: (typeof stops)[number]) => (a.open || b.open ? 0 : Math.abs(a.z - b.z)), far: string[] = [];
    for (const low of pitches) for (const high of pitches) if (low < high) {
      const lit = figure.light([low, high]), [a, b] = stops.filter((s) => lit.includes(s.key));
      const best = Math.min(...stops.filter((s) => s.pitch === low).flatMap((s) => stops.filter((o) => o.pitch === high && (figure.bowing ? Math.abs(Number(o.string) - Number(s.string)) === 1 : o.string !== s.string)).map((o) => apart(s, o))));
      if (b && apart(a!, b) > hand + 0.1 && best <= hand) far.push(`${low} and ${high}: ${a!.key} ${b.key}, ${apart(a!, b).toFixed(1)} cm, though ${best.toFixed(1)} would do`);
    }
    expect(stops.length).toBeGreaterThan(40);
    expect(far).toEqual([]);
  });

  it("one string sounds one note: beside a held D the F is on another string, and a D again is on the same", () => {
    const stopsOf = (...notes: Sound[]) => { const players = playersFrom(notes), [seat] = new Scene(players, 2.5).seats; return players[0]!.notes.map((n) => { const s = seat!.stops.get(n)!; return `${s.string}:${s.stop}`; }); };
    expect(stopsOf(sound(50, 24, 0, 2), sound(53, 24, 1))).toEqual(["2:0", "1:8"]);
    expect(stopsOf(sound(50, 24, 0, 2), sound(50, 24, 1))).toEqual(["2:0", "2:0"]);
    // Nobody else has a low F: it takes the string from the E.
    expect(stopsOf(sound(40, 24, 0, 2), sound(41, 24, 1))).toEqual(["0:0", "0:1"]);
    // One after another, each where it is easiest.
    expect(stopsOf(sound(50, 24, 0, 1), sound(53, 24, 1))).toEqual(["2:0", "2:3"]);
  });

  it("the bow is on what lights: a held string and the one beside it, for as long as either sounds", () => {
    const played = (program: number, ...notes: [pitch: number, at: number, hold: number][]) => {
      const players = playersFrom(notes.map(([pitch, at, hold], id) => ({ ...sound(pitch, program, at, hold), id }))), [seat] = new Scene(players, 2.5).seats;
      return { seat: seat!, on: players[0]!.notes.map((n) => seat!.stops.get(n)!.string), bow: seat!.bowing!.strokes.map((s) => s.strings) };
    };
    const violin = played(40, [69, 0, 4], [71, 0, 1], [73, 1, 1], [74, 2, 1]), cello = played(42, [50, 0, 5], [55, 1, 1], [57, 3, 1]);
    expect([violin.on, violin.bow]).toEqual([[2, 1, 1, 1], [[1, 2], [1, 2], [1, 2]]]);
    expect([cello.on, cello.bow]).toEqual([[2, 1, 3], [[2], [1, 2], [2, 3]]]);
    for (const { seat } of [violin, cello]) for (let t = 0; t < 4; t += 0.1) expect(seat.bowing!.at(t).lift, `at ${t}`).toBeLessThan(0.01);
    // Over an open D an E is not on the open string two away.
    expect(played(40, [62, 0, 4], [76, 1, 1])).toMatchObject({ on: [1, 2], bow: [[1], [1, 2]] });
    // Of four strings the upper two, and of one that is over nothing.
    expect(played(40, [55, 0, 1], [62, 0, 1], [71, 0, 1], [79, 0, 1], [76, 1, 1]).bow).toEqual([[2, 3], [3]]);
    // And the hint for the next note shows the stop that will light.
    expect([soonOn(violin.seat, 0.9, 0.3), soonOn(violin.seat, 0.9, 0.05)]).toEqual([["s1f11"], []]);
  });
});
