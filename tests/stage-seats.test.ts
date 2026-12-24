/**
 * Nobody lies on anybody: in the picture of a whole band no more than a tenth of an instrument is where another is.
 * Measured on what is drawn, triangle by triangle, and not by what the seats are worked out with (src/stage/ensemble.ts).
 */
import { describe, expect, it } from "vitest";
import type { Sound } from "../src/score/sounds";
import { Camera, shotOf } from "../src/stage/camera";
import { kindOf } from "../src/stage/ensemble";
import { inSpace } from "../src/stage/hold";
import { placed, seenAt } from "../src/stage/ink/space";
import { Scene } from "../src/stage/scene";
import { add, scale } from "../src/stage/solids";
import { figureFor, playersFrom } from "../src/stage/stage-model";

/** What each usually plays, low and high. */
const RANGE: Record<number, number[]> = { 73: [74, 86], 72: [86, 98], 68: [67, 79], 69: [60, 72], 71: [60, 74], 70: [43, 58], 60: [53, 65], 56: [62, 74], 57: [46, 58], 58: [34, 46], 46: [48, 72], 40: [67, 81], 41: [55, 67], 42: [41, 55], 43: [29, 43], 33: [29, 43], 64: [65, 77], 65: [58, 70], 66: [51, 63], 67: [42, 54], 0: [48, 72], 24: [48, 64], 27: [48, 64], 4: [48, 72], 11: [60, 77], 78: [72, 84], 59: [62, 74], 128: [36, 38, 42] };
/** The Stage in a chat on a page and on a phone, and drawn up tall. */
const PICTURES = [[752, 238], [382, 177], [390, 420]] as const;
const bandOf = (programs: readonly number[], by = 0, silent?: (voice: number) => boolean) => playersFrom(programs.flatMap((program, voice) => (RANGE[program] ?? [60, 72]).map((pitch, i): Sound => ({ id: voice * 100 + i, voice, program, pitch: pitch + (program === 128 ? 0 : by), at: i, hold: 0.95, release: 0.2, gain: 1, fades: 1 }))), silent);
const sceneOf = (programs: readonly number[], wide: number) => {
  const players = bandOf(programs);
  return { players, scene: new Scene(players, wide) };
};
/** The largest part of anybody that is where somebody else is, and who they are. */
function most(programs: readonly number[], [W, H]: (typeof PICTURES)[number]): { share: number; who: string } {
  const wide = W / H, { players, scene } = sceneOf(programs, wide), camera = new Camera(scene.seats, players, 17 + 6 * (scene.rows - 1));
  camera.aspect = wide;
  const shot = shotOf(camera.view(0, false));
  const drawn = scene.seats.map((seat) => {
    const dots = new Uint8Array(W * H), out = Math.max(0, ...seat.player.notes.map((n) => seat.figure.slide?.at(n.pitch) ?? 0));
    for (const part of seat.figure.parts) if (part.mat !== "cell") for (const far of part.limb === "slide" ? [0, out] : [0]) for (const { pts } of part.faces) {
      const q = pts.map((p) => { const [x, y] = seenAt(shot, wide, placed(seat.body, inSpace(far ? add(p, scale(seat.figure.moves!.slide!, far)) : p))); return [((x + 1) / 2) * W, ((1 - y) / 2) * H] as const; });
      for (let y = Math.max(0, Math.floor(Math.min(...q.map((p) => p[1])))); y <= Math.min(H - 1, Math.max(...q.map((p) => p[1]))); y++) {
        const across = q.flatMap(([ax, ay], i) => { const [bx, by] = q[(i + 1) % q.length]!; return ay <= y + 0.5 !== by <= y + 0.5 ? [ax + ((y + 0.5 - ay) / (by - ay)) * (bx - ax)] : []; }).sort((a, b) => a - b);
        for (let k = 0; k + 1 < across.length; k += 2) dots.fill(1, y * W + Math.min(W, Math.max(0, Math.round(across[k]!))), y * W + Math.min(W, Math.max(0, Math.round(across[k + 1]!), Math.round(across[k]!) + 1)));
      }
    }
    return { dots, size: dots.reduce((a, b) => a + b, 0), kind: seat.kind };
  });
  let worst = { share: 0, who: "" };
  drawn.forEach((a, i) => drawn.slice(0, i).forEach((b) => {
    let both = 0;
    for (let p = 0; p < W * H; p++) both += a.dots[p]! & b.dots[p]!;
    const share = both / Math.min(a.size, b.size);
    if (share > worst.share) worst = { share, who: `${a.kind} and ${b.kind}` };
  }));
  return worst;
}

const BANDS: Record<string, number[]> = {
  "string quartet": [40, 40, 41, 42], "string quintet": [40, 40, 41, 42, 43], "piano quintet": [40, 40, 41, 42, 0], "brass quartet": [56, 56, 60, 57], "brass quintet": [56, 56, 60, 57, 58], "wind quintet": [73, 68, 71, 70, 60], "saxophone quartet": [64, 65, 66, 67],
  "flute, harp, viola": [73, 46, 41], "harp and strings": [46, 40, 40, 41, 42], "strings, bass and piano": [40, 40, 41, 42, 43, 0], "brass and piano": [56, 56, 60, 57, 58, 0], "wind octet": [68, 68, 71, 71, 60, 60, 70, 70],
  "flute, piano, guitar, bass, drums": [73, 0, 24, 33, 128], "trumpet, trombone, tenor, bass, drums": [56, 57, 66, 33, 128], "tenor, piano, bass, drums": [66, 0, 43, 128], rock: [27, 27, 33, 128, 4], "tenor and drums": [66, 128],
  nine: [40, 40, 41, 42, 43, 60, 56, 57, 58], ten: [73, 73, 68, 68, 71, 71, 70, 70, 60, 60], twelve: [56, 56, 60, 57, 58, 40, 40, 41, 42, 43, 73, 71], "big band": [56, 56, 56, 57, 57, 65, 66, 66, 67, 0, 33, 128], "small orchestra": [73, 68, 71, 70, 60, 56, 57, 58, 46, 40, 40, 41, 42, 43],
  twenty: [73, 72, 68, 71, 70, 60, 56, 57, 58, 47, 46, 9, 40, 40, 41, 42, 43, 65, 24, 0],
};

describe("the seats of a band", () => {
  it.each(Object.entries(BANDS))("%s: nobody lies on anybody", (_, programs) => {
    for (const picture of PICTURES) { const { share, who } = most(programs, picture); expect(share, `${who} at ${picture[0]}`).toBeLessThan(0.1); }
  });

  it("nobody lies on anybody in a hundred bands of four to thirteen, whoever comes together", { timeout: 60_000 }, () => {
    let seed = 7;
    const any = (n: number) => { seed = (seed * 16807) % 2147483647; return seed % n; }, programs = Object.keys(RANGE).map(Number);
    for (let k = 0; k < 100; k++) {
      const band = Array.from({ length: 4 + any(10) }, () => programs[any(programs.length)]!);
      const { share, who } = most(band, PICTURES[k % 3]!);
      expect(share, `${who} of ${band} at ${PICTURES[k % 3]![0]}`).toBeLessThan(0.1);
    }
  });

  it("with every figure there is", () => {
    const drawn = new Set(Object.keys(RANGE).map((p) => figureFor(Number(p))));
    for (let program = 0; program <= 128; program++) expect(drawn, `${program}`).toContain(figureFor(program));
  });

  it("the same band keeps its seats, whoever rests and whatever it plays", () => {
    for (const programs of Object.values(BANDS)) for (const [W, H] of PICTURES) {
      const { scene } = sceneOf(programs, W / H), seats = (s: Scene) => s.seats.map((seat) => seat.at);
      // Whoever rests is still there, and sits where they would have sat.
      expect(seats(new Scene(bandOf(programs, 0, (voice) => voice % 2 === 0), W / H))).toEqual(seats(scene));
      // Other notes, which a slide goes elsewhere for, and a page that is a little wider.
      const edited = new Scene(bandOf(programs, -1), (W / H) * 1.1, scene);
      expect(seats(edited)).toEqual(seats(scene));
      expect([edited.rows, edited.wide]).toEqual([scene.rows, scene.wide]);
    }
    const three = sceneOf([40, 41, 42], 2).scene;
    expect(new Scene(bandOf([40, 41, 42, 43]), 2, three).seats).toHaveLength(4);
    expect(new Scene(bandOf([40, 73, 42]), 2, three).seats.map((s) => s.kind)).toEqual(["violin", "flute", "cello"]);
  });

  it("nobody runs to and fro while a window is drawn over a border", () => {
    const players = bandOf(BANDS.twelve!), rows = new Set<number>();
    let scene = new Scene(players, 3.4), moves = 0;
    const draw = (wide: number) => { const now = new Scene(players, wide, scene); if (now.wide !== scene.wide) moves++; scene = now; rows.add(scene.rows); };
    for (let wide = 3.4; wide > 0.8; wide *= 0.99) {
      draw(wide);
      const before = moves;
      for (const by of [1.03, 0.99, 1.02, 1]) draw(wide * by);
      // Wherever the hand trembles, they get up once at the most.
      expect(moves - before).toBeLessThan(2);
    }
    expect(rows.size).toBeGreaterThan(1);
    expect(moves).toBeLessThan(14);
  });

  it("small bands stay in one row on a page and on a phone, and nobody is nearer than shoulders are wide", () => {
    for (const name of ["string quartet", "piano quintet", "brass quartet", "brass quintet", "wind quintet", "saxophone quartet"]) for (const [W, H] of PICTURES.slice(0, 2)) {
      const { scene } = sceneOf(BANDS[name]!, W / H), x = scene.seats.map((s) => s.place[3]!).sort((a, b) => a - b);
      expect(scene.rows, `${name} at ${W}`).toBe(1);
      x.forEach((at, i) => expect(i ? at - x[i - 1]! : 99).toBeGreaterThan(40));
    }
  });

  it("has places for everybody in a picture that has no size yet, or a very odd one", () => {
    for (const wide of [0, NaN, 0.02, 40]) for (const name of ["brass quintet", "rock", "twelve"]) {
      const { scene } = sceneOf(BANDS[name]!, wide);
      expect(scene.seats).toHaveLength(BANDS[name]!.length);
      if (wide > 0) expect(scene.seats.every((s) => s.place.every(Number.isFinite)), `${name}, ${wide}`).toBe(true);
    }
  });

  it("whoever cannot stand has a chair, and a piano is left of everybody small", () => {
    for (const programs of Object.values(BANDS)) for (const [W, H] of PICTURES) {
      const { players, scene } = sceneOf(programs, W / H);
      players.forEach((p, i) => { if (["cello", "tuba"].includes(kindOf(p))) expect(scene.seats[i]!.held.things.length).toBe(1); });
      const piano = scene.seats.find((s) => s.kind === "grand"), small = scene.seats.filter((s) => !["grand", "keys", "mallets", "harp", "bass", "drums"].includes(s.kind));
      if (piano) for (const s of small) expect(s.place[3]!).toBeGreaterThanOrEqual(piano.place[3]!);
    }
  });
});
