/** The folder each General MIDI program's samples are in, in the soundfonts we use. 128 is the drum kit. */
export {
  GM_DRUMS as DRUMS,
  GM_KIT as KIT,
  GM_DRUM_NAMES as DRUM_NAMES,
  GM_FOLDERS,
} from "../core/gm-catalog.js";

const NAMES = ["C", "Db", "D", "Eb", "E", "F", "Gb", "G", "Ab", "A", "Bb", "B"];
/** Every bank has one recording per semitone between these. */
export const [LOWEST, HIGHEST] = [21, 108];

export const sampleName = (pitch: number) => `${NAMES[pitch % 12]}${Math.floor(pitch / 12) - 1}`;
