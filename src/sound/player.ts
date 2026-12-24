/**
 * @file The transport: plays a list of sounds, and always knows where it is.
 *
 * Nothing is rendered ahead. Sounds are handed to the audio clock a moment before
 * they are due, so a muted voice, a new tempo or another instrument is heard at
 * once, and playing starts as soon as the first notes have arrived. The music
 * waits for a recording that is late rather than leave a hole.
 *
 * Positions are seconds of music at the written tempo.
 */
import type { Sound } from "../score/sounds.js";
import { DRUMS } from "./gm.js";
import { levelOf } from "./level.js";
import { loadAll, type Samples } from "./samples.js";
import { chair, seats } from "./seats.js";
import { strike, type Struck } from "./strike.js";

export interface Piece {
  sounds: Sound[];
  begins: number;
  seconds: number;
}

export interface Loop {
  from: number;
  to: number;
}

/** `loading`: it will play as soon as the first sounds are here. */
export type PlayerEvent = "loading" | "playing" | "paused" | "finished" | "failed";

/** How far ahead sounds are handed over. A page in the background is woken once a second. */
const AHEAD = 0.25;
const AHEAD_HIDDEN = 2.5;
const TICK_MS = 60;
/** This much music must be here before the first note. */
const READY = 1.5;
/** Time enough to hand over the first notes; more would be heard as a slow button. */
const SOON = 0.01;
const HUSH = 0.03;

export interface PlayerHost {
  context(): AudioContext;
  output(ctx: AudioContext): AudioNode;
  samples: Samples;
  on(event: PlayerEvent, error?: unknown): void;
  hidden?(): boolean;
  /** How loud everything that sounds is to be: the level of the piece. Said when a piece comes or begins, never while it plays. */
  level?(gain: number): void;
}

export class Player {
  private piece: Piece = { sounds: [], begins: 0, seconds: 0 };
  private gain = 1;
  private found: Piece | null = null;
  /** The sound that the music waits for, or did last. */
  private late: Sound | null = null;
  private rest = 0;
  private going = false;
  private loading = false;
  /** From `when` on the audio clock, the music is at `at`. A short loop has several turns queued. */
  private runs: { when: number; at: number }[] = [];
  private next = 0;
  private struck: Struck[] = [];
  private timer: ReturnType<typeof setInterval> | undefined;
  private pace = 1;
  private turn: Loop | null = null;
  private readonly muted = new Set<number>();
  private readonly buses = new Map<number, { level: GainNode; seat: StereoPannerNode }>();
  private seats = new Map<number, number>();
  /** Bumped by whatever makes an earlier "play once it is loaded" out of date. */
  private wish = 0;
  /** Notes asked for one at a time; only the latest is worth hearing late. */
  private asked = 0;

  constructor(private readonly host: PlayerHost) {}

  get playing(): boolean { return this.going; }
  get rate(): number { return this.pace; }
  get loop(): Loop | null { return this.turn; }

  /** Where the listener is. While a recording is late, the music stands at the note it waits for. */
  get position(): number {
    if (!this.going) return this.rest;
    const now = this.host.context().currentTime;
    const run = this.runs.findLast((r) => r.when <= now) ?? this.runs[0];
    if (!run) return this.rest;
    const at = Math.max(run.at, run.at + (now - run.when) * this.pace);
    const waiting = run === this.runs.at(-1) ? this.piece.sounds[this.next]?.at ?? Infinity : Infinity;
    return Math.min(at, Math.max(run.at, waiting), Math.max(run.at, this.end));
  }

  /** Another piece, or the same one arranged differently. Music that is playing carries on from where it was. */
  load(piece: Piece, position = this.position): void {
    const was = this.going || this.loading;
    this.silence();
    this.piece = piece;
    this.seats = seats(piece.sounds);
    for (const [voice, { seat }] of this.buses) seat.pan.value = this.seats.get(voice) ?? 0;
    this.turn = null;
    this.rest = Math.min(Math.max(position, piece.begins), piece.seconds);
    // Whoever changes a bar while it plays does not want the rest of it louder or softer.
    if (was) void this.go();
    else this.find();
  }

  /** The gain of the piece as a whole, as it is heard now. */
  get level(): number { return this.gain; }
  private find(): void {
    if (this.found === this.piece) return;
    this.found = this.piece;
    this.host.level?.((this.gain = levelOf(this.piece)));
  }

  /** Fetch what the piece needs, in the order it is needed, so that a later press plays at once. */
  async preload(until = Infinity): Promise<void> {
    const { sounds } = this.piece;
    await loadAll(this.host.samples, sounds.filter((s) => s.at < until));
  }

  /** Play was asked for, and its first sounds are not here yet. */
  get waiting(): boolean { return this.loading; }

  /** Resolves when `sounds` could take over from where the music is by then, without a gap. */
  async ready(sounds: Sound[], samples: Pick<Samples, "get" | "load"> = this.host.samples): Promise<void> {
    for (let asked = false; ; asked = true) {
      const at = this.position;
      const coming = sounds.filter((s) => s.at + s.hold > at && s.at < at + 2 * READY && !samples.get(s.program, s.pitch, s));
      if (!coming.length) return;
      if (!asked) this.host.samples.anew();
      await loadAll(samples, coming);
    }
  }

  /** What plays already goes on where it is. */
  async play(): Promise<void> {
    if (this.going) return;
    if (!this.loading) this.find();
    await this.go();
  }

  /** Ask for what is wanted from here on, before all that was asked for elsewhere. Resolves when the music could begin. */
  private fetch(from: number): Promise<void> {
    const { samples } = this.host, { sounds } = this.piece;
    samples.anew();
    const soon = loadAll(samples, sounds.filter((s) => s.at + s.hold > from && s.at < from + READY));
    // The rest is on its way too; whoever needs one of them will wait for it.
    loadAll(samples, sounds.filter((s) => s.at >= from + READY)).catch(() => {});
    return soon;
  }

  private async go(): Promise<void> {
    const wish = ++this.wish;
    const { sounds, begins, seconds } = this.piece;
    if (!sounds.length) return;
    if (this.rest >= seconds - 1e-3) this.rest = this.turn?.from ?? begins;
    const first = this.rest;
    const opening = sounds.filter((s) => s.at + s.hold > first && s.at < first + READY);
    if (opening.some((s) => !this.host.samples.get(s.program, s.pitch, s))) {
      this.loading = true;
      this.host.on("loading");
    }
    try {
      await this.fetch(first);
    } catch (error) {
      if (wish === this.wish) this.fail(error);
      return;
    }
    if (wish !== this.wish) return;
    this.loading = false;
    this.going = true;
    this.start(this.rest);
    this.timer = setInterval(() => this.tick(), TICK_MS);
    this.host.on("playing");
  }

  pause(): void {
    this.wish++;
    if (!this.going && !this.loading) return;
    this.rest = this.position;
    this.silence();
    this.host.on("paused");
  }

  seek(to: number): void {
    const at = Math.min(Math.max(to, this.piece.begins), this.piece.seconds);
    if (!this.going) return void (this.rest = at);
    this.hush();
    this.start(at);
  }

  setRate(rate: number): void {
    const at = this.position;
    this.pace = rate;
    if (!this.going) return;
    // What is ringing rings on; what was about to sound is asked for again.
    this.recall();
    this.begin(at);
  }

  setLoop(loop: Loop | null): void {
    const at = this.position;
    this.turn = loop;
    if (!this.going) return;
    this.recall();
    this.begin(at);
  }

  mute(voice: number, off: boolean): void {
    if (off) this.muted.add(voice);
    else this.muted.delete(voice);
    const bus = this.buses.get(voice);
    bus?.level.gain.setTargetAtTime(off ? 0 : 1, this.host.context().currentTime, 0.015);
  }

  /** Sound one written note, once, without moving the music. */
  async hear(id: number): Promise<void> {
    const first = this.piece.sounds.find((s) => s.id === id);
    if (!first) return;
    // The first time round only, if it is repeated.
    const again = this.piece.sounds.find((s) => s.id === id && s.at > first.at + first.hold + 2);
    const mine = this.piece.sounds.filter((s) => s.id === id && s.voice === first.voice && (!again || s.at < again.at));
    const wish = this.wish;
    const asked = ++this.asked;
    this.host.samples.anew();
    await loadAll(this.host.samples, mine);
    // Another note, Play or Stop meanwhile: nobody is waiting for this one.
    if (wish !== this.wish || asked !== this.asked) return;
    const ctx = this.host.context();
    const zero = ctx.currentTime + 0.005 - first.at;
    this.hush();
    for (const sound of mine) this.sound(ctx, this.host.output(ctx), sound, zero + sound.at);
  }

  /** Stop everything and let go of the audio graph. */
  dispose(): void {
    this.wish++;
    this.silence();
    for (const { seat } of this.buses.values()) seat.disconnect();
    this.buses.clear();
  }

  // ---------------------------------------------------------------------------

  private bus(ctx: AudioContext, voice: number): GainNode {
    let bus = this.buses.get(voice);
    if (!bus) {
      bus = { level: ctx.createGain(), seat: chair(ctx, this.seats.get(voice) ?? 0, this.host.output(ctx)) };
      bus.level.gain.value = this.muted.has(voice) ? 0 : 1;
      bus.level.connect(bus.seat);
      this.buses.set(voice, bus);
    }
    return bus.level;
  }

  private sound(ctx: AudioContext, out: AudioNode, sound: Sound, when: number, options?: Parameters<typeof strike>[5]): void {
    const sample = this.host.samples.get(sound.program, sound.pitch, sound);
    if (!sample) return;
    const struck = strike(ctx, out, sample, sound, when, options);
    struck.source.onended = () => {
      struck.gain.disconnect();
      this.struck = this.struck.filter((s) => s !== struck);
    };
    this.struck.push(struck);
  }

  /** The end of what is being played: the loop's, or the piece's. */
  private get end(): number { return this.turn ? this.turn.to : this.piece.seconds; }

  /** Pick the music up at `at`, with the notes that are already sounding there. */
  private start(at: number): void {
    const ctx = this.host.context();
    const when = ctx.currentTime + SOON;
    for (const sound of this.piece.sounds) {
      if (sound.at >= at) break;
      if (sound.at + sound.hold > at + 0.03 && sound.program !== DRUMS)
        this.sound(ctx, this.bus(ctx, sound.voice), sound, when, { rate: this.pace, elapsed: at - sound.at });
    }
    this.begin(at, when);
  }

  private begin(at: number, when = this.host.context().currentTime + SOON): void {
    this.runs = [{ when, at }];
    this.next = this.firstFrom(at);
    this.tick();
  }

  private firstFrom(at: number): number {
    const i = this.piece.sounds.findIndex((s) => s.at >= at - 1e-6);
    return i < 0 ? this.piece.sounds.length : i;
  }

  private tick(): void {
    if (!this.going) return;
    const ctx = this.host.context();
    const horizon = ctx.currentTime + (this.host.hidden?.() ? AHEAD_HIDDEN : AHEAD);
    const { sounds } = this.piece;
    for (;;) {
      const run = this.runs.at(-1)!;
      const sound = sounds[this.next];
      const timeOf = (at: number) => run.when + (at - run.at) / this.pace;
      if (!sound || sound.at >= this.end - 1e-6) {
        const over = timeOf(this.end);
        if (over > horizon) return;
        if (this.turn && this.turn.to - this.turn.from > 0.05) {
          this.runs.push({ when: Math.max(over, ctx.currentTime), at: this.turn.from });
          this.runs.splice(0, Math.max(0, this.runs.findLastIndex((r) => r.when <= ctx.currentTime)));
          this.next = this.firstFrom(this.turn.from);
          continue;
        }
        if (ctx.currentTime < over) return;
        this.going = false;
        clearInterval(this.timer);
        this.rest = this.piece.seconds; // what still rings is left to ring
        this.host.on("finished");
        return;
      }
      const when = timeOf(sound.at);
      if (when > horizon) return;
      if (!this.host.samples.get(sound.program, sound.pitch, sound)) {
        // Late. Ask again (it may have failed), and hold the music here until it comes. Whoever went elsewhere wants what is there.
        if (this.late !== sound) this.fetch((this.late = sound).at).catch(() => {});
        this.host.samples.load(sound.program, sound.pitch, sound).catch((error) => {
          if (this.going && this.piece.sounds[this.next] === sound) this.fail(error);
        });
        return;
      }
      if (when < ctx.currentTime - 0.01) {
        this.runs = [{ when: ctx.currentTime + SOON, at: sound.at }];
        continue;
      }
      this.sound(ctx, this.bus(ctx, sound.voice), sound, Math.max(when, ctx.currentTime), {
        rate: this.pace, ...(this.turn && sound.at < this.turn.to ? { until: this.turn.to - sound.at } : {}),
      });
      this.next += 1;
    }
  }

  private fail(error: unknown): void {
    if (this.going) this.rest = this.position;
    this.silence();
    this.host.on("failed", error);
  }

  private silence(): void {
    this.going = this.loading = false;
    clearInterval(this.timer);
    this.hush();
  }

  /** Take back what has not started yet. */
  private recall(): void {
    const now = this.host.context().currentTime;
    for (const { source, gain, when } of this.struck) {
      if (when <= now) continue;
      gain.disconnect();
      source.stop();
    }
    this.struck = this.struck.filter((s) => s.when <= now);
  }

  private hush(): void {
    this.recall();
    if (!this.struck.length) return;
    const now = this.host.context().currentTime;
    for (const { source, gain } of this.struck) {
      const level = gain.gain.value;
      gain.gain.cancelScheduledValues(now);
      gain.gain.setValueAtTime(level, now);
      gain.gain.linearRampToValueAtTime(0, now + HUSH);
      source.stop(now + HUSH);
    }
  }
}
