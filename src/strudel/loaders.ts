/**
 * @file What we do in superdough's place (scripts/lib/strudel.mjs puts it in): mostly fetching.
 * Whoever makes another superdough gives it the same loaders, and nothing is fetched or decoded twice.
 */
import { fixSampleUrl } from "../shared/sample-url-fix.js";
import { ducker } from "./duck.js";
import { envelope, held, join, rise, worthwhile } from "./join.js";
import { bytesOf, kept } from "../sound/kept.js";
import { roomFor, rooms } from "./rooms.js";
import { voice } from "./voices.js";

/** A recording of a soundfont, for a range of keys. */
export type Zone = Record<string, string | number | boolean>;
export interface Tone { buffer: AudioBuffer; zone: Zone }

export interface Loaders {
  /** By address, as soon as they are there. */
  decoded: Record<string, AudioBuffer>;
  sample(url: string, context: BaseAudioContext): Promise<AudioBuffer>;
  /** What a soundfont plays for a key: its own recording of it, or the nearest one that there is. */
  tone(url: string, key: number, context: BaseAudioContext): Promise<Tone>;
  /** The cycles of a wavetable, one after the other, at the rate they were written at. */
  table(url: string): Promise<AudioBuffer>;
  /** The recording of a room, if it is here. If not it is sent for, and the note sounds without a room. */
  room(sound: { data: { samples?: unknown } } | undefined, variant: unknown, context: BaseAudioContext): AudioBuffer | null;
  /** Told what a note goes without. */
  problem(error: unknown): void;
  /** Told that a file has come which could not be fetched before. */
  recovered(url: string): void;
  map(): SoundMap;
  level: typeof ducker;
  rooms: typeof rooms;
  roomFor: typeof roomFor;
  /** Seconds until nothing is heard of an echo. One that hardly gets softer is given up. */
  echo(seconds: number, feedback: number): number;
  voice: typeof voice;
  held: typeof held;
  worthwhile: typeof worthwhile;
  join: typeof join;
  rise: typeof rise;
  envelope: typeof envelope;
  /** The context that is asked for, and the one to be given instead. */
  instead: Map<BaseAudioContext, BaseAudioContext>;
}

/** What superdough uses of nanostores' `map`. That one copies all of the 1,650 sounds for each it is given. */
export interface SoundMap {
  get(): Record<string, unknown>;
  set(value: Record<string, unknown>): void;
  setKey(key: string, value: unknown): void;
}
function map(): SoundMap {
  let all: Record<string, unknown> = {};
  return { get: () => all, set: (value) => void (all = value), setKey: (key, value) => void (all[key] = value) };
}

/** Longer than this nobody waits for one file. */
const PATIENCE_MS = 60_000;
/** After this long, what could not be fetched may be tried again. Until then every note that wants it is told at once. */
const AGAIN_MS = 15_000;

/** The server that has it does not answer, or has it no more. Nothing is wrong with the code. */
export class Unfetched extends Error {
  constructor(readonly url: string, why: string) { super(`${url} could not be fetched (${why})`); }
}
const lost = new Set<string>();
async function fetched<T>(url: string, read: (response: Response) => Promise<T>): Promise<T> {
  const why = await fetch(fixSampleUrl(url), { signal: AbortSignal.timeout(PATIENCE_MS) }).then(async (response) => (response.ok ? { it: await read(response) } : `${response.status}`), (error: unknown) => (error as Error).message);
  if (typeof why === "string") {
    lost.add(url);
    throw new Unfetched(url, why);
  }
  if (lost.delete(url)) loaders.recovered(url);
  return why.it;
}
const bytesAt = (url: string) => fetched(url.replace("#", "%23"), (response) => response.arrayBuffer());

/** `4200-140`: one of the files has such a pitch in every zone. */
const sum = (digits: string): number => digits.replace(/\s/g, "").split(/(?<=[\d.])(?=[+-])/).reduce((all, part) => all + Number(part), 0);

/**
 * The zones of a webaudiofont file, which is JavaScript: `var _tone_x={zones:[{midi:0,file:'…'},…]};`.
 * Read, not run.
 */
export function readZones(script: string): Zone[] {
  const zones: Zone[] = [];
  const token = /\/\/[^\n]*|(\{)|(\w+)\s*:\s*(?:'([^']*)'|"([^"]*)"|(-?\d[\d.eE\s+-]*)|(true|false)\b)/g;
  for (let t = token.exec(script); t; t = token.exec(script)) {
    const [, opens, key, single, double, digits, truth] = t;
    if (opens) zones.push({});
    else if (key) zones.at(-1)![key] = single ?? double ?? (digits !== undefined ? sum(digits) : truth === "true");
  }
  // The bracket around them all is empty.
  return zones.filter((zone) => "keyRangeLow" in zone);
}

/** Those that could play a key, the best first: where it is at home, as Strudel chooses, and then the nearest. */
export function zonesFor(zones: readonly Zone[], key: number): Zone[] {
  const away = ({ keyRangeLow, keyRangeHigh }: Zone) => Math.max(0, Number(keyRangeLow) - key, key - Number(keyRangeHigh) - 1);
  return zones.filter((zone) => zone.file && Number.isFinite(zone.originalPitch)).sort((a, b) => away(a) - away(b));
}

const inBytes = (base64: string): ArrayBuffer => Uint8Array.from(atob(base64), (c) => c.charCodeAt(0)).buffer;
/** Some are a few bytes that no browser can read. */
const recordingOf = (url: string, index: number, zone: Zone, context: BaseAudioContext): Promise<AudioBuffer | null> =>
  kept.get(`${url} ${index}`, async () => context.decodeAudioData(inBytes(zone.file as string)).catch(() => null), bytesOf, { againMs: AGAIN_MS });

/** The rate a WAV file was written at. A browser would bring it to its own, and the cycles of a table have a length. */
function rateOf(bytes: ArrayBuffer): number {
  const view = new DataView(bytes);
  for (let at = 12; at + 16 <= bytes.byteLength; at += 8 + view.getUint32(at + 4, true) + (view.getUint32(at + 4, true) % 2)) if (view.getUint32(at) === 0x666d7420) return view.getUint32(at + 12, true);
  return 44_100;
}

/** Of a sound that is a room, the address of this variant. Superdough counts through all that it has. */
export function roomUrl(sound: { data: { samples?: unknown } } | undefined, variant: unknown): string | null {
  const all = Object.values(sound?.data.samples ?? {}).flat() as string[];
  return all[(Number(variant) || 0) % all.length] ?? null;
}

const decoded: Record<string, AudioBuffer> = {};
/** The recordings are in the text, and stay in it. */
const zonesAt = (url: string): Promise<Zone[]> => kept.get(`zones ${url}`, async () => readZones(await fetched(url, (response) => response.text())), (zones) => zones.reduce((sum, { file }) => sum + String(file).length, 0), { againMs: AGAIN_MS });

export const loaders: Loaders = {
  decoded,
  sample: (url, context) => kept.get(url, async () => {
    const bytes = await bytesAt(url);
    return (decoded[url] = await context.decodeAudioData(bytes));
  }, bytesOf, { againMs: AGAIN_MS, gone: () => delete decoded[url] }),
  async tone(url, key, context) {
    const all = await zonesAt(url);
    for (const zone of zonesFor(all, key)) {
      const buffer = await recordingOf(url, all.indexOf(zone), zone, context);
      if (buffer) return { buffer, zone: { coarseTune: 0, fineTune: 0, ...zone } };
    }
    throw new Error(`Nothing in ${url} can be played`);
  },
  table: (url) => kept.get(`table ${url}`, async () => {
    const bytes = await bytesAt(url);
    return new OfflineAudioContext(1, 1, rateOf(bytes)).decodeAudioData(bytes);
  }, bytesOf, { againMs: AGAIN_MS }),
  room(sound, variant, context) {
    const url = roomUrl(sound, variant);
    if (!url) loaders.problem(new Error("There is no such room: .ir() takes the name of a sound"));
    else if (!decoded[url]) loaders.sample(url, context).catch((error) => loaders.problem(error));
    return decoded[url ?? ""] ?? null;
  },
  problem: () => {},
  recovered: () => {},
  map,
  level: ducker,
  rooms,
  roomFor,
  echo: (seconds, feedback) => Math.min(30, seconds * (1 + Math.log(1e-4) / Math.log(Math.min(0.98, Math.max(1e-4, feedback))))),
  voice,
  held, worthwhile, join, rise, envelope,
  instead: new Map(),
};
