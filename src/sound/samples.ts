/**
 * @file Recorded notes, one per semitone per instrument, fetched as they are needed.
 *
 * One cache for everything that makes a sound: the score, a clicked note, a key
 * pressed on the Stage. A recording is asked for once; one that failed is asked
 * for again next time.
 */
import { DRUMS, GM_FOLDERS, HIGHEST, KIT, LOWEST, sampleName } from "./gm.js";
import { goRound, likeness, recorded, RECORDINGS_URL, type Held, type Manner } from "./recorded.js";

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

/** A real instrument is not waited for that long: there is another to play its notes. */
const RECORDED_PATIENCE_MS = 8_000;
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
/** Keys of the drum channel with no drum on them make no sound, and nothing waits for one. */
const silent = (program: number, pitch: number) => program === DRUMS && (pitch < KIT[0] || pitch > KIT[1]);

/** Requests of one wish. Those of the one before still come in, but take no place. */
interface Round { busy: number }
interface Waiting { name: string; go(round: Round): void }

export class Samples {
  private readonly asked = new Map<string, Promise<Recording>>();
  private readonly here = new Map<string, Recording>();
  /** Programs with a real note that could not be had. The bank plays all of theirs: one player, one instrument. */
  private readonly lost = new Set<number>();
  /** Who waits for a free place, and behind them who asked before somebody wanted something else. */
  private line: Waiting[] = [];
  private later: Waiting[] = [];
  private round: Round = { busy: 0 };
  /** On their way, of all rounds. */
  private out = 0;

  constructor(
    private readonly context: () => BaseAudioContext,
    public font: Font,
    /** The file, or null if there is no such file. */
    private readonly fetcher: (url: string) => Promise<ArrayBuffer | null> = async (url) => {
      const response = await fetch(url, { signal: AbortSignal.timeout(url.startsWith(RECORDINGS_URL) ? RECORDED_PATIENCE_MS : PATIENCE_MS) });
      if (response.status === 404) return null;
      if (!response.ok) throw new Error(`${url}: ${response.status}`);
      return response.arrayBuffer();
    },
  ) {}

  /** The same recordings in another bank, before anyone hears it. */
  in(font: Font): Pick<Samples, "get" | "load" | "folder"> {
    return { folder: (program, pitch, manner) => this.folder(program, pitch, manner, font), get: (program, pitch, manner) => this.get(program, pitch, manner, font), load: (program, pitch, manner) => this.load(program, pitch, manner, font) };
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
      const found = this.here.get(real.url);
      const gain = (font.url ? RECORDED_LEVEL / real.quieter : font.volumeMultiplier) / real.level;
      return found ? { buffer: found.buffer, detune: (pitch - real.pitch) * 100, offset: 0, gain, held: found.held, louder: real.louder } : null;
    }
    const { late, name } = this.place(program, pitch, manner, font);
    const found = this.here.get(name);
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
          const file = this.lost.has(program) ? null : await this.fetched(real.url);
          if (!file) throw new Error(`${real.url}: not there`);
          const buffer = await this.read(real.url, file);
          return { buffer, key: real.pitch, ...(real.held ? { held: goRound(buffer, real.held) } : {}) };
        });
      } catch (error) {
        console.debug("No recording, so the bank plays this instrument:", error);
        this.lost.add(program);
      }
    }
    if (!font.url) throw new Error(`Not recorded: ${likeness(program, pitch, manner)}`);
    const { near, url, name } = this.place(program, pitch, manner, font);
    await this.once(name, async () => {
      // Some instruments stop short of the ends of the piano, and some files are broken. The
      // same note an octave nearer the middle is bent to fit.
      for (let key = near, tries = 0; tries < (program === DRUMS ? 1 : 4); key += near > 60 ? -12 : 12, tries++) {
        const file = await this.fetched(url(key)), buffer = file && await this.read(url(key), file).catch((error: unknown) => void console.debug("A recording that cannot be read:", error));
        if (buffer) return { buffer, key };
      }
      throw new Error(`${name}: 404`);
    });
  }

  private fetched(url: string): Promise<ArrayBuffer | null> {
    return within(url.startsWith(RECORDINGS_URL) ? RECORDED_PATIENCE_MS : PATIENCE_MS, url, this.fetcher(url));
  }
  private read(url: string, file: ArrayBuffer): Promise<AudioBuffer> { return within(READING_MS, url, this.context().decodeAudioData(file)); }

  /** Somebody wants something else now. What was asked for before stands in nobody's way: it comes after. */
  anew(): void {
    this.later = [...this.line, ...this.later];
    this.line = [];
    this.round = { busy: 0 };
  }

  /** Asked for once however many want it, and again only if it failed. */
  private async once(name: string, fetch: () => Promise<Recording>): Promise<void> {
    if (this.here.has(name)) return;
    let asked = this.asked.get(name);
    if (!asked) {
      asked = this.turn(name, fetch);
      this.asked.set(name, asked);
      asked.then((recording) => this.here.set(name, recording), () => this.asked.delete(name));
    } else if (this.later.some((it) => it.name === name)) {
      this.line.push(...this.later.filter((it) => it.name === name));
      this.later = this.later.filter((it) => it.name !== name);
      this.next();
    }
    await asked;
  }

  /** Requests go out in the order they were made, a few at a time. */
  private async turn<T>(name: string, work: () => Promise<T>): Promise<T> {
    const round = await new Promise<Round>((go) => { this.line.push({ name, go }); this.next(); });
    try {
      return await work();
    } finally {
      round.busy -= 1;
      this.out -= 1;
      this.next();
    }
  }
  private next(): void {
    const { round } = this;
    for (let it; round.busy < AT_ONCE && (it = this.line.shift() ?? (this.out < AT_ONCE ? this.later.shift() : undefined)); ) {
      round.busy += 1;
      this.out += 1;
      it.go(round);
    }
  }
}

/** Ask for all of these, in this order. Resolves when every one can be played; rejects if one cannot be had. */
export async function loadAll(samples: Pick<Samples, "get" | "load">, notes: readonly ({ program: number; pitch: number } & Manner)[]): Promise<void> {
  const different = [...new Map(notes.map((n) => [likeness(n.program, n.pitch, n), n])).values()];
  // While they come, an instrument may be given up, and then the notes it had are wanted from the bank.
  for (let missing = different; missing.length; missing = missing.filter((n) => !samples.get(n.program, n.pitch, n)))
    await Promise.all(missing.map((n) => samples.load(n.program, n.pitch, n)));
}
