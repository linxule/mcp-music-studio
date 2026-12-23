/**
 * @file A Performance → sound, on recorded notes, through Web Audio.
 *
 * The same graph plays live and renders offline, so what is measured is what is
 * heard. Loudness is sample-accurate gain automation: a hairpin moves inside a
 * single note.
 */
import { ROOM, buildRoom } from "../room-reverb.js";
import type { Performance, PlannedNote, PlannedVoice } from "./perform.js";

export interface Recording {
  file: string;
  inst: string;
  how: "arco" | "pizz";
  dyn: "pp" | "mf" | "ff";
  /** Measured pitch, as a MIDI number with a fraction. */
  midi: number;
  /** Seconds until the tone has arrived, and until it has gone. */
  speaks: number;
  until: number;
  rms: number;
  /** Gain that was taken out when the file was written. */
  scale: number;
}

export interface StringBank {
  recordings: Recording[];
  load(file: string): Promise<AudioBuffer>;
}

/** Loudness each recorded layer suits, in the performer's decibels. */
const LAYER = { pp: -20, mf: -9, ff: -2 } as const;
const REFERENCE_RMS = 0.12;
/** The most a bow may start early so the tone is there on the beat. */
const EARLIEST = 0.08;
const db = (x: number) => 10 ** (x / 20);

export function instrumentOf(name: string): "violin" | "viola" | "cello" {
  if (/cello|vc\b|vlc/i.test(name)) return "cello";
  return /viola|vla|alto/i.test(name) ? "viola" : "violin";
}

function levelAt(points: PlannedVoice["loudness"], t: number): number {
  const i = points.findIndex(([x]) => x > t);
  if (i === 0) return points[0]![1];
  if (i < 0) return points.at(-1)![1];
  const [[x0, y0], [x1, y1]] = [points[i - 1]!, points[i]!];
  return y0 + ((y1 - y0) * (t - x0)) / (x1 - x0 || 1);
}

/** Nearest pitch first, then the layer recorded closest to this loudness, then one long enough. */
export function choose(bank: StringBank, inst: string, note: PlannedNote, pitch: number, level: number): Recording | undefined {
  const how = note.plucked || note.place === "legno" ? "pizz" : "arco";
  const cost = (r: Recording) =>
    3 * Math.abs(r.midi - pitch) + Math.abs(LAYER[r.dyn] - level) / 4 +
    (how === "arco" ? 2 * Math.max(0, note.hold - (r.until - r.speaks)) : 0);
  let best: Recording | undefined;
  for (const r of bank.recordings)
    if (r.inst === inst && r.how === how && (!best || cost(r) < cost(best))) best = r;
  return best;
}

interface Part { note: PlannedNote; pitch: number; recording: Recording }

function cast(voice: PlannedVoice, bank: StringBank): Part[] {
  const inst = instrumentOf(voice.name);
  return voice.notes.flatMap((note) =>
    note.pitches.flatMap((pitch) => {
      const recording = choose(bank, inst, note, pitch, levelAt(voice.loudness, note.start));
      return recording ? [{ note, pitch, recording }] : [];
    }));
}

/** Tone for places the library did not record, as filters on what it did. */
function placeFilters(ctx: BaseAudioContext, note: PlannedNote, pitch: number): BiquadFilterNode[] {
  const make = (type: BiquadFilterType, frequency: number, gain = 0, q = 0.7) =>
    new BiquadFilterNode(ctx, { type, frequency, gain, Q: q });
  const hz = 440 * 2 ** ((pitch - 69) / 12);
  if (note.harmonic) return [make("lowpass", hz * 1.6), make("lowpass", hz * 2.2)];
  if (note.place === "pont") return [make("lowshelf", hz * 1.5, -9), make("highshelf", Math.max(2500, hz * 3), 9)];
  if (note.place === "tasto" || note.place === "flaut") return [make("highshelf", Math.max(1200, hz * 2), -10)];
  if (note.place === "legno") return [make("lowpass", 1800), make("highpass", 180)];
  return [];
}

const curve = (n: number, f: (x: number) => number) => Float32Array.from({ length: n }, (_, i) => f(i / (n - 1)));

function playPart(ctx: BaseAudioContext, out: AudioNode, part: Part, buffer: AudioBuffer, zero: number): void {
  const { note, pitch, recording } = part;
  const struck = note.plucked || note.place === "legno";
  // A short stroke enters the recording where the tone already is; a long one starts the bow early.
  const lead = struck ? 0 : note.short ? 0.01 : Math.min(EARLIEST, Math.max(0, recording.speaks - 0.03));
  const offset = struck ? 0 : Math.max(0, recording.speaks - (note.short ? 0 : 0.03) - lead);
  const hold = struck ? Math.max(0.12, Math.min(note.written, 0.9)) : Math.max(0.045, note.hold);
  const release = struck ? 0.08 : note.release;
  const start = Math.max(zero, zero + note.start - lead);
  const beat = Math.max(start, zero + note.start);
  const off = beat + hold;

  const source = new AudioBufferSourceNode(ctx, { buffer });
  const base = (pitch - recording.midi) * 100;
  source.detune.setValueAtTime(base, start);
  if (note.slideTo !== null) {
    const span = (note.slideTo - note.pitches[0]!) * 100;
    source.detune.setValueCurveAtTime(curve(24, (x) => base + span * x * x * (3 - 2 * x)), beat + hold * 0.4, hold * 0.6);
  } else if (note.trill && hold > 0.12) {
    const steps = Math.max(8, Math.round((hold - 0.06) * 110));
    source.detune.setValueCurveAtTime(curve(steps, (x) => base + (Math.sin(2 * Math.PI * 11 * x * (hold - 0.06)) > 0 ? 100 : 0)), beat + 0.06, hold - 0.06);
  }

  const level = (REFERENCE_RMS / (recording.rms / recording.scale)) / Math.sqrt(note.pitches.length);
  const shape = new GainNode(ctx, { gain: 0 });
  const attack = Math.min(struck ? 0.002 : note.slidInto ? 0.04 : note.short ? 0.008 : Math.max(0.004, note.attack), hold / 2);
  const peak = level * db(note.accent);
  shape.gain.setValueAtTime(0, start);
  shape.gain.linearRampToValueAtTime(peak, Math.max(start + attack, beat));
  shape.gain.setTargetAtTime(level, Math.max(start + attack, beat), 0.07);
  shape.gain.setTargetAtTime(0, off, release / 3);

  let tail: AudioNode = source;
  for (const filter of placeFilters(ctx, note, pitch)) tail = tail.connect(filter);
  if (note.tremolo) {
    const flutter = new GainNode(ctx);
    const steps = Math.max(12, Math.round((hold + lead) * 160));
    flutter.gain.setValueCurveAtTime(curve(steps, (x) => 0.12 + 0.88 * Math.abs(Math.sin(Math.PI * 13.5 * x * (hold + lead))) ** 0.7), start, hold + lead);
    tail = tail.connect(flutter);
  }
  tail.connect(shape).connect(out);
  source.start(start, offset);
  source.stop(off + release * 2);
}

/**
 * A recorded note lasts two to four seconds; a written one may last ten. Extend
 * it by cross-fading a stretch of its steady tone back onto itself.
 */
export function sustain(samples: Float32Array, sampleRate: number, r: Pick<Recording, "speaks" | "until">, seconds: number): Float32Array {
  const needed = Math.ceil(seconds * sampleRate);
  const from = Math.round((r.speaks + 0.25 * (r.until - r.speaks)) * sampleRate);
  const to = Math.min(samples.length, Math.round((r.until - 0.15) * sampleRate));
  if (needed <= to || to - from < 0.25 * sampleRate) return samples;
  const fade = Math.round(0.35 * (to - from));
  const step = to - from - fade;
  const out = new Float32Array(needed);
  out.set(samples.subarray(0, to));
  for (let at = to - fade; at < needed; at += step)
    for (let i = 0; i < to - from && at + i < needed; i++) {
      const x = Math.min(1, i / fade);
      // Equal power: the two stretches are not in phase, so their energies add.
      out[at + i] = (i < fade ? out[at + i]! * Math.cos((x * Math.PI) / 2) : 0) + samples[from + i]! * Math.sin((x * Math.PI) / 2);
    }
  return out;
}

export interface Playing {
  /** When the piece's first moment falls, on the context's clock. */
  zero: number;
  seconds: number;
  out: GainNode;
}

export async function prepare(performance: Performance, bank: StringBank) {
  const parts = performance.voices.map((voice) => cast(voice, bank));
  const longest = new Map<Recording, number>();
  for (const { note, pitch, recording } of parts.flat()) {
    const speed = 2 ** ((Math.max(pitch, note.slideTo ?? pitch) + (note.trill ? 1 : 0) - recording.midi) / 12);
    const needed = note.plucked || note.place === "legno" ? 0 : recording.speaks + (note.hold + EARLIEST + 3 * note.release) * speed;
    longest.set(recording, Math.max(longest.get(recording) ?? 0, needed));
  }
  const buffers = new Map(await Promise.all([...longest].map(async ([recording, needed]) => {
    const buffer = await bank.load(recording.file);
    const samples = buffer.getChannelData(0);
    const held = sustain(samples, buffer.sampleRate, recording, needed);
    if (held === samples) return [recording.file, buffer] as const;
    const longer = new AudioBuffer({ length: held.length, sampleRate: buffer.sampleRate });
    longer.getChannelData(0).set(held);
    return [recording.file, longer] as const;
  })));
  return { performance, parts, buffers, files: [...buffers.keys()] };
}

export function play(ctx: BaseAudioContext, ready: Awaited<ReturnType<typeof prepare>>, options: { zero?: number; wet?: number } = {}): Playing {
  const { performance, parts, buffers } = ready;
  const zero = options.zero ?? ctx.currentTime + 0.12;
  const out = new GainNode(ctx, { gain: 0.6 });
  const limiter = new DynamicsCompressorNode(ctx, { threshold: -6, ratio: 20, knee: 3, attack: 0.003, release: 0.12 });
  const { input } = buildRoom(ctx, limiter, { settings: { ...ROOM, wet: options.wet ?? ROOM.wet } });
  out.connect(input);
  // The limiter lets a few milliseconds of an attack through; round those off below full scale.
  const ceiling = new WaveShaperNode(ctx, { oversample: "4x", curve: curve(1025, (x) => 0.95 * Math.tanh((2 * x - 1) / 0.95)) });
  limiter.connect(ceiling).connect(ctx.destination);

  const across = parts.length > 1 ? parts.map((_, i) => -0.55 + (1.1 * i) / (parts.length - 1)) : [0];
  parts.forEach((voice, v) => {
    const bus = new GainNode(ctx);
    const points = performance.voices[v]!.loudness;
    bus.gain.setValueAtTime(db(points[0]![1]), 0);
    for (const [t, level] of points) bus.gain.exponentialRampToValueAtTime(db(level), Math.max(0, zero + t));
    bus.connect(new StereoPannerNode(ctx, { pan: across[v]! })).connect(out);
    for (const part of voice) playPart(ctx, bus, part, buffers.get(part.recording.file)!, zero);
  });
  return { zero, seconds: performance.seconds, out };
}
