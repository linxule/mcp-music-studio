/**
 * Property-based tests for sing() DSP (YIN pitch detection, word onset/offset
 * snapping, loop-window zero-crossing & energy invariants) and auto-octave bounds.
 *
 * Historical bug-fix commits covered:
 * - 890f74d: Stage runtime, server-rendered voice, sing() auto-octave floor >= 80 Hz
 * - 100f18a: sing() anchor word pitch on loud part (energy-weighted, dense)
 * - 3ab3105 / b674c1e: loop seam and grace/loop timing
 */
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  analyseWords,
  findLoop,
  PITCH_MAX_HZ,
  PITCH_MIN_HZ,
  pitchWindows,
  yin,
  yinDirect,
  type PitchOptions,
} from "../../src/shared/sing-dsp";
import {
  AUTO_OCTAVE_FLOOR_HZ,
  autoOctave,
  midiToHz,
  SING_MAX_SPEED,
  SING_MIN_SPEED,
  wordSpeeds,
} from "../../src/shared/sing";

/**
 * Independent 30-line reference YIN oracle (de Cheveigné & Kawahara, 2002).
 * Does NOT import any helper from src/shared/sing-dsp.ts.
 */
function oracleYin(
  buf: Float32Array,
  sr: number,
  offset: number,
  winSize: number,
  opts: PitchOptions = {},
): number | null {
  const minHz = opts.minHz ?? PITCH_MIN_HZ;
  const maxHz = opts.maxHz ?? PITCH_MAX_HZ;
  const thresh = opts.threshold ?? 0.2;
  const tauMin = Math.max(2, Math.floor(sr / maxHz));
  const tauMax = Math.min(Math.ceil(sr / minHz), buf.length - offset - winSize);
  if (tauMax <= tauMin + 2) return null;
  const cmnd = new Float64Array(tauMax + 1);
  cmnd[0] = 1;
  let runningSum = 0;
  for (let tau = 1; tau <= tauMax; tau++) {
    let diffSq = 0;
    for (let i = 0; i < winSize; i++) {
      const delta = buf[offset + i] - buf[offset + i + tau];
      diffSq += delta * delta;
    }
    runningSum += diffSq;
    cmnd[tau] = runningSum > 0 ? (diffSq * tau) / runningSum : 1;
  }
  let tau = -1;
  for (let t = tauMin; t <= tauMax; t++) {
    if (cmnd[t] < thresh) {
      while (t + 1 <= tauMax && cmnd[t + 1] < cmnd[t]) t++;
      tau = t;
      break;
    }
  }
  if (tau < 0) return null;
  let refined = tau;
  if (tau > 1 && tau < tauMax) {
    const d = cmnd[tau - 1] - 2 * cmnd[tau] + cmnd[tau + 1];
    if (d !== 0) refined = tau + (cmnd[tau - 1] - cmnd[tau + 1]) / (2 * d);
  }
  return sr / refined;
}

function makeHarmonicBuffer(
  sr: number,
  len: number,
  f0: number,
  f1: number,
  harmonics: number,
  noiseAmp: number,
  seed: number,
): Float32Array {
  const out = new Float32Array(len);
  let s = seed | 1;
  const rand = () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0x80000000 - 1;
  };
  let phase = 0;
  for (let i = 0; i < len; i++) {
    const frac = len > 1 ? i / (len - 1) : 0;
    const freq = f0 + (f1 - f0) * frac;
    phase += (2 * Math.PI * freq) / sr;
    let v = 0;
    for (let k = 1; k <= harmonics; k++) {
      v += Math.sin(k * phase) / k;
    }
    out[i] = 0.5 * v + noiseAmp * rand();
  }
  return out;
}

describe("yin vs independent oracleYin properties", () => {
  it("matches oracleYin within < 1e-4 Hz across multi-harmonic, chirped, noisy, and silent buffers", () => {
    const kindArb = fc.constantFrom("harmonic", "chirp", "noisy", "silent");

    fc.assert(
      fc.property(
        kindArb,
        fc.constantFrom(16_000, 24_000, 48_000),
        fc.integer({ min: 80, max: 420 }),
        fc.integer({ min: 80, max: 420 }),
        fc.integer({ min: 1, max: 6 }),
        fc.integer({ min: 0, max: 100 }),
        fc.integer({ min: 1, max: 10_000 }),
        (kind, sr, f0, f1, harmonics, noisePct, seed) => {
          const winSize = Math.round(sr * 0.04);
          const len = Math.round(sr * 0.075); // > winSize + ceil(sr/60)
          let buf: Float32Array;
          if (kind === "silent") {
            buf = new Float32Array(len);
          } else if (kind === "noisy") {
            buf = makeHarmonicBuffer(sr, len, f0, f0, 1, 0.1 + (noisePct / 100) * 0.4, seed); // where a pitch is lost
          } else if (kind === "chirp") {
            buf = makeHarmonicBuffer(sr, len, f0, f1, harmonics, (noisePct / 100) * 0.05, seed);
          } else {
            buf = makeHarmonicBuffer(sr, len, f0, f0, harmonics, (noisePct / 100) * 0.02, seed);
          }

          const actual = yin(buf, sr, 0, winSize);
          const expected = oracleYin(buf, sr, 0, winSize);
          if (expected === null) {
            expect(actual).toBeNull();
          } else {
            expect(actual).not.toBeNull();
            expect(Math.abs(actual! - expected)).toBeLessThan(1e-4);
          }
        },
      ),
      { numRuns: 150 },
    );
  });

  it("matches yinDirect within < 1e-9 Hz across 16k, 24k, 44.1k, and 48k sample rates", () => {
    fc.assert(
      fc.property(
        fc.constantFrom(16_000, 24_000, 44_100, 48_000),
        fc.integer({ min: 80, max: 420 }),
        fc.integer({ min: 1, max: 5 }),
        fc.integer({ min: 1, max: 1_000 }),
        (sr, f0, harmonics, seed) => {
          const winSize = Math.round(sr * 0.04);
          const len = Math.round(sr * 0.075);
          const buf = makeHarmonicBuffer(sr, len, f0, f0, harmonics, 0.01, seed);
          const actual = yin(buf, sr, 0, winSize);
          const direct = yinDirect(buf, sr, 0, winSize);
          if (direct === null) {
            expect(actual).toBeNull();
          } else {
            expect(actual).not.toBeNull();
            expect(Math.abs(actual! - direct)).toBeLessThan(1e-9);
          }
        },
      ),
      { numRuns: 120 },
    );
  });

  it("returns null on an exact silent window immediately preceding loud audio (no FFT cross-talk ghost pitch)", () => {
    for (const sr of [16_000, 24_000, 44_100, 48_000]) {
      const gapSamples = Math.round(sr * 0.045);
      const toneSamples = Math.round(sr * 0.12);
      const buf = new Float32Array(gapSamples + toneSamples);
      const tone = makeHarmonicBuffer(sr, toneSamples, 220, 220, 4, 0, 7);
      buf.set(tone, gapSamples);
      const winSize = Math.round(sr * 0.04);

      expect(yinDirect(buf, sr, 0, winSize)).toBeNull();
      expect(yin(buf, sr, 0, winSize)).toBeNull();
      const wins = pitchWindows(buf, sr, 0, 0.16);
      const silentWins = wins.filter((w) => w.at < 0.004);
      expect(silentWins).toEqual([]);
    }
  });
});

describe("analyseWords & LoopWindow invariants", () => {
  it("produces monotonic non-overlapping starts and valid rising-zero-crossing steady loops", () => {
    const sr = 16_000;
    fc.assert(
      fc.property(
        fc.array(
          fc.record({
            hz: fc.integer({ min: 120, max: 320 }),
            // No gap at all is how words run together; each is as loud as it likes, and Whisper's time is a little off.
            gapMs: fc.oneof(fc.constant(0), fc.integer({ min: 60, max: 120 })),
            // The shortest have no room to go round for 80 ms; some die away to nothing.
            toneMs: fc.integer({ min: 100, max: 240 }),
            loudness: fc.integer({ min: 40, max: 100 }).map((n) => n / 100),
            fades: fc.boolean(),
            lateMs: fc.integer({ min: -20, max: 20 }),
          }),
          { minLength: 2, maxLength: 4 },
        ),
        (segments) => {
          const chunks: Float32Array[] = [];
          const words: Array<{ word: string; start: number; end: number }> = [];
          const tones: number[] = [];
          let cursorSec = 0;
          segments.forEach((seg, idx) => {
            const gapSamples = Math.round((seg.gapMs / 1000) * sr);
            const toneSamples = Math.round((seg.toneMs / 1000) * sr);
            chunks.push(new Float32Array(gapSamples));
            chunks.push(makeHarmonicBuffer(sr, toneSamples, seg.hz, seg.hz, 4, 0, idx + 1).map((v, i) => v * seg.loudness * (seg.fades ? 1 - i / toneSamples : 1)));
            const wordStart = cursorSec + seg.gapMs / 1000;
            const wordEnd = wordStart + seg.toneMs / 1000;
            words.push({ word: `w${idx}`, start: Math.max(0, wordStart + seg.lateMs / 1000), end: wordEnd });
            tones.push(wordStart);
            cursorSec = wordEnd;
          });
          const totalLen = chunks.reduce((n, c) => n + c.length, 0);
          const samples = new Float32Array(totalLen);
          let at = 0;
          for (const c of chunks) {
            samples.set(c, at);
            at += c.length;
          }
          const duration = samples.length / sr;

          const analysed = analyseWords(samples, sr, words);
          expect(analysed.length).toBe(words.length);
          for (let i = 0; i < analysed.length; i++) {
            const w = analysed[i]!;
            expect(w.start).toBeGreaterThanOrEqual(0);
            expect(w.start).toBeLessThan(w.end);
            expect(w.end).toBeLessThanOrEqual(duration + 1e-9);
            // It starts with the word or in the silence before it, never in the word before it.
            // One that dies away between two others, without a breath on either side, may lose its first half: its loudness does not say where it began.
            const between = i > 0 && segments[i]!.fades && !segments[i]!.gapMs && segments[i + 1]?.gapMs === 0;
            expect(w.start).toBeLessThan(tones[i]! + (between ? segments[i]!.toneMs / 2000 + 0.01 : 0.03));
            expect(w.start).toBeGreaterThan(tones[i]! - segments[i]!.gapMs / 1000 - 0.03);
            expect(w.hz).not.toBeNull();
            // A short word that dies away, or runs into a louder one, may have no steady part to hold; it then plays once.
            if (segments[i]!.gapMs && (!segments[i]!.fades || segments[i]!.toneMs >= 130)) expect(w.loop).not.toBeNull();
            if (w.loop) {
              const sIdx = Math.round(w.loop.start * sr);
              const eIdx = Math.round(w.loop.end * sr);
              expect(sIdx).toBeGreaterThan(0);
              expect(eIdx).toBeGreaterThan(sIdx);
              expect(eIdx).toBeLessThanOrEqual(samples.length);
              // Rising zero crossings at both ends
              expect(samples[sIdx - 1]!).toBeLessThanOrEqual(0);
              expect(samples[sIdx]!).toBeGreaterThan(0);
              expect(samples[eIdx - 1]!).toBeLessThanOrEqual(0);
              expect(samples[eIdx]!).toBeGreaterThan(0);
              // Steady energy (10 ms frames max/min <= 2.0)
              const frame = Math.max(1, Math.round(sr * 0.01));
              let lo = Infinity;
              let hi = 0;
              for (let k = sIdx; k + frame <= eIdx; k += frame) {
                let e = 0;
                for (let j = k; j < k + frame; j++) e += samples[j]! * samples[j]!;
                lo = Math.min(lo, e);
                hi = Math.max(hi, e);
              }
              if (Number.isFinite(lo) && lo > 0) {
                expect(hi / lo).toBeLessThanOrEqual(2 + 1e-6);
              }
            }
          }
        },
      ),
      { numRuns: 300 },
    );
  });

  it("catches an 80 ms loop candidate whose seam flips polarity or jumps pitch across the loop boundary", () => {
    const sr = 16_000;
    const freq = 200; // 80 samples/period, 16 periods = 1280 samples = 80 ms
    const totalSamples = Math.round(sr * 0.16);

    // 1. Polarity flip at 80 ms: [0..80 ms) is +sin(200 Hz), [80..160 ms) is -sin(200 Hz).
    // An 80 ms candidate starting near t=0 ends at ~82.5 ms (16.5 periods) and flips polarity
    // across the boundary; straddling the seam rejects the 80 ms rung and falls back to <= 50 ms.
    const flipAt80 = new Float32Array(totalSamples);
    for (let i = 0; i < totalSamples; i++) {
      const s = Math.sin((2 * Math.PI * freq * i) / sr);
      flipAt80[i] = 0.5 * s * (i >= Math.round(0.08 * sr) ? -1 : 1);
    }
    const flipLoop = findLoop(flipAt80, sr, 0, 0.12, freq, [{ hz: freq, energy: 100, at: 0.0 }]);
    expect(flipLoop).not.toBeNull();
    expect(flipLoop!.end - flipLoop!.start).toBeLessThan(0.06);

    // 2. Pitch jump to 310 Hz at [60..80 ms): [0..56.7 ms] looks clean inside the first copy,
    // but straddling the 80 ms seam catches the jump and rejects the 80 ms rung.
    const jumpSamples = new Float32Array(totalSamples);
    for (let i = 0; i < totalSamples; i++) {
      if (i >= Math.round(0.06 * sr) && i < Math.round(0.08 * sr)) {
        jumpSamples[i] = 0.5 * Math.sin((2 * Math.PI * 310 * i) / sr);
      } else {
        jumpSamples[i] = 0.5 * Math.sin((2 * Math.PI * freq * i) / sr);
      }
    }
    const jumpLoop = findLoop(jumpSamples, sr, 0, 0.09, freq, [{ hz: freq, energy: 100, at: 0.0 }]);
    expect(jumpLoop).not.toBeNull();
    expect(jumpLoop!.end - jumpLoop!.start).toBeLessThan(0.06);
  });
});

describe("sing.ts autoOctave & wordSpeeds bounds", () => {
  it("autoOctave stays in [-1, 1] and keeps lowest note >= 80 Hz whenever possible", () => {
    fc.assert(
      fc.property(
        fc.array(fc.integer({ min: 36, max: 96 }), { minLength: 1, maxLength: 11 }).filter((midis) => midis.length % 2 === 1),
        fc.double({ min: 65, max: 500, noNaN: true }),
        (midis, spokenHz) => {
          const shift = autoOctave(midis, spokenHz);
          expect([-1, 0, 1]).toContain(shift);

          // Of the shifts that keep the lowest note above the floor, none is nearer to the voice.
          const safe = [-1, 0, 1].filter((k) => midiToHz(Math.min(...midis) + 12 * k) >= AUTO_OCTAVE_FLOOR_HZ - 1e-9);
          if (safe.length) expect(safe).toContain(shift);
          const middle = midiToHz([...midis].sort((a, b) => a - b)[midis.length >> 1]!);
          const octavesOff = (k: number) => Math.abs(Math.log2((middle * 2 ** k) / spokenHz));
          for (const k of safe) expect(octavesOff(shift)).toBeLessThanOrEqual(octavesOff(k) + 1e-9);
        },
      ),
      { numRuns: 200 },
    );
  });

  it("wordSpeeds clamps all speeds to [SING_MIN_SPEED, SING_MAX_SPEED]", () => {
    fc.assert(
      fc.property(
        fc.array(
          fc.oneof(fc.constant(null), fc.double({ min: 60, max: 600, noNaN: true })),
          { minLength: 1, maxLength: 8 },
        ),
        fc.array(fc.integer({ min: 24, max: 108 }), { minLength: 1, maxLength: 8 }),
        (spokenHz, targetMidi) => {
          const { speeds, clamped } = wordSpeeds(spokenHz, targetMidi);
          expect(speeds.length).toBe(targetMidi.length);
          expect(clamped).toBeGreaterThanOrEqual(0);
          expect(clamped).toBeLessThanOrEqual(targetMidi.length);
          speeds.forEach((s, i) => {
            expect(s).toBeGreaterThanOrEqual(SING_MIN_SPEED);
            expect(s).toBeLessThanOrEqual(SING_MAX_SPEED);
            // A voiced word sounds at its note, unless that takes more speed than there is.
            const spoken = spokenHz[i];
            if (spoken && s > SING_MIN_SPEED && s < SING_MAX_SPEED) expect(spoken * s).toBeCloseTo(midiToHz(targetMidi[i]!), 6);
          });
        },
      ),
      { numRuns: 200 },
    );
  });
});
