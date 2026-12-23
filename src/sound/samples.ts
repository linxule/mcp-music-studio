/**
 * @file Recorded notes, one per semitone per instrument, fetched as they are needed.
 *
 * One cache for everything that makes a sound: the score, a clicked note, a key
 * pressed on the Stage. A recording is asked for once; one that failed is asked
 * for again next time.
 */
import { GM_FOLDERS, HIGHEST, LOWEST, sampleName } from "./gm.js";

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

export class Samples {
  private readonly asked = new Map<string, Promise<AudioBuffer>>();
  private readonly here = new Map<string, AudioBuffer>();
  private readonly waiting: (() => void)[] = [];
  private busy = 0;

  constructor(
    private readonly context: () => BaseAudioContext,
    public font: Font,
    private readonly fetcher: (url: string) => Promise<ArrayBuffer> = async (url) => {
      const response = await fetch(url);
      if (!response.ok) throw new Error(`${url}: ${response.status}`);
      return response.arrayBuffer();
    },
  ) {}

  private place(program: number, pitch: number) {
    const folder = GM_FOLDERS[program] ?? GM_FOLDERS[0]!;
    const near = Math.min(HIGHEST, Math.max(LOWEST, Math.floor(pitch)));
    return { folder, near, url: `${this.font.url}${folder}-mp3/${sampleName(near)}.mp3` };
  }

  /** The recording if it has arrived. */
  get(program: number, pitch: number): Sample | null {
    const { folder, near, url } = this.place(program, pitch);
    const buffer = this.here.get(url);
    if (!buffer) return null;
    const late = this.font.url.endsWith("/abcjs/") ? (LATE[folder] ?? 0) / 1000 : 0;
    return { buffer, detune: (pitch - near) * 100, offset: late, gain: this.font.volumeMultiplier };
  }

  /** Ask for it. Resolves when it is here; rejects if it cannot be had. */
  async load(program: number, pitch: number): Promise<void> {
    const { url } = this.place(program, pitch);
    if (this.here.has(url)) return;
    let asked = this.asked.get(url);
    if (!asked) {
      asked = this.turn(async () => this.context().decodeAudioData(await this.fetcher(url)));
      this.asked.set(url, asked);
      asked.then((buffer) => this.here.set(url, buffer), () => this.asked.delete(url));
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
