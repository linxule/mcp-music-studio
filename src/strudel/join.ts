/**
 * @file Whoever is late joins in where the music is by then: a page was held up, or a recording took its time. What is held, or goes
 * round for bars, is there from then on, on the beat, and ends when it should; it is only its beginning that nobody heard. A stroke
 * that is missing is hardly noticed, and one beside the beat is: whatever ends by itself is left out.
 */

/** What has less than this to come would be heard as a stroke. */
const LEAST_SECONDS = 0.5;
/** And so would a recording of which nothing comes after that that is a quarter as loud as it has been: what is left of a drum. */
const LEFT = 1 / 4;
/** A source needs to be told a little ahead, or nobody knows with which sample it begins. It is let in so slowly that nobody hears it begin. */
const SOON_SECONDS = 0.02, RISE_SECONDS = 0.1;
/** Drums that are made and not recorded. They end by themselves, whatever the note says. */
const DRUMS = ["sbd", "goabd"];

type Sounding = { data?: { type?: unknown; prebake?: unknown; samples?: unknown; tables?: unknown } };

/**
 * For how long a note of so many seconds is held: all of it, or nothing if it is a stroke, by Strudel's own rule that a note with a
 * decay and no sustain ends in silence. Nothing either for a sound that the code registers itself, which can only begin at its
 * beginning, as does a key that is played by hand (src/pattern/held.ts); nor for a recording whose pitch is bent, for nobody knows how far it is by then.
 */
export function held(sound: Sounding | undefined, { s, decay, sustain, ...value }: Record<string, unknown>, seconds: number): number {
  const { type, prebake, samples, tables } = sound?.data ?? {}, bent = ["pattack", "pdecay", "psustain", "prelease", "penv"].some((name) => value[name] !== undefined);
  return (prebake || samples || tables) && Number(sustain ?? (decay == null ? 1 : 0)) > 0.001 && !DRUMS.includes(String(s)) && !(bent && type !== "synth") ? seconds : 0;
}

/** Whether a note of this length that is due at `at` can still be played. */
export const worthwhile = ({ currentTime }: BaseAudioContext, at: number, seconds: number): boolean => currentTime <= at || at + seconds - currentTime >= LEAST_SECONDS;

/** By how much its beginning has been missed when it can begin now; 0 for a note that is in time. */
export const missed = ({ currentTime }: BaseAudioContext, at: number): number => (currentTime <= at ? 0 : currentTime + SOON_SECONDS - at);

const loudest = (buffer: AudioBuffer, from = 0): number => {
  let most = 0;
  // Every seventh sample is enough to know how loud it is.
  for (let c = 0; c < buffer.numberOfChannels; c++) for (let data = buffer.getChannelData(c), i = Math.max(0, Math.floor(from * buffer.sampleRate)); i < data.length; i += 7) most = Math.max(most, Math.abs(data[i]!));
  return most;
};
/** Whether a recording that is entered here has died away soon after. */
export const diesAway = (buffer: AudioBuffer, place: number, speed: number): boolean => loudest(buffer, place + LEAST_SECONDS * speed) < LEFT * loudest(buffer);

/** Starts a recording that is due at `at`, this far into it. All that says how fast it goes has been said to the source by then. */
export function join(source: AudioBufferSourceNode, at: number, offset = 0): void {
  const late = missed(source.context, at), { buffer, loop, loopStart, loopEnd, playbackRate, detune } = source, whole = buffer?.duration ?? 0, speed = playbackRate.value * 2 ** (detune.value / 1200);
  if (!late) return source.start(at, offset);
  // Where the ends of a loop make no sense, a browser goes round the whole of it.
  const [from, to] = loopStart < loopEnd ? [loopStart, Math.min(loopEnd, whole)] : [0, whole], place = offset + late * speed;
  // One that is started at its end says nothing, and that it has ended.
  if (buffer && !loop && diesAway(buffer, place, speed)) return source.start(at + late, whole);
  source.start(at + late, loop && place > to && to > from ? from + ((place - from) % (to - from)) : place);
}

/**
 * What is left of an envelope that began at `begin`, for a browser moves whatever should have been before now to now, and it would
 * begin anew. A filter or a pitch is as far as it would be. Loudness has no stroke any more: it is never above what is held.
 */
export function envelope(param: AudioParam, [attack, decay, sustain, release]: readonly [number, number, number, number], [min, max]: readonly [number, number], begin: number, end: number, curve: string, now: number, loudness = false): void {
  const even = curve !== "exponential", settled = min + sustain * (max - min), most = loudness ? settled : Infinity;
  const between = (a: number, b: number, part: number) => (even ? a + (b - a) * part : a * b > 0 ? a * (b / a) ** part : a);
  const at = (t: number) => Math.min(most, t < attack ? between(min, max, t / attack) : t < attack + decay ? between(max, settled, (t - attack) / decay) : settled);
  const to = (value: number, when: number) => void (even ? param.linearRampToValueAtTime(value, when) : param.exponentialRampToValueAtTime(value, when));
  param.setValueAtTime(at(now - begin), now);
  for (const corner of [attack * sustain, attack, attack + decay]) if (begin + corner > now && begin + corner < end) to(at(corner), begin + corner);
  to(at(end - begin), end);
  to(min, end + release);
}

/** It comes out of silence. */
export function rise({ context, gain }: GainNode, at: number, to: number): void {
  const now = context.currentTime;
  if (now > at) gain.setValueAtTime(0, now).setValueAtTime(0, now + SOON_SECONDS).linearRampToValueAtTime(to, now + SOON_SECONDS + RISE_SECONDS);
}
