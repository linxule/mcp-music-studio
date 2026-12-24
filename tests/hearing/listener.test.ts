// The way from a pattern to what was heard, with the thread that the page starts and an engine that takes as long as it is told to.
import { createContext, runInContext } from "node:vm";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { HEARING_JS } from "../../src/generated/hearing-js";
import { hearPattern, type Note, type Piece } from "../../src/hearing/listener";
import { BOWED, play, RATE } from "./make";

/** A thread as a browser has it, as far as it is used here. */
class Thread {
  static ended = 0;
  onmessage: ((event: { data: unknown }) => void) | null = null;
  private readonly scope: { onmessage?: (event: { data: unknown }) => void };
  constructor() {
    const scope = createContext({ postMessage: (data: unknown) => setTimeout(() => this.onmessage?.({ data: structuredClone(data) })), Float32Array, Float64Array, Uint8Array, Int32Array, Math });
    this.scope = scope as typeof this.scope;
    setTimeout(() => runInContext(HEARING_JS, scope));
  }
  postMessage(data: unknown): void { setTimeout(() => this.scope.onmessage?.({ data })); }
  terminate(): void { Thread.ended++; this.onmessage = null; }
}
beforeEach(() => {
  Thread.ended = 0;
  vi.stubGlobal("Worker", Thread);
  vi.stubGlobal("URL", Object.assign(class extends URL {}, { createObjectURL: () => "blob:", revokeObjectURL: () => {} }));
});
afterEach(() => vi.unstubAllGlobals());

const note = (from: number, pitch: number, sound: string, controls: Record<string, unknown> = {}): Note => ({ from, to: from + 0.9, pitch, sound, variant: 0, gain: 1, places: [], controls: { s: sound, note: pitch, ...controls } });
const all = [0, 1, 2, 3].flatMap((at) => [note(at, 45 + at, "low", { duckorbit: 2 }), note(at, 69 + at, "high", { orbit: 2 }), note(at, 60, "gone")]);
const piece: Piece<Note> = { notes: () => ({ notes: all }), tempo: () => [{ at: 0, cps: 1 }] };
const lanes = ["low", "high", "gone", "nobody"].map((name) => ({ name, has: (n: Note) => n.sound === name }));
/** Plays `low` and `high`, and never `gone`. */
const engine = (ms: number) => {
  const asked: { notes: readonly Note[]; signal: AbortSignal | undefined }[] = [];
  return { asked, render: async (piece: Piece<Note>, { signal }: { signal?: AbortSignal }) => {
    const { notes } = piece.notes(0, 4), heard = notes.filter((n) => n.sound !== "gone" && n.controls.postgain !== 0);
    asked.push({ notes, signal });
    await new Promise<void>((done, failed) => { setTimeout(done, ms); signal?.addEventListener("abort", () => failed(new Error("aborted"))); });
    const x = play(heard.map((n) => ({ at: n.from, until: n.to, pitch: n.pitch, part: "", gain: n.gain })), BOWED, 4.5).channels[0]!;
    return { numberOfChannels: 2, sampleRate: RATE, length: x.length, getChannelData: () => x } as unknown as AudioBuffer;
  } };
};
const cycles = { from: 0, to: 4, cps: 1 };

it("tells the whole and each part that has something to play, and that one of them never sounds", async () => {
  const slow = engine(1), heard = (await hearPattern(slow, piece, lanes, cycles))!;
  expect(heard.parts.map((p) => [p.name, p.loudness.integrated !== null])).toEqual([["low", true], ["high", true], ["gone", false]]);
  expect(heard.course.map((b) => b.bar)).toEqual([1, 2, 3, 4]);
  expect(heard.faults).toEqual([]);
  // Whoever makes another step back is there while that one is heard, and silent.
  expect(slow.asked[2]!.notes.filter((n) => n.sound === "low").every((n) => n.controls.postgain === 0)).toBe(true);
  expect(slow.asked[1]!.notes.every((n) => n.sound === "low")).toBe(true);
  expect(Thread.ended).toBe(1);
});

it("tells the whole alone where there is no time for each part, and finds that out after the first", async () => {
  const slow = engine(300), heard = (await hearPattern(slow, piece, lanes, cycles, { most: 1000 }))!;
  expect(heard.parts).toEqual([]);
  expect(heard.loudness.integrated).not.toBeNull();
  expect(slow.asked.length).toBeLessThan(4);
});

it("knows nothing where even the whole takes too long, and tells the engine to stop", async () => {
  const slow = engine(5000), began = performance.now();
  expect(await hearPattern(slow, piece, lanes, cycles, { most: 200 })).toBeNull();
  expect(performance.now() - began).toBeLessThan(5000); // before the engine was through
  expect(slow.asked.map((a) => a.signal!.aborted)).toEqual([true]);
  expect(Thread.ended).toBe(1);
});

it("stops at once when another piece comes", async () => {
  const slow = engine(5000), other = new AbortController();
  const asked = setInterval(() => { if (slow.asked.length) other.abort(); }, 5);
  expect(await hearPattern(slow, piece, lanes, cycles, { signal: other.signal })).toBeNull();
  clearInterval(asked);
  expect(slow.asked.map((a) => a.signal!.aborted)).toEqual([true]);
  expect(await hearPattern(engine(1), piece, lanes, cycles, { signal: AbortSignal.abort() })).toBeNull();
});

it("does not begin for a pattern in which nobody plays", async () => expect(await hearPattern(engine(1), piece, [lanes[3]!], cycles)).toBeNull());
