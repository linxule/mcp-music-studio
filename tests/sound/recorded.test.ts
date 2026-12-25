/** Recorded instruments: which note is used, how it is made to last, and what plays when it cannot be had. */
import fc from "fast-check";
import { describe, expect, it, vi } from "vitest";
import { arrange } from "../../src/score/arrange.js";
import { readScore } from "../../src/score/read.js";
import { soundsOf } from "../../src/score/sounds.js";
import { goRound, likeness, recorded, RECORDINGS_URL } from "../../src/sound/recorded.js";
import index from "../../src/sound/recordings.json" with { type: "json" };
import { Samples, loadAll } from "../../src/sound/samples.js";
import { seats } from "../../src/sound/seats.js";
import { strike } from "../../src/sound/strike.js";

/** In thousandths: fc.double() picks among all the numbers a computer has, and most of those are next to nothing. */
const between = (min: number, max: number) => fc.integer({ min: Math.round(min * 1000), max: Math.round(max * 1000) }).map((n) => n / 1000);
const program = fc.constantFrom(...Object.keys(index.programs).map(Number));
const pitch = fc.integer({ min: 48, max: 432 }).map((n) => n / 4);
const manner = fc.record({ gain: between(0.01, 4), plucked: fc.boolean() });
const files = new Set(Object.entries(index.sets).flatMap(([set, notes]) => (notes as number[][]).map(([at]) => `${set}-${Math.round(at!)}`)));

describe("the recording for a note", () => {
  it("is one there is, never bent by more than three semitones", () => {
    let [far, none] = [0, 0];
    // Every quarter-tone of three octaves around the middle and beyond, so past both ends of every instrument.
    for (const program of Object.keys(index.programs).map(Number)) for (let quarter = 48; quarter <= 432; quarter++) for (const manner of [{ gain: 0.2, plucked: false }, { gain: 1, plucked: true }, { gain: 3, plucked: false }]) {
      const pitch = quarter / 4;
      const note = recorded(program, pitch, manner);
      if (!note) { none++; continue; }
      if (Math.abs(note.pitch - pitch) > 2.75) far++;
      expect(files).toContain(note.file);
      expect(Math.abs(note.pitch - pitch)).toBeLessThanOrEqual(3);
      expect(note.level).toBeGreaterThan(0);
      expect(!note.held).toBe(/-(pizz|hit)-/.test(note.file));
      if (note.held) expect(note.held.to - note.held.from).toBeGreaterThan(0.15);
    }
    expect(Math.min(far, none)).toBeGreaterThan(20);
  });

  it("is the same for any two notes said to be alike", async () => {
    // It remembers its answers by that likeness, so the second note is asked about where nothing is remembered.
    vi.resetModules();
    const { recorded: afresh } = await import("../../src/sound/recorded.js");
    let alike = 0;
    fc.assert(fc.property(program, pitch, manner, between(0.94, 1.06), (program, pitch, a, louder) => {
      const b = { ...a, gain: a.gain * louder };
      if (likeness(program, pitch, a) !== likeness(program, pitch, b)) return;
      if (louder !== 1 && recorded(program, pitch, a)) alike++;
      expect(afresh(program, pitch, b)).toEqual(recorded(program, pitch, a));
    }), { numRuns: 1000 });
    expect(alike).toBeGreaterThan(100);
  });

  it("is there for every note a violin, a viola and a cello are written, bowed or plucked", () => {
    for (const [program, low, high] of [[40, 55, 88], [41, 48, 81], [42, 36, 76]] as const)
      for (let pitch = low; pitch <= high; pitch++)
        for (const gain of [0.2, 0.5, 1, 2])
          for (const plucked of [false, true])
            expect(recorded(program, pitch, { gain, plucked })?.file ?? `none for ${program} ${pitch}`).toContain(plucked ? "-pizz-" : "-arco-");
  });

  it("of every note that is held says where it goes round: long enough not to be heard as one, and after the tone is there", () => {
    let held = 0, short = 0;
    for (const [set, notes] of Object.entries(index.sets)) for (const [at, speaks, from, , round] of notes as number[][]) {
      if (!/-(arco|sus)-/.test(set)) { expect(round, `${set} ${at}`).toBeUndefined(); continue; }
      if (round === undefined) { short++; continue; }
      held++;
      expect(round / 44_100, `${set} ${at}`).toBeGreaterThan(0.29);
      expect(from! - speaks!, `${set} ${at}`).toBeGreaterThanOrEqual(0.099);
    }
    expect(held).toBeGreaterThan(1600);
    expect(short).toBeLessThan(40);
  });

  it("is soft for a soft note and loud for a loud one", () => {
    expect([0.2, 1, 2.5].map((gain) => recorded(40, 76, { gain })!.file)).toEqual(["violin-arco-pp-76", "violin-arco-mf-76", "violin-arco-ff-76"]);
  });
});

/** What strike() asked of the audio clock. */
function played(sample: Parameters<typeof strike>[2], sound: Partial<Parameters<typeof strike>[3]>, when: number, now: number, options = {}) {
  const asked = { start: 0, offset: 0, stop: 0, when: 0, speed: 1, loop: null as null | [number, number], through: null as any, open: NaN };
  const param = (value = 0) => ({ value, setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {} });
  let ended = () => {};
  const gain = param(1); // as the browser makes it; what is set for later has not changed it yet
  const source: any = { playbackRate: param(), connect: (to: unknown) => ((asked.through = to), to), start: (at: number, offset: number) => Object.assign(asked, { start: at, offset, open: gain.value }), stop: (at: number) => (asked.stop = at) };
  const { when: said } = strike({ currentTime: now, createBufferSource: () => Object.assign(source, { addEventListener: (_: "ended", then: () => void) => { ended = then; } }), createGain: () => ({ gain, connect: (to: unknown) => to }), createBiquadFilter: () => ({ frequency: param(), connect: (to: unknown) => to }), sampleRate: 48_000 } as any,
    {} as AudioNode, sample, { pitch: 60, hold: 1, release: 0.5, gain: 1, fades: 1, ...sound }, when, options);
  if (source.loop) asked.loop = [source.loopStart, source.loopEnd];
  asked.speed = source.playbackRate.value;
  asked.when = said;
  // Its samples can go when it is over, whoever still has the note.
  expect(source.buffer).toBe(sample.buffer);
  ended();
  expect(source.buffer).toBeNull();
  return asked;
}

it("lets nothing through before its first value takes hold, or a single sample of the recording is heard as a click", () => {
  for (const held of [undefined, { speaks: 0.1, from: 0.5, to: 2 }]) for (const elapsed of [0, 0.3])
    expect(played({ buffer: {} as AudioBuffer, detune: 0, offset: 0, gain: 1, held } as any, {}, 1.00001, 0.5, { elapsed }).open).toBe(0);
});

describe("a bowed note", () => {
  const some = fc.record({
    speaks: between(0, 0.9), steady: between(0.17, 3),
    detune: fc.integer({ min: -300, max: 300 }), hold: between(0.02, 30), release: between(0.03, 0.5),
    rate: fc.constantFrom(0.5, 0.75, 1, 1.5), ahead: between(0, 0.3), slide: fc.integer({ min: -12, max: 12 }), skipped: between(0, 0.95),
    /** Not `hold`, but just long enough to use up the recording, and this much more. */
    toTheEnd: fc.option(between(-0.5, 0.2)),
  }).map((x) => (x.toTheEnd === null ? x : { ...x, hold: Math.max(0.02, ((0.4 + x.steady) / 2 ** (x.detune / 1200) + x.toTheEnd) * x.rate) }));
  const of = ({ speaks, steady, detune }: { speaks: number; steady: number; detune: number }) =>
    ({ buffer: {} as AudioBuffer, detune, offset: 0, gain: 1, held: { speaks, from: speaks + 0.4, to: speaks + 0.4 + steady } });

  it("begins at most 80 ms before its beat, never in the past, and its tone is there on it", () => {
    fc.assert(fc.property(some, (x) => {
      const [now, when] = [10, 10 + x.ahead];
      const { start, offset, speed } = played(of(x), x, when, now, { rate: x.rate });
      expect(start).toBeGreaterThanOrEqual(now);
      expect(when - start).toBeLessThanOrEqual(0.0801);
      // It takes the time there is: the longer the start of the bow is heard, the less it is cut into.
      if (x.hold / x.rate > 0.17) expect(when - start).toBeCloseTo(Math.max(0, Math.min(0.08, x.ahead, (x.speaks - Math.min(0.03, x.speaks / 5)) / speed)));
      expect(offset).toBeGreaterThanOrEqual(0);
      expect(offset + (when - start) * speed).toBeGreaterThanOrEqual(x.speaks - 0.0301);
    }));
  });

  it("sounds until it is let go, however long that is and wherever it is entered", () => {
    let past = 0;
    fc.assert(fc.property(some, (x) => {
      const sample = of(x);
      const { offset, stop, speed, loop } = played(sample, { ...x, slideTo: 60 + x.slide }, 10 + x.ahead, 10, { rate: x.rate, elapsed: x.skipped * x.hold });
      const letGo = 10 + x.ahead + ((1 - x.skipped) * x.hold) / x.rate;
      expect(stop).toBeGreaterThan(letGo + 0.029); // and rings on for a moment
      expect(stop).toBeLessThanOrEqual(Math.max(letGo, 10 + x.ahead + 0.02) + x.release + 1e-9);
      if (x.skipped * x.hold * speed > sample.held.to) past++;
      expect(loop).toEqual([sample.held.from, sample.held.to]);
      expect(offset).toBeLessThanOrEqual(sample.held.to);
    }), { numRuns: 1000 });
    expect(past).toBeGreaterThan(20); // entered where the recording has already gone round
  });

  it("leaves the string soon after it is let go, and is taken back by when it really starts", () => {
    fc.assert(fc.property(some, (x) => {
      const bowed = played(of(x), x, 10 + x.ahead, 10, { rate: x.rate });
      expect(bowed.stop).toBeCloseTo(10 + x.ahead + Math.max(0.02, x.hold / x.rate) + Math.min(x.release, 0.15));
      // The player takes back whatever has not started yet by this; the beat would leave it sounding.
      expect(bowed.when).toBe(bowed.start);
      const struck = played({ ...of(x), held: undefined }, x, 10 + x.ahead, 10, { rate: x.rate });
      expect(struck.stop).toBeCloseTo(10 + x.ahead + Math.max(0.02, x.hold / x.rate) + x.release);
      // Whoever says how long it is to take is taken at their word, by a bow too.
      for (const held of [of(x), { ...of(x), held: undefined }]) expect(played(held, x, 10 + x.ahead, 10, { rate: x.rate, release: 2 }).stop).toBeCloseTo(10 + x.ahead + Math.max(0.02, x.hold / x.rate) + 2);
    }));
  });

  describe("goes round", () => {
    const sampleRate = 8000;
    const round = (tone: (t: number) => number, first: number, steady: number) => {
      const held = { speaks: 0, from: first, to: first + steady };
      const data = Float32Array.from({ length: Math.ceil((held.to + 0.05) * sampleRate) }, (_, i) => tone(i / sampleRate));
      const { from, to } = goRound({ sampleRate, numberOfChannels: 1, getChannelData: () => data } as unknown as AudioBuffer, held);
      for (const [is, was] of [[from, held.from], [to, held.to]] as const) expect(Math.abs(is - was)).toBeLessThanOrEqual(1 / sampleRate);
      return { data, from: Math.round(from * sampleRate), to: Math.round(to * sampleRate) };
    };
    const [hz, first, steady] = [between(60, 1900), between(0.13, 0.6), between(0.25, 2)];
    /** As scripts/recordings/loops.py leaves it: whole turns of the wave, to a sample. */
    const inStep = (hz: number, steady: number) => Math.round((Math.round(hz * steady) / hz) * sampleRate) / sampleRate;
    /** The strongest moment in each hundredth of a second or two periods. */
    const strength = (data: Float32Array, from: number, to: number, hz: number) => {
      const step = Math.ceil(Math.max(0.01, 2 / hz) * sampleRate);
      return Array.from({ length: Math.floor((to - from) / step) }, (_, i) => Math.sqrt((2 * data.slice(from + i * step, from + (i + 1) * step).reduce((sum, v) => sum + v * v, 0)) / step));
    };

    it("without a click, and without a hole where the end is faded into the beginning", () => {
      fc.assert(fc.property(hz, first, steady, between(0, 6.2), (hz, first, steady, phase) => {
        const tone = (t: number) => Math.sin(2 * Math.PI * hz * t + phase);
        const { data, from, to } = round(tone, first, inStep(hz, steady));
        // What comes after the last sample, going round, is the next step of the same wave.
        expect(Math.abs(data[to - 1]! - tone((from - 1) / sampleRate))).toBeLessThan(0.03);
        for (const level of strength(data, to - 0.12 * sampleRate, to, hz)) expect(Math.abs(level - 1)).toBeLessThan(0.12);
      }), { numRuns: 300 });
    });

    it("at one strength, though the tone was dying away or growing", () => {
      fc.assert(fc.property(hz, first, steady, fc.constantFrom(-5, -3, 3, 5), (hz, first, steady, decibels) => {
        const { data, from, to } = round((t) => 0.3 * 10 ** ((decibels * (t - first)) / steady / 20) * Math.sin(2 * Math.PI * hz * t), first, inStep(hz, steady));
        const levels = strength(data, from, to, hz);
        for (const level of levels) expect(Math.abs(20 * Math.log10(level / levels[0]!))).toBeLessThan(1.25); // about what an ear just notices
      }), { numRuns: 200 });
    });

    it("a tone that has nothing in common with its beginning keeps its strength too", () => {
      let seed = 7;
      const noise = Float32Array.from({ length: 20_000 }, () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1);
      const { data, from, to } = round((t) => noise[Math.round(t * sampleRate)]!, 0.3, 1);
      const rms = (a: number, b: number) => Math.sqrt(data.slice(a, b).reduce((sum, v) => sum + v * v, 0) / (b - a));
      expect(Math.abs(20 * Math.log10(rms(to - 0.1 * sampleRate, to) / rms(from, to - 0.1 * sampleRate)))).toBeLessThan(0.7);
    });
  });
});

describe("a recording that was played louder than the note is written", () => {
  const through = (louder: number, pitch: number) =>
    played({ buffer: {} as AudioBuffer, detune: 0, offset: 0, gain: 1, louder }, { pitch }, 1, 0).through as { type?: string; frequency?: { value: number } };

  it("loses overtones, the more the louder it was; one that fits is left alone", () => {
    for (const pitch of [36, 60, 84]) {
      const f0 = 440 * 2 ** ((pitch - 69) / 12);
      expect(through(4, pitch).type).toBeUndefined();
      const kept = [6, 9, 12, 18, 30].map((louder) => through(louder, pitch).frequency!.value / f0);
      expect(kept).toEqual(kept.toSorted((a, b) => b - a));
      expect(kept.at(-1)).toBeCloseTo(2);
      expect(kept[0]).toBeCloseTo(8);
    }
  });

  it("is only used where no softer one is near", () => {
    const at = (program: number, pitch: number, gain: number) => recorded(program, pitch, { gain })!;
    for (let pitch = 60; pitch <= 88; pitch++) expect(at(40, pitch, 0.3).louder, `violin ${pitch}`).toBeLessThan(5);
    expect(at(60, 50, 0.3).louder).toBeGreaterThan(5); // the horn's low soft notes were never recorded
    expect(at(60, 62, 0.3).louder).toBeLessThan(5);
  });
});

describe("when a recording cannot be had", () => {
  function bank(has: (url: string) => boolean) {
    const asked: string[] = [];
    const buffer = (url: string) => ({ url, sampleRate: 100, numberOfChannels: 0 });
    const context = { decodeAudioData: async (url: string) => buffer(url) } as unknown as BaseAudioContext;
    const samples = new Samples(() => context, { url: "bank/", volumeMultiplier: 1, recorded: true }, async (url) => {
      asked.push(url);
      return has(url) ? (url as unknown as ArrayBuffer) : null;
    });
    const from = (program: number, pitch: number, how = {}) => (samples.get(program, pitch, how)?.buffer as unknown as { url: string } | undefined)?.url;
    return { samples, asked, from };
  }

  it("the bank plays that whole instrument, and the others stay as they are", async () => {
    const { samples, asked, from } = bank((url) => !url.includes("violin-arco-mf-76"));
    await Promise.all([samples.load(40, 74), samples.load(42, 48)]);
    expect(from(40, 74)).toBe(`${RECORDINGS_URL}violin-arco-mf-74.mp3`);
    await samples.load(40, 76);
    expect(from(40, 76)).toBe("bank/violin-mp3/E5.mp3");
    expect(from(40, 74)).toBeUndefined(); // two violins would be heard in one line
    await samples.load(40, 74);
    expect(from(40, 74)).toBe("bank/violin-mp3/D5.mp3");
    expect(from(42, 48)).toBe(`${RECORDINGS_URL}cello-arco-mf-48.mp3`);
    const before = asked.length;
    await samples.load(40, 60);
    expect(asked.slice(before)).toEqual(["bank/violin-mp3/C4.mp3"]);
  });

  it("everything that was asked for can be played, whichever file fails and whenever it does", async () => {
    const wanted = [40, 40, 40, 42, 42, 73, 0].map((program, i) => ({ program, pitch: 60 + 2 * i }));
    await fc.assert(fc.asyncProperty(fc.scheduler(), fc.array(fc.boolean(), { minLength: 20, maxLength: 20 }), async (time, works) => {
      let n = 0;
      const context = { decodeAudioData: async () => ({ sampleRate: 100, numberOfChannels: 0 }) } as unknown as BaseAudioContext;
      const samples = new Samples(() => context, { url: "bank/", volumeMultiplier: 1, recorded: true }, (url) =>
        time.schedule(Promise.resolve(url.startsWith("bank/") || works[n++] ? (new ArrayBuffer(1)) : null), url));
      let done = false;
      const all = loadAll(samples, wanted).then(() => { done = true; });
      await time.waitFor(all);
      expect(done).toBe(true);
      for (const { program, pitch } of wanted) expect(samples.get(program, pitch), `${program} ${pitch}`).not.toBeNull();
    }));
  });

  it("plucked notes come from the bank's plucked strings, and only for strings", async () => {
    const { samples, from } = bank((url) => url.startsWith("bank/"));
    for (const [program, name] of [[40, "pizzicato_strings"], [43, "pizzicato_strings"], [73, "flute"]] as const) {
      await samples.load(program, 60, { plucked: true });
      expect(from(program, 60, { plucked: true })).toBe(`bank/${name}-mp3/C4.mp3`);
    }
  });
});

it("a bowed recording is made to go round when it arrives, a struck one is left as it is", async () => {
  const tone = () => { const data = Float32Array.from({ length: 40_000 }, (_, i) => Math.sin(i / 7)); return { sampleRate: 8000, numberOfChannels: 1, getChannelData: () => data }; };
  const samples = new Samples(() => ({ decodeAudioData: async () => tone() }) as unknown as BaseAudioContext, { url: "bank/", volumeMultiplier: 1, recorded: true }, async () => new ArrayBuffer(1));
  const changed = async (program: number) => {
    await samples.load(program, 60);
    const mine = samples.get(program, 60)!.buffer.getChannelData(0);
    return tone().getChannelData().some((v, i) => v !== mine[i]);
  };
  expect(await changed(40)).toBe(true);
  expect(await changed(0)).toBe(false);
});

describe("seats", () => {
  it("go from left to right in the order of the score, evenly about the middle", () => {
    fc.assert(fc.property(fc.uniqueArray(fc.nat(30), { minLength: 1, maxLength: 10 }), (voices) => {
      const at = seats(voices.map((voice) => ({ voice, program: 40 + (voice % 4), id: voice })));
      const row = [...voices].sort((a, b) => a - b).map((voice) => at.get(voice)!);
      expect(row).toEqual([...row].sort((a, b) => a - b));
      expect(new Set(row).size).toBe(voices.length);
      expect(row.reduce((a, b) => a + b, 0)).toBeCloseTo(0);
      expect(Math.max(...row)).toBeLessThanOrEqual(0.55);
    }));
  });

  it("are for players, not lines: what is written with & comes from the chair of its voice", () => {
    const score = 'X:1\nM:4/4\nL:1/4\nK:C\nV:1 name="Violin"\nV:2 name="Cello"\n[V:1]cdef & CDEF|z4 & CDEF|\n[V:2]C,D,E,F, & G,,A,,B,,C,|z4|\n';
    const sounds = soundsOf(arrange(readScore(score)));
    const at = seats(sounds);
    const heard = (program: number) => new Set(sounds.filter((s) => s.program === program).map((s) => at.get(s.voice)));
    expect(new Set(sounds.map((s) => s.voice)).size).toBe(4);
    expect([...heard(40)]).toEqual([-0.18]);
    expect([...heard(42)]).toEqual([0.18]);
  });

  it("are for players with a chair of their own: a pianist's hands and the band stay in the middle", () => {
    expect([...seats([{ voice: 0, program: 0, id: 1 }, { voice: 1, program: 0, id: 2 }, { voice: 2, program: 40, id: -1 }])]).toEqual([]);
    expect([...seats([{ voice: 0, program: 73, id: 1 }, { voice: 1, program: 0, id: 2 }])]).toEqual([[0, 0]]);
  });
});
