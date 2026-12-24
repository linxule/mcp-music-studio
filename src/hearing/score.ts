/**
 * @file A score as something to listen to: its parts, bars and notes in seconds, and its sound a
 * few seconds at a time, whole and part by part, in one go of the browser's own offline renderer.
 */
import type { Performance } from "../score/perform.js";
import { ZERO, add, compare, sub, toNumber, type Ratio } from "../score/ratio.js";
import type { Score } from "../score/read.js";
import type { Sound } from "../score/sounds.js";
import { unroll } from "../score/unroll.js";
import { ROOM, buildRoom } from "../room-reverb.js";
import { loadAll, type Samples } from "../sound/samples.js";
import { seats } from "../sound/seats.js";
import { ceiling } from "../sound/ceiling.js";
import { levelOf } from "../sound/level.js";
import { strike } from "../sound/strike.js";
import type { Bars, Written } from "./heard.js";

export interface Playable { score: Score; performance: Performance; sounds: readonly Sound[] }

/** When each bar begins as the music is played, with the number it has on the page: a pickup is 0. Seconds from the first sound. */
export function barsOf({ score, performance }: Pick<Playable, "score" | "performance">): Bars {
  const bars = score.voices.reduce<Score["voices"][number]["bars"]>((most, { bars }) => (bars.length > most.length ? bars : most), []);
  const pickup = bars.length > 1 && bars[0]!.meter !== null && compare(bars[0]!.length, bars[0]!.meter) < 0;
  const seconds = (at: Ratio) => {
    const whole = toNumber(at), pace = performance.tempo.findLast((t) => t.whole <= whole + 1e-9) ?? performance.tempo[0]!;
    return pace.seconds + (whole - pace.whole) * pace.secondsPerWhole - performance.begins;
  };
  const [at, numbers]: [number[], number[]] = [[], []];
  let whole = ZERO;
  for (const { from, to } of unroll(score)) {
    for (const bar of bars) if (compare(bar.at, from) >= 0 && compare(bar.at, to) < 0) {
      at.push(seconds(add(whole, sub(bar.at, from))));
      numbers.push(bar.index + (pickup ? 0 : 1));
    }
    whole = add(whole, sub(to, from));
  }
  return { at: [...at, seconds(whole)], numbers };
}

/** A browser renders 32 channels at once: fourteen parts, the whole, and the whole as it goes into the limiter. */
const MOST_PARTS = 14;

/** Which voices are one player, and what they are called. A second line is played by the one whose voice it is in; where there are too many players, the last ones are one. */
export function partsOf({ voices }: Performance): { name: string; voices: Set<number> }[] {
  const parts = new Map<number, { name: string; voices: Set<number> }>();
  const taken = new Set<string>();
  voices.forEach((voice, v) => {
    const player = voice.over ?? v;
    const part = parts.get(player);
    if (part) return void part.voices.add(v);
    const called = voices[player]!.name || voices[player]!.band || `voice ${player + 1}`;
    let name = called;
    for (let n = 2; taken.has(name); n++) name = `${called} ${n}`;
    taken.add(name);
    parts.set(player, { name, voices: new Set([v]) });
  });
  const all = [...parts.values()], more = all.splice(all.length > MOST_PARTS ? MOST_PARTS - 1 : all.length);
  return more.length ? [...all, { name: `${more.length} more`, voices: new Set(more.flatMap((part) => [...part.voices])) }] : all;
}

export function notesOf({ performance, sounds }: Playable): Written[] {
  const names = new Map(partsOf(performance).flatMap(({ name, voices }) => [...voices].map((v) => [v, name] as const)));
  return sounds.map(({ at, hold, release, pitch, voice, gain, id, program, plucked }) => ({ at: at - performance.begins, until: at - performance.begins + hold, rings: release, pitch: program === 128 ? null : pitch, part: names.get(voice) ?? `voice ${voice}`, gain, id, once: true, sound: plucked ? `${program} plucked` : program }));
}

/** Seconds rendered at a time, of all parts together: enough to be quick, few enough for a phone's memory (some 25 MB). */
const PIECES = 60;
/** Music before it that is rendered too and thrown away, so that what still rings is there. */
const BEFORE = 2.5;
/** Silence before the first note, thrown away too: the browser's limiter begins shut, and takes 13 dB from whatever comes in its first tenth of a second. */
const WAKES = 0.3;
/** One slice goes over into the next for this long: a note that rings across is not in quite the same place in both. */
const OVER = 0.04;
/** No limiter gives anything out later than this. */
const LATEST = 0.01;
export const RATE = 44100;

/** Two channels of the whole as it is heard, and two of each part in front of room and limiter. */
export interface Slice { mix: [Float32Array, Float32Array]; before: [Float32Array, Float32Array]; parts: [Float32Array, Float32Array][] }

/** Seconds from the first sound to where the last one has died away. */
export const secondsOf = ({ performance: { begins, seconds }, sounds }: Pick<Playable, "performance" | "sounds">, room = true): number =>
  sounds.reduce((last, s) => Math.max(last, s.at + s.hold + s.release - begins), seconds - begins) + (room ? ROOM.seconds : 0.1);

/** The sound of a score from the first note to where the last one has died away, slice after slice. */
export async function* soundOf({ performance, sounds }: Pick<Playable, "performance" | "sounds">, samples: Samples, { room = true, signal }: { room?: boolean; signal?: AbortSignal } = {}): AsyncGenerator<Slice> {
  const { begins } = performance, parts = partsOf(performance), level = levelOf({ sounds, begins });
  await loadAll(samples, sounds);
  const ends = secondsOf({ performance, sounds }, room);
  const chairs = seats(sounds), partAt = new Map(parts.flatMap(({ voices }, p) => [...voices].map((v) => [v, p] as const)));
  const over = Math.round(OVER * RATE), piece = Math.min(12, PIECES / (parts.length + 1));
  /** The end of the slice before, one stretch for each channel. */
  let past: Float32Array[] | null = null;
  for (let from = 0; from < ends; from += piece) {
    if (signal?.aborted) return;
    const start = from ? Math.max(0, from - BEFORE) : -WAKES, next = Math.min(ends, from + piece), to = next + OVER;
    const pairs = parts.length + 2, ctx = new OfflineAudioContext(2 * pairs, Math.ceil((to - start + LATEST) * RATE), RATE);
    const merge = ctx.createChannelMerger(2 * pairs);
    merge.connect(ctx.destination);
    const into = (node: AudioNode, pair: number) => { const split = ctx.createChannelSplitter(2); node.connect(split); split.connect(merge, 0, 2 * pair); split.connect(merge, 1, 2 * pair + 1); };
    const limiter = ceiling(ctx);
    limiter.input.gain.value = level;
    limiter.output.disconnect();
    into(limiter.output, 0);
    into(limiter.input, pairs - 1);
    const whole = buildRoom(ctx, limiter.input, { enabled: room }).input;
    const seated = new Map<number, StereoPannerNode>();
    const places = parts.map((_, p) => {
      const [place, heard] = [ctx.createGain(), ctx.createGain()];
      place.channelCount = 2;
      place.channelCountMode = "explicit";
      place.connect(whole);
      // As loud as it is in the whole.
      heard.gain.value = level;
      into(place.connect(heard) as GainNode, p + 1);
      return place;
    });
    const placeOf = (voice: number) => {
      let seat = seated.get(voice);
      // Everybody has a chair, in the middle too: past the panner a voice would be 3 dB louder than the others.
      if (!seat) { seated.set(voice, (seat = ctx.createStereoPanner())); seat.pan.value = chairs.get(voice) ?? 0; seat.connect(places[partAt.get(voice) ?? 0]!); }
      return seat;
    };
    for (const sound of sounds) {
      const at = sound.at - begins;
      if (at >= to || at + sound.hold + sound.release <= start) continue;
      const elapsed = Math.max(0, start - at);
      // A drum that was struck before has no middle to begin in, and has died away before anybody listens.
      if (elapsed > 0 && (sound.program === 128 || elapsed >= sound.hold)) continue;
      strike(ctx, placeOf(sound.voice), samples.get(sound.program, sound.pitch, sound)!, sound, at - start + elapsed, { elapsed });
    }
    const buffer = await ctx.startRendering();
    const cut = Math.round((from - start) * RATE), length = Math.round((next - from) * RATE), before = past, after: Float32Array[] = [];
    const channel = (c: number, late: number) => {
      const from = cut + late, x = buffer.getChannelData(c).slice(from, from + length), then = before?.[c];
      if (then) for (let i = 0; i < Math.min(over, x.length); i++) x[i] = then[i]! + ((x[i]! - then[i]!) * i) / over;
      after[c] = buffer.getChannelData(c).slice(from + length, from + length + over);
      return x;
    };
    const pair = (p: number, late = 0): [Float32Array, Float32Array] => [channel(2 * p, late), channel(2 * p + 1, late)];
    past = after;
    // What comes out of the limiter is behind what goes in.
    yield { mix: pair(0, Math.round(limiter.late * RATE)), before: pair(pairs - 1), parts: parts.map((_, p) => pair(p + 1)) };
  }
}
