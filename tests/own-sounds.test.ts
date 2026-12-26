import { met } from "./helpers/met";
import fc from "fast-check";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { evalStrudel } from "../src/sealed/strudel-eval";
import type { Cue, Instrument, Voice } from "../src/strudel/engine";
import { atRate, carried, muLaw } from "../src/strudel/sounds/carry";
import { createOwnSoundsApi, isOwnName, KEEP_WAIT_MS, nameFor, OwnSounds, type Keep, type Kept } from "../src/strudel/sounds/mine";
import { barsOf, firstLine, folded, loudness, prepare, type Raw } from "../src/strudel/sounds/prepare";
import { reading } from "../src/strudel/sounds/recording";

const RATE = 44_100;
const midiHz = (midi: number) => 440 * 2 ** ((midi - 69) / 12);
/** A plucked string: its partials, the high ones gone first. */
const pluck = (midi: number, seconds: number, rate = RATE, partials = [1, 1 / 2, 1 / 3, 1 / 4, 1 / 5, 1 / 6]) => Float32Array.from({ length: Math.round(seconds * rate) }, (_, i) => {
  const t = i / rate;
  let sum = 0;
  partials.forEach((much, i) => { const n = i + 1; sum += much * Math.sin(2 * Math.PI * n * midiHz(midi) * t) * Math.exp((-t * n) / 0.8); });
  return 0.3 * sum * Math.min(1, t / 0.002);
});
const quiet = (seconds: number, level = 0) => Float32Array.from({ length: Math.round(seconds * RATE) }, () => level * (Math.random() * 2 - 1));
const join = (...parts: Float32Array[]) => Float32Array.from(parts.flatMap((p) => [...p]));

describe("somebody's own recording", () => {
  it("begins when it begins, and is as loud as the others", () => {
    for (const level of [0.02, 0.2, 1]) {
      const room = 0.0005, raw: Raw = { rate: RATE, channels: [join(quiet(0.8, room), pluck(57, 1).map((v) => v * level + room * (Math.random() * 2 - 1)), quiet(0.6, room))] };
      const made = prepare(raw)!;
      expect(made.seconds).toBeGreaterThan(0.4);
      expect(made.seconds).toBeLessThan(1.8);
      // The stroke is within the first hundredth of a second.
      const first = made.channels[0]!.findIndex((v) => Math.abs(v) > 0.05);
      expect(first / RATE).toBeLessThan(0.01);
      expect(loudness(made)).toBeGreaterThan(-15);
      expect(loudness(made)).toBeLessThan(-13);
      expect(Math.max(...made.channels[0]!.map(Math.abs))).toBeLessThanOrEqual(0.98);
    }
  });

  it("is nothing when there is nothing in it", () => {
    expect(prepare({ rate: RATE, channels: [] })).toBeNull();
    expect(prepare({ rate: RATE, channels: [new Float32Array(0)] })).toBeNull();
    expect(prepare({ rate: RATE, channels: [new Float32Array(RATE)] })).toBeNull();
    expect(prepare({ rate: RATE, channels: [new Float32Array(RATE).fill(0.4)] })).toBeNull();
    const broken = pluck(60, 0.5);
    broken[100] = NaN, broken[200] = Infinity;
    expect(prepare({ rate: RATE, channels: [broken] })!.channels[0]!.every(Number.isFinite)).toBe(true);
  });

  it("knows its pitch to a twentieth of a semitone, and that a noise has none", () => {
    fc.assert(fc.property(fc.double({ min: 36, max: 84, noNaN: true }), fc.constantFrom(22_050, 44_100, 48_000), fc.boolean(), (midi, rate, hollow) => {
      // The hard case is a voice or a reed whose octave is louder than its own note.
      expect(prepare({ rate, channels: [pluck(midi, 0.5, rate, hollow ? [0.35, 1, 0.3, 0.7] : undefined)] })!.pitch).toBeCloseTo(midi, 1);
    }), { numRuns: 30 });
    expect(prepare({ rate: RATE, channels: [quiet(0.5, 0.5)] })!.pitch).toBeNull();
  });

  const found = { many: 0 };
  it("finds where in it something is struck", () => {
    fc.assert(fc.property(fc.array(fc.double({ min: 0.12, max: 0.5, noNaN: true }), { minLength: 1, maxLength: 8 }), (gaps) => {
      const hit = (seconds: number) => Float32Array.from({ length: Math.round(seconds * RATE) }, (_, i) => 0.6 * (Math.random() * 2 - 1) * Math.exp(-i / RATE / 0.03));
      const made = prepare({ rate: RATE, channels: [join(...gaps.map(hit))] })!;
      let at = 0;
      const wanted = gaps.map((gap) => { const here = at; at += gap; return here; });
      expect(made.cuts.length).toBe(gaps.length);
      made.cuts.forEach((cut, i) => expect(Math.abs(cut * made.seconds - wanted[i]!)).toBeLessThan(0.02));
      if (gaps.length > 4) found.many++;
    }), { numRuns: 60 });
  });
  afterAll(() => met({ many: found.many }));

  it("goes round without a hole when it is a score", () => {
    const tail = folded({ rate: 10, channels: [Float32Array.from([1, 2, 3, 4, 5, 6])] }, 0.4);
    expect([...tail.channels[0]!]).toEqual([6, 8, 3, 4]);
  });

  it("is given a line of code that plays", async () => {
    const of = (seconds: number, pitch: number | null, cuts: number[]) => ({ seconds, pitch, cuts });
    const eight = Array.from({ length: 8 }, (_, i) => i / 8);
    expect(barsOf(of(4.6, null, eight))).toBe(2);
    expect(barsOf(of(0.4, null, [0]))).toBeNull();
    for (const sound of [of(0.2, null, [0]), of(1.2, 57.2, [0]), of(4.6, null, eight), of(0.9, null, [0, 0.3, 0.7]), of(20, null, [0])]) {
      const { pattern, error } = await evalStrudel(firstLine("mine", sound)) as { pattern?: { queryArc(a: number, b: number): unknown[] }; error?: unknown };
      expect(error, firstLine("mine", sound)).toBeFalsy();
      expect(pattern!.queryArc(0, 16).length).toBeGreaterThan(0);
    }
  });
});

const cue = (controls: Record<string, unknown> = {}, more: Partial<Cue> = {}): Cue => ({ atSeconds: 1, seconds: 0.5, pitch: null, variant: 0, cps: 0.5, controls, ...more });
const two = { duration: 2 } as AudioBuffer;

describe("a recording as a sound", () => {
  it("sounds as it is without a note, and in tune with one", () => {
    expect(reading(cue(), { buffer: two, pitch: 57 })).toMatchObject({ rate: 1, lasts: 2, offset: 0, loop: null });
    expect(reading(cue({}, { pitch: 69 }), { buffer: two, pitch: 57 }).rate).toBeCloseTo(2);
    // One without a pitch is played as Strudel plays any other.
    expect(reading(cue({}, { pitch: 36 }), { buffer: two, pitch: null }).rate).toBe(1);
  });

  it("takes everything that is done to samples", () => {
    const take = { buffer: two, pitch: null };
    expect(reading(cue({ begin: 0.25, end: 0.5 }), take)).toMatchObject({ offset: 0.5, lasts: 0.5 });
    expect(reading(cue({ speed: -2 }), take)).toMatchObject({ backwards: true, rate: 2, lasts: 1 });
    // loopAt(2) at half a cycle a second: four seconds, whatever its length.
    expect(reading(cue({ speed: 0.25, unit: "c" }), take)).toMatchObject({ rate: 0.5, lasts: 4 });
    expect(reading(cue({ clip: 1 }), take).lasts).toBe(0.5);
    expect(reading(cue({ loop: 1, loopBegin: 0.5 }), take)).toMatchObject({ loop: [1, 2], lasts: 0.5 });
  });
});

/** As much of the browser as is needed. */
class Buffer { readonly data: Float32Array[]; constructor(readonly numberOfChannels: number, readonly length: number, readonly sampleRate: number) { this.data = Array.from({ length: numberOfChannels }, () => new Float32Array(length)); } get duration() { return this.length / this.sampleRate; } getChannelData(c: number) { return this.data[c]!; } copyToChannel(from: Float32Array, c: number) { this.data[c]!.set(from); } }
const wood = (seconds = 0.5) => { const b = new Buffer(1, Math.round(seconds * RATE), RATE); b.data[0]!.set(pluck(60, seconds)); return b as unknown as AudioBuffer; };
Object.assign(globalThis, { AudioBuffer: globalThis.AudioBuffer ?? Buffer });
function own(
  keep: Keep | null = null,
  options?: { createBuffer?: (c: number, l: number, r: number) => Buffer },
) {
  const registered = new Map<string, Instrument>();
  const context = {
    createBuffer: options?.createBuffer ?? ((c: number, l: number, r: number) => new Buffer(c, l, r)),
    decodeAudioData: async () => { throw new Error("no"); },
  } as unknown as BaseAudioContext;
  const sounds = new OwnSounds({ register: (name, it) => { expect(registered.has(name), `${name} registered twice`).toBe(false); registered.set(name, it); }, shaping: {} as never, context: () => context, keep });
  return { sounds, registered };
}
const memory = (): Keep & { kept: Map<string, Kept> } => { const kept = new Map<string, Kept>(); return { kept, all: async () => [...kept.values()].map((s) => structuredClone(s)), put: async (s) => void kept.set(s.name, structuredClone(s)), delete: async (n) => void kept.delete(n) }; };

type KeepMode = "ok" | "reject" | "throw" | "hang";
interface BackingKeep extends Keep {
  kept: Map<string, Kept>;
  allMode: KeepMode;
  putMode: KeepMode;
  deleteMode: KeepMode;
  firstAllMode?: KeepMode;
  allCalls: number;
  putCalls: number;
  deleteCalls: number;
}
/** Real backing `Map`-based `Keep` with controllable failure/hang modes and call counts. */
function backingKeep(
  kept = new Map<string, Kept>(),
  modes: Partial<Pick<BackingKeep, "allMode" | "putMode" | "deleteMode" | "firstAllMode">> = {},
): BackingKeep {
  const store: BackingKeep = {
    kept,
    allMode: modes.allMode ?? "ok",
    putMode: modes.putMode ?? "ok",
    deleteMode: modes.deleteMode ?? "ok",
    firstAllMode: modes.firstAllMode,
    allCalls: 0,
    putCalls: 0,
    deleteCalls: 0,
    all() {
      store.allCalls++;
      const mode = store.allCalls === 1 && store.firstAllMode ? store.firstAllMode : store.allMode;
      if (mode === "throw") throw new Error("blocked");
      if (mode === "reject") return Promise.reject(new Error("blocked"));
      if (mode === "hang") return new Promise<Kept[]>(() => {});
      return Promise.resolve([...kept.values()].map((s) => structuredClone(s)));
    },
    put(sound) {
      store.putCalls++;
      if (store.putMode === "throw") throw new Error("full");
      if (store.putMode === "reject") return Promise.reject(new Error("full"));
      if (store.putMode === "hang") return new Promise<void>(() => {});
      kept.set(sound.name, structuredClone(sound));
      return Promise.resolve();
    },
    delete(name) {
      store.deleteCalls++;
      if (store.deleteMode === "throw") throw new Error("blocked");
      if (store.deleteMode === "reject") return Promise.reject(new Error("blocked"));
      if (store.deleteMode === "hang") return new Promise<void>(() => {});
      kept.delete(name);
      return Promise.resolve();
    },
  };
  return store;
}

describe("sounds of one's own", () => {
  it("have names that say whose they are, and never the same twice", () => {
    expect(nameFor("Kitchen door.wav", () => false)).toBe("mine");
    expect(nameFor("Kitchen door.wav", (n) => n === "mine")).toBe("my_kitchen_door");
    fc.assert(fc.property(fc.array(fc.oneof(fc.string({ unit: "binary" }), fc.constantFrom("a.wav", "A.mp3", "my_a", "é", "声音.m4a", "")), { maxLength: 12 }), (titles) => {
      const names = new Set<string>();
      for (const title of titles) { const name = nameFor(title, (n) => names.has(n)); expect(names.has(name)).toBe(false); expect(isOwnName(name), name).toBe(true); names.add(name); }
    }));
    expect(["mine", "my_dog", "MY_DOG"].every(isOwnName)).toBe(true);
    expect(["bd", "miner", "my", "myth", "RolandTR808_bd"].some(isOwnName)).toBe(false);
  });

  it("are there again another day", async () => {
    const keep = memory(), { sounds } = own(keep);
    const door = await sounds.add("door.wav", wood(), "file");
    expect(door).toMatchObject({ name: "mine", kept: true, from: "file" });
    expect(door.pitch).toBeCloseTo(60, 1);
    const bell = await sounds.add("bell.wav", wood(0.8), "microphone");
    expect(bell.name).toBe("my_bell");
    const later = own(keep);
    expect((await later.sounds.restore()).map(({ name, title }) => [name, title])).toEqual([["mine", "door.wav"], ["my_bell", "bell.wav"]]);
    expect([...later.registered.keys()]).toEqual(["mine", "my_bell"]);
    const [before, after] = [sounds, later.sounds].map((s) => s.take("mine")!.buffer.getChannelData(0));
    expect(before!.length).toBe(after!.length);
    expect(Math.max(...before!.map((v, i) => Math.abs(v - after![i]!)))).toBeLessThan(1 / 32_000);
  });

  it("play where nothing may be kept, and say so", async () => {
    for (const keep of [null, { all: () => Promise.reject(new Error("no")), put: () => Promise.reject(new Error("full")), delete: () => Promise.reject(new Error("no")) } as Keep]) {
      const { sounds } = own(keep);
      expect(await sounds.restore()).toEqual([]);
      expect((await sounds.add("x", wood(), "file")).kept).toBe(false);
      expect(sounds.has("mine")).toBe(true);
      await sounds.remove("mine");
      expect(sounds.has("mine")).toBe(false);
    }
  });

  it("are refused with words when they are no sound", async () => {
    const { sounds } = own();
    await expect(sounds.add("letter.pdf", new ArrayBuffer(8), "file")).rejects.toThrow(/letter\.pdf.*cannot be read/);
    await expect(sounds.add("void", new Buffer(1, 1000, RATE) as unknown as AudioBuffer, "microphone")).rejects.toThrow("heard nothing");
    await expect(sounds.add("x", wood(), "file", { name: "bd" })).rejects.toThrow(/begins with "my_"/);
  });

  it("are said to be missing in somebody else's piece, once and by name", async () => {
    const { sounds, registered } = own();
    expect(sounds.standIn(["bd", "gm_flute"])).toBeNull();
    expect(sounds.standIn(["bd", "my_door", "MY_DOOR"])).toMatch(/^"my_door" is a sound from the device/);
    expect(sounds.standIn(["my_door", "mine"])).toMatch(/^"my_door", "mine" are sounds/);
    expect([...registered.keys()]).toEqual(["my_door", "mine"]);
    // And the person's own takes its place.
    await sounds.add("whatever.wav", wood(), "file", { name: "my_door" });
    expect(sounds.standIn(["my_door"])).toBeNull();
    expect(registered.size).toBe(2);
  });

  it("restores kept sounds before adding a new one, so an early add never overwrites a kept mine", async () => {
    const keep = memory(), first = own(keep);
    const saved = await first.sounds.add("door.wav", wood(0.5), "file");
    expect(saved.name).toBe("mine");
    const savedWave = Float32Array.from(first.sounds.take("mine")!.buffer.getChannelData(0));

    // Case 1: restore() is already in flight when add() is called.
    let release!: () => void;
    let allCalls = 0;
    const deferredKeep: Keep = {
      all: () => {
        allCalls++;
        return new Promise<Kept[]>((resolve) => { release = () => resolve(keep.all()); });
      },
      put: (s) => keep.put(s),
      delete: (n) => keep.delete(n),
    };
    const second = own(deferredKeep);
    const restoring = second.sounds.restore();
    const adding = second.sounds.add("bell.wav", wood(0.8), "file");
    expect(allCalls).toBe(1);
    release();

    const [restored, bell] = await Promise.all([restoring, adding]);
    expect(allCalls).toBe(1);
    expect(restored.map((s) => s.name)).toEqual(["mine"]);
    expect(bell.name).toBe("my_bell");
    expect(bell.kept).toBe(true);
    expect(second.sounds.has("mine")).toBe(true);
    expect(second.sounds.has("my_bell")).toBe(true);
    expect(second.sounds.list().map(({ name, title }) => [name, title])).toEqual([
      ["mine", "door.wav"],
      ["my_bell", "bell.wav"],
    ]);
    expect(keep.kept.get("mine")?.title).toBe("door.wav");
    expect(keep.kept.get("my_bell")?.title).toBe("bell.wav");
    const keptWave = second.sounds.take("mine")!.buffer.getChannelData(0);
    expect(keptWave.length).toBe(savedWave.length);
    expect(Math.max(...savedWave.map((v, i) => Math.abs(v - keptWave[i]!)))).toBeLessThan(1 / 32_000);

    // Case 2: add() is called before restore() has ever been called.
    let thirdAllCalls = 0;
    const countedKeep: Keep = {
      all: async () => { thirdAllCalls++; return keep.all(); },
      put: (s) => keep.put(s),
      delete: (n) => keep.delete(n),
    };
    const third = own(countedKeep);
    const chime = await third.sounds.add("chime.wav", wood(0.4), "file");
    expect(chime.name).toBe("my_chime");
    expect(third.sounds.has("mine")).toBe(true);
    expect(keep.kept.get("mine")?.title).toBe("door.wav");
    await third.sounds.restore();
    expect(thirdAllCalls).toBe(1);
  });

  describe("R4, R5, S2 & S3: unreadable or hanging storage never overwrites or deletes kept sounds", () => {
    afterEach(() => {
      vi.useRealTimers();
    });

    it("R4 & S2: failed keep.all() never overwrites or deletes stored mine, while a healthy remove() deletes it", async () => {
      const backing = memory();
      const seed = own(backing);
      await seed.sounds.add("door.wav", wood(0.5), "file");
      const originalChannels = backing.kept.get("mine")!.channels.map((c) => Int16Array.from(c));

      for (const failMode of ["reject", "throw"] as const) {
        const flakyKeep = backingKeep(backing.kept, { firstAllMode: failMode });

        // Call add() directly (triggering restore()) without an explicit prior restore().
        const next = own(flakyKeep);
        const bell = await next.sounds.add("bell.wav", wood(0.7), "file");
        expect(bell).toMatchObject({ name: "mine", title: "bell.wav", kept: false });
        expect(flakyKeep.putCalls).toBe(0);
        expect(next.sounds.has("mine")).toBe(true);
        expect(next.sounds.list().map(({ name, title }) => [name, title])).toEqual([["mine", "bell.wav"]]);
        expect(next.sounds.take("mine")?.buffer.length).toBeGreaterThan(0);

        // Subsequent add() also stays in memory only and never calls keep.put().
        const chime = await next.sounds.add("chime.wav", wood(0.4), "file");
        expect(chime).toMatchObject({ name: "my_chime", title: "chime.wav", kept: false });
        expect(flakyKeep.putCalls).toBe(0);

        // Backing storage still holds the original door.wav completely intact.
        expect(backing.kept.get("mine")?.title).toBe("door.wav");
        expect([...backing.kept.get("mine")!.channels[0]!]).toEqual([...originalChannels[0]!]);

        // S2: removing the memory-only `mine` skips storage delete so the kept `mine` stays intact.
        await next.sounds.remove("mine");
        expect(next.sounds.has("mine")).toBe(false);
        expect(next.sounds.list().map((s) => s.name)).toEqual(["my_chime"]);
        expect(flakyKeep.deleteCalls).toBe(0);
        expect(backing.kept.get("mine")?.title).toBe("door.wav");
        expect([...backing.kept.get("mine")!.channels[0]!]).toEqual([...originalChannels[0]!]);
      }

      // Healthy (readable) remove() DOES delete from the backing Map.
      const healthyKeep = backingKeep(backing.kept);
      const healthy = own(healthyKeep);
      expect((await healthy.sounds.restore()).map(({ name, title }) => [name, title])).toEqual([["mine", "door.wav"]]);
      await healthy.sounds.remove("mine");
      expect(healthy.sounds.has("mine")).toBe(false);
      expect(healthyKeep.deleteCalls).toBe(1);
      expect(backing.kept.has("mine")).toBe(false);
    });

    it("R5 & S2: bounds hanging all() with KEEP_WAIT_MS and skips storage delete while unreadable", async () => {
      vi.useFakeTimers();
      const backing = memory();
      const seed = own(backing);
      await seed.sounds.add("door.wav", wood(0.5), "file");
      const originalChannels = backing.kept.get("mine")!.channels.map((c) => Int16Array.from(c));

      const hungKeep = backingKeep(backing.kept, { allMode: "hang" });
      const { sounds } = own(hungKeep);
      let added: (Awaited<ReturnType<OwnSounds["add"]>>) | undefined;
      void sounds.add("bell.wav", wood(0.6), "file").then((result) => { added = result; });

      await vi.advanceTimersByTimeAsync(KEEP_WAIT_MS - 1);
      expect(added).toBeUndefined();

      await vi.advanceTimersByTimeAsync(1);
      expect(added).toBeDefined();
      expect(added).toMatchObject({ name: "mine", title: "bell.wav", kept: false });
      expect(hungKeep.putCalls).toBe(0);
      expect(sounds.has("mine")).toBe(true);
      expect(sounds.list().map(({ name, title }) => [name, title])).toEqual([["mine", "bell.wav"]]);
      expect(sounds.take("mine")?.buffer.length).toBeGreaterThan(0);

      // A second add() does not pay another restore timeout because restore() already settled as unreadable.
      let secondAdded: (Awaited<ReturnType<OwnSounds["add"]>>) | undefined;
      void sounds.add("chime.wav", wood(0.4), "file").then((result) => { secondAdded = result; });
      await vi.advanceTimersByTimeAsync(0);
      expect(secondAdded).toMatchObject({ name: "my_chime", kept: false });
      expect(hungKeep.putCalls).toBe(0);

      // S2: remove() drops from memory immediately, skips storage delete while unreadable, and leaves kept `mine` intact.
      let removed = false;
      void sounds.remove("mine").then(() => { removed = true; });
      expect(sounds.has("mine")).toBe(false);
      expect(sounds.list().map((s) => s.name)).toEqual(["my_chime"]);
      await vi.advanceTimersByTimeAsync(0);
      expect(removed).toBe(true);
      expect(hungKeep.deleteCalls).toBe(0);
      expect(backing.kept.get("mine")?.title).toBe("door.wav");
      expect([...backing.kept.get("mine")!.channels[0]!]).toEqual([...originalChannels[0]!]);
    });

    it("R5: bounds hanging put() and delete() when all() succeeds quickly", async () => {
      vi.useFakeTimers();
      const slowWriteKeep = backingKeep(new Map(), { allMode: "ok", putMode: "hang", deleteMode: "hang" });

      const { sounds } = own(slowWriteKeep);
      let added: (Awaited<ReturnType<OwnSounds["add"]>>) | undefined;
      void sounds.add("door.wav", wood(0.5), "file").then((result) => { added = result; });

      await vi.advanceTimersByTimeAsync(KEEP_WAIT_MS - 1);
      expect(slowWriteKeep.putCalls).toBe(1);
      expect(added).toBeUndefined();
      // Sound is already held in memory while put() is pending.
      expect(sounds.has("mine")).toBe(true);

      await vi.advanceTimersByTimeAsync(1);
      expect(added).toMatchObject({ name: "mine", kept: false });
      expect(sounds.list().map((s) => s.name)).toEqual(["mine"]);

      let removed = false;
      void sounds.remove("mine").then(() => { removed = true; });
      expect(sounds.has("mine")).toBe(false);
      expect(slowWriteKeep.deleteCalls).toBe(1);
      expect(removed).toBe(false);
      await vi.advanceTimersByTimeAsync(KEEP_WAIT_MS - 1);
      expect(removed).toBe(false);
      await vi.advanceTimersByTimeAsync(1);
      expect(removed).toBe(true);
    });

    it("R5: ignores late resolve or late reject from keep.all() after timeout and never resurrects a sound removed mid-restore", async () => {
      vi.useFakeTimers();
      const backing = memory();
      const seed = own(backing);
      await seed.sounds.add("door.wav", wood(0.5), "file");
      const savedDoor = (await backing.all())[0]!;
      const originalChannels = savedDoor.channels.map((c) => Int16Array.from(c));

      // Late resolve after timeout: must not overwrite or delete stored door.wav, nor unlock keep.put().
      let finishLate!: (items: Kept[]) => void;
      const lateBacking = backingKeep(backing.kept);
      const lateResolveKeep: Keep = {
        all: () => new Promise<Kept[]>((resolve) => { finishLate = resolve; }),
        put: (s) => lateBacking.put(s),
        delete: (n) => lateBacking.delete(n),
      };
      const first = own(lateResolveKeep);
      const pRestore = first.sounds.restore();
      await vi.advanceTimersByTimeAsync(KEEP_WAIT_MS);
      expect(await pRestore).toEqual([]);

      const bell = await first.sounds.add("bell.wav", wood(0.6), "file");
      expect(bell).toMatchObject({ name: "mine", title: "bell.wav", kept: false });
      expect(lateBacking.putCalls).toBe(0);

      finishLate([savedDoor]);
      await vi.advanceTimersByTimeAsync(0);
      expect(first.sounds.list().map(({ name, title }) => [name, title])).toEqual([["mine", "bell.wav"]]);
      const chime = await first.sounds.add("chime.wav", wood(0.3), "file");
      expect(chime.kept).toBe(false);
      expect(lateBacking.putCalls).toBe(0);
      await first.sounds.remove("mine");
      expect(lateBacking.deleteCalls).toBe(0);
      expect(backing.kept.get("mine")?.title).toBe("door.wav");
      expect([...backing.kept.get("mine")!.channels[0]!]).toEqual([...originalChannels[0]!]);

      // Late reject after timeout: must not emit an unhandled rejection.
      let rejectLate!: (err: Error) => void;
      const lateRejectKeep: Keep = {
        all: () => new Promise<Kept[]>((_, reject) => { rejectLate = reject; }),
        put: (s) => lateBacking.put(s),
        delete: (n) => lateBacking.delete(n),
      };
      const second = own(lateRejectKeep);
      const pLate = second.sounds.restore();
      await vi.advanceTimersByTimeAsync(KEEP_WAIT_MS);
      expect(await pLate).toEqual([]);
      rejectLate(new Error("too late"));
      await vi.advanceTimersByTimeAsync(0);

      // remove() during an in-flight restore(): removed sound is not resurrected, sibling still restores.
      vi.useRealTimers();
      await seed.sounds.add("bell.wav", wood(0.6), "file");
      let release!: () => void;
      const inFlightKeep: Keep = {
        all: () => new Promise<Kept[]>((resolve) => { release = () => resolve(backing.all()); }),
        put: (s) => backing.put(s),
        delete: (n) => backing.delete(n),
      };
      const third = own(inFlightKeep);
      const restoring = third.sounds.restore();
      await third.sounds.remove("mine");
      release();
      const restored = await restoring;
      expect(restored.map((s) => s.name)).toEqual(["my_bell"]);
      expect(third.sounds.has("mine")).toBe(false);
      expect(third.sounds.has("my_bell")).toBe(true);
    });

    it("S3: an individual kept entry failing restore() never gets overwritten or deleted, while other kept sounds restore and play", async () => {
      const cases: Array<{
        label: string;
        corrupt(mine: Kept): void;
        createBuffer?: (c: number, l: number, r: number) => Buffer;
      }> = [
        {
          label: "createBuffer throws on stored mine",
          corrupt(mine) {
            mine.rate = 999_999; // outside Web Audio's supported sample rate range
          },
          createBuffer(c, l, r) {
            if (r > 768_000) throw new RangeError("unsupported sample rate");
            return new Buffer(c, l, r);
          },
        },
        {
          label: "copyToChannel throws on mismatched stereo channels",
          corrupt(mine) {
            const ch0 = mine.channels[0]!;
            mine.channels = [ch0, new Int16Array(ch0.length + 16).fill(1234)];
          },
        },
        {
          label: "empty channels array",
          corrupt(mine) {
            mine.channels = [];
          },
        },
      ];

      for (const { label, corrupt, createBuffer } of cases) {
        const backing = memory();
        const seed = own(backing);
        await seed.sounds.add("door.wav", wood(0.5), "file");
        await seed.sounds.add("bell.wav", wood(0.7), "file");
        const bellWave = Float32Array.from(seed.sounds.take("my_bell")!.buffer.getChannelData(0));

        const storedMine = backing.kept.get("mine")!;
        corrupt(storedMine);
        const originalMine = structuredClone(storedMine);

        const keep = backingKeep(backing.kept);
        const next = own(keep, { createBuffer });

        // restore() skips the broken `mine` without throwing and still restores playable `my_bell`.
        const restored = await next.sounds.restore();
        expect(restored.map(({ name, title }) => [name, title]), label).toEqual([["my_bell", "bell.wav"]]);
        expect(next.sounds.has("mine"), label).toBe(false);
        expect(next.sounds.has("my_bell"), label).toBe(true);
        const restoredBell = next.sounds.take("my_bell")!.buffer.getChannelData(0);
        expect(restoredBell.length, label).toBe(bellWave.length);
        expect(Math.max(...bellWave.map((v, i) => Math.abs(v - restoredBell[i]!))), label).toBeLessThan(1 / 32_000);

        // Next add() stays in memory only and NEVER overwrites stored `mine` in the backing Map.
        const chime = await next.sounds.add("chime.wav", wood(0.4), "file");
        expect(chime.kept, label).toBe(false);
        expect(keep.putCalls, label).toBe(0);
        const afterAdd = backing.kept.get("mine")!;
        expect(afterAdd.title, label).toBe(originalMine.title);
        expect(afterAdd.channels.length, label).toBe(originalMine.channels.length);
        afterAdd.channels.forEach((ch, c) => {
          expect([...ch], `${label} channel ${c}`).toEqual([...originalMine.channels[c]!]);
        });

        // Removing the memory-only `mine` also leaves the stored `mine` untouched in the backing Map.
        await next.sounds.remove("mine");
        expect(keep.deleteCalls, label).toBe(0);
        const afterRemove = backing.kept.get("mine")!;
        expect(afterRemove.title, label).toBe(originalMine.title);
        afterRemove.channels.forEach((ch, c) => {
          expect([...ch], `${label} after remove channel ${c}`).toEqual([...originalMine.channels[c]!]);
        });

        // `my_bell` remains held and playable throughout.
        expect(next.sounds.has("my_bell"), label).toBe(true);
        expect(next.sounds.take("my_bell")!.buffer.length, label).toBe(bellWave.length);
      }
    });
  });
});

describe("a sound that goes with the code", () => {
  const back = (byte: number) => { const b = ~byte & 0xff, v = ((((b & 0x0f) << 3) + 132) << ((b >> 4) & 7)) - 132; return (b & 0x80 ? -v : v) / 32_635; };
  const bytesOf = (line: string) => Uint8Array.from(atob(/base64,([^']+)'/.exec(line)![1]!), (c) => c.charCodeAt(0));

  it("is as good as a telephone's", () => {
    fc.assert(fc.property(fc.double({ min: -1, max: 1, noNaN: true }), (v) => { expect(Math.abs(back(muLaw(v)) - v)).toBeLessThanOrEqual(0.0005 + 0.035 * Math.abs(v)); }), { numRuns: 1000 });
  });

  const seen = { fits: 0, not: 0, less: 0 };
  it("fits into the room there is, at the best rate that does, or does not go", () => {
    fc.assert(fc.property(fc.double({ min: 0.05, max: 6, noNaN: true }), fc.integer({ min: 200, max: 60_000 }), (seconds, room) => {
      const sound = { rate: 8 * 4000, channels: [new Float32Array(Math.round(seconds * 32_000)).fill(0.1)], pitch: null };
      const it = carried("my_x", sound, room);
      if (!it) { seen.not++; expect(seconds * 11_025 * 4 / 3 + 100 > room - 40).toBe(true); return; }
      seen.fits++;
      if (it.rate < 32_000) seen.less++;
      expect(it.line.length).toBeLessThanOrEqual(room);
      const bytes = bytesOf(it.line), view = new DataView(bytes.buffer);
      expect([view.getUint32(4, true), view.getUint16(20, true), view.getUint32(24, true)]).toEqual([bytes.length - 8, 7, it.rate]);
      expect(Math.abs(view.getUint32(54, true) / it.rate - seconds)).toBeLessThan(0.001);
      expect(back(bytes[58 + 100]!)).toBeCloseTo(0.1, 2);
      // One of each kind: chance alone leaves one out in some hundred runs.
    }), { numRuns: 60, examples: [[0.5, 60_000], [1, 30_000], [6, 200]] });
  });
  afterAll(() => { met(seen); });

  it("is in tune when the piece plays it with notes, and is code that Strudel runs", async () => {
    const sound = { rate: RATE, channels: [pluck(60.3, 0.4)], pitch: 60.3 };
    const it = carried("my_x", sound, 60_000, { tuned: true })!;
    expect(it.line).toMatch(/^samples\(\{ my_x: \{ c4: 'data:audio\/wav;base64,/);
    const rate = new DataView(bytesOf(it.line).buffer).getUint32(24, true);
    // 0.3 of a semitone slower than it was made.
    expect(12 * Math.log2(rate / it.rate)).toBeCloseTo(-0.3, 2);
    const { error } = await evalStrudel(`${carried("my_x", sound, 60_000)!.line}\ns("my_x*4")`) as { error?: unknown };
    expect(error).toBeFalsy();
  });

  it("keeps what the lower rate can hold and leaves out what it cannot", () => {
    const tone = (hz: number) => Float32Array.from({ length: 22_050 }, (_, i) => Math.sin((2 * Math.PI * hz * i) / RATE));
    const level = (x: Float32Array) => Math.sqrt(x.slice(500, -500).reduce((s, v) => s + v * v, 0) / (x.length - 1000));
    expect(level(atRate({ rate: RATE, channels: [tone(1000)] }, 11_025))).toBeCloseTo(Math.SQRT1_2, 2);
    expect(level(atRate({ rate: RATE, channels: [tone(8000)] }, 11_025))).toBeLessThan(0.001);
  });
});

describe("engine.own surface", () => {
  function harness({
    keep = null,
    listenStub,
    canListenStub = () => true,
  }: {
    keep?: Keep | null;
    listenStub?: (options?: { seconds?: number; onLevel?(level: number): void; until?: AbortSignal }, context?: AudioContext) => Promise<ArrayBuffer>;
    canListenStub?: () => boolean;
  } = {}) {
    const registered = new Map<string, Instrument>();
    let contextCalls = 0;
    const context = {
      createBuffer: (c: number, l: number, r: number) => new Buffer(c, l, r),
      decodeAudioData: async () => { throw new Error("no"); },
    } as unknown as BaseAudioContext;
    const api = createOwnSoundsApi({
      register: (name, it) => { registered.set(name, it); },
      shaping: {} as never,
      context: () => { contextCalls++; return context; },
      keep,
      microphone: {
        listen: listenStub ?? (async () => new ArrayBuffer(0)),
        canListen: canListenStub,
      },
    });
    return { api, registered, context, contextCalls: () => contextCalls };
  }

  it("restores once (idempotent promise) and never rejects when storage fails or holds corrupt records", async () => {
    const keep = memory();
    const first = harness({ keep });
    await first.api.add("door.wav", wood(), "file");

    let allCalls = 0;
    const countedKeep: Keep = {
      all: async () => { allCalls++; return keep.all(); },
      put: (s) => keep.put(s),
      delete: (n) => keep.delete(n),
    };
    const second = harness({ keep: countedKeep });
    // Creating the api must stay lazy and never touch the audio context.
    expect(second.contextCalls()).toBe(0);

    const p1 = second.api.restore();
    const p2 = second.api.restore();
    expect(p1).toBe(p2);
    const list = await p1;
    expect(allCalls).toBe(1);
    expect(list.map((s) => s.name)).toEqual(["mine"]);
    expect(await second.api.restore()).toEqual(list);
    expect(allCalls).toBe(1);

    // Sync throw, async reject, and corrupt entries all settle cleanly without rejecting.
    const syncThrow = harness({ keep: { all: () => { throw new Error("security"); }, put: async () => {}, delete: async () => {} } });
    expect(await syncThrow.api.restore()).toEqual([]);

    const asyncReject = harness({ keep: { all: () => Promise.reject(new Error("blocked")), put: async () => {}, delete: async () => {} } });
    expect(await asyncReject.api.restore()).toEqual([]);

    const corrupt = harness({
      keep: {
        all: async () => [{ name: "mine", title: "bad", from: "file", seconds: 0, pitch: null, cuts: [], line: "", shortened: false, rate: 0, channels: [], at: 1 }],
        put: async () => {},
        delete: async () => {},
      },
    });
    expect(await corrupt.api.restore()).toEqual([]);
  });

  it("carries held sounds (and returns null for unknown names or too little room)", async () => {
    const { api } = harness();
    expect(api.carry("mine", 60_000)).toBeNull();

    await api.add("bell.wav", wood(0.4), "file");
    const plain = api.carry("MINE", 60_000);
    expect(plain).not.toBeNull();
    expect(plain!.line).toMatch(/^samples\(\{ mine: 'data:audio\/wav;base64,/);
    expect(plain!.line.length).toBeLessThanOrEqual(60_000);

    const tuned = api.carry("mine", 60_000, { tuned: true });
    expect(tuned).not.toBeNull();
    expect(tuned!.line).toMatch(/^samples\(\{ mine: \{ c4: 'data:audio\/wav;base64,/);

    expect(api.carry("mine", 100)).toBeNull();
  });

  it("notifies onChange listeners after restore, add, and remove, and respects unsubscribe", async () => {
    const { api } = harness({ keep: memory() });
    const events: string[] = [];
    const unsubscribe = api.onChange(() => events.push(api.list().map((s) => s.name).join(",") || "empty"));

    await api.restore();
    await api.restore(); // idempotent: does not re-read or re-notify
    await api.add("door.wav", wood(), "file");
    await api.remove("mine");
    unsubscribe();
    await api.add("bell.wav", wood(), "file");

    expect(events).toEqual(["empty", "mine", "empty"]);
  });

  it("stands in for unheld own names and keeps context lazy during listen()", async () => {
    const seenContexts: Array<AudioContext | undefined> = [];
    const { api, registered, context, contextCalls } = harness({
      listenStub: async (_opts, ctx) => { seenContexts.push(ctx); return new ArrayBuffer(4); },
      canListenStub: () => true,
    });

    expect(api.standIn(["mine"])).toMatch(/^"mine" is a sound from the device/);
    expect(registered.has("mine")).toBe(true);
    expect(api.standIn(["mine", "my_door"])).toMatch(/^"mine", "my_door" are sounds/);
    expect(registered.has("my_door")).toBe(true);

    // listen() without onLevel does NOT touch the audio context; with onLevel it passes it.
    expect(api.canListen()).toBe(true);
    await api.listen({ seconds: 1 });
    expect(contextCalls()).toBe(0);
    await api.listen({ seconds: 1, onLevel: () => {} });
    expect(contextCalls()).toBe(1);
    expect(seenContexts).toEqual([undefined, context as unknown as AudioContext]);
  });

  it("awaits in-flight restore before add() on engine.own without deadlock or overwriting kept mine", async () => {
    const keep = memory();
    const seed = harness({ keep });
    await seed.api.add("door.wav", wood(0.5), "file");

    let release!: () => void;
    let allCalls = 0;
    const deferredKeep: Keep = {
      all: () => {
        allCalls++;
        return new Promise<Kept[]>((resolve) => { release = () => resolve(keep.all()); });
      },
      put: (s) => keep.put(s),
      delete: (n) => keep.delete(n),
    };
    const { api } = harness({ keep: deferredKeep });
    const changes: string[] = [];
    api.onChange(() => changes.push(api.list().map((s) => s.name).join(",")));

    const pRestore = api.restore();
    const pAdd = api.add("bell.wav", wood(0.7), "file");
    expect(allCalls).toBe(1);
    release();

    const [restored, added] = await Promise.all([pRestore, pAdd]);
    expect(allCalls).toBe(1);
    expect(restored.map((s) => s.name)).toEqual(["mine"]);
    expect(added.name).toBe("my_bell");
    expect(api.has("mine")).toBe(true);
    expect(api.has("my_bell")).toBe(true);
    expect(keep.kept.get("mine")?.title).toBe("door.wav");
    expect(keep.kept.get("my_bell")?.title).toBe("bell.wav");
    expect(changes).toEqual(["mine", "mine,my_bell"]);
  });
});

export type { Voice };
