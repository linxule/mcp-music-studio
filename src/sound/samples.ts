/**
 * @file Recorded notes, one per semitone per instrument, fetched as they are needed.
 *
 * One cache for everything that makes a sound: the score, a clicked note, a key
 * pressed on the Stage. A recording is asked for once; one that failed is asked
 * for again next time.
 */
import { DRUMS, GM_FOLDERS, HIGHEST, KIT, LOWEST, sampleName } from "./gm.js";

export interface Font {
  url: string;
  volumeMultiplier: number;
}

/** A recording, and how to play it at the pitch that was asked for. */
export interface Sample {
  buffer: AudioBuffer;
  /** Cents to bend it by: quarter-tones, and pitches past either end of the piano. */
  detune: number;
  /** Seconds of silence before the note speaks. */
  offset: number;
  gain: number;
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

/** The recording that is here for a key, and the key it was made at. */
interface Recording { buffer: AudioBuffer; key: number }
/** Keys of the drum channel with no drum on them make no sound, and nothing waits for one. */
const silent = (program: number, pitch: number) => program === DRUMS && (pitch < KIT[0] || pitch > KIT[1]);

export class Samples {
  private readonly asked = new Map<string, Promise<Recording>>();
  private readonly here = new Map<string, Recording>();
  private readonly waiting: (() => void)[] = [];
  private busy = 0;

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
  ) {}

  /** The same recordings in another bank, before anyone hears it. */
  in(font: Font): Pick<Samples, "get" | "load"> {
    return { get: (program, pitch) => this.get(program, pitch, font), load: (program, pitch) => this.load(program, pitch, font) };
  }

  private place(program: number, pitch: number, font: Font) {
    const light = font.url.endsWith("/abcjs/");
    const folder = GM_FOLDERS[program] ?? GM_FOLDERS[0]!;
    // The one instrument the banks spell differently.
    const spelt = folder === "lead_8_bass_lead" && !light ? "lead_8_bass__lead" : folder;
    const near = Math.min(HIGHEST, Math.max(LOWEST, Math.floor(pitch)));
    const url = (key: number) => `${font.url}${spelt}-mp3/${sampleName(key)}.mp3`;
    return { late: light ? (LATE[folder] ?? 0) / 1000 : 0, near, url, name: url(near) };
  }

  /** The recording if it has arrived. */
  get(program: number, pitch: number, font = this.font): Sample | null {
    if (silent(program, pitch)) return { buffer: this.context().createBuffer(1, 1, 44_100), detune: 0, offset: 0, gain: 0 };
    const { late, name } = this.place(program, pitch, font);
    const found = this.here.get(name);
    if (!found) return null;
    return { buffer: found.buffer, detune: (pitch - found.key) * 100, offset: late, gain: font.volumeMultiplier };
  }

  /** Ask for it. Resolves when it is here; rejects if it cannot be had. */
  async load(program: number, pitch: number, font = this.font): Promise<void> {
    const { near, url, name } = this.place(program, pitch, font);
    if (silent(program, pitch) || this.here.has(name)) return;
    let asked = this.asked.get(name);
    if (!asked) {
      asked = this.turn(async () => {
        // Some instruments stop short of the ends of the piano. The same note an octave
        // nearer the middle is bent to fit.
        for (let key = near, tries = 0; tries < (program === DRUMS ? 1 : 4); key += near > 60 ? -12 : 12, tries++) {
          const file = await this.fetcher(url(key));
          if (file) return { buffer: await this.context().decodeAudioData(file), key };
        }
        throw new Error(`${name}: 404`);
      });
      this.asked.set(name, asked);
      asked.then((recording) => this.here.set(name, recording), () => this.asked.delete(name));
    }
    await asked;
  }

  /** Requests go out in the order they were made, a few at a time. */
  private async turn<T>(work: () => Promise<T>): Promise<T> {
    if (this.busy >= AT_ONCE) await new Promise<void>((go) => this.waiting.push(go));
    this.busy += 1;
    try {
      return await work();
    } finally {
      this.busy -= 1;
      this.waiting.shift()?.();
    }
  }
}
