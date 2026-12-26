import { afterEach, describe, expect, it, vi } from "vitest";
import type { Shaping } from "../src/strudel/instruments";
import { createEngineOwnSounds, KEEP_WAIT_MS, type Keep, type Kept } from "../src/strudel/sounds/mine";
import type { Cue, Instrument, Others } from "../src/strudel/types";
import { findOwnNames } from "../src/strudel-app/own-sounds";

const RATE = 44_100;
const midiHz = (midi: number) => 440 * 2 ** ((midi - 69) / 12);

class StubBuffer {
  readonly data: Float32Array[];
  constructor(readonly numberOfChannels: number, readonly length: number, readonly sampleRate: number) {
    this.data = Array.from({ length: numberOfChannels }, () => new Float32Array(length));
  }
  get duration() { return this.length / this.sampleRate; }
  getChannelData(c: number) { return this.data[c]!; }
  copyToChannel(from: Float32Array, c: number) { this.data[c]!.set(from); }
}

Object.assign(globalThis, { AudioBuffer: globalThis.AudioBuffer ?? StubBuffer });

function tone(midi: number, seconds = 0.5): AudioBuffer {
  const buf = new StubBuffer(1, Math.round(seconds * RATE), RATE);
  const out = buf.data[0]!;
  for (let i = 0; i < out.length; i++) {
    const t = i / RATE;
    out[i] = 0.3 * Math.min(1, t / 0.002) * Math.sin(2 * Math.PI * midiHz(midi) * t) * Math.exp(-t / 0.5);
  }
  return buf as unknown as AudioBuffer;
}

function memoryKeep(): Keep & { kept: Map<string, Kept> } {
  const kept = new Map<string, Kept>();
  return {
    kept,
    all: async () => [...kept.values()].map((sound) => structuredClone(sound)),
    put: async (sound) => void kept.set(sound.name, structuredClone(sound)),
    delete: async (name) => void kept.delete(name),
  };
}

interface SoundMapEntry {
  data: { type: "ours" | "sample"; label?: string };
  instrument?: Instrument;
}

interface PlayedBuffer {
  buffer: AudioBuffer | null;
  startedAt: number;
  offset: number;
}

const dummyCue = (controls: Record<string, unknown> = {}): Cue => ({
  atSeconds: 1,
  seconds: 0.5,
  pitch: null,
  variant: 0,
  cps: 0.5,
  controls,
});

const dummyOthers: Others = {
  load: async () => {},
  play: async () => null,
};

/** Stubs the engine's soundMap, register, shaping and audio context around `createEngineOwnSounds`. */
function engineHarness(
  keep: Keep | null = null,
  options?: { createBuffer?: (c: number, l: number, r: number) => StubBuffer },
) {
  const soundMap: Record<string, SoundMapEntry> = {};
  const played: PlayedBuffer[] = [];

  const stubGain = () => ({
    gain: { value: 1, setValueAtTime() {}, linearRampToValueAtTime() {} },
    connect<T>(next: T): T { return next; },
    disconnect() {},
  });

  const context = {
    currentTime: 0,
    createBuffer: options?.createBuffer ?? ((c: number, l: number, r: number) => new StubBuffer(c, l, r)),
    decodeAudioData: async () => { throw new Error("not audio"); },
    createGain: () => stubGain(),
    createBufferSource() {
      const node = {
        context: null as unknown as BaseAudioContext,
        buffer: null as AudioBuffer | null,
        playbackRate: { value: 1 },
        detune: { value: 0 },
        loop: false,
        loopStart: 0,
        loopEnd: 0,
        onended: null as (() => void) | null,
        connect<T>(next: T): T { return next; },
        start(when = 0, offset = 0) {
          played.push({ buffer: node.buffer, startedAt: when, offset });
        },
        stop() {},
      };
      node.context = context;
      return node;
    },
  } as unknown as BaseAudioContext;

  const shaping: Shaping = {
    getADSRValues: () => [0.001, 0.01, 1, 0.01],
    getParamADSR: () => {},
    getPitchEnvelope: () => {},
  };

  const host = createEngineOwnSounds({
    register(name, instrument) {
      soundMap[name.toLowerCase()] = { data: { type: "ours" }, instrument };
    },
    soundMap: () => soundMap,
    getSound: (name) => soundMap[name.toLowerCase()],
    shaping,
    context: () => context,
    keep,
  });

  /** Simulate `prepareFor` (`findOwnNames` → `standIn`), `begin()`, inline `samples()`, and `end(ok)`. */
  function runPiece(code: string, { inline = {} as Record<string, string>, ok = true } = {}) {
    const missing = findOwnNames(code);
    const notice = missing.length ? host.own.standIn(missing) : null;
    const end = host.begin();
    for (const [name, label] of Object.entries(inline)) {
      soundMap[name.toLowerCase()] = { data: { type: "sample", label } };
    }
    end(ok);
    return { notice, missing };
  }

  async function playCue(name: string): Promise<"silent" | "inline" | "ours"> {
    const entry = soundMap[name.toLowerCase()];
    if (!entry) return "silent";
    if (entry.data.type !== "ours") return "inline";
    const voice = await entry.instrument!.play(dummyCue(), context, dummyOthers);
    return voice ? "ours" : "silent";
  }

  return { host, own: host.own, soundMap, played, context, runPiece, playCue };
}

describe("engine own-sound coordination (F3 & F4)", () => {
  it("F3: plays the stand-in knock on the first run after removing an inline samples({ mine }) definition", async () => {
    const { host, own, soundMap, played, runPiece, playCue } = engineHarness();
    expect(own.has("mine")).toBe(false);

    // Piece 1: device has no `mine`, piece defines `mine` inline.
    const piece1 = "samples({ mine: 'data:audio/wav;base64,AA==' })\ns(\"mine*4\")";
    const first = runPiece(piece1, { inline: { mine: "inline-piece-1" } });
    expect(first.missing).toEqual([]);
    expect(first.notice).toBeNull();
    expect(soundMap["mine"]?.data).toEqual({ type: "sample", label: "inline-piece-1" });
    expect(await playCue("mine")).toBe("inline");

    // Piece 2: user removes the inline definition and runs `s("mine")` directly.
    const piece2 = 's("mine*4")';
    const names = findOwnNames(piece2);
    expect(names).toEqual(["mine"]);

    // Before begin() runs, standIn() returns the plain-spoken sentence without clobbering Piece 1's live inline sample.
    const notice = own.standIn(names);
    expect(notice).toMatch(/^"mine" is a sound from the device where this piece was made\. A plain knock or tone plays in its place/);
    expect(soundMap["mine"]?.data).toEqual({ type: "sample", label: "inline-piece-1" });

    // begin() reinstates the stand-in instrument instead of deleting `mine` into silence.
    const end = host.begin();
    end(true);
    expect(soundMap["mine"]?.data.type).toBe("ours");

    // Playing on that very first run schedules a non-empty stand-in knock buffer (no silence).
    expect(await playCue("mine")).toBe("ours");
    expect(played).toHaveLength(1);
    const knockBuf = played[0]!.buffer!;
    expect(knockBuf.length).toBeGreaterThan(0);
    expect(Math.max(...knockBuf.getChannelData(0).map(Math.abs))).toBeGreaterThan(0.05);
  });

  it("F3: inline samples() in a new piece still wins over stand-in and over a held sound, and removing it restores what belongs", async () => {
    const { own, soundMap, runPiece, playCue } = engineHarness();

    // Start with stand-in for `mine`.
    const step1 = runPiece('s("mine*4")');
    expect(step1.notice).toMatch(/^"mine" is a sound from the device/);
    expect(await playCue("mine")).toBe("ours");

    // New piece defines `mine` inline: no stand-in sentence and inline wins.
    const step2 = runPiece("samples({ mine: 'data:audio/wav;base64,AA==' })\ns(\"mine*4\")", {
      inline: { mine: "inline-piece-2" },
    });
    expect(step2.notice).toBeNull();
    expect(soundMap["mine"]?.data).toEqual({ type: "sample", label: "inline-piece-2" });
    expect(await playCue("mine")).toBe("inline");

    // Removing inline again brings the stand-in knock back immediately on the first run.
    const step3 = runPiece('s("mine*4")');
    expect(step3.notice).toMatch(/^"mine" is a sound from the device/);
    expect(soundMap["mine"]?.data.type).toBe("ours");
    expect(await playCue("mine")).toBe("ours");

    // Once the listener loads their own `mine`, inline still wins in pieces that carry one,
    // and removing inline plays the listener's held sound without a stand-in sentence.
    await own.add("door.wav", tone(60, 0.5), "file");
    const step4 = runPiece("samples({ mine: 'data:audio/wav;base64,BB==' })\ns(\"mine*4\")", {
      inline: { mine: "inline-piece-4" },
    });
    expect(step4.notice).toBeNull();
    expect(await playCue("mine")).toBe("inline");

    const step5 = runPiece('s("mine*4")');
    expect(step5.notice).toBeNull();
    expect(soundMap["mine"]?.data.type).toBe("ours");
    expect(await playCue("mine")).toBe("ours");
  });

  it("F3: failed evaluation rolls back to the previous piece's inline sound, and unused stale inline entries are cleared", async () => {
    const { soundMap, runPiece, playCue } = engineHarness();

    // Piece 1 defines `mine` inline.
    runPiece("samples({ mine: 'data:audio/wav;base64,AA==' })\ns(\"mine*4\")", {
      inline: { mine: "inline-piece-1" },
    });

    // Piece 2 removes inline and references `mine`, but evaluation fails: Piece 1's inline stays intact.
    const failed = runPiece('s("mine*4")', { ok: false });
    expect(failed.notice).toMatch(/^"mine" is a sound from the device/);
    expect(soundMap["mine"]?.data).toEqual({ type: "sample", label: "inline-piece-1" });

    // Piece 3 succeeds without inline: stand-in knock takes over cleanly on the first run.
    const recovered = runPiece('s("mine*4")', { ok: true });
    expect(recovered.notice).toMatch(/^"mine" is a sound from the device/);
    expect(soundMap["mine"]?.data.type).toBe("ours");
    expect(await playCue("mine")).toBe("ours");

    // A stale inline own sound (`my_temp`) that was never stood in for is deleted when a new piece stops defining it.
    runPiece("samples({ my_temp: 'data:audio/wav;base64,CC==' })\ns(\"my_temp\")", {
      inline: { my_temp: "inline-temp" },
    });
    expect(soundMap["my_temp"]?.data).toEqual({ type: "sample", label: "inline-temp" });
    runPiece('s("bd*4")');
    expect(soundMap["my_temp"]).toBeUndefined();
  });

  it("F4: add() before restore() resolves keeps stored mine intact in engine.own, soundMap, and keep", async () => {
    const keep = memoryKeep();
    const first = engineHarness(keep);
    const saved = await first.own.add("door.wav", tone(60, 0.5), "file");
    expect(saved.name).toBe("mine");

    // In-flight restore() when add() is issued on a fresh engine instance.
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
    const second = engineHarness(deferredKeep);
    const pRestore = second.own.restore();
    const pAdd = second.own.add("bell.wav", tone(67, 0.7), "file");
    expect(allCalls).toBe(1);
    release();

    const [restored, bell] = await Promise.all([pRestore, pAdd]);
    expect(allCalls).toBe(1);
    expect(restored.map((s) => s.name)).toEqual(["mine"]);
    expect(bell.name).toBe("my_bell");
    expect(second.own.has("mine")).toBe(true);
    expect(second.own.has("my_bell")).toBe(true);
    expect(second.own.list().map(({ name, title }) => [name, title])).toEqual([
      ["mine", "door.wav"],
      ["my_bell", "bell.wav"],
    ]);
    expect(second.soundMap["mine"]?.data.type).toBe("ours");
    expect(second.soundMap["my_bell"]?.data.type).toBe("ours");
    expect(keep.kept.get("mine")?.title).toBe("door.wav");
    expect(keep.kept.get("my_bell")?.title).toBe("bell.wav");

    // Calling add() before restore() is ever called also performs a single keep.all() read and preserves `mine`.
    let thirdCalls = 0;
    const countedKeep: Keep = {
      all: async () => { thirdCalls++; return keep.all(); },
      put: (s) => keep.put(s),
      delete: (n) => keep.delete(n),
    };
    const third = engineHarness(countedKeep);
    const chime = await third.own.add("chime.wav", tone(72, 0.4), "file");
    expect(chime.name).toBe("my_chime");
    expect(third.own.has("mine")).toBe(true);
    expect(keep.kept.get("mine")?.title).toBe("door.wav");
    await third.own.restore();
    expect(thirdCalls).toBe(1);
  });

  it("F4 + F3: restore() finishing while an inline samples({ mine }) piece is active does not clobber it, and the next piece uses the restored mine", async () => {
    const keep = memoryKeep();
    const seed = engineHarness(keep);
    await seed.own.add("door.wav", tone(60, 0.5), "file");

    let release!: () => void;
    const deferredKeep: Keep = {
      all: () => new Promise<Kept[]>((resolve) => { release = () => resolve(keep.all()); }),
      put: (s) => keep.put(s),
      delete: (n) => keep.delete(n),
    };
    const next = engineHarness(deferredKeep);
    const pRestore = next.own.restore();

    // Piece 1 evaluates with inline `mine` before restore() finishes.
    next.runPiece("samples({ mine: 'data:audio/wav;base64,AA==' })\ns(\"mine*4\")", {
      inline: { mine: "inline-active" },
    });
    expect(next.soundMap["mine"]?.data).toEqual({ type: "sample", label: "inline-active" });

    // restore() finishes mid-piece: must NOT overwrite active piece's inline sample.
    release();
    await pRestore;
    expect(next.own.has("mine")).toBe(true);
    expect(next.soundMap["mine"]?.data).toEqual({ type: "sample", label: "inline-active" });

    // Next piece without inline reinstates the restored `mine` and shows no stand-in sentence.
    const nextRun = next.runPiece('s("mine*4")');
    expect(nextRun.notice).toBeNull();
    expect(next.soundMap["mine"]?.data.type).toBe("ours");
    expect(await next.playCue("mine")).toBe("ours");
  });

  describe("R4, R5, S2 & S3 on engine.own", () => {
    afterEach(() => {
      vi.useRealTimers();
    });

    it("R4 & S2: failed keep.all() keeps stored mine untouched through add() and remove(), while a healthy remove() deletes it", async () => {
      const keep = memoryKeep();
      const seed = engineHarness(keep);
      await seed.own.add("door.wav", tone(60, 0.5), "file");
      const savedDoor = structuredClone(keep.kept.get("mine")!);

      let allCalls = 0;
      let putCalls = 0;
      let deleteCalls = 0;
      const flakyKeep: Keep = {
        all: () => (++allCalls === 1 ? Promise.reject(new Error("blocked")) : keep.all()),
        put: async (s) => { putCalls++; return keep.put(s); },
        delete: async (n) => { deleteCalls++; return keep.delete(n); },
      };

      const { own, played, playCue } = engineHarness(flakyKeep);
      const added = await own.add("bell.wav", tone(67, 0.7), "file");
      expect(added).toMatchObject({ name: "mine", title: "bell.wav", kept: false });
      expect(putCalls).toBe(0);
      expect(keep.kept.get("mine")).toEqual(savedDoor);

      // The in-memory sound is held and actually plays its own buffer (longer than the 0.25 s stand-in knock).
      expect(own.has("mine")).toBe(true);
      expect(own.list().map((s) => s.title)).toEqual(["bell.wav"]);
      expect(await playCue("mine")).toBe("ours");
      expect(played).toHaveLength(1);
      expect(played[0]!.buffer!.duration).toBeGreaterThan(0.4);

      // S2: removing the memory-only `mine` skips storage delete so the kept `mine` stays intact.
      await own.remove("mine");
      expect(own.has("mine")).toBe(false);
      expect(deleteCalls).toBe(0);
      expect(keep.kept.get("mine")).toEqual(savedDoor);

      // Healthy (readable) remove() deletes `mine` from the backing Map.
      const healthy = engineHarness(keep);
      expect((await healthy.own.restore()).map((s) => s.name)).toEqual(["mine"]);
      await healthy.own.remove("mine");
      expect(healthy.own.has("mine")).toBe(false);
      expect(keep.kept.has("mine")).toBe(false);
    });

    it("R5 & S2: hanging keep.all() bounds add(), skips storage delete on remove(), and leaves kept mine untouched", async () => {
      vi.useFakeTimers();
      const keep = memoryKeep();
      const seed = engineHarness(keep);
      await seed.own.add("door.wav", tone(60, 0.5), "file");
      const savedDoor = structuredClone(keep.kept.get("mine")!);

      let putCalls = 0;
      let deleteCalls = 0;
      const hungKeep: Keep = {
        all: () => new Promise<Kept[]>(() => {}),
        put: (s) => { putCalls++; return keep.put(s); },
        delete: (n) => { deleteCalls++; return keep.delete(n); },
      };

      const { own, played, playCue } = engineHarness(hungKeep);
      const changes: string[] = [];
      own.onChange(() => changes.push(own.list().map((s) => s.name).join(",") || "empty"));

      let added: Awaited<ReturnType<typeof own.add>> | undefined;
      void own.add("bell.wav", tone(67, 0.7), "file").then((result) => { added = result; });
      await vi.advanceTimersByTimeAsync(KEEP_WAIT_MS);
      expect(added).toMatchObject({ name: "mine", title: "bell.wav", kept: false });
      expect(putCalls).toBe(0);
      expect(own.has("mine")).toBe(true);
      expect(own.list().map((s) => s.name)).toEqual(["mine"]);

      // Playable in memory immediately after the bounded add resolves.
      expect(await playCue("mine")).toBe("ours");
      expect(played).toHaveLength(1);
      expect(played[0]!.buffer!.duration).toBeGreaterThan(0.4);

      // S2: remove() drops from memory immediately without calling storage delete while unreadable.
      let removed = false;
      void own.remove("mine").then(() => { removed = true; });
      expect(own.has("mine")).toBe(false);
      expect(own.list()).toEqual([]);
      await vi.advanceTimersByTimeAsync(0);
      expect(removed).toBe(true);
      expect(deleteCalls).toBe(0);
      expect(keep.kept.get("mine")).toEqual(savedDoor);
      expect(changes).toEqual(["mine", "empty"]);
    });

    it("R5: readable store still bounds hanging put() and delete() within KEEP_WAIT_MS on engine.own", async () => {
      vi.useFakeTimers();
      let putCalls = 0;
      let deleteCalls = 0;
      const slowWriteKeep: Keep = {
        all: async () => [],
        put: () => { putCalls++; return new Promise<void>(() => {}); },
        delete: () => { deleteCalls++; return new Promise<void>(() => {}); },
      };

      const { own } = engineHarness(slowWriteKeep);
      let added: Awaited<ReturnType<typeof own.add>> | undefined;
      void own.add("bell.wav", tone(67, 0.5), "file").then((result) => { added = result; });
      await vi.advanceTimersByTimeAsync(KEEP_WAIT_MS);
      expect(putCalls).toBe(1);
      expect(added).toMatchObject({ name: "mine", kept: false });

      let removed = false;
      void own.remove("mine").then(() => { removed = true; });
      expect(deleteCalls).toBe(1);
      expect(removed).toBe(false);
      await vi.advanceTimersByTimeAsync(KEEP_WAIT_MS);
      expect(removed).toBe(true);
    });

    it("S3: individual failed restore entry never gets overwritten or deleted while sibling kept sound restores and plays", async () => {
      for (const mode of ["createBuffer-throw", "empty-channels"] as const) {
        const keep = memoryKeep();
        const seed = engineHarness(keep);
        await seed.own.add("door.wav", tone(60, 0.5), "file");
        await seed.own.add("bell.wav", tone(67, 0.7), "file");

        const storedMine = keep.kept.get("mine")!;
        if (mode === "createBuffer-throw") {
          storedMine.rate = 999_999;
        } else {
          storedMine.channels = [];
        }
        const savedMine = structuredClone(storedMine);

        let putCalls = 0;
        let deleteCalls = 0;
        const trackedKeep: Keep = {
          all: () => keep.all(),
          put: async (s) => { putCalls++; return keep.put(s); },
          delete: async (n) => { deleteCalls++; return keep.delete(n); },
        };

        const { own, played, playCue } = engineHarness(trackedKeep, {
          createBuffer(c, l, r) {
            if (r > 768_000) throw new RangeError("unsupported sample rate");
            return new StubBuffer(c, l, r);
          },
        });

        const restored = await own.restore();
        expect(restored.map((s) => s.name), mode).toEqual(["my_bell"]);
        expect(own.has("mine"), mode).toBe(false);
        expect(own.has("my_bell"), mode).toBe(true);

        // The sibling sound is playable right away with its real audio buffer.
        expect(await playCue("my_bell"), mode).toBe("ours");
        expect(played, mode).toHaveLength(1);
        expect(played[0]!.buffer!.duration, mode).toBeGreaterThan(0.5);

        // Next add() and remove() never overwrite or delete the stored `mine` entry.
        const added = await own.add("chime.wav", tone(72, 0.4), "file");
        expect(added.kept, mode).toBe(false);
        expect(putCalls, mode).toBe(0);
        expect(keep.kept.get("mine"), mode).toEqual(savedMine);

        await own.remove("mine");
        expect(deleteCalls, mode).toBe(0);
        expect(keep.kept.get("mine"), mode).toEqual(savedMine);

        // Sibling remains playable.
        expect(await playCue("my_bell"), mode).toBe("ours");
        expect(played, mode).toHaveLength(2);
      }
    });
  });
});
