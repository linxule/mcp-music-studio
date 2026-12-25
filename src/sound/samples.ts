/**
 * @file Recorded notes, one per semitone per instrument, fetched as they are needed.
 *
 * One cache for everything that makes a sound: the score, a clicked note, a key
 * pressed on the Stage. A recording is asked for once; one that failed is asked
 * for again next time.
 *
 * As samples a recording is seventeen times as large as its file. So the files of a
 * piece are fetched ahead and stay, and as samples there is what somebody needs now,
 * and of the rest what there is room for (kept.ts).
 */
import { DRUMS, GM_FOLDERS, HIGHEST, KIT, LOWEST, sampleName } from "./gm.js";
import { channelsOf, giveBack } from "./give-back.js";
import { bytesOf, Kept, MOST_BYTES } from "./kept.js";
import { goRound, likeness, recorded, RECORDINGS_URL, type Held, type Manner } from "./recorded.js";
import { Turns } from "./turns.js";

export interface Font {
  url: string;
  volumeMultiplier: number;
  /** Real instruments first, where there are recordings of them. */
  recorded?: boolean;
}

/**
 * Real instruments and no bank behind them: what was not recorded is for somebody else to play, and
 * `load()` says so. There is no bank's balance to keep either, so all of them are equally loud; as
 * loud as Strudel's own (within 2 dB, the loudest tenth of a second of a note from the middle).
 */
export const RECORDED_ONLY: Font = { url: "", volumeMultiplier: 0.1, recorded: true };

/** A recording, and how to play it at the pitch that was asked for. */
export interface Sample {
  buffer: AudioBuffer;
  /** Cents to bend it by: quarter-tones, and pitches past either end of the piano. */
  detune: number;
  /** Seconds of silence before the note speaks. */
  offset: number;
  gain: number;
  /** A bow or a breath: it takes time to speak, and then goes on for as long as the note is held. */
  held?: Held;
  /** Decibels by which it was played louder than the note is written: it is too bright. */
  louder?: number;
  /** It is entered part-way, where there is sound already. */
  within?: boolean;
}

/**
 * The lightweight bank's recordings start with silence, by a different amount for
 * each instrument (milliseconds, measured by abcjs; MIT).
 */
const LATE: Record<string, number> = {
  bright_acoustic_piano: 20, honkytonk_piano: 20, electric_piano_1: 30, electric_piano_2: 30, harpsichord: 40, clavinet: 20,
  celesta: 20, glockenspiel: 40, vibraphone: 30, marimba: 35, xylophone: 30, tubular_bells: 35, dulcimer: 30, drawbar_organ: 20,
  percussive_organ: 25, rock_organ: 20, church_organ: 40, reed_organ: 40, accordion: 40, harmonica: 40, acoustic_guitar_nylon: 20,
  acoustic_guitar_steel: 30, electric_guitar_jazz: 25, electric_guitar_clean: 15, electric_guitar_muted: 35, overdriven_guitar: 25,
  distortion_guitar: 20, guitar_harmonics: 30, electric_bass_finger: 15, electric_bass_pick: 30, fretless_bass: 40, violin: 105,
  viola: 50, cello: 40, contrabass: 60, trumpet: 10, trombone: 90, alto_sax: 20, tenor_sax: 20, clarinet: 20, flute: 50, banjo: 50,
  woodblock: 20,
};

/** Enough at once to be quick, few enough to leave the network usable. */
const AT_ONCE = 12;
/** A request that has not finished by now never will; the next press of Play asks again. */
const PATIENCE_MS = 30_000;

/** Nobody waits that long for a real instrument: there is another to play its notes. One that is not needed yet may take its time; when it is, the music is a few seconds away, and it has one more. */
const RECORDED_PATIENCE_MS = 8_000, LAST_MS = 1000;
/** Of a piece that does not fit, so much is read ahead. What is being read comes on top. */
const FULL = 0.75;
/** A file that a browser has not read by now it never will. */
const READING_MS = 10_000;

/** Nothing here waits for ever, whatever it waits for. */
function within<T>(ms: number, what: string, work: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  return Promise.race([work, new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error(`${what}: too long`)), ms); })]).finally(() => clearTimeout(timer));
}
/** How loud a recorded instrument is made, so that it stands beside the others as its General MIDI twin did. */
const RECORDED_LEVEL = 0.175;

/** General MIDI's plucked strings, for a bowed instrument that is asked to pluck. */
const PIZZICATO = 45;
const BOWED = [40, 43] as const;

/** The recording that is here for a key, the key it was made at, and where it goes round. */
interface Recording { buffer: AudioBuffer; key: number; held?: Held }
export type Asked = { program: number; pitch: number } & Manner;
/** Keys of the drum channel with no drum on them make no sound, and nothing waits for one. */
const silent = (program: number, pitch: number) => program === DRUMS && (pitch < KIT[0] || pitch > KIT[1]);

/** On the shelf beside its samples. */
const fileOf = (url: string) => `file ${url}`;
const different = <T extends Asked>(notes: readonly T[]): T[] => [...new Map(notes.map((n) => [likeness(n.program, n.pitch, n), n])).values()];

/** The server has no such file. */
class NotThere extends Error {}

/** Where files are read, at this rate. Safari reads one after the other for each context that it is asked in: four that take turns are three times as quick. */
export function readers(rate: () => number): () => BaseAudioContext {
  const all: BaseAudioContext[] = [];
  let next = 0;
  return () => (all[(next = (next + 1) % 4)] ??= new OfflineAudioContext(1, 1, rate()));
}

export class Samples {
  /** Programs with a real note that could not be had. The bank plays all of theirs: one player, one instrument. */
  private readonly lost = new Set<number>();
  /** A piece from here on, by name and with a note for each, and what of it is still to be fetched and to be read: when nobody waits for anything else. */
  private piece = new Map<string, Asked>();
  private unfetched: string[] = [];
  private unread: string[] = [];
  private readonly network = new Turns(AT_ONCE, () => this.fetchAhead());
  private readonly reading = new Turns(AT_ONCE, () => this.readAhead());

  constructor(
    private readonly context: () => BaseAudioContext,
    public font: Font,
    /** The file, or null if there is no such file. */
    private readonly fetcher: (url: string) => Promise<ArrayBuffer | null> = async (url) => {
      const response = await fetch(url, { signal: AbortSignal.timeout(PATIENCE_MS) });
      if (response.status === 404) return null;
      if (!response.ok) throw new Error(`${url}: ${response.status}`);
      return response.arrayBuffer();
    },
    private readonly kept = new Kept({ most: MOST_BYTES, safeMs: 0, now: () => performance.now() }),
  ) {}

  /** The same recordings in another bank, before anyone hears it. */
  in(font: Font): Loads & Pick<Samples, "folder"> {
    return {
      folder: (program, pitch, manner) => this.folder(program, pitch, manner, font), get: (program, pitch, manner) => this.get(program, pitch, manner, font), load: (program, pitch, manner) => this.load(program, pitch, manner, font),
      need: (who) => this.need(who, font), leave: (who) => this.leave(who),
    };
  }

  /** As on the shelf (kept.ts), note by note. With its file: whoever comes next has it from there. */
  need(who: object, font = this.font): (note: Asked) => boolean {
    const needed = this.kept.need(who);
    return (n) => { const name = this.name(n, font); return needed(fileOf(name)) && needed(name); };
  }
  leave(who: object): void { this.kept.leave(who); }

  /** What a piece plays from here on, the first of it first. Its files are fetched and stay, so that nothing waits for the network once they are here; and as much of it as there is room for is read. */
  ahead(piece: Iterable<Asked> = this.piece.values()): void {
    this.piece = new Map([...piece].flatMap((n) => (silent(n.program, n.pitch) ? [] : [[this.name(n, this.font), n]])));
    const needed = this.kept.need(this);
    for (const name of this.piece.keys()) needed(fileOf(name));
    this.unfetched = [...this.piece.keys()].filter((name) => !this.kept.here(name));
    this.unread = [];
    this.network.next();
  }
  private fetchAhead(): void {
    const name = this.unfetched.shift();
    if (name) this.network.take(name, () => this.fetched(name)).then(() => { this.unread.push(name); this.reading.next(); }, () => {}); // whoever needs it asks again
  }
  private readAhead(): void {
    const all = [...this.piece.keys()].flatMap((name) => [name, fileOf(name)]);
    // Past that each would drive out another of the same piece.
    if (!this.unread.length || this.kept.sum(all) >= FULL * this.kept.limits.most) return;
    const n = this.piece.get(this.unread.shift()!);
    // Then the next one, also if somebody had asked for this one already.
    Promise.resolve(n && this.load(n.program, n.pitch, n)).catch(() => {}).finally(() => this.reading.next());
  }

  /** The real instrument's note, unless there is none or it could not be had. */
  private real(program: number, pitch: number, manner: Manner | undefined, font: Font) {
    const note = font.recorded && !this.lost.has(program) ? recorded(program, pitch, manner) : null;
    return note && { ...note, url: `${RECORDINGS_URL}${note.file}.mp3` };
  }

  /** Who plays it, as far as is known by now: null for a real instrument, and else what the bank calls the one it has. */
  folder(program: number, pitch: number, manner?: Manner, font = this.font): string | null {
    return this.real(program, pitch, manner, font) ? null : this.place(program, pitch, manner, font).folder;
  }

  private name({ program, pitch, ...manner }: Asked, font: Font): string {
    return this.real(program, pitch, manner, font)?.url ?? this.place(program, pitch, manner, font).name;
  }

  private place(program: number, pitch: number, manner: Manner | undefined, font: Font) {
    if (manner?.plucked && program >= BOWED[0] && program <= BOWED[1]) program = PIZZICATO;
    const light = font.url.endsWith("/abcjs/");
    const folder = GM_FOLDERS[program] ?? GM_FOLDERS[0]!;
    // The one instrument the banks spell differently.
    const spelt = folder === "lead_8_bass_lead" && !light ? "lead_8_bass__lead" : folder;
    const near = Math.min(HIGHEST, Math.max(LOWEST, Math.floor(pitch)));
    const url = (key: number) => `${font.url}${spelt}-mp3/${sampleName(key)}.mp3`;
    return { folder, late: light ? (LATE[folder] ?? 0) / 1000 : 0, near, url, name: url(near) };
  }

  /** The recording if it has arrived. */
  get(program: number, pitch: number, manner?: Manner, font = this.font): Sample | null {
    if (silent(program, pitch)) return { buffer: this.context().createBuffer(1, 1, 44_100), detune: 0, offset: 0, gain: 0 };
    const real = this.real(program, pitch, manner, font);
    if (real) {
      const found = this.kept.here<Recording>(real.url);
      const gain = (font.url ? RECORDED_LEVEL / real.quieter : font.volumeMultiplier) / real.level;
      return found ? { buffer: found.buffer, detune: (pitch - real.pitch) * 100, offset: 0, gain, held: found.held, louder: real.louder } : null;
    }
    const { late, name } = this.place(program, pitch, manner, font);
    const found = this.kept.here<Recording>(name);
    if (!found) return null;
    return { buffer: found.buffer, detune: (pitch - found.key) * 100, offset: late, gain: font.volumeMultiplier };
  }

  /** Ask for it. Resolves when it is here; rejects if it cannot be had. */
  async load(program: number, pitch: number, manner?: Manner, font = this.font): Promise<void> {
    if (silent(program, pitch)) return;
    const real = this.real(program, pitch, manner, font);
    if (real) {
      try {
        return await this.once(real.url, async () => {
          const buffer = await this.read(real.url, await this.file(real.url, RECORDED_PATIENCE_MS, () => this.lost.has(program)));
          return { buffer, key: real.pitch, ...(real.held ? { held: goRound(buffer, real.held) } : {}) };
        });
      } catch (error) {
        console.debug("No recording, so the bank plays this instrument:", error);
        if (!this.lost.has(program)) this.lost.add(program), this.ahead();
      }
    }
    if (!font.url) throw new Error(`Not recorded: ${likeness(program, pitch, manner)}`);
    const { near, url, name } = this.place(program, pitch, manner, font);
    await this.once(name, async () => {
      // Some instruments stop short of the ends of the piano, and some files are broken. The
      // same note an octave nearer the middle is bent to fit.
      for (let key = near, tries = 0; tries < (program === DRUMS ? 1 : 4); key += near > 60 ? -12 : 12, tries++) {
        const file = await this.file(url(key)).catch((error: unknown) => { if (!(error instanceof NotThere)) throw error; });
        const buffer = file && await this.read(url(key), file).catch((error: unknown) => void console.debug("A recording that cannot be read:", error));
        if (buffer) return { buffer, key };
      }
      throw new Error(`${name}: 404`);
    });
  }

  /** The file, as soon as there is a place for it to come. Nobody waits for one that is here, and whoever has less patience than `fetched` began when it was first asked for. */
  private async file(url: string, patienceMs?: number, over = () => false): Promise<ArrayBuffer> {
    return this.kept.here(fileOf(url)) ? this.fetched(url) : this.network.take(url, async () => {
      if (over()) throw new Error(`${url}: given up`);
      const file = this.fetched(url);
      return patienceMs ? within(Math.max(LAST_MS, patienceMs - this.kept.age(fileOf(url))), url, file) : file;
    });
  }
  /** Once for all who want it. */
  private fetched(url: string): Promise<ArrayBuffer> {
    return this.kept.get(fileOf(url), async () => {
      const file = await within(PATIENCE_MS, url, this.fetcher(url));
      if (!file) throw new NotThere(`${url}: 404`);
      return file;
    }, ({ byteLength }) => byteLength, { againMs: 0 });
  }
  /** Whoever reads it takes the bytes with him, and the file stays. */
  private read(url: string, file: ArrayBuffer): Promise<AudioBuffer> {
    return this.reading.take(url, () => within(READING_MS, url, this.context().decodeAudioData(file.slice(0))));
  }

  /** Somebody wants something else now. What was asked for before stands in nobody's way: it comes after. */
  anew(): void { for (const turns of [this.network, this.reading]) turns.anew(); }

  /** Asked for once however many want it, and again only if it failed or had to go. */
  private async once(name: string, make: () => Promise<Recording>): Promise<void> {
    for (const turns of [this.network, this.reading]) turns.sooner(name);
    await this.kept.get(name, make, ({ buffer }) => bytesOf(buffer), { againMs: 0, gone: ({ buffer }) => giveBack(channelsOf(buffer)) });
  }
}

/** What it takes to have notes here. */
export type Loads = Pick<Samples, "get" | "load" | "need" | "leave">;

/**
 * Ask for all of these, in this order. Resolves when every one can be played; rejects if one cannot be had.
 * They stay for as long as they are `needed` (`Samples.need`), and when they are not any more, nobody waits for the rest.
 * Without that they stay until whoever waits for them has had his turn.
 */
export async function loadAll(samples: Loads, notes: readonly Asked[], needed?: (note: Asked) => boolean): Promise<void> {
  const nobody = {}, stays = needed ?? samples.need(nobody), all = different(notes);
  try {
    // While they come, an instrument may be given up, and then the notes it had are wanted from the bank.
    for (let missing = all; missing.length; missing = missing.filter((n) => !samples.get(n.program, n.pitch, n))) {
      if (all.map(stays).includes(false)) return;
      await Promise.all(missing.map((n) => samples.load(n.program, n.pitch, n)));
    }
  } finally {
    if (!needed) setTimeout(() => samples.leave(nobody));
  }
}
