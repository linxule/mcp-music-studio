/** @file Which sounds a pattern can name without having loaded any. */
import { instrumentNamed } from "./instrument-names.js";
import { TTS_SAMPLE_PREFIX } from "../shared/tts.js";
import sounds from "../shared/data/strudel-sounds.json" with { type: "json" };

const NAMES = new Set<string>([...sounds.samples, ...sounds.gm, ...sounds.synths]);

/** Those that are there from the start, by name and with no bank in front; and say() clips, which the Worker makes (src/shared/tts.ts). */
export const isSound = (name: string): boolean => name.startsWith(TTS_SAMPLE_PREFIX) || NAMES.has(name) || instrumentNamed(name) !== null;
