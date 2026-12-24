/**
 * One hit of a sound as the player plays it, at a gain of 1 and nothing else, and what src/hearing/ says
 * of it. For scripts/sounds/hear.mjs.
 */
import { audioOf, toneOf } from "../src/hearing/index";
import { fourier } from "../src/hearing/fft";
import { loadEngine } from "../src/strudel/engine";

const missing: string[] = [], problems: string[] = [];
const engine = await loadEngine({ onMissing: (s) => missing.push(s), onProblem: (m) => problems.push(m) });

const RATE = 48_000, SIZE = 8192, transform = fourier(SIZE);
/** Mean power in the bins of so many stretches of a sound. */
function spectrum(x: Float32Array, from: number, to: number): Float64Array {
  const sum = new Float64Array(SIZE / 2);
  for (let at = from; at < Math.max(from + 1, to - SIZE / 4) && at < from + 24 * SIZE; at += SIZE / 2) {
    const re = new Float64Array(SIZE), im = new Float64Array(SIZE), n = Math.min(SIZE, to - at);
    for (let i = 0; i < n; i++) re[i] = (x[at + i] ?? 0) * (0.5 - 0.5 * Math.cos((2 * Math.PI * (i + 0.5)) / n));
    transform(re, im);
    for (let k = 0; k < SIZE / 2; k++) sum[k]! += re[k]! ** 2 + im[k]! ** 2;
  }
  return sum;
}
const decibels = (power: number) => 10 * Math.log10(Math.max(power, 1e-14));

/** What tells old samplers from circuits, which src/hearing/ does not ask: what is left above 1 kHz once the hit is over, and how far up the sound goes. */
function age(x: Float32Array, begins: number, lasts: number) {
  const step = RATE / 100, env = Array.from({ length: Math.ceil(x.length / step) }, (_, i) => { let s = 0; for (let k = i * step; k < (i + 1) * step; k++) s += (x[k] ?? 0) ** 2; return decibels(s / step); });
  const top = env.reduce((a, b) => Math.max(a, b), -200), loudest = env.indexOf(top), end = Math.round((begins + lasts) * RATE);
  let over = env.findIndex((d, i) => i > loudest && d < top - 12) * step;
  if (over < 0 || end - over < 0.02 * RATE) over = Math.round((begins + lasts / 2) * RATE);
  const left = spectrum(x, over, end), all = spectrum(x, Math.round(begins * RATE), end), hz = RATE / SIZE;
  const sum = (s: Float64Array, from: number, to: number) => { let t = 0; for (let k = Math.round(from / hz); k < Math.min(s.length, to / hz); k++) t += s[k]!; return t; };
  const grain = Math.max(-63, decibels(sum(left, 1000, 12_000)) - decibels(sum(left, 25, 24_000)));
  const thirds: [number, number][] = [];
  for (let f = 400; f < 20_000; f *= 2 ** (1 / 6)) thirds.push([f, sum(all, f, f * 2 ** (1 / 6))]);
  const most = Math.max(...thirds.map(([, p]) => p));
  return { grain: Math.min(0, grain), reach: thirds.findLast(([, p]) => decibels(p) > decibels(most) - 45)?.[0] ?? 400 };
}

async function hit(code: string, seconds: number) {
  missing.length = problems.length = 0;
  const evaluated = await engine.evaluate(code);
  if (!evaluated.ok) return { problem: evaluated.problem.message };
  const [note] = evaluated.piece.notes(0, 1).notes;
  if (!note) return { problem: "no note" };
  const buffer = await engine.render(evaluated.piece, { from: 0, to: 1, cps: 1, tailSeconds: seconds - 1, sampleRate: RATE });
  const audio = audioOf(buffer), tone = toneOf(audio);
  const highest = audio.channels.reduce((most, x) => x.reduce((a, v) => Math.max(a, Math.abs(v)), most), 0);
  if (tone.loudness.integrated === null) return { problem: `under -70 LUFS, highest ${Math.round(20 * Math.log10(highest))} dB ${missing.concat(problems).join(", ")}` };
  const [a, b] = audio.channels as [Float32Array, Float32Array], x = b && b.some((v, i) => v !== a[i]) ? a.map((v, i) => (v + b[i]!) / 2) : a;
  const { shares, centre } = tone.balance;
  return {
    loud: tone.loudness.momentary ?? tone.loudness.integrated, integrated: tone.loudness.integrated, peak: tone.loudness.truePeak, waits: tone.waits, rises: tone.rises, lasts: tone.lasts, falls: tone.falls,
    pitch: tone.pitch, noise: tone.noise, centre, shares, ...age(x, tone.waits, tone.lasts), faults: [...new Set(tone.faults.map(({ kind }) => kind))],
  };
}

/** A piece as the bytes of two channels, 16 bits, base64: for scripts/sounds/play.mjs. */
async function play(code: string, cycles: number, tailSeconds: number) {
  missing.length = problems.length = 0;
  const evaluated = await engine.evaluate(code);
  if (!evaluated.ok) throw new Error(evaluated.problem.message);
  const buffer = await engine.render(evaluated.piece, { from: 0, to: cycles, tailSeconds, sampleRate: RATE });
  const [a, b = a] = audioOf(buffer).channels as [Float32Array, Float32Array?], pcm = new Int16Array(2 * a.length);
  // Too loud is made softer as a whole, and said: the peak stands in what comes back.
  const most = Math.max(1.12, a.reduce((m, v) => Math.max(m, Math.abs(v)), 0), b!.reduce((m, v) => Math.max(m, Math.abs(v)), 0)) * 1.0001;
  for (let i = 0; i < a.length; i++) { pcm[2 * i] = (a[i]! / most) * 32767; pcm[2 * i + 1] = (b![i]! / most) * 32767; }
  const bytes = new Uint8Array(pcm.buffer);
  let text = "";
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  const { loudness, balance, faults } = toneOf(audioOf(buffer));
  return { pcm: btoa(text), missing: [...new Set(missing)], problems: [...problems], loudness, shares: balance.shares, faults: faults.map(({ kind, times, from }) => `${kind} ${times} at ${from.toFixed(1)}`) };
}

Object.assign(window, { engine, hit, play });
