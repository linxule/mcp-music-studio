/**
 * @file An own sound that goes with the piece: a line of code with the recording in it. Whoever gets the
 * code has the sound, here and at strudel.cc, and nothing is stored anywhere that the code is not.
 *
 * Eight bits a value, as telephones have it, and only as many values as there is room for: a door, a
 * word or a drum are as good as they were; half a minute is not.
 */
import { bytesToBase64 } from "../../src/bytes-to-base64.js";
import type { Raw } from "../../src/strudel/sounds/prepare.js";

/** Best first. Below the last one speech is no longer speech. */
const RATES = [32_000, 22_050, 16_000, 11_025];
const HEAD = 58;

/** For each value one byte of ITU-T G.711, whose steps are small where the sound is soft. */
export function muLaw(value: number): number {
  const v = Math.max(-1, Math.min(1, value)) * 32_635, magnitude = Math.min(32_635, Math.abs(v)) + 132;
  const octave = Math.max(0, Math.floor(Math.log2(magnitude)) - 7);
  return ~((v < 0 ? 0x80 : 0) | (octave << 4) | ((magnitude >> (octave + 3)) & 0x0f)) & 0xff;
}

/** One channel at another rate; what the new one cannot hold is taken out first. */
export function atRate({ channels, rate }: Raw, to: number): Float32Array {
  const step = rate / to, length = Math.floor(channels[0]!.length / step), out = new Float32Array(length);
  const mix = (i: number) => { let sum = 0; for (const c of channels) sum += c[i] ?? 0; return sum / channels.length; };
  const width = 12, cut = Math.min(1, 1 / step) * 0.94, reach = Math.ceil(width / cut);
  for (let i = 0; i < length; i++) {
    const at = i * step, near = Math.floor(at);
    let sum = 0, weight = 0;
    for (let k = near - reach + 1; k <= near + reach; k++) {
      const x = at - k, y = x * cut, w = Math.abs(y) >= width ? 0 : (y === 0 ? 1 : Math.sin(Math.PI * y) / (Math.PI * y)) * Math.cos((Math.PI * y) / (2 * width)) ** 2;
      sum += w * mix(k);
      weight += w;
    }
    out[i] = sum / weight;
  }
  return out;
}

function wav(values: Float32Array, rate: number): Uint8Array {
  const bytes = new Uint8Array(HEAD + values.length + (values.length & 1)), view = new DataView(bytes.buffer);
  const text = (at: number, word: string) => [...word].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)));
  text(0, "RIFF"), view.setUint32(4, bytes.length - 8, true), text(8, "WAVEfmt "), view.setUint32(16, 18, true);
  view.setUint16(20, 7, true), view.setUint16(22, 1, true), view.setUint32(24, rate, true), view.setUint32(28, rate, true), view.setUint16(32, 1, true), view.setUint16(34, 8, true);
  text(38, "fact"), view.setUint32(42, 4, true), view.setUint32(46, values.length, true), text(50, "data"), view.setUint32(54, values.length, true);
  values.forEach((v, i) => view.setUint8(HEAD + i, muLaw(v)));
  return bytes;
}

const NAMES = ["c", "cs", "d", "ds", "e", "f", "fs", "g", "gs", "a", "as", "b"];

export interface Carried {
  /** To stand before the pattern. */
  line: string;
  /** Values a second that there was room for. */
  rate: number;
}

/**
 * Null when it does not fit into so many characters, even at its worst.
 * `tuned` for a piece that plays it with notes: then a C is a C. Strudel cannot have both, and a sound
 * without a note would be two octaves too low.
 */
export function carried(name: string, sound: Raw & { pitch: number | null }, room: number, { tuned = false } = {}): Carried | null {
  const seconds = sound.channels[0]!.length / sound.rate, key = tuned && sound.pitch !== null ? Math.round(sound.pitch) : null;
  // Strudel knows whole notes only: the rest is made up for in the rate that the file says it has.
  const bent = key === null ? 1 : 2 ** ((key - sound.pitch!) / 12);
  const put = (data: string) => `samples({ ${name}: ${key === null ? `'${data}'` : `{ ${NAMES[key % 12]}${Math.floor(key / 12) - 1}: '${data}' }`} })`;
  const around = put("data:audio/wav;base64,").length;
  for (const rate of RATES) {
    if (rate > sound.rate * 1.01 || around + 4 * Math.ceil((HEAD + seconds * rate + 1) / 3) > room) continue;
    return { line: put(`data:audio/wav;base64,${bytesToBase64(wav(atRate(sound, rate), Math.round(rate * bent)))}`), rate };
  }
  return null;
}
