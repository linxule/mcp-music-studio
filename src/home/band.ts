/**
 * @file Sound for the home page: the same recorded notes the sheet player uses,
 * for a piece played through and for anything you press.
 */
import instrumentNames from "abcjs/src/synth/instrument-index-to-name.js";
import { SOUNDFONTS } from "../music-logic.js";
import { buildRoom } from "../room-reverb.js";

/** [GM program, MIDI pitch, start, seconds, loudness 0–1] */
export type TimedNote = [program: number, pitch: number, start: number, seconds: number, loudness: number];

const NAMES = ["C", "Db", "D", "Eb", "E", "F", "Gb", "G", "Ab", "A", "Bb", "B"];
const RELEASE = 0.22;
const url = (program: number, pitch: number) =>
  `${SOUNDFONTS.default.url}${instrumentNames[program]}-mp3/${NAMES[pitch % 12]}${Math.floor(pitch / 12) - 1}.mp3`;

export class Band {
  private ctx: AudioContext | null = null;
  private out: AudioNode | null = null;
  private readonly files = new Map<string, Promise<ArrayBuffer | null>>();
  private readonly sounds = new Map<string, Promise<AudioBuffer | null>>();
  private readonly held = new Map<string, { source: AudioBufferSourceNode; gain: GainNode }>();
  private playing: { bus: GainNode; zero: number; ends: number } | null = null;
  private wanted = 0;

  /** Fetch notes before anyone asks for them. Needs no permission to make sound. */
  warm(notes: Iterable<readonly [number, number]>): void {
    for (const [program, pitch] of notes) void this.file(program, pitch);
  }

  /** Seconds into the piece, while one is playing. */
  position(): { t: number; running: boolean } {
    if (!this.playing || !this.ctx) return { t: -1, running: false };
    const t = this.ctx.currentTime - this.playing.zero;
    return { t, running: t < this.playing.ends };
  }

  /** Must be called from a press: browsers only open audio inside one. */
  async play(notes: readonly TimedNote[], seconds: number): Promise<boolean> {
    const request = ++this.wanted;
    this.stop();
    this.wanted = request;
    const ctx = this.open();
    // The opening must be there; the rest arrives while it plays.
    const pairs = new Map(notes.map((n) => [`${n[0]}/${n[1]}`, n] as const));
    const opening = [...pairs.values()].filter((n) => n[2] < 2);
    await Promise.all(opening.map((n) => this.sound(n[0], n[1])));
    if (request !== this.wanted) return false;
    const bus = new GainNode(ctx, { gain: 1 });
    bus.connect(this.out!);
    const zero = ctx.currentTime + 0.06;
    this.playing = { bus, zero, ends: seconds };
    for (const [program, pitch, start, length, loudness] of notes)
      void this.sound(program, pitch).then((buffer) => {
        const at = zero + start;
        if (!buffer || this.playing?.bus !== bus || at < ctx.currentTime - 0.05) return;
        this.strike(buffer, bus, at, loudness, program === 128 ? undefined : length);
      });
    return true;
  }

  stop(): void {
    this.wanted++;
    if (!this.playing || !this.ctx) return;
    const { bus } = this.playing;
    bus.gain.setTargetAtTime(0, this.ctx.currentTime, 0.05);
    setTimeout(() => bus.disconnect(), 400);
    this.playing = null;
  }

  async press(program: number, pitch: number, velocity = 90): Promise<void> {
    const key = `${program}/${pitch}`;
    const ctx = this.open();
    const token = { source: null as AudioBufferSourceNode | null };
    this.presses.set(key, token);
    const buffer = await this.sound(program, pitch);
    // A quick tap on a note still loading sounds briefly rather than not at all.
    const letGo = this.presses.get(key) !== token;
    if (!buffer) return;
    const voice = this.strike(buffer, this.out!, ctx.currentTime, velocity / 127, letGo ? 0.25 : undefined);
    if (!letGo) this.held.set(key, voice);
  }
  private readonly presses = new Map<string, object>();

  release(program: number, pitch: number): void {
    const key = `${program}/${pitch}`;
    this.presses.delete(key);
    const voice = this.held.get(key);
    this.held.delete(key);
    if (!voice || !this.ctx || program === 128) return;
    voice.gain.gain.setTargetAtTime(0, this.ctx.currentTime, RELEASE / 3);
    voice.source.stop(this.ctx.currentTime + RELEASE * 2);
  }

  private strike(buffer: AudioBuffer, to: AudioNode, at: number, loudness: number, length?: number) {
    const ctx = this.ctx!;
    const source = new AudioBufferSourceNode(ctx, { buffer });
    const gain = new GainNode(ctx, { gain: 0.15 + 1.1 * loudness });
    source.connect(gain).connect(to);
    source.start(Math.max(at, ctx.currentTime));
    if (length !== undefined) {
      gain.gain.setTargetAtTime(0, at + length, RELEASE / 3);
      source.stop(at + length + RELEASE * 2);
    }
    return { source, gain };
  }

  private open(): AudioContext {
    if (!this.ctx) {
      this.ctx = new AudioContext({ latencyHint: "interactive" });
      const limiter = new DynamicsCompressorNode(this.ctx, { threshold: -10, ratio: 12, attack: 0.003, release: 0.15 });
      limiter.connect(this.ctx.destination);
      this.out = buildRoom(this.ctx, limiter).input;
    }
    if (this.ctx.state !== "running") void this.ctx.resume();
    return this.ctx;
  }

  private file(program: number, pitch: number): Promise<ArrayBuffer | null> {
    const from = url(program, pitch);
    let file = this.files.get(from);
    if (!file) {
      file = fetch(from).then((r) => (r.ok ? r.arrayBuffer() : null)).catch(() => null);
      this.files.set(from, file);
    }
    return file;
  }

  private sound(program: number, pitch: number): Promise<AudioBuffer | null> {
    const from = url(program, pitch);
    let sound = this.sounds.get(from);
    if (!sound) {
      sound = this.file(program, pitch).then((data) => (data ? this.ctx!.decodeAudioData(data.slice(0)) : null)).catch(() => null);
      this.sounds.set(from, sound);
    }
    return sound;
  }
}
