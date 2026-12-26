/**
 * @file Somebody's own sounds: a file, a few seconds of the microphone, a score of ours. Each has a
 * name for `s()`, stays on this device, and is there again tomorrow, where the browser lets us keep it.
 *
 * Its name is `mine`, or begins with `my_`. So whoever gets such a piece without the sound can be told
 * what is missing, and hears something in its place.
 */
import { isOwnName, nameFor } from "../../core/own-name.js";
import type { Cue, Instrument, OwnAddOptions, OwnCarried, OwnFrom, OwnListening, OwnSound, OwnSoundsApi } from "../types.js";
import type { Shaping } from "../instruments.js";
import { carried } from "./carry.js";
import { firstLine, folded, prepare, type Prepared } from "./prepare.js";
import { recording, type Take } from "./recording.js";

export type {
  OwnAddOptions as AddOptions,
  OwnFrom as From,
  OwnListening as Listening,
  OwnAddOptions,
  OwnCarried,
  OwnFrom,
  OwnListening,
  OwnSound,
  OwnSoundsApi,
};

/** What is kept: the sound as it was prepared, in 16 bits. */
export interface Kept extends OwnSound { rate: number; channels: Int16Array[]; at: number }

export interface Keep {
  all(): Promise<Kept[]>;
  put(sound: Kept): Promise<void>;
  delete(name: string): Promise<void>;
}

/** 200 MB is what a phone gives without asking; ours are to leave room for others. */
export const MOST_BYTES = 80_000_000;
/** How long we wait on the browser's database before carrying on in memory alone (matches the shelf's restore bound). */
export const KEEP_WAIT_MS = 2500;

const TIMED_OUT = Symbol("timed-out");

/** Waits at most `ms` for `work`, clearing its timer on settlement and ignoring any late rejection. */
function within<T>(ms: number, work: Promise<T>): Promise<T | typeof TIMED_OUT> {
  const settled = Promise.resolve(work);
  void settled.catch(() => {});
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([
    settled,
    new Promise<typeof TIMED_OUT>((resolve) => { timer = setTimeout(resolve, ms, TIMED_OUT); }),
  ]).finally(() => clearTimeout(timer));
}

export { isOwnName, nameFor };

export interface OwnSoundsOptions {
  register(name: string, instrument: Instrument): void;
  shaping: Shaping;
  /** To decode and to make buffers with. */
  context(): BaseAudioContext;
  /** Where they stay. Nothing is kept without it. */
  keep?: Keep | null;
}

export class OwnSounds {
  private readonly here = new Map<string, { sound: OwnSound; take: Take; bytes: number }>();
  private readonly known = new Set<string>();
  private readonly removed = new Set<string>();
  private restored: Promise<OwnSound[]> | null = null;
  /**
   * True once `keep.all()` fails or times out, or any kept entry fails to restore.
   * Locking the whole store read-only is the simplest guarantee that neither `store()` nor
   * `drop()` can ever overwrite or delete a stored sound we could not read.
   */
  private unreadable = false;

  constructor(private readonly options: OwnSoundsOptions) {}

  list(): OwnSound[] { return [...this.here.values()].map(({ sound }) => sound); }
  has(name: string): boolean { return this.here.has(name.toLowerCase()); }

  /** All that was kept. Reads once and never rejects; what cannot be read is left where it is. */
  restore(): Promise<OwnSound[]> {
    return (this.restored ??= (async () => {
      const { keep } = this.options;
      if (!keep) return this.list();
      let kept: Kept[] | typeof TIMED_OUT;
      try {
        kept = await within(KEEP_WAIT_MS, keep.all());
      } catch {
        this.unreadable = true;
        return this.list();
      }
      if (kept === TIMED_OUT) {
        this.unreadable = true;
        return this.list();
      }
      for (const { rate, channels, at: _, ...sound } of [...kept].sort((a, b) => a.at - b.at)) {
        const key = typeof sound.name === "string" ? sound.name.toLowerCase() : "";
        if (!key) {
          this.unreadable = true;
          continue;
        }
        if (this.here.has(key) || this.removed.has(key)) continue;
        if (!Array.isArray(channels) || !channels.length || channels.some((c) => !c?.length) || !(rate > 0) || !Number.isFinite(rate)) {
          this.unreadable = true;
          continue;
        }
        try {
          this.put(sound, { rate, channels: channels.map((c) => Float32Array.from(c, (v) => v / 32767)) });
        } catch {
          // Leave unreadable entries where they are rather than breaking restore, and mark the
          // store unreadable so later add()/remove() calls never overwrite or delete them.
          this.unreadable = true;
        }
      }
      return this.list();
    })());
  }

  /**
   * Bytes of a sound file, or sound. Rejects with words for the person: when it is no sound, when
   * there is nothing in it. `kept` is false when it will be gone with this page.
   */
  async add(title: string, audio: ArrayBuffer | AudioBuffer, from: OwnFrom, { score, name }: OwnAddOptions = {}): Promise<OwnSound & { kept: boolean }> {
    await this.restore();
    let buffer: AudioBuffer;
    try {
      buffer = audio instanceof ArrayBuffer ? await this.options.context().decodeAudioData(audio) : audio;
    } catch {
      throw new Error(`"${title}" cannot be read as sound here. WAV, MP3 and M4A work everywhere.`);
    }
    const raw = { rate: buffer.sampleRate, channels: Array.from({ length: buffer.numberOfChannels }, (_, c) => buffer.getChannelData(c)) };
    const made = score ? prepare(folded(raw, score.seconds), { whole: true }) : prepare(raw);
    if (!made) throw new Error(from === "microphone" ? "The microphone heard nothing." : `There is nothing to hear in "${title}".`);
    const key = (name ?? nameFor(title, (it) => this.has(it))).toLowerCase();
    if (!isOwnName(key)) throw new Error(`An own sound is called "mine", or begins with "my_": "${key}" does not.`);
    const { seconds, pitch, cuts, shortened } = made;
    const sound: OwnSound = { name: key, title, from, seconds, pitch, cuts, shortened, line: firstLine(key, made, score?.bars) };
    this.put(sound, made);
    return { ...sound, kept: await this.store(sound, made) };
  }

  async remove(name: string): Promise<void> {
    const key = name.toLowerCase();
    this.removed.add(key);
    this.here.delete(key);
    await this.drop(key);
  }

  /** For a rendering, a picture of its wave, or to send it along with a piece. */
  take(name: string): Take | null { return this.here.get(name.toLowerCase())?.take ?? null; }

  /**
   * For the names in a piece that are somebody else's own. Each gets a stand-in, so that its rhythm and
   * its tune are still there, and the sentence says so. Null when nothing is missing.
   */
  standIn(names: Iterable<string>): string | null {
    const gone = [...new Set([...names].map((name) => name.toLowerCase()))].filter((name) => isOwnName(name) && !this.has(name));
    if (!gone.length) return null;
    for (const name of gone) this.know(name);
    const [first] = gone, all = gone.map((name) => `"${name}"`).join(", ");
    return gone.length === 1 ? `${all} is a sound from the device where this piece was made. A plain knock or tone plays in its place; load a sound of your own as "${first}" to replace it.`
      : `${all} are sounds from the device where this piece was made. Plain knocks and tones play in their place.`;
  }

  private put(sound: OwnSound, { channels, rate }: Pick<Prepared, "channels" | "rate">): void {
    const buffer = this.options.context().createBuffer(channels.length, channels[0]!.length, rate);
    channels.forEach((channel, c) => buffer.copyToChannel(channel as Float32Array<ArrayBuffer>, c));
    this.removed.delete(sound.name.toLowerCase());
    this.here.set(sound.name, { sound, take: { buffer, pitch: sound.pitch }, bytes: channels.length * channels[0]!.length * 2 });
    this.know(sound.name);
  }

  /** Once for each name: what it plays is looked up when it plays. */
  private know(name: string): void {
    if (this.known.has(name)) return;
    this.known.add(name);
    const own = recording(() => this.take(name), this.options.shaping), other = recording(() => this.knock(), this.options.shaping);
    const instead = (cue: Cue): Cue => {
      // A slice from the middle of something else would be nothing at all of a knock.
      const { begin: _b, end: _e, speed: _s, unit: _u, loop: _l, clip: _c, ...controls } = cue.controls;
      return { ...cue, controls };
    };
    this.options.register(name, {
      load: (cue, others) => (this.has(name) ? own.load!(cue, others) : Promise.resolve()),
      play: (cue, context, others) => (this.has(name) ? own.play(cue, context, others) : other.play(instead(cue), context, others)),
    });
  }

  private knocking: Take | undefined;
  private knock(): Take {
    if (!this.knocking) {
      const rate = 44_100, buffer = this.options.context().createBuffer(1, rate / 4, rate), data = buffer.getChannelData(0), hz = 440 * 2 ** (-9 / 12);
      for (let i = 0; i < data.length; i++) { const t = i / rate; data[i] = 0.3 * Math.min(1, t / 0.001) * Math.exp(-t / 0.045) * (Math.sin(2 * Math.PI * hz * t) + 0.35 * Math.sin(2 * Math.PI * 2.76 * hz * t) * Math.exp(-t / 0.01)); }
      this.knocking = { buffer, pitch: 60 };
    }
    return this.knocking;
  }

  /** False when it is not kept: no room, unreadable storage, or a frame that may keep nothing. */
  private async store(sound: OwnSound, { channels, rate }: Prepared): Promise<boolean> {
    const { keep } = this.options;
    if (!keep || this.unreadable) return false;
    if ([...this.here.values()].reduce((sum, { bytes }) => sum + bytes, 0) > MOST_BYTES) return false;
    try {
      const result = await within(
        KEEP_WAIT_MS,
        keep.put({ ...sound, rate, channels: channels.map((c) => Int16Array.from(c, (v) => Math.round(Math.max(-1, Math.min(1, v)) * 32767))), at: Date.now() }),
      );
      return result !== TIMED_OUT;
    } catch {
      return false;
    }
  }

  /** Removes one sound from storage without ever hanging or rejecting; skipped when unreadable. */
  private async drop(name: string): Promise<void> {
    const { keep } = this.options;
    if (!keep || this.unreadable) return;
    try {
      await within(KEEP_WAIT_MS, keep.delete(name));
    } catch {
      // Storage failure does not undo removing a sound from memory.
    }
  }
}

/** The browser's own database. Null where a frame may not have one. */
export function browserKeep(factory: IDBFactory | undefined = globalOr(() => globalThis.indexedDB)): Keep | null {
  if (!factory) return null;
  const SOUNDS = "sounds";
  let opening: Promise<IDBDatabase> | undefined;
  const open = () => (opening ??= new Promise<IDBDatabase>((resolve, reject) => {
    const asked = factory.open("music-studio-sounds", 1);
    asked.onupgradeneeded = () => asked.result.createObjectStore(SOUNDS, { keyPath: "name" });
    asked.onsuccess = () => resolve(asked.result);
    asked.onerror = () => reject(asked.error);
    // Another tab holds an older one open: rather without than waiting for ever.
    asked.onblocked = () => reject(new Error("blocked"));
  }).catch((error: unknown) => { opening = undefined; throw error; }));
  const within = async <T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> => {
    const db = await open();
    return new Promise<T>((resolve, reject) => {
      const transaction = db.transaction(SOUNDS, mode), request = work(transaction.objectStore(SOUNDS));
      transaction.oncomplete = () => resolve(request.result);
      transaction.onabort = transaction.onerror = () => reject(transaction.error ?? request.error);
    });
  };
  return {
    all: () => within("readonly", (store) => store.getAll() as IDBRequest<Kept[]>),
    put: async (sound) => void (await within("readwrite", (store) => store.put(sound))),
    delete: async (name) => void (await within("readwrite", (store) => store.delete(name))),
  };
}
function globalOr<T>(get: () => T): T | undefined {
  try { return get(); } catch { return undefined; }
}

// ------------------------------------------------------------ microphone

export const canListen = (): boolean => typeof MediaRecorder !== "undefined" && !!globalThis.navigator?.mediaDevices?.getUserMedia;

/** A few seconds of the microphone, as a file. Rejects with words for the person. The microphone is let go in every case. */
export async function listen({ seconds = 8, onLevel, until }: OwnListening = {}, context?: AudioContext): Promise<ArrayBuffer> {
  if (!canListen()) throw new Error("There is no microphone to be had here.");
  let stream: MediaStream;
  try {
    // As it is in the room: what makes speech clear on the telephone spoils everything else.
    stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
  } catch (error) {
    const refused = (error as DOMException | undefined)?.name === "NotAllowedError";
    throw new Error(refused ? "The microphone is not allowed here. Open the piece on its own page, or load a file." : "The microphone could not be opened.");
  }
  let needle: ReturnType<typeof setInterval> | undefined, tap: MediaStreamAudioSourceNode | undefined;
  try {
    const recorder = new MediaRecorder(stream), parts: Blob[] = [];
    const done = new Promise<void>((resolve, reject) => { recorder.onstop = () => resolve(); recorder.onerror = () => reject(new Error("The microphone stopped.")); });
    recorder.ondataavailable = ({ data }) => { if (data.size) parts.push(data); };
    const stop = () => { if (recorder.state !== "inactive") recorder.stop(); };
    // Taken away from outside: a call comes in, or the person takes the permission back.
    stream.getAudioTracks()[0]?.addEventListener("ended", stop);
    recorder.start();
    if (onLevel && context) {
      // Longer than from one look to the next, or a clap falls between two of them.
      const meter = context.createAnalyser(), wave = new Float32Array((meter.fftSize = 4096));
      tap = context.createMediaStreamSource(stream);
      tap.connect(meter);
      needle = setInterval(() => { meter.getFloatTimeDomainData(wave); onLevel(Math.min(1, wave.reduce((most, v) => Math.max(most, Math.abs(v)), 0))); }, 50);
    }
    const timer = setTimeout(stop, seconds * 1000);
    if (until?.aborted) stop();
    until?.addEventListener("abort", stop, { once: true });
    await done.finally(() => { clearTimeout(timer); until?.removeEventListener("abort", stop); });
    return await new Blob(parts, { type: recorder.mimeType }).arrayBuffer();
  } finally {
    clearInterval(needle);
    tap?.disconnect();
    for (const track of stream.getTracks()) track.stop();
  }
}

// ------------------------------------------------------------- engine api

export interface OwnSoundsApiOptions extends OwnSoundsOptions {
  /** Override for tests that run without a browser microphone. */
  microphone?: { listen: typeof listen; canListen: typeof canListen };
}

/** The engine's `own` surface, wrapping one `OwnSounds` instance with carry, microphone and change events. */
export function createOwnSoundsApi(options: OwnSoundsApiOptions): OwnSoundsApi {
  const sounds = new OwnSounds(options);
  const listeners = new Set<() => void>();
  const notify = () => { for (const listener of [...listeners]) listener(); };
  const mic = options.microphone ?? { listen, canListen };
  let restored: Promise<OwnSound[]> | null = null;

  return {
    restore() {
      return (restored ??= sounds.restore().then((list) => {
        notify();
        return list;
      }));
    },
    list: () => sounds.list(),
    has: (name) => sounds.has(name),
    async add(title, audio, from, addOptions) {
      const before = sounds.list().length;
      try {
        const added = await sounds.add(title, audio, from, addOptions);
        notify();
        return added;
      } catch (error) {
        if (sounds.list().length !== before) notify();
        throw error;
      }
    },
    async remove(name) {
      await sounds.remove(name);
      notify();
    },
    standIn: (names) => sounds.standIn(names),
    carry(name, room, carryOptions): OwnCarried | null {
      const key = name.toLowerCase();
      const take = sounds.take(key);
      if (!take) return null;
      const { buffer, pitch } = take;
      const channels = Array.from({ length: buffer.numberOfChannels }, (_, c) => buffer.getChannelData(c));
      return carried(key, { rate: buffer.sampleRate, channels, pitch }, room, carryOptions);
    },
    listen(listening) {
      // Only ask for the live AudioContext when the caller wants a level meter.
      return mic.listen(listening, listening?.onLevel ? (options.context() as AudioContext) : undefined);
    },
    canListen: () => mic.canListen(),
    onChange(listener) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
  };
}

export interface OwnSoundEntry {
  data?: { type?: string };
}

export interface EngineOwnSoundsOptions extends OwnSoundsOptions {
  /** The engine's live sound map (e.g. `heard.soundMap.get()`). */
  soundMap(): Record<string, unknown>;
  /** Look up one sound by name (e.g. `heard.getSound`). */
  getSound(name: string): unknown;
  /** Override for tests that run without a browser microphone. */
  microphone?: { listen: typeof listen; canListen: typeof canListen };
}

/**
 * Own-sound coordination for `player.ts`: wraps `createOwnSoundsApi` with the precedence rules
 * between inline `samples({ mine: 'data:...' })`, held sounds, and stand-ins across evaluations.
 */
export function createEngineOwnSounds(options: EngineOwnSoundsOptions): {
  own: OwnSoundsApi;
  begin(): (ok: boolean) => void;
} {
  const instruments = new Map<string, Instrument>();
  const isOurs = (entry: unknown): boolean => (entry as OwnSoundEntry | undefined)?.data?.type === "ours";
  const isInlineOwn = (name: string): boolean => {
    const existing = options.getSound(name);
    return existing !== undefined && !isOurs(existing);
  };
  const own = createOwnSoundsApi({
    ...options,
    register(name, instrument) {
      const key = name.toLowerCase();
      instruments.set(key, instrument);
      // Do not clobber an active piece's inline `samples({ mine: 'data:...' })` (for instance if
      // `restore()` or `standIn()` runs before `begin()`); the next evaluation without inline samples reinstates it.
      if (!isInlineOwn(key)) options.register(name, instrument);
    },
  });

  function begin(): (ok: boolean) => void {
    // Precedence for own names (`mine`, `my_*`): inline `samples({ mine: 'data:...' })` wins within
    // that piece (superdough overwrites soundMap[name]); otherwise a held sound plays; otherwise the
    // stand-in. Reinstate held/stand-in registrations and drop stale inline own-name samples from an
    // earlier piece before this code runs, and put them back if evaluation fails.
    const initial = options.soundMap();
    const priorOwn = new Map<string, unknown>();
    for (const key of Object.keys(initial)) if (isOwnName(key)) priorOwn.set(key, initial[key]);
    for (const [key, instrument] of instruments) {
      if (!isOurs(options.soundMap()[key])) options.register(key, instrument);
    }
    const after = options.soundMap();
    for (const key of Object.keys(after)) {
      if (isOwnName(key) && !instruments.has(key) && !isOurs(after[key])) {
        delete after[key];
      }
    }
    return (ok: boolean) => {
      if (ok) return;
      const current = options.soundMap();
      for (const key of Object.keys(current)) if (isOwnName(key) && !priorOwn.has(key)) delete current[key];
      for (const [key, value] of priorOwn) current[key] = value;
    };
  }

  return { own, begin };
}
