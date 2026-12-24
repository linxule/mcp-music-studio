// =============================================================================
// sing() signal processing — how high a spoken word is, and where it starts
//
// sing(line, notes) plays one rendered line word by word, each word sped up or
// slowed down onto a note. The speed is target ÷ spoken pitch, so the spoken
// pitch must be measured: YIN (de Cheveigné & Kawahara, 2002) every 10 ms
// across each word, and the energy-weighted median of those windows — the
// pitch its loud part sits at. Whisper's word boundaries can be off by
// a couple of hundred milliseconds, so each start is moved to the nearest
// energy onset — a word then lands ON its note instead of a breath before it.
//
// Pure (plain arrays, no Web Audio): the widget and the share page run it on a
// decoded clip; tests run it on synthetic signals.
// =============================================================================

export interface PitchOptions {
  minHz?: number;
  maxHz?: number;
  /** YIN's absolute threshold on the cumulative mean normalized difference. */
  threshold?: number;
}

/** Speech pitch range searched (a deep male voice to a high child's). */
export const PITCH_MIN_HZ = 60;
export const PITCH_MAX_HZ = 600;
const YIN_THRESHOLD = 0.2;
/** Pitch is measured at ≈16 kHz: ample for 600 Hz, and 9× less work at 48 kHz. */
const ANALYSIS_RATE = 16_000;

let regionScratch = new Float32Array(0);
let regionPrefixScratch = new Float64Array(0);
let loopedScratch = new Float32Array(0);
let blockSpecReScratch = new Float64Array(0);
let blockSpecImScratch = new Float64Array(0);
let sumSpecRe0 = new Float64Array(0);
let sumSpecIm0 = new Float64Array(0);
let sumSpecRe1 = new Float64Array(0);
let sumSpecIm1 = new Float64Array(0);
let cmndScratch = new Float64Array(0);

/** Box-filter decimation by an integer factor (the average is the anti-alias). */
function decimateInto(samples: Float32Array, factor: number): { region: Float32Array; len: number } {
  if (factor <= 1) return { region: samples, len: samples.length };
  const len = Math.floor(samples.length / factor);
  if (regionScratch.length < len) regionScratch = new Float32Array(len);
  const out = regionScratch;
  if (factor === 3) {
    const inv3 = 1 / 3;
    for (let i = 0, j = 0; i < len; i++, j += 3) {
      out[i] = (samples[j] + samples[j + 1] + samples[j + 2]) * inv3;
    }
  } else {
    const inv = 1 / factor;
    for (let i = 0; i < len; i++) {
      let sum = 0;
      const base = i * factor;
      for (let k = 0; k < factor; k++) sum += samples[base + k];
      out[i] = sum * inv;
    }
  }
  return { region: out, len };
}

/**
 * Compute cumulative squared energy `P[i + 1] = P[i] + samples[i] * samples[i]`
 * so any frame energy `[lo, hi)` is `P[hi] - P[lo]` in O(1).
 */
export function buildPrefixEnergy(samples: Float32Array): Float64Array {
  const p = new Float64Array(samples.length + 1);
  fillPrefixEnergy(samples, samples.length, p);
  return p;
}

function fillPrefixEnergy(samples: Float32Array, len: number, out: Float64Array): void {
  let acc = 0;
  out[0] = 0;
  for (let i = 0; i < len; i++) {
    const v = samples[i];
    acc += v * v;
    out[i + 1] = acc;
  }
}

interface FftPlan {
  M: number;
  swaps: Uint16Array;
  cos: Float64Array;
  sin: Float64Array;
  re: Float64Array;
  im: Float64Array;
}

const fftPlans = new Map<number, FftPlan>();
let prefixScratch = new Float64Array(0);

function getFftPlan(M: number): FftPlan {
  let plan = fftPlans.get(M);
  if (plan) return plan;
  const bits = Math.round(Math.log2(M));
  const swapList: number[] = [];
  for (let i = 0; i < M; i++) {
    let x = i;
    let r = 0;
    for (let b = 0; b < bits; b++) {
      r = (r << 1) | (x & 1);
      x >>>= 1;
    }
    if (i < r) swapList.push(i, r);
  }
  const cos = new Float64Array(M);
  const sin = new Float64Array(M);
  const step = (2 * Math.PI) / M;
  for (let k = 0; k < M; k++) {
    cos[k] = Math.cos(step * k);
    sin[k] = -Math.sin(step * k);
  }
  plan = { M, swaps: new Uint16Array(swapList), cos, sin, re: new Float64Array(M), im: new Float64Array(M) };
  fftPlans.set(M, plan);
  return plan;
}

function fftInPlace(plan: FftPlan): void {
  const { M, swaps, cos, sin, re, im } = plan;
  for (let s = 0; s < swaps.length; s += 2) {
    const i = swaps[s], j = swaps[s + 1];
    const tr = re[i]; re[i] = re[j]; re[j] = tr;
    const ti = im[i]; im[i] = im[j]; im[j] = ti;
  }
  // Combined radix-4 stages 1+2 (twiddles are 1 and -i).
  for (let i = 0; i < M; i += 4) {
    const ar0 = re[i], ai0 = im[i];
    const ar1 = re[i + 1], ai1 = im[i + 1];
    const ar2 = re[i + 2], ai2 = im[i + 2];
    const ar3 = re[i + 3], ai3 = im[i + 3];
    const t0r = ar0 + ar1, t0i = ai0 + ai1;
    const t1r = ar0 - ar1, t1i = ai0 - ai1;
    const t2r = ar2 + ar3, t2i = ai2 + ai3;
    const t3r = ar2 - ar3, t3i = ai2 - ai3;
    re[i] = t0r + t2r; im[i] = t0i + t2i;
    re[i + 2] = t0r - t2r; im[i + 2] = t0i - t2i;
    re[i + 1] = t1r + t3i; im[i + 1] = t1i - t3r;
    re[i + 3] = t1r - t3i; im[i + 3] = t1i + t3r;
  }
  let half = 4;
  while (half * 4 <= M) {
    const q1 = half, q2 = half * 2, q3 = half * 3, step = half * 4;
    const stride = M / step;
    for (let j = 0; j < half; j++) {
      const tw1 = j * stride;
      const tw2 = tw1 * 2;
      const tw3 = tw1 * 3;
      const w1r = cos[tw1], w1i = sin[tw1];
      const w2r = cos[tw2], w2i = sin[tw2];
      const w3r = cos[tw3], w3i = sin[tw3];
      for (let i0 = j; i0 < M; i0 += step) {
        const i1 = i0 + q1, i2 = i0 + q2, i3 = i0 + q3;
        const a0r = re[i0], a0i = im[i0];
        const a1r = w2r * re[i1] - w2i * im[i1], a1i = w2r * im[i1] + w2i * re[i1];
        const a2r = w1r * re[i2] - w1i * im[i2], a2i = w1r * im[i2] + w1i * re[i2];
        const a3r = w3r * re[i3] - w3i * im[i3], a3i = w3r * im[i3] + w3i * re[i3];
        const t0r = a0r + a1r, t0i = a0i + a1i;
        const t1r = a0r - a1r, t1i = a0i - a1i;
        const t2r = a2r + a3r, t2i = a2i + a3i;
        const t3r = a2r - a3r, t3i = a2i - a3i;
        re[i0] = t0r + t2r; im[i0] = t0i + t2i;
        re[i2] = t0r - t2r; im[i2] = t0i - t2i;
        re[i1] = t1r + t3i; im[i1] = t1i - t3r;
        re[i3] = t1r - t3i; im[i3] = t1i + t3r;
      }
    }
    half = step;
  }
  if (half < M) {
    for (let j = 0; j < half; j++) {
      const wr = cos[j], wi = sin[j];
      const i2 = j + half;
      const tr = wr * re[i2] - wi * im[i2];
      const ti = wr * im[i2] + wi * re[i2];
      re[i2] = re[j] - tr; im[i2] = im[j] - ti;
      re[j] += tr; im[j] += ti;
    }
  }
}

/**
 * Direct O(W * tauMax) YIN on one window starting at `offset` (reference implementation).
 */
export function yinDirect(
  samples: Float32Array,
  sampleRate: number,
  offset: number,
  windowSize: number,
  { minHz = PITCH_MIN_HZ, maxHz = PITCH_MAX_HZ, threshold = YIN_THRESHOLD }: PitchOptions = {},
): number | null {
  const tauMin = Math.max(2, Math.floor(sampleRate / maxHz));
  const tauMax = Math.min(Math.ceil(sampleRate / minHz), samples.length - offset - windowSize);
  if (tauMax <= tauMin + 2) return null;
  const d = new Float64Array(tauMax + 1);
  for (let tau = 1; tau <= tauMax; tau++) {
    let sum = 0;
    for (let i = 0; i < windowSize; i++) {
      const delta = samples[offset + i] - samples[offset + i + tau];
      sum += delta * delta;
    }
    d[tau] = sum;
  }
  // Cumulative mean normalized difference.
  const cmnd = new Float64Array(tauMax + 1);
  cmnd[0] = 1;
  let running = 0;
  for (let tau = 1; tau <= tauMax; tau++) {
    running += d[tau];
    cmnd[tau] = running > 0 ? (d[tau] * tau) / running : 1;
  }
  let tau = -1;
  for (let t = tauMin; t <= tauMax; t++) {
    if (cmnd[t] < threshold) {
      // Walk down to the local minimum.
      while (t + 1 <= tauMax && cmnd[t + 1] < cmnd[t]) t++;
      tau = t;
      break;
    }
  }
  if (tau < 0) return null;
  // Parabolic interpolation around the minimum.
  let refined = tau;
  if (tau > 1 && tau < tauMax) {
    const a = cmnd[tau - 1];
    const b = cmnd[tau];
    const c = cmnd[tau + 1];
    const denom = a - 2 * b + c;
    if (denom !== 0) refined = tau + (a - c) / (2 * denom);
  }
  return sampleRate / refined;
}

/** Shared CMND + threshold + parabolic interpolation from precomputed cross-correlation `corr`. */
function yinFromCorr(
  corr: Float64Array,
  p: Float64Array,
  pOff: number,
  windowSize: number,
  tauMin: number,
  tauMax: number,
  threshold: number,
  inv4M: number,
  sampleRate: number,
): number | null {
  if (cmndScratch.length <= tauMax) cmndScratch = new Float64Array(tauMax + 1);
  const cmnd = cmndScratch;
  const e0 = p[pOff + windowSize] - p[pOff];
  if (!(e0 > 0)) return null;
  cmnd[0] = 1;
  let running = 0;
  for (let tau = 1; tau <= tauMax; tau++) {
    const eTau = p[pOff + tau + windowSize] - p[pOff + tau];
    const dTau = Math.max(0, e0 + eTau - 2 * corr[tau] * inv4M);
    running += dTau;
    cmnd[tau] = running > 0 ? (dTau * tau) / running : 1;
  }
  let tau = -1;
  for (let t = tauMin; t <= tauMax; t++) {
    if (cmnd[t] < threshold) {
      while (t + 1 <= tauMax && cmnd[t + 1] < cmnd[t]) t++;
      tau = t;
      break;
    }
  }
  if (tau < 0) return null;
  let refined = tau;
  if (tau > 1 && tau < tauMax) {
    const a = cmnd[tau - 1];
    const b = cmnd[tau];
    const c = cmnd[tau + 1];
    const denom = a - 2 * b + c;
    if (denom !== 0) refined = tau + (a - c) / (2 * denom);
  }
  return sampleRate / refined;
}

/**
 * YIN on one window starting at `offset`: the fundamental in Hz, or null when
 * the window isn't periodic enough (unvoiced, silence).
 */
export function yin(
  samples: Float32Array,
  sampleRate: number,
  offset: number,
  windowSize: number,
  options: PitchOptions = {},
  prefixSq?: Float64Array,
): number | null {
  const { minHz = PITCH_MIN_HZ, maxHz = PITCH_MAX_HZ, threshold = YIN_THRESHOLD } = options;
  const tauMin = Math.max(2, Math.floor(sampleRate / maxHz));
  const tauMax = Math.min(Math.ceil(sampleRate / minHz), samples.length - offset - windowSize);
  if (tauMax <= tauMin + 2) return null;
  if (windowSize * tauMax < 4096) return yinDirect(samples, sampleRate, offset, windowSize, options);

  const lenB = Math.min(samples.length - offset, windowSize + tauMax);
  const needM = windowSize + tauMax;
  let M = 1;
  while (M < needM) M <<= 1;

  const plan = getFftPlan(M);
  const { re, im } = plan;
  for (let k = 0; k < windowSize; k++) {
    const s = samples[offset + k];
    re[k] = s;
    im[k] = s;
  }
  for (let k = windowSize; k < lenB; k++) {
    re[k] = 0;
    im[k] = samples[offset + k];
  }
  re.fill(0, lenB, M);
  im.fill(0, lenB, M);

  fftInPlace(plan);

  const halfM = M >>> 1;
  const r0 = re[0], i0 = im[0];
  re[0] = 4 * r0 * i0;
  im[0] = 0;
  const rH = re[halfM], iH = im[halfM];
  re[halfM] = 4 * rH * iH;
  im[halfM] = 0;
  for (let k = 1; k < halfM; k++) {
    const mk = M - k;
    const r1 = re[k], i1 = im[k];
    const r2 = re[mk], i2 = im[mk];
    const ar2 = r1 + r2, ai2 = i1 - i2;
    const br2 = i1 + i2, bi2 = r2 - r1;
    const cr4 = ar2 * br2 + ai2 * bi2;
    const ci4 = ar2 * bi2 - ai2 * br2;
    re[k] = cr4;
    im[k] = -ci4;
    re[mk] = cr4;
    im[mk] = ci4;
  }

  fftInPlace(plan);

  let p: Float64Array;
  let pOff: number;
  if (prefixSq) {
    p = prefixSq;
    pOff = offset;
  } else {
    if (prefixScratch.length < lenB + 1) prefixScratch = new Float64Array(lenB + 1);
    fillPrefixEnergy(samples.subarray(offset, offset + lenB), lenB, prefixScratch);
    p = prefixScratch;
    pOff = 0;
  }

  return yinFromCorr(re, p, pOff, windowSize, tauMin, tauMax, threshold, 1 / (4 * M), sampleRate);
}

const median = (values: number[]): number => {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
};

/** One measured window: its pitch and its energy (sum of squares). */
export interface PitchWindow {
  hz: number;
  energy: number;
  /** Where the window starts, seconds into the span it was measured on. */
  at: number;
}

/**
 * How a word's windows become ONE pitch. A spoken word glides (Aura-2's
 * "deep" rose 208 → 278 Hz) and its quiet edges are where YIN is least sure,
 * so the plain median of six windows in a word's middle swung by up to a
 * semitone between slices a few milliseconds apart (Chromium and WebKit
 * decode the clip slightly differently; measured over 9 Aura-2 lines × 15
 * slice shifts of ±20 ms: plain median spread 58¢ median / 466¢ worst,
 * dense energy-weighted 7¢ / 99¢). `weighted`: the energy-weighted median — the pitch
 * the loud part of the word sits at, which is what is heard. `loudest`: the
 * median of the loudest 40% of windows. `median`: the plain median (≤ 0.12).
 */
export type PitchAnchor = "weighted" | "loudest" | "median";
export const DEFAULT_PITCH_ANCHOR: PitchAnchor = "weighted";

export function anchorPitch(windows: PitchWindow[], anchor: PitchAnchor = DEFAULT_PITCH_ANCHOR): number | null {
  if (!windows.length) return null;
  if (anchor === "median") return median(windows.map((w) => w.hz));
  if (anchor === "loudest") {
    const loud = [...windows].sort((a, b) => b.energy - a.energy).slice(0, Math.max(1, Math.ceil(windows.length * 0.4)));
    return median(loud.map((w) => w.hz));
  }
  const byHz = [...windows].sort((a, b) => a.hz - b.hz);
  const total = byHz.reduce((n, w) => n + w.energy, 0);
  if (!(total > 0)) return median(byHz.map((w) => w.hz));
  let acc = 0;
  for (const w of byHz) {
    acc += w.energy;
    if (acc >= total / 2) return w.hz;
  }
  return byHz[byHz.length - 1].hz;
}

/** Hop between pitch windows. Dense, so a short word still gets several. */
const HOP_SECONDS = 0.01;

/**
 * The voiced windows of `samples[from, to)` (seconds), at ≈16 kHz: 40 ms
 * windows every 10 ms across the WHOLE span (25 ms windows when 40 ms don't
 * fit — 0.08 s of voice is common). The whole span, not its middle: a word's
 * pitch can jump (Aura-2 asteria's "deep." sat at 178 Hz, then at 266–275 Hz,
 * twice as loud), and the energy weighting, not the slice, decides which part
 * counts.
 */
export function pitchWindows(
  samples: Float32Array,
  sampleRate: number,
  from = 0,
  to = samples.length / sampleRate,
  options: PitchOptions & { hopSeconds?: number } = {},
): PitchWindow[] {
  const factor = Math.max(1, Math.floor(sampleRate / ANALYSIS_RATE));
  const rate = sampleRate / factor;
  const tauMax = Math.ceil(rate / (options.minHz ?? PITCH_MIN_HZ));
  const a = Math.max(0, Math.floor(from * sampleRate));
  const b = Math.min(samples.length, Math.ceil(to * sampleRate));
  if (b <= a) return [];
  const { region: decRegion, len: regionLen } = decimateInto(samples.subarray(a, b), factor);
  const region = factor <= 1 ? decRegion : decRegion.subarray(0, regionLen);
  let windowSize = Math.round(rate * 0.04);
  if (regionLen < windowSize + tauMax + 1) windowSize = Math.round(rate * 0.025);
  const need = windowSize + tauMax + 1;
  if (need > regionLen) return [];
  if (regionPrefixScratch.length < regionLen + 1) regionPrefixScratch = new Float64Array(regionLen + 1);
  fillPrefixEnergy(region, regionLen, regionPrefixScratch);
  const hop = Math.max(1, Math.round(rate * (options.hopSeconds ?? HOP_SECONDS)));
  const out: PitchWindow[] = [];
  const Q = windowSize / hop;
  const outCount = Math.floor((regionLen - need) / hop) + 1;
  const { maxHz = PITCH_MAX_HZ, threshold = YIN_THRESHOLD } = options;
  const tauMin = Math.max(2, Math.floor(rate / maxHz));

  // Sliding 512-point FFT block cross-correlation when `windowSize` is an integer
  // multiple Q >= 2 of `hop`: compute 1 forward FFT per hop block, sum Q spectra
  // per window, and pack 2 windows into 1 inverse FFT (~4x faster than per-window 1024 FFT).
  if (Number.isInteger(Q) && Q >= 2 && outCount >= 4 && tauMax > tauMin + 2 && windowSize * tauMax >= 4096) {
    let M = 1;
    while (M < hop + tauMax) M <<= 1;
    const halfM = M >>> 1;
    const bins = halfM + 1;
    const numBlocks = outCount + Q - 1;
    const needSpec = numBlocks * bins;
    if (blockSpecReScratch.length < needSpec) {
      blockSpecReScratch = new Float64Array(needSpec);
      blockSpecImScratch = new Float64Array(needSpec);
    }
    if (sumSpecRe0.length < bins) {
      sumSpecRe0 = new Float64Array(bins);
      sumSpecIm0 = new Float64Array(bins);
      sumSpecRe1 = new Float64Array(bins);
      sumSpecIm1 = new Float64Array(bins);
    }
    const plan = getFftPlan(M);
    const { re, im } = plan;

    for (let b = 0; b < numBlocks; b++) {
      const bOff = b * hop;
      const lenB = Math.min(regionLen - bOff, hop + tauMax);
      for (let k = 0; k < hop; k++) {
        const s = region[bOff + k];
        re[k] = s;
        im[k] = s;
      }
      for (let k = hop; k < lenB; k++) {
        re[k] = 0;
        im[k] = region[bOff + k];
      }
      re.fill(0, lenB, M);
      im.fill(0, lenB, M);
      fftInPlace(plan);

      const base = b * bins;
      blockSpecReScratch[base] = 4 * re[0] * im[0];
      blockSpecImScratch[base] = 0;
      blockSpecReScratch[base + halfM] = 4 * re[halfM] * im[halfM];
      blockSpecImScratch[base + halfM] = 0;
      for (let k = 1; k < halfM; k++) {
        const mk = M - k;
        const r1 = re[k], i1 = im[k];
        const r2 = re[mk], i2 = im[mk];
        const ar2 = r1 + r2, ai2 = i1 - i2;
        const br2 = i1 + i2, bi2 = r2 - r1;
        blockSpecReScratch[base + k] = ar2 * br2 + ai2 * bi2;
        blockSpecImScratch[base + k] = ar2 * bi2 - ai2 * br2;
      }
    }

    const inv4M = 1 / (4 * M);
    for (let m = 0; m < outCount; m += 2) {
      const hasSecond = m + 1 < outCount;
      sumSpecRe0.fill(0, 0, bins);
      sumSpecIm0.fill(0, 0, bins);
      for (let q = 0; q < Q; q++) {
        const base = (m + q) * bins;
        for (let k = 0; k < bins; k++) {
          sumSpecRe0[k] += blockSpecReScratch[base + k];
          sumSpecIm0[k] += blockSpecImScratch[base + k];
        }
      }
      if (hasSecond) {
        const dropBase = m * bins;
        const addBase = (m + Q) * bins;
        for (let k = 0; k < bins; k++) {
          sumSpecRe1[k] = sumSpecRe0[k] - blockSpecReScratch[dropBase + k] + blockSpecReScratch[addBase + k];
          sumSpecIm1[k] = sumSpecIm0[k] - blockSpecImScratch[dropBase + k] + blockSpecImScratch[addBase + k];
        }
      } else {
        sumSpecRe1.fill(0, 0, bins);
        sumSpecIm1.fill(0, 0, bins);
      }

      re[0] = sumSpecRe0[0];
      im[0] = sumSpecRe1[0];
      re[halfM] = sumSpecRe0[halfM];
      im[halfM] = sumSpecRe1[halfM];
      for (let k = 1; k < halfM; k++) {
        const mk = M - k;
        const cr0 = sumSpecRe0[k], ci0 = sumSpecIm0[k];
        const cr1 = sumSpecRe1[k], ci1 = sumSpecIm1[k];
        re[k] = cr0 + ci1;
        im[k] = cr1 - ci0;
        re[mk] = cr0 - ci1;
        im[mk] = cr1 + ci0;
      }
      fftInPlace(plan);

      const at0 = m * hop;
      const hz0 = yinFromCorr(re, regionPrefixScratch, at0, windowSize, tauMin, tauMax, threshold, inv4M, rate);
      if (hz0 !== null) {
        const energy0 = Math.max(0, regionPrefixScratch[at0 + windowSize] - regionPrefixScratch[at0]);
        out.push({ hz: hz0, energy: energy0, at: at0 / rate });
      }
      if (hasSecond) {
        const at1 = (m + 1) * hop;
        const hz1 = yinFromCorr(im, regionPrefixScratch, at1, windowSize, tauMin, tauMax, threshold, inv4M, rate);
        if (hz1 !== null) {
          const energy1 = Math.max(0, regionPrefixScratch[at1 + windowSize] - regionPrefixScratch[at1]);
          out.push({ hz: hz1, energy: energy1, at: at1 / rate });
        }
      }
    }
    return out;
  }

  for (let at = 0; at + need <= regionLen; at += hop) {
    const hz = yin(region, rate, at, windowSize, options, regionPrefixScratch);
    if (hz === null) continue;
    const energy = Math.max(0, regionPrefixScratch[at + windowSize] - regionPrefixScratch[at]);
    out.push({ hz, energy, at: at / rate });
  }
  return out;
}

/**
 * The pitch of `samples[from, to)` (seconds) in Hz — see pitchWindows and
 * PitchAnchor. Null when no window is voiced.
 */
export function detectPitch(
  samples: Float32Array,
  sampleRate: number,
  from = 0,
  to = samples.length / sampleRate,
  options: PitchOptions & { anchor?: PitchAnchor; hopSeconds?: number } = {},
): number | null {
  return anchorPitch(pitchWindows(samples, sampleRate, from, to, options), options.anchor);
}

/** RMS of 10 ms frames over [from, to) seconds; frame k starts at from + k·10 ms. */
function rmsFrames(
  samples: Float32Array,
  sampleRate: number,
  from: number,
  to: number,
  prefixSq?: Float64Array,
): number[] {
  const hop = Math.max(1, Math.round(sampleRate * 0.01));
  const endSample = Math.round(to * sampleRate);
  const out: number[] = [];
  for (let a = Math.round(from * sampleRate); a + hop <= endSample; a += hop) {
    const lo = Math.max(0, a);
    const hi = Math.min(samples.length, a + hop);
    const n = hi - lo;
    if (n <= 0) {
      out.push(0);
      continue;
    }
    let sum = 0;
    if (prefixSq) {
      sum = Math.max(0, prefixSq[hi] - prefixSq[lo]);
    } else {
      for (let i = lo; i < hi; i++) sum += samples[i] * samples[i];
    }
    out.push(Math.sqrt(sum / n));
  }
  return out;
}

/** How far a word's start may move from the ASR boundary. */
export const ONSET_SEARCH_SECONDS = 0.15;
/** Below this fraction of a word's peak (−34 dB) a frame is silence. */
const SILENCE_FRACTION = 0.02;
/** Silence this long (seconds) separates words; a stop consonant's closure is shorter. */
const GAP_SECONDS = 0.06;
/** A dip between running words: a local minimum under a quarter of both sides' peaks. */
const DIP_FRACTION = 0.25;
/** A word's end is where energy falls under this fraction of its peak (−20 dB). */
const OFFSET_FRACTION = 0.1;
/** How far a word's end may grow past the ASR boundary to keep its tail. */
const OFFSET_GROW_SECONDS = 0.2;

/**
 * Where a word's sound starts, near Whisper's `at` (seconds). Whisper's word
 * boundaries are coarse; measured on Aura-2's "still water runs deep":
 * "Still" at 0.00 (its s begins at 0.15), "deep." at 1.28 (silence until its
 * d at 1.53 — a quarter second early), "runs" at 0.88 (the dip between words
 * is at 0.97). In 10 ms RMS frames over [at − 150 ms, wordEnd):
 *   1. the first sound after the last silence (≥ 60 ms under 2% of the
 *      word's peak) before the word's loudest frame — the window opening in
 *      silence counts as one;
 *   2. else, words run together: the deepest dip within ±150 ms of `at`, but
 *      not one nearer the word's end, where a short word gives way to the next;
 *   3. else `at`.
 */
export function snapOnset(
  samples: Float32Array,
  sampleRate: number,
  at: number,
  wordEnd = at + 0.3,
  notBefore = 0,
  prefixSq?: Float64Array,
): number {
  const duration = samples.length / sampleRate;
  // Never back into the previous word: the search opens no earlier than
  // `notBefore` (its loudest frame). Without it, "night" after "the" with no
  // gap between them took the silence BEFORE "the" as its onset and every
  // note began with the previous word's tail ("he he-llo-llo", field report).
  const from = Math.max(0, at - ONSET_SEARCH_SECONDS, notBefore);
  const to = Math.min(duration, Math.max(wordEnd, at + ONSET_SEARCH_SECONDS));
  const frames = rmsFrames(samples, sampleRate, from, to, prefixSq);
  if (frames.length < 2) return at;
  const time = (k: number) => from + k * 0.01;
  const own = Math.max(0, Math.min(frames.length - 1, Math.round((at - from) / 0.01)));
  const ownEnd = Math.max(own + 1, Math.min(frames.length, Math.round((wordEnd - from) / 0.01)));
  let peakK = own;
  for (let k = own; k < ownEnd; k++) if (frames[k] > frames[peakK]) peakK = k;
  const peak = frames[peakK];
  if (peak <= 0) return at;
  // 1. After silence.
  const silent = peak * SILENCE_FRACTION;
  const gap = Math.round(GAP_SECONDS / 0.01);
  let run = 0;
  let onset = -1;
  for (let k = 0; k <= peakK; k++) {
    if (frames[k] < silent) run++;
    else {
      if (run >= gap || (run > 0 && run === k) || (k === 0 && from === 0)) onset = k;
      run = 0;
    }
  }
  if (onset >= 0) return time(onset);
  // 2. The deepest dip near `at`.
  const side = 10;
  let best = -1;
  let bestRatio = DIP_FRACTION;
  for (let k = 1; k < frames.length - 1; k++) {
    if (Math.abs(time(k) - at) > ONSET_SEARCH_SECONDS + 1e-9 || time(k) - at > wordEnd - time(k)) continue;
    if (frames[k] > frames[k - 1] || frames[k] > frames[k + 1]) continue;
    const left = Math.max(...frames.slice(Math.max(0, k - side), k));
    const right = Math.max(...frames.slice(k + 1, k + 1 + side));
    const ratio = frames[k] / Math.min(left, right);
    if (ratio < bestRatio) {
      bestRatio = ratio;
      best = k;
    }
  }
  return best >= 0 ? time(best) : at;
}

/**
 * Where a word's sound really ends, near the ASR's `at`: grown (≤ 200 ms, never
 * past `limit`) while the energy is still above 10% of the word's peak, or
 * pulled back over trailing silence. Measured: Whisper ended "deep." at 1.68 s,
 * its vowel ran to 1.79 s.
 */
export function snapOffset(
  samples: Float32Array,
  sampleRate: number,
  start: number,
  at: number,
  limit: number,
  prefixSq?: Float64Array,
): number {
  const duration = samples.length / sampleRate;
  const to = Math.min(duration, limit, at + OFFSET_GROW_SECONDS);
  const frames = rmsFrames(samples, sampleRate, start, to, prefixSq);
  if (frames.length < 2) return at;
  const peak = Math.max(...frames);
  if (peak <= 0) return at;
  const threshold = peak * OFFSET_FRACTION;
  let last = -1;
  for (let k = 0; k < frames.length; k++) {
    if (frames[k] >= threshold) last = k;
    else if (last >= 0 && start + k * 0.01 >= at) break; // quiet again past the ASR end
  }
  return last < 0 ? at : Math.min(to, start + (last + 1) * 0.01);
}

export interface TimedWord {
  word: string;
  start: number;
  end: number;
}

export interface AnalysedWord extends TimedWord {
  /** The spoken pitch; null when the word had no voiced window. */
  hz: number | null;
  /** A loop window in the voiced middle (seconds) that sustains the word; null when none fits. */
  loop: LoopWindow | null;
}

/** How long a loop window is, about: a whole number of pitch periods near this. */
export const LOOP_SECONDS = 0.08;
/**
 * Shorter windows tried when no flat 80 ms exists (a short vowel: "is" falls
 * 15 dB into its z within 80 ms); below the last, the word plays once.
 */
const LOOP_LADDER_SECONDS = [LOOP_SECONDS, 0.05, 0.035];
/** A loop window's local pitch must sit this close to the word's anchor pitch. */
const LOOP_MAX_CENTS = 50;
/** Preferred: the pitch moves no more than this across the loop span. */
const LOOP_STEADY_CENTS = 30;
/** Preferred: the loudness moves no more than this across the loop span (× in energy = 3 dB). */
const LOOP_STEADY_ENERGY = 2;
/** A loop span is voiced throughout when at least this many 10 ms-hop pitch windows start inside it. */
const LOOP_MIN_WINDOWS = 5;

export interface LoopWindow {
  start: number;
  end: number;
  /** The pitch inside the window — what a held word is heard at, so its speed comes from this. */
  hz: number;
}

/**
 * A window inside `[from, to)` seconds that can repeat without a click: a
 * whole number of periods (≈ LOOP_SECONDS long) starting and ending at a
 * rising zero crossing, taken from a loud part of the word whose local pitch
 * is within LOOP_MAX_CENTS of `anchorHz` (a word glides — "deep" rose 208 →
 * 278 Hz — and the loop must repeat the part the anchor describes), chosen
 * for the best match of the waveform across the seam. Null when nothing
 * fits — the word then plays once, as spoken.
 */
export function findLoop(
  samples: Float32Array,
  sampleRate: number,
  from: number,
  to: number,
  anchorHz: number,
  windows: PitchWindow[] = pitchWindows(samples, sampleRate, from, to),
  prefixSq?: Float64Array,
): LoopWindow | null {
  if (!(anchorHz > 0) || !windows.length) return null;
  const prefix = prefixSq ?? buildPrefixEnergy(samples);
  // The first length with a flat window wins; a word with none plays once.
  for (const seconds of LOOP_LADDER_SECONDS) {
    const loop = findLoopOfLength(samples, sampleRate, from, to, anchorHz, windows, seconds, prefix);
    if (loop) return loop;
  }
  return null;
}

function findLoopOfLength(
  samples: Float32Array,
  sampleRate: number,
  from: number,
  to: number,
  anchorHz: number,
  windows: PitchWindow[],
  loopSeconds: number,
  prefixSq: Float64Array,
): LoopWindow | null {
  if (!(anchorHz > 0) || !windows.length) return null;
  const a = Math.max(0, Math.floor(from * sampleRate));
  const b = Math.min(samples.length, Math.ceil(to * sampleRate));
  const peak = Math.max(...windows.map((w) => w.energy));
  if (!(peak > 0)) return null;
  const rising = (i: number) => samples[i - 1] <= 0 && samples[i] > 0;
  // Candidates: loud, near the anchor — and, when any are, stable in pitch
  // across the loop span (a window on a glide repeats an average pitch; "deep"
  // rose 202 → 250 Hz in 0.12 s and its loop played 10% sharp of its tag).
  const cents = (x: number, y: number) => Math.abs(1200 * Math.log2(x / y));
  const near = windows.filter((w) => cents(w.hz, anchorHz) <= LOOP_MAX_CENTS);
  // Loud first; a word whose loudest part is a glide away from the anchor
  // (asteria's "orbit" played once, 0.29 s) still gets its quieter steady part.
  const loud = near.filter((w) => w.energy >= peak * 0.5);
  const quieter = loud.length ? loud : near.filter((w) => w.energy >= peak * 0.2);
  const glideMax = (w: PitchWindow) => {
    let maxC = 0;
    const hiAt = w.at + loopSeconds;
    for (let i = 0; i < windows.length; i++) {
      const x = windows[i];
      if (x.at >= w.at && x.at <= hiAt) {
        const c = cents(x.hz, w.hz);
        if (c > maxC) maxC = c;
      }
    }
    return maxC;
  };
  const steady = quieter.filter((w) => glideMax(w) <= LOOP_STEADY_CENTS);
  // And steady in loudness: a window on a swell or a decay repeats that ramp
  // at the loop rate (12.5 Hz) and the held vowel stutters — "kind" wobbled
  // ±6 dB every 80 ms and sounded like "ki-ki-ki" (field report, 0.12.3).
  // The span must be voiced all the way: pitch windows exist only where YIN
  // found a pitch, so a window at the end of the vowel ("kind": the n and the
  // d closure follow) has a span that looks flat over its two windows and a
  // loop that runs into near-silence — 22 dB of flutter (measured).
  const minWin = Math.min(LOOP_MIN_WINDOWS, Math.round(loopSeconds / 0.01) - 3);
  const covered = (w: PitchWindow) => {
    const hiAt = w.at + loopSeconds;
    let count = 0;
    let lastAt = -1;
    for (let i = 0; i < windows.length; i++) {
      const x = windows[i];
      if (x.at >= w.at && x.at <= hiAt) {
        count++;
        lastAt = x.at;
      }
    }
    return count >= minWin && lastAt >= hiAt - 0.045;
  };
  const whole = (steady.length ? steady : quieter).filter(covered);
  const pool = whole.length ? whole : steady.length ? steady : quieter;
  // Loudness across the exact segment, in 10 ms frames: a segment that dips
  // (the vowel of "is" falling 16 dB into its z) repeats that dip at the loop
  // rate and stutters. Preferred: within LOOP_STEADY_ENERGY; else the flattest.
  const frame = Math.max(1, Math.round(sampleRate * 0.01));
  const rippleOk = (start: number, end: number) => {
    let lo = Infinity;
    let hi = 0;
    for (let i = start; i + frame <= end; i += frame) {
      const e = prefixSq[i + frame] - prefixSq[i];
      if (!(e > 0)) return false;
      if (e < lo) lo = e;
      if (e > hi) hi = e;
      if (hi > lo * LOOP_STEADY_ENERGY) return false;
    }
    return lo > 0 ? hi / lo <= LOOP_STEADY_ENERGY : false;
  };
  // Track the 12th-best seam distortion among accepted candidates so seam() can
  // exit early once cumulative squared difference exceeds worstTop12 * fullPower.
  const topD = new Float64Array(12);
  let topCount = 0;
  let worstTop12 = Infinity;
  // A voice has several rising crossings per period, so the seam is judged
  // over a WHOLE period after each end (relative to the signal's own power):
  // an end one crossing early repeats a truncated period and plays sharp
  // (measured: +75 ¢ on "water", +132 ¢ on "deep" with a 64-sample seam).
  const seam = (start: number, end: number, span: number) => {
    const p = prefixSq[start + span] - prefixSq[start];
    if (!(p > 0)) return Infinity;
    const limit = worstTop12 * p;
    let d = 0;
    for (let i = 0; i < span; i++) {
      const x = samples[start + i] - samples[end + i];
      d += x * x;
      if (d > limit) return Infinity;
    }
    return d / p;
  };
  type Candidate = { start: number; end: number; d: number; whz: number };
  const candidates: Candidate[] = [];
  for (const w of pool) {
    const period = sampleRate / w.hz;
    const span = Math.round(period);
    const periods = Math.max(2, Math.round((loopSeconds * sampleRate) / period));
    const length = Math.round(periods * period);
    const windowStart = a + Math.round(w.at * sampleRate);
    // Rising crossings within this window's first period.
    for (let start = Math.max(a + 1, windowStart); start < windowStart + period; start++) {
      if (!rising(start)) continue;
      const target = start + length;
      // Every rising crossing within half a period of the target: the seam decides.
      for (let end = Math.max(start + 1, Math.floor(target - period / 2)); end <= target + period / 2; end++) {
        if (end + span > b || !rising(end)) continue;
        if (!rippleOk(start, end)) continue;
        const d = seam(start, end, span);
        if (!(d < worstTop12)) continue;
        candidates.push({ start, end, d, whz: w.hz });
        if (topCount < 12) {
          topD[topCount++] = d;
          if (topCount === 12) {
            topD.sort();
            worstTop12 = topD[11];
          }
        } else {
          let pos = 11;
          while (pos > 0 && topD[pos - 1] > d) {
            topD[pos] = topD[pos - 1];
            pos--;
          }
          topD[pos] = d;
          worstTop12 = topD[11];
        }
      }
    }
  }
  candidates.sort((x, y) => x.d - y.d);
  // The pitch of what the loop plays: the segment repeated, measured as one
  // sound. It must agree with the window's own pitch — a seam that is not a
  // whole number of periods repeats at a pitch of its own (WebKit's decode of
  // "night": 247 Hz claimed, 219 Hz heard, −192 ¢). Such a candidate is skipped.
  for (const c of candidates.slice(0, 12)) {
    const segment = samples.subarray(c.start, c.end);
    const repeats = Math.max(2, Math.ceil((0.16 * sampleRate) / segment.length));
    const totalLen = segment.length * repeats;
    if (loopedScratch.length < totalLen) loopedScratch = new Float32Array(totalLen);
    const looped = loopedScratch.subarray(0, totalLen);
    for (let i = 0; i < repeats; i++) looped.set(segment, i * segment.length);
    // Straddle the first loop seam (`segment.length`) so discontinuities at the
    // boundary are always seen by YIN instead of reading only inside the first copy.
    const seamStart = Math.max(0, segment.length / sampleRate - 0.02);
    const seamEnd = Math.min(totalLen / sampleRate, seamStart + 0.06);
    const hz = detectPitch(looped, sampleRate, seamStart, seamEnd, { hopSeconds: 0.02 });
    if (hz !== null && cents(hz, c.whz) <= LOOP_MAX_CENTS) return { start: c.start / sampleRate, end: c.end / sampleRate, hz };
  }
  return null;
}

/** Each word's start and end snapped to its sound, and its spoken pitch. */
export function analyseWords(samples: Float32Array, sampleRate: number, words: TimedWord[]): AnalysedWord[] {
  const duration = samples.length / sampleRate;
  const prefixSq = buildPrefixEnergy(samples);
  const starts: number[] = [];
  let notBefore = 0;
  words.forEach((w, i) => {
    const end = Math.min(duration, Math.max(w.end, w.start + 0.03));
    const start = Math.max(0, notBefore, Math.min(snapOnset(samples, sampleRate, w.start, end, notBefore, prefixSq), end - 0.03));
    starts.push(start);
    // The next word starts after this one's loudest frame, and after its start.
    const frames = rmsFrames(
      samples,
      sampleRate,
      start,
      Math.max(start + 0.03, Math.min(end, i + 1 < words.length ? words[i + 1].end : duration)),
      prefixSq,
    );
    let peak = 0;
    for (let k = 1; k < frames.length; k++) if (frames[k] > frames[peak]) peak = k;
    notBefore = Math.max(start + 0.03, start + peak * 0.01);
  });
  return words.map((w, i) => {
    const start = starts[i];
    const limit = i + 1 < words.length ? Math.max(starts[i + 1], w.end) : duration;
    const end = Math.max(start + 0.03, Math.min(duration, snapOffset(samples, sampleRate, start, Math.min(duration, w.end), limit, prefixSq)));
    const windows = pitchWindows(samples, sampleRate, start, end);
    const hz = anchorPitch(windows);
    return { word: w.word, start, end, hz, loop: hz ? findLoop(samples, sampleRate, start, end, hz, windows, prefixSq) : null };
  });
}
