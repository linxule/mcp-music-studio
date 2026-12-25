/** What is lit is yours to play: a press there gives the very note that lights it, whatever the key would give by itself. */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { arrange } from "../src/score/arrange";
import { readScore } from "../src/score/read";
import { soundsOf, type Sound } from "../src/score/sounds";
import type { Renderer } from "../src/stage/ink/ink";
import { INSTRUMENTS } from "../src/stage/instruments";
import { Scene, type Seat } from "../src/stage/scene";
import { glow, LASTS } from "../src/stage/playing";
import { playersFrom, type Player, type Position } from "../src/stage/stage-model";

type Press = { keys: string[]; pitch: number | null };
let clockOf: (host: { at: Position }) => { now(): Position & { waiting: boolean } };
let pressed: (seat: Seat, key: string, now: { t: number; running?: boolean; waiting?: boolean }, joined?: boolean) => Press;
beforeAll(async () => {
  vi.stubGlobal("FontFace", class { async load() {} }); vi.stubGlobal("document", { fonts: { add() {} } });
  const { StageView } = await import("../src/stage/stage-view");
  pressed = (seat, key, { t, running = true, waiting = false }, joined = false) => {
    let heard: Press | undefined;
    const view = Object.assign(Object.create(StageView.prototype), { joined: joined ? seat.player.id : null, lookahead: 0.45, seatOf: () => seat, now: () => ({ t, running, begun: true, waiting }), hold: (_: string, __: Seat, keys: string[], pitch: number | null) => { heard = { keys, pitch }; return 1; } });
    view.pressKey(seat.player.id, key);
    return heard!;
  };
});
afterAll(() => vi.unstubAllGlobals());

describe("a piece that has come to its end", () => {
  const FIXTURES = new URL("./fixtures/abc/", import.meta.url), pieces = readdirSync(FIXTURES).filter((name) => name.endsWith(".abc"));
  beforeAll(async () => { const { StageView } = await import("../src/stage/stage-view"); clockOf = (host) => Object.assign(Object.create(StageView.prototype), { ended: null, host: { position: () => host.at } }); });
  afterAll(() => vi.restoreAllMocks());

  it.each(pieces)("%s: its last notes go out as any others do, and nothing stays lit", (name) => {
    const piece = arrange(readScore(readFileSync(new URL(name, FIXTURES), "utf8")), { style: "rock" }), notes = playersFrom(soundsOf(piece)).flatMap((p) => p.notes), { seconds } = piece;
    let clock = 5000;
    vi.spyOn(performance, "now").mockImplementation(() => clock);
    const host = { at: { t: seconds, running: false, begun: true, over: true } }, view = clockOf(host), lit = () => notes.filter((n) => glow(n, view.now().t) > 0).length;
    expect(notes.length).toBeGreaterThan(0);
    // It does not go dark all at once, and the clock does not go on for ever.
    expect(view.now()).toMatchObject({ t: seconds, waiting: false });
    clock += 100; expect(view.now().t).toBeCloseTo(seconds + 0.1, 9);
    clock += 60_000; expect([lit(), view.now().t]).toEqual([0, seconds + LASTS]);
    // Paused anywhere else it stands on its notes; and from the end one may go back.
    host.at = { t: seconds / 2, running: false, begun: true, over: false }; expect(view.now().t).toBe(seconds / 2);
    clock += 60_000; expect(view.now().t).toBe(seconds / 2);
    // Somebody has gone to the end who has not heard it yet: there nothing has been lit.
    host.at = { t: seconds, running: false, begun: false, over: true }; expect(view.now()).toMatchObject({ t: seconds, waiting: true });
  });
});

const nobody = { pose() {}, light() {} } as unknown as Renderer;
const plays = (program: number, ...pitches: number[]): Player => playersFrom(pitches.map((pitch, id): Sound => ({ id, voice: 0, program, pitch, at: id, hold: 0.8, release: 0.1, gain: 1, fades: 1 })))[0]!;
const silent = (p: Player): Player => ({ ...p, notes: p.notes.map((n) => ({ ...n, volume: 0 })) });
/** What is lit at `t` and can be pressed. */
const lit = (scene: Scene, t: number, yours: string | null = null) => { scene.show(nobody, t, false, undefined, false, yours); const seat = scene.seats[0]!; return [...seat.struck].filter(([key, by]) => by.sounds + by.hand > 0 && seat.byKey.has(key)).map(([key]) => key); };

describe("a press on what is lit", () => {
  it.each(INSTRUMENTS.map((i) => [i.kind, i.programs] as const))("%s: gives the note that lights it", (_, programs) => {
    const wrong: string[] = [];
    let asked = 0;
    for (const [program, [low, high]] of Object.entries(programs)) {
      const player = plays(Number(program), ...Array.from({ length: high - low + 1 }, (_, i) => low + i)), scene = new Scene([player], 1.8), seat = scene.seats[0]!;
      for (const { pitch, start } of player.notes) for (const key of lit(scene, start + 0.4)) {
        const heard = pressed(seat, key, { t: start + 0.4 });
        asked++;
        if (heard.pitch !== pitch || !heard.keys.includes(key)) wrong.push(`${program}: ${pitch} is lit on ${key}, which gives ${heard.pitch}`);
      }
    }
    expect(asked).toBeGreaterThan(0);
    expect(wrong).toEqual([]);
  });
});

describe("a flute's D, whose thumb alone gives a B", () => {
  const D = 74, F = 77, player = plays(73, D, F), alone = (key: string, seat: Seat) => seat.figure.pitchOf(key);
  const seatOf = (p: Player) => new Scene([p], 1.8).seats[0]!, thumb = "thumbB";

  it("is played in your own part, which is silent, and there a little early too", () => {
    const seat = seatOf(silent(player));
    expect(seat.figure.light([D])).toContain(thumb); expect(alone(thumb, seat)).toBe(71);
    expect(pressed(seat, thumb, { t: 0.3 }, true).pitch).toBe(D);
    // The F begins at 1: just before it, it is the F that somebody means; and while the D sounds, the D. While the music stands still nothing is on its way.
    expect(pressed(seat, thumb, { t: 0.9 }, true).pitch).toBe(F);
    expect(pressed(seat, thumb, { t: 0.6 }, true).pitch).toBe(D);
    expect(pressed(seat, thumb, { t: 0.9, running: false }, true).pitch).toBe(D);
    // Bound to the next: until a tenth of a second before it, it is still the one that sounds.
    const bound = seatOf(silent({ ...player, notes: player.notes.map((n) => ({ ...n, end: n.start + 1 })) }));
    expect([0.85, 0.95].map((t) => pressed(bound, thumb, { t }, true).pitch)).toEqual([D, F]);
  });
  it("is the thumb's own B where nothing lights it: before the beginning, in a silenced part that is not yours, and after the note has gone out", () => {
    expect(pressed(seatOf(player), thumb, { t: 0, waiting: true }).pitch).toBe(71);
    expect(pressed(seatOf(silent(player)), thumb, { t: 0.3 }).pitch).toBe(71);
    expect(pressed(seatOf(player), thumb, { t: 5 }).pitch).toBe(71);
  });
  it("leaves every key that is not lit what it gives by itself", () => {
    const seat = seatOf(player), dark = [...seat.byKey.keys()].filter((key) => !seat.figure.light([D]).includes(key));
    expect(dark.length).toBeGreaterThan(5);
    for (const key of dark) expect(pressed(seat, key, { t: 0.3 }).pitch, key).toBe(alone(key, seat));
  });
});

it("two notes at once light two strings, and each string gives its own", () => {
  const [player] = playersFrom([53, 60].map((pitch, id): Sound => ({ id, voice: 0, program: 24, pitch, at: 0, hold: 1, release: 0.1, gain: 1, fades: 1 }))), seat = new Scene([player!], 1.8).seats[0]!;
  for (const n of player!.notes) { const { string, stop } = seat.stops.get(n)!; for (const key of [`s${string}`, `s${string}f${stop}`]) expect(pressed(seat, key, { t: 0.5 })).toEqual({ keys: [`s${string}`, `s${string}f${stop}`], pitch: n.pitch }); }
});
