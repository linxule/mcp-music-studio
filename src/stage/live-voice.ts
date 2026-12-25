/**
 * @file Playing along: notes that sound while held, several at once, from the
 * same recordings the score plays.
 *
 * - Holds are counted per pitch. The same note held from two places (a letter and
 *   the mouse, two overlapping rows) sounds until the last of them lets go; a new
 *   press strikes it again.
 * - A recording not here yet is fetched first. A press let go before it arrives
 *   still sounds, briefly, if it comes within a second.
 */
import { loadAll, type Samples } from "../sound/samples";
import { strike, type Struck } from "../sound/strike";

/** How long a let-go note takes to fade, about as a piano's damper does. */
export const RELEASE_S = 0.25;
const LATE_MS = 1000;
const LATE_HOLD_S = 0.15;
const RESTRIKE_S = 0.03;
/** General MIDI velocity that counts as an ordinary note. */
const ORDINARY = 96;
/** Recordings fade by themselves long before this. */
const HELD_S = 60;

interface Key {
  holds: number;
  /** The latest press; a recording that arrives for an older one is dropped. */
  press: number;
  sounding?: Struck;
}

export interface LiveVoiceHost {
  /** Asked when a note begins to sound: its clock has to go by then. */
  context(): AudioContext;
  output(ctx: AudioContext): AudioNode;
  samples: Samples;
}

export class LiveVoice {
  private readonly keys = new Map<string, Key>();
  private presses = 0;

  constructor(private readonly host: LiveVoiceHost) {}

  /** Fetch a range ahead of presses. It stays until there is another. */
  async preload(program: number, low: number, high: number): Promise<void> {
    const pitches = Array.from({ length: Math.max(0, Math.round(high) - Math.round(low) + 1) }, (_, i) => Math.round(low) + i);
    const needed = this.host.samples.need(this);
    // One at a time, so that a note nobody has does not keep the others from being asked for again.
    await Promise.allSettled(pitches.map((pitch) => loadAll(this.host.samples, [{ program, pitch }], needed)));
  }

  /** Press. Every noteOn wants one noteOff. */
  noteOn(program: number, pitch: number, velocity = 90): void {
    const id = `${program}:${pitch}`;
    const key = this.keys.get(id) ?? { holds: 0, press: 0 };
    this.keys.set(id, key);
    key.holds++;
    const press = (key.press = ++this.presses);
    const pressed = performance.now();
    const play = () => {
      const sample = this.host.samples.get(program, pitch);
      if (!sample || key.press !== press) return;
      const late = key.holds === 0;
      if (late && performance.now() - pressed > LATE_MS) return;
      const ctx = this.host.context();
      this.fade(key.sounding, RESTRIKE_S);
      const gain = velocity / ORDINARY;
      const struck = strike(ctx, this.host.output(ctx), sample, { pitch, hold: late ? LATE_HOLD_S : HELD_S, release: RELEASE_S, gain, fades: gain }, ctx.currentTime);
      if (!late) key.sounding = struck;
      struck.source.onended = () => {
        struck.gain.disconnect();
        if (key.sounding === struck) key.sounding = undefined;
      };
    };
    if (this.host.samples.get(program, pitch)) play();
    else loadAll(this.host.samples, [{ program, pitch }]).then(play, () => {});
  }

  noteOff(program: number, pitch: number): void {
    const key = this.keys.get(`${program}:${pitch}`);
    if (!key || key.holds === 0 || --key.holds > 0) return;
    this.fade(key.sounding, RELEASE_S);
    key.sounding = undefined;
  }

  allOff(): void {
    for (const key of this.keys.values()) {
      key.press = 0;
      this.fade(key.sounding, RESTRIKE_S);
    }
    this.keys.clear();
  }

  private fade(struck: Struck | undefined, seconds: number): void {
    if (!struck) return;
    const now = this.host.context().currentTime;
    const { gain } = struck.gain;
    const level = gain.value;
    gain.cancelScheduledValues(now);
    gain.setValueAtTime(level, now);
    gain.linearRampToValueAtTime(0, now + seconds);
    struck.source.stop(now + seconds);
  }
}
