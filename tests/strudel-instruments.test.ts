/** The recorded instruments as sounds of a pattern: which note is played, how, and what plays when there is none. */
import fc from "fast-check";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import strudel from "../src/shared/data/strudel-sounds.json" with { type: "json" };
import { validateStrudelInProcess } from "../src/shared/strudel-validate-core.js";
import { rangeOf, recorded } from "../src/sound/recorded.js";
import { RECORDED_ONLY, Samples } from "../src/sound/samples.js";
import type { Cue, Others } from "../src/strudel/engine.js";
import { INSTRUMENTS, INSTRUMENT_SOUNDS, instrumentNamed, seatOf, twinOf } from "../src/strudel/instrument-names.js";
import { recordedInstruments, type Shaping } from "../src/strudel/instruments.js";

describe("the names", () => {
  const theirs = new Set([...strudel.samples, ...strudel.gm, ...strudel.synths].map((name) => name.toLowerCase()));

  it("are none of Strudel's, so no pattern sounds different than it did", () => {
    expect(INSTRUMENT_SOUNDS.filter((name) => theirs.has(name))).toEqual([]);
    expect(INSTRUMENTS.filter((it) => it.taken).every((it) => theirs.has(it.name))).toBe(true);
    // A bank's alias would take them: Strudel splits a name at its first underscore.
    const banks = new Set(strudel.drumBanks.map((bank) => bank.toLowerCase()));
    expect(INSTRUMENT_SOUNDS.filter((name) => banks.has(name.split("_")[0]!))).toEqual([]);
  });

  it("are found however they are written, and all of them in the bank", () => {
    expect(instrumentNamed("Violin")?.program).toBe(40);
    expect(instrumentNamed("piano")).toBeNull();
    for (const it of INSTRUMENTS) expect(instrumentNamed(`studio_${it.name}`)).toBe(it);
  });

  it("have recordings, and a twin that Strudel has", () => {
    for (const it of INSTRUMENTS) {
      expect(rangeOf(it.program), it.name).not.toBeNull();
      expect(strudel.gm, it.name).toContain(twinOf(it));
    }
  });
});

it("the server knows them all, in the bank and out of it", async () => {
  const known = await validateStrudelInProcess(`stack(${INSTRUMENT_SOUNDS.map((name) => `note("c4").s("${name}")`).join(", ")}, note("c4").s("piano harp").bank("studio"))`);
  expect([known.error ?? null, known.unregistered ?? []]).toEqual([null, []]);
  expect((await validateStrudelInProcess('note("c4").s("violine")')).unregistered).toEqual(["violine"]);
});

/** Strudel's envelope, as far as it matters here: what it was asked for. */
type Call = [name: string, ...unknown[]];
function stage({ has = () => true, ms = 0, live = true }: { has?: (file: string) => boolean; ms?: number; live?: boolean } = {}) {
  const chairs: number[] = [], calls: Call[] = [], started: { file: string; at: number; offset: number; speed: number; stop: number; detune: unknown }[] = [];
  const ends: { of: unknown; at: number }[] = [];
  const param = (name: string) => ({ name, value: 0, setValueAtTime() {}, linearRampToValueAtTime(this: unknown, value: number, at: number) { if (value === 0) ends.push({ of: this, at }); }, exponentialRampToValueAtTime() {}, cancelScheduledValues: () => calls.push(["cancelled", name]) });
  const node = (more = {}): any => ({ connect: (to: unknown) => to, disconnect() {}, ...more });
  const context: any = {
    currentTime: 0, sampleRate: 48_000,
    decodeAudioData: async (file: { name: string }) => ({ file: file.name, sampleRate: 1000, numberOfChannels: 0, duration: 4, length: 4000 }),
    createGain: () => node({ gain: param("gain") }), createBiquadFilter: () => node({ frequency: param("filter") }),
    createStereoPanner: () => { const it = node({ pan: { set value(pan: number) { chairs.push(pan); } } }); return it; },
    createOscillator: () => { const it = node({ frequency: param("rate"), start: (at: number) => calls.push(["vibrato", it.frequency.value, at]), stop: () => calls.push(["vibrato over"]) }); return it; },
    createBufferSource: () => {
      const it = node({ addEventListener() {}, playbackRate: param("speed"), detune: param("detune"), start: (at: number, offset: number) => started.push({ file: it.buffer.file, at, offset, speed: it.playbackRate.value, stop: Infinity, detune: it.detune }), stop: (at: number) => { started.at(-1)!.stop = at; it.over = () => it.onended?.(); } });
      context.last = it;
      return it;
    },
  };
  if (!live) Object.setPrototypeOf(context, OfflineAudioContext.prototype);
  const asked: string[] = [];
  const samples = new Samples(() => context, RECORDED_ONLY, async (url) => {
    const name = url.split("/").pop()!.replace(".mp3", "");
    asked.push(name);
    if (ms) await new Promise((done) => setTimeout(done, ms));
    const file = { name, slice: () => file };
    return has(name) ? (file as unknown as ArrayBuffer) : null;
  });
  const shaping: Shaping = {
    getADSRValues: ([a, d, s, r]: any) => [a ?? 0.001, d ?? 0.001, s ?? (d === undefined ? 1 : 0.001), r ?? 0.01],
    getParamADSR: (param: any, ...rest) => void calls.push(["envelope", param.name, ...rest]),
    getPitchEnvelope: (param: any, controls, begin, end, now) => void (controls.penv !== undefined && calls.push(["slide", param.name, controls.penv, begin, end, now])),
  };
  const twins: [name: string, pitch: number | null][] = [];
  const others: Others = { load: async () => {}, play: async (name, cue) => (twins.push([name, cue.pitch]), { out: node(), stop() {}, ended: Promise.resolve() }) };
  const all = recordedInstruments(shaping, samples);
  const cue = (pitch: number | null, controls: Record<string, unknown> = {}, more: Partial<Cue> = {}): Cue => ({ atSeconds: 1, seconds: 0.5, pitch, variant: 0, cps: 0.5, controls, ...more });
  const play = async (name: string, ...note: Parameters<typeof cue>) => (await all.get(name)!.load!(cue(...note), others), all.get(name)!.play(cue(...note), context, others));
  /** When the way out of a voice is shut, if it is. */
  const shut = (voice: { out: AudioNode } | null) => ends.filter(({ of }) => of === (voice!.out as unknown as { gain: unknown }).gain).map(({ at }) => +at.toFixed(3));
  return { all, play, cue, context, calls, chairs, started, asked, twins, others, shut };
}

beforeEach(() => void vi.stubGlobal("OfflineAudioContext", class {}));
afterEach(() => void (vi.unstubAllGlobals(), vi.useRealTimers()));

describe("a note", () => {
  it("is played on the recording for its pitch and its loudness, gain and velocity together", async () => {
    const { play, started } = stage();
    for (const controls of [{ gain: 0.2 }, { velocity: 0.25 }, {}, { gain: 0.8, velocity: 1 }, { gain: 1.8 }, { gain: 1.8, velocity: 0.12 }]) await play("violin", 76, controls);
    expect(started.map((s) => s.file)).toEqual(["pp", "pp", "mf", "mf", "ff", "pp"].map((how) => `violin-arco-${how}-76`));
  });

  it("without a pitch comes from the middle of the instrument", async () => {
    const { play, started } = stage();
    for (const { name } of INSTRUMENTS) await play(`studio_${name}`, null);
    expect(started.length).toBe(INSTRUMENTS.length);
  });

  it("is plucked where the name says so", async () => {
    const { play, started } = stage();
    for (const name of ["cello_pizz", "cello", "contrabass_pizz", "pizzicato"]) await play(name, 48);
    expect(started.map((s) => s.file)).toEqual(["cello-pizz-mf-48", "cello-arco-mf-48", "contrabass-pizz-mf-48", "cello-pizz-mf-48"]);
  });

  it("dies away as its instrument does, or as it is told", async () => {
    const { play, started } = stage();
    for (const [name, controls] of [["violin", {}], ["guitar", {}], ["violin", { release: 2 }], ["guitar", { release: 0.05 }], ["violin", { release: "1" }]] as const) await play(name, 60, controls);
    expect(started.map((s) => +(s.stop - 1.5).toFixed(3))).toEqual([0.15, 0.5, 2, 0.05, 1]);
  });

  it("is shaped, bent and shaken by what Strudel has for that", async () => {
    const { play, calls, context } = stage();
    // What time it is where they play: Strudel's own clock is another one while a file is made, and there every note would be late.
    context.currentTime = 0.4;
    await play("violin", 76, { attack: 0.2, sustain: 0.5 });
    // The release is the bow's own, for Strudel's would cut it off.
    expect(calls).toEqual([["cancelled", "gain"], ["envelope", "gain", 0.2, 0.001, 0.5, 0.15, 0, expect.any(Number), 1, 1.5, "linear", 0.4]]);
    calls.length = 0;
    await play("violin", 76, { penv: 3, vib: 6, vibmod: 0.2 });
    expect(calls).toEqual([["slide", "detune", 3, 1, 1.5, 0.4], ["vibrato", 6, 1]]);
    context.last.over();
    expect(calls.at(-1)).toEqual(["vibrato over"]);
    calls.length = 0;
    await play("violin", 76, { vib: 0, attack: "x" });
    expect(calls).toEqual([]);
  });
});

describe("what Strudel does to a sample", () => {
  beforeEach(() => void vi.stubGlobal("AudioBuffer", class { file = "backwards"; duration: number; constructor({ length, sampleRate }: { length: number; sampleRate: number }) { this.duration = length / sampleRate; } }));
  // Four seconds of a struck string: the harp is entered at its beginning, and has no loop.
  const one = async (controls: Record<string, unknown>) => { const { play, started } = stage(); const voice = await play("studio_harp", 60, controls, { seconds: 2 }); const [it] = started; return voice && { file: it!.file, offset: +it!.offset.toFixed(3), speed: it!.speed, lasts: +(it!.stop - 1.5).toFixed(2) }; };

  it("faster, slower, and not at all", async () => {
    const plain = (await one({}))!;
    expect(await one({ speed: 1 })).toEqual(plain);
    expect((await one({ speed: 2 }))!.speed).toBeCloseTo(2 * plain.speed, 9);
    expect((await one({ speed: 0.5 }))!.speed).toBeCloseTo(plain.speed / 2, 9);
    // `.loopAt()` and `.fit()` count in recordings.
    expect((await one({ speed: 0.25, unit: "c" }))!.speed).toBeCloseTo((4 - plain.offset) / 4 * plain.speed, 6);
    expect([await one({ speed: 0 }), await one({ speed: "x" })]).toEqual([null, plain]);
  });

  it("a part of it: from where it begins, and no longer than to its end", async () => {
    const plain = (await one({}))!, whole = 4 - plain.offset;
    expect(await one({ begin: 0.5 })).toEqual({ ...plain, offset: +(plain.offset + whole / 2).toFixed(3) });
    expect((await one({ begin: 0.25, end: 0.5 }))!.lasts).toBeCloseTo(plain.lasts - 2 + whole / 4 / plain.speed, 2);
    expect(await one({ begin: 0.6, end: 0.6 })).toBeNull();
  });

  it("backwards, it ends where it would have begun", async () => {
    const plain = (await one({}))!, back = (await one({ speed: -1 }))!;
    expect(back.file).toBe("backwards");
    expect(back.offset + 2 * plain.speed).toBeCloseTo(4 - plain.offset, 2);
  });

  // Without a chair, whose way out is another.
  it("cut off by the next in its group, and by no other", async () => {
    const { play, shut } = stage();
    const at = (atSeconds: number, controls: object) => play("guitar", 60, controls as Record<string, unknown>, { atSeconds, seconds: 2 });
    const [a, b, c, d] = [await at(1, { cut: 1 }), await at(1.5, { cut: 2 }), await at(2, { cut: 1 }), await at(2.5, {})];
    expect([a, b, c, d].map(shut)).toEqual([[2.01], [], [], []]);
    const chord = [await at(3, { scut: 1 }), await at(3, { scut: 1 })], next = await at(4, { scut: 1 });
    expect([...chord, next].map(shut)).toEqual([[4.01], [4.01], []]);
    const together = [await at(5, { cut: 3 }), await at(5, { cut: 3 })];
    expect(together.map(shut)).toEqual([[5.01], []]);
  });

  it("one that is cut off does not come back when it is stopped", async () => {
    const { play, context, shut } = stage();
    const first = await play("guitar", 60, { cut: 1 }, { atSeconds: 1 });
    await play("guitar", 62, { cut: 1 }, { atSeconds: 2 });
    context.currentTime = 3;
    first!.stop(3.1);
    expect(shut(first)).toEqual([2.01]);
  });
});

it("sits where its player sits, whoever plays the note, unless the code says where", async () => {
  const { play, chairs, twins } = stage();
  for (const name of ["violin", "cello", "studio_cello", "studio_piano"]) await play(name, 60);
  await play("violin", 40);
  expect([chairs.splice(0), twins.length]).toEqual([[-0.42, 0.42, 0.42, -0.42], 1]);
  // An orchestra does not lean to one side.
  expect(Math.abs(INSTRUMENTS.reduce((sum, { seat = 0 }) => sum + seat, 0) / INSTRUMENTS.length)).toBeLessThan(0.06);
  for (const pan of [0, 0.5, 1]) await play("violin", 60, { pan });
  expect(chairs).toEqual([]);
  expect([seatOf("violin", {}), seatOf("violin", { pan: 0.5 }), seatOf("violin", { pan: 0 }), seatOf("gm_violin", {}), seatOf("bd", { pan: 2 })]).toEqual([-0.42, 0, -1, 0, 1]);
});

describe("where there is no recording", () => {
  it("Strudel's General MIDI sound plays the note", async () => {
    const { all, cue, play, twins, started } = stage();
    await play("violin", 40);
    await play("violin_pizz", 40);
    await play("studio_piano", 5);
    expect([started, twins]).toEqual([[], [["gm_violin", 40], ["gm_pizzicato_strings", 40], ["gm_piano", 5]]]);
    // And that one is named for it.
    expect([["violin", 40], ["violin", 76], ["studio_piano", 5], ["studio_piano", null]].map(([name, pitch]) => all.get(name as string)!.takes!(cue(pitch as number | null)))).toEqual([["gm_violin:0"], ["violin"], ["gm_piano:0"], ["studio_piano"]]);
  });

  it("because a file cannot be had, it plays all of that instrument's from then on, and no other's", async () => {
    const { all, cue, play, twins, started } = stage({ has: (file) => file !== "violin-arco-mf-76" });
    expect(all.get("violin")!.takes!(cue(76))).toEqual(["violin"]);
    for (const pitch of [74, 76, 74]) await play("violin", pitch);
    await play("cello", 48);
    expect(started.map((s) => s.file)).toEqual(["violin-arco-mf-74", "cello-arco-mf-48"]);
    expect(twins).toEqual([["gm_violin", 76], ["gm_violin", 74]]);
    expect([all.get("violin")!.takes!(cue(76)), all.get("flute")!.takes!(cue(76))]).toEqual([["gm_violin:0"], ["flute"]]);
  });
});

describe("a recording that is late", () => {
  const settle = async (playing: Promise<unknown>) => (await vi.runAllTimersAsync(), playing);

  it("is stood in for by the nearest that is here, in the beat; with none near, the note is left out", async () => {
    vi.useFakeTimers();
    const { all, cue, context, started, others } = stage({ ms: 3000 });
    const violin = all.get("violin")!;
    await settle(violin.load!(cue(70), others));
    const playing = violin.play(cue(74), context, others);
    await vi.advanceTimersByTimeAsync(979);
    expect(started).toEqual([]);
    await vi.advanceTimersByTimeAsync(2);
    expect(started).toMatchObject([{ file: "violin-arco-mf-70" }]);
    expect(recorded(40, 70)!.pitch + 12 * Math.log2(started[0]!.speed)).toBeCloseTo(74);
    expect(await playing).not.toBeNull();
    expect(await settle(Promise.resolve(violin.play(cue(90), context, others)))).toBeNull();
    // It came all the same, for the next time.
    expect(await violin.play(cue(90), context, others)).not.toBeNull();
  });

  it("is waited for when nobody is listening yet", async () => {
    vi.useFakeTimers();
    const { all, cue, context, started, others } = stage({ ms: 6000, live: false });
    expect(await settle(Promise.resolve(all.get("flute")!.play(cue(80), context, others)))).not.toBeNull();
    expect(started).toMatchObject([{ file: "flute-sus-mf-80" }]);
  });
});

it("whatever is asked for, something plays, in tune", async () => {
  let [ours, others] = [0, 0];
  await fc.assert(fc.asyncProperty(fc.constantFrom(...INSTRUMENT_SOUNDS), fc.integer({ min: 40, max: 440 }), fc.integer({ min: 0, max: 40 }), async (name, quarters, loud) => {
    const pitch = quarters / 4, { play, started, twins } = stage();
    expect(await play(name, pitch, { gain: loud / 20 })).not.toBeNull();
    if (twins.length) return void (others++, expect(twins).toEqual([[twinOf(instrumentNamed(name)!), pitch]]));
    ours++;
    // The file's own name is the note it is, to the nearest one.
    expect(Math.abs(Number(started[0]!.file.split("-").pop()) + 12 * Math.log2(started[0]!.speed) - pitch)).toBeLessThan(1);
  }), { numRuns: 500 });
  expect(Math.min(ours, others)).toBeGreaterThan(50);
});
