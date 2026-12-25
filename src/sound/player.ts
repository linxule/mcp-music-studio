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
import { everyWhile, goes, type Sight } from "../at-rest.js";
import type { Sound } from "../score/sounds.js";
import { DRUMS } from "./gm.js";
import { levelOf } from "./level.js";
import { loadAll, type Loads, type Samples } from "./samples.js";
import { chair, chairKey, seats } from "./seats.js";
import { strike, type Struck } from "./strike.js";

export interface Piece {
  /** In the order in which they begin. */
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

/** How far ahead sounds are handed over. A page that nobody sees is woken once a second. */
const AHEAD = 0.25;
const AHEAD_AWAY = 2.5;
const TICK_MS = 60;
/** This much music must be here before the first note. */
const READY = 1.5;
/** This much is here as samples while it plays, and where Play would begin. It is asked for again every second. */
const AT_HAND = 5, ASK_SECONDS = 1;
/** Time enough to hand over the first notes; more would be heard as a slow button. */
const SOON = 0.01;
const HUSH = 0.03;

export interface PlayerHost {
  context(): AudioContext;
  output(ctx: AudioContext): AudioNode;
  samples: Samples;
  on(event: PlayerEvent, error?: unknown): void;
  sight?: Sight;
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
  private stop: (() => void) | undefined;
  private pace = 1;
  private turn: Loop | null = null;
  private readonly muted = new Set<number>();
  private readonly buses = new Map<string, { voice: number; level: GainNode; seat: StereoPannerNode }>();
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
    for (const { voice, seat } of this.buses.values()) seat.pan.value = this.seats.get(voice) ?? 0;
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

  /** It has been played to its end, or somebody has gone there. */
  get over(): boolean { return !this.going && this.rest >= this.piece.seconds - 1e-3; }
  /** Where Play begins: where it was stopped, or after the end from the beginning. */
  private get first(): number { return this.over ? this.turn?.from ?? this.piece.begins : this.rest; }

  /** What sounds in so many seconds from `at` on, round the loop as well. */
  private soon(at: number, seconds: number): Sound[] {
    const { turn, end, piece: { sounds } } = this, over = at + seconds - end;
    const between = (from: number, to: number) => sounds.filter((s) => s.at + s.hold > from && s.at < to);
    return [...between(at, Math.min(end, at + seconds)), ...(turn && over > 0 ? between(turn.from, Math.min(end, turn.from + over)) : [])];
  }

  private askAgain = 0;
  /** What is heard next is here then, and stays. More of the piece need not be here as samples. */
  async preload(): Promise<void> {
    const { samples } = this.host;
    if (this.going) this.askAgain = this.host.context().currentTime + ASK_SECONDS;
    await loadAll(samples, this.soon(this.going ? this.position : this.first, AT_HAND * this.pace), samples.need(this));
  }

  /** Play was asked for, and its first sounds are not here yet. */
  get waiting(): boolean { return this.loading; }

  /** Resolves when `sounds` could take over from where the music is by then, without a gap. */
  async ready(sounds: Sound[], samples: Loads = this.host.samples): Promise<void> {
    const who = {};
    try {
      for (let asked = false; ; asked = true) {
        // All of them are needed, those that are here as well: or one would drive out the other.
        const at = this.position, needed = samples.need(who);
        const coming = sounds.filter((s) => s.at + s.hold > at && s.at < at + 2 * READY && needed(s) && !samples.get(s.program, s.pitch, s));
        if (!coming.length) return;
        if (!asked) this.host.samples.anew();
        await loadAll(samples, coming, needed);
      }
    } finally {
      setTimeout(() => samples.leave(who)); // when they have taken over
    }
  }

  /** What plays already goes on where it is. */
  async play(): Promise<void> {
    if (this.going) return;
    if (!this.loading) this.find();
    await this.go();
  }

  /** Ask for what is wanted from here on, before all that was asked for elsewhere: the music begins, or goes on somewhere else or in another sound. Resolves when it could. */
  fetch(from = this.position): Promise<void> {
    const { samples } = this.host;
    samples.anew();
    const ready = loadAll(samples, this.soon(from, READY));
    this.preload().catch(() => {}); // what fails is said when it is due
    // The files of the rest too, as soon as the music is heard.
    const { wish } = this;
    void goes(this.host.context()).then(() => { if (wish === this.wish) this.host.samples.ahead(this.piece.sounds.filter((s) => s.at >= from)); });
    return ready;
  }

  private canBegin(at: number): boolean { return this.soon(at, READY).every((s) => this.host.samples.get(s.program, s.pitch, s)); }

  private async go(): Promise<void> {
    const wish = ++this.wish;
    if (!this.piece.sounds.length) return;
    const first = (this.rest = this.first);
    if (!this.canBegin(first)) {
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
    this.asked++; // a note that was clicked meanwhile would silence it
    this.start(this.rest);
    this.stop = everyWhile(this.host.context(), () => this.tick(), TICK_MS, this.host.sight);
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
    if (!this.going && !this.loading) return void (this.rest = at);
    if (this.going && this.canBegin(at)) {
      this.hush();
      return this.start(at);
    }
    // What sounds there is not all here: it begins as it does with Play.
    this.silence();
    this.rest = at;
    void this.go();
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
    for (const bus of this.buses.values()) if (bus.voice === voice) bus.level.gain.setTargetAtTime(off ? 0 : 1, this.host.context().currentTime, 0.015);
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
    for (const sound of mine) this.sound(ctx, sound, zero + sound.at, {}, this.host.output(ctx));
  }

  /** Stop everything and let go of the audio graph. */
  dispose(): void {
    this.wish++;
    this.silence();
    for (const { seat } of this.buses.values()) seat.disconnect();
    this.buses.clear();
  }

  // ---------------------------------------------------------------------------

  private bus(ctx: AudioContext, voice: number, recording: AudioBuffer): GainNode {
    const key = chairKey(voice, recording);
    let bus = this.buses.get(key);
    if (!bus) {
      bus = { voice, level: ctx.createGain(), seat: chair(ctx, this.seats.get(voice) ?? 0, this.host.output(ctx)) };
      bus.level.gain.value = this.muted.has(voice) ? 0 : 1;
      bus.level.connect(bus.seat);
      this.buses.set(key, bus);
    }
    return bus.level;
  }

  private sound(ctx: AudioContext, sound: Sound, when: number, options?: Parameters<typeof strike>[5], out?: AudioNode): void {
    const sample = this.host.samples.get(sound.program, sound.pitch, sound);
    if (!sample) return;
    const struck = strike(ctx, out ?? this.bus(ctx, sound.voice, sample.buffer), sample, sound, when, options);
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
        this.sound(ctx, sound, when, { rate: this.pace, elapsed: at - sound.at });
    }
    this.begin(at, when);
  }

  private begin(at: number, when = this.host.context().currentTime + SOON): void {
    this.runs = [{ when, at }];
    this.next = this.firstFrom(at);
    this.askAgain = 0;
    this.tick();
  }

  private firstFrom(at: number): number {
    const i = this.piece.sounds.findIndex((s) => s.at >= at - 1e-6);
    return i < 0 ? this.piece.sounds.length : i;
  }

  private tick(): void {
    if (!this.going) return;
    const ctx = this.host.context();
    if (ctx.currentTime >= this.askAgain) this.preload().catch(() => {});
    const horizon = ctx.currentTime + (this.host.sight?.away ? AHEAD_AWAY : AHEAD);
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
        this.stop?.();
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
      this.sound(ctx, sound, Math.max(when, ctx.currentTime), {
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
    this.stop?.();
    this.hush();
  }

  /** Take back what has not started yet. */
  private recall(): void {
    // A score that has just come has struck nothing, and is shown before there is a clock: the first in a browser takes a fifth of a second.
    if (!this.struck.length) return;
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
