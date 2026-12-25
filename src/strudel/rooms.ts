/**
 * @file `.room()`: the rooms of an orbit. Superdough has one to an orbit and makes it anew for each note that asks for
 * another, so the old one stops ringing in the middle of the wave. Here each is a reverb of its own and rings on.
 *
 * The sound of a room is made as superdough makes it, after reverbGen.js by Alan deLespinasse (Apache License 2.0):
 * noise that dies away and gets darker. But always from the same noise: what is saved is what was heard.
 */

import { bytesOf, kept } from "../sound/kept.js";

/** Seconds until it is 60 dB down; seconds until it is there; and how bright it is, in hertz, at first and at the end. */
export interface Room { size: number; fade: number; bright: number; dark: number }
/** With a recording, and how that is read. */
interface Asked extends Room { recording: AudioBuffer | undefined; speed: number | undefined; begin: number | undefined }

const USUAL: Room = { size: 2, fade: 0.1, bright: 15_000, dark: 1000 };
/** Nobody hears a room that is this much longer or brighter: a twentieth. */
const SAME = 0.05;
/** So many ring at a time; after that a note gets the one that is nearest to what it asks for. Each costs as much as the first: a size that glides had eight, and a slow device could not keep up. */
const slow = globalThis.matchMedia?.("(pointer: coarse)").matches || (globalThis.navigator?.hardwareConcurrency || 8) <= 4;
const MOST = slow ? 2 : 4;

const orUsual = (value: unknown, usual: number) => (value === undefined || value === null || !Number.isFinite(Number(value)) ? usual : Number(value));
export const roomOf = ({ roomsize, roomfade, roomlp, roomdim }: Record<string, unknown>): Room => ({ size: orUsual(roomsize, USUAL.size), fade: orUsual(roomfade, USUAL.fade), bright: orUsual(roomlp, USUAL.bright), dark: orUsual(roomdim, USUAL.dark) });

/** How long it rings: superdough lets it go on for half as long again, to 90 dB. */
const RING = 1.5;
const LEAST_SECONDS = 0.01;

const making = new Set<Promise<AudioBuffer>>();
/** The sound of a room at this rate. Made once, and again if that was long ago. */
export const impulse = ({ size, fade, bright, dark }: Room, rate: number): Promise<AudioBuffer> =>
  kept.get(`room ${[size, fade, bright, dark, rate].join()}`, () => {
    const it = make({ size: Math.max(LEAST_SECONDS, size), fade, bright, dark }, rate), over = () => making.delete(it);
    making.add(it);
    it.then(over, over);
    return it;
  }, bytesOf, { againMs: 0 });

/** When all that are being made are there. */
export const impulses = (): Promise<unknown> => Promise.allSettled(making);

async function make({ size, fade, bright, dark }: Room, rate: number): Promise<AudioBuffer> {
  const length = Math.round(size * RING * rate), noise = new AudioBuffer({ numberOfChannels: 2, length, sampleRate: rate });
  const less = (1 / 1000) ** (1 / (size * rate)), rises = Math.round(Math.max(0, fade) * rate);
  for (const channel of [0, 1]) {
    const data = noise.getChannelData(channel);
    let seed = 0x9e3779b9 + channel, level = 1;
    for (let i = 0; i < length; i++) {
      // mulberry32
      seed = (seed + 0x6d2b79f5) | 0;
      let x = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
      data[i] = (((x ^ (x >>> 14)) >>> 0) / 2 ** 31 - 1) * level * (i < rises ? i / rises : 1);
      level *= less;
    }
  }
  if (!(bright > 0)) return noise;
  const context = new OfflineAudioContext(2, length, rate), source = new AudioBufferSourceNode(context, { buffer: noise });
  const filter = new BiquadFilterNode(context, { type: "lowpass", Q: 0.0001 }), most = rate / 2;
  filter.frequency.setValueAtTime(Math.min(bright, most), 0);
  filter.frequency.linearRampToValueAtTime(Math.min(Math.max(0, dark), most), size);
  source.connect(filter).connect(context.destination);
  source.start();
  return context.startRendering();
}

interface Reverb { node: ConvolverNode; asked: Asked; until: number }
type Recorded = BaseAudioContext & { adjustLength(seconds: number, recording: AudioBuffer, speed?: number, begin?: number): AudioBuffer };

function reverb(context: BaseAudioContext, asked: Asked): ConvolverNode {
  const node = new ConvolverNode(context), { recording, size, speed, begin } = asked;
  if (recording) node.buffer = (context as Recorded).adjustLength(size, recording, speed, begin);
  else void impulse(asked, context.sampleRate).then((buffer) => { node.buffer = buffer; }, () => {});
  return node;
}

const far = (a: number, b: number) => Math.abs(Math.log(Math.max(a, 1e-3) / Math.max(b, 1e-3)));
const apart = (a: Asked, b: Asked) => far(a.size, b.size) + far(a.bright, b.bright) + far(a.dark, b.dark) + far(a.fade + 0.05, b.fade + 0.05);
const alike = (a: Asked, b: Asked) => a.recording === b.recording && a.speed === b.speed && a.begin === b.begin;

type Wanted = [size?: number, fade?: number, bright?: number, dark?: number, recording?: AudioBuffer, speed?: number, begin?: number];

/** The rooms of one orbit; they sound into `out`. */
export function rooms(context: BaseAudioContext, out: AudioNode) {
  const all = new Set<Reverb>();
  let current: Reverb | null = null;
  const leave = (it: Reverb) => { it.node.disconnect(); all.delete(it); };
  return {
    /** For a note that sounds from `at` to `end`. What it does not say is as in the room before. */
    get(wanted: Wanted, at: number, end: number): ConvolverNode {
      const [size, fade, bright, dark, recording, speed, begin] = wanted;
      const said = { size, fade, bright, dark, speed, begin } as Record<string, unknown>;
      const same = current && current.asked.recording === recording && Object.entries(said).every(([what, value]) => value === undefined || value === current!.asked[what as keyof Asked]);
      if (!same) {
        const asked: Asked = { ...roomOf({ roomsize: size, roomfade: fade, roomlp: bright, roomdim: dark }), recording, speed, begin };
        // By what rings when this note comes, and not by what is there now: for a file notes are given seconds ahead, and it has to choose as the music does.
        const ringing = [...all].filter((it) => it.until >= at), [near] = ringing.filter((it) => alike(it.asked, asked)).sort((a, b) => apart(a.asked, asked) - apart(b.asked, asked));
        // The very same room is as good as a new one, also when it has rung out.
        const own = [...all].find((it) => alike(it.asked, asked) && apart(it.asked, asked) === 0);
        if (near && (ringing.length >= MOST || apart(near.asked, asked) < SAME)) current = near;
        else if (own) current = own;
        else {
          for (const it of all) if (it.until < Math.min(at, context.currentTime)) leave(it);
          current = { node: reverb(context, asked), asked, until: 0 };
          current.node.connect(out);
          all.add(current);
        }
      }
      current!.until = Math.max(current!.until, end + current!.asked.size * RING);
      return current!.node;
    },
    /** Seconds that the longest of them rings. */
    ring: (): number => Math.max(0, ...[...all].map(({ asked }) => asked.size * RING)),
    /** What the next note does not say is as usual, and not as in the room before. */
    forget(): void { current = null; },
    clear(): void {
      for (const it of all) leave(it);
      current = null;
    },
  };
}

/** One for a single voice, in its own chain of effects. */
export const roomFor = (context: BaseAudioContext, ...[size, fade, bright, dark, recording, speed, begin]: Wanted): ConvolverNode =>
  reverb(context, { ...roomOf({ roomsize: size, roomfade: fade, roomlp: bright, roomdim: dark }), recording, speed, begin });
