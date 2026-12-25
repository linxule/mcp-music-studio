// What makes the sound, all of it, for scripts/lib/strudel.mjs to make a function of.
export * from "superdough";
export { registerSoundfonts, getFontBufferSource, getFontPitch, setSoundfontUrl } from "@strudel/soundfonts/fontloader.mjs";
export { getCommonSampleInfo } from "superdough/util.mjs";
export { default as WORKLETS } from "superdough/worklets.mjs?audioworklet";

import { getParamADSR as adsr, getPitchEnvelope as pitch } from "superdough/helpers.mjs";
/** Whoever takes these from outside may play into another context than this superdough: a rendering of ours, a sound that the code makes. Unless they say what time it is there, nothing is late. */
export const getParamADSR = (param, attack, decay, sustain, release, min, max, begin, end, curve, now = -Infinity) => adsr(param, attack, decay, sustain, release, min, max, begin, end, curve, now);
export const getPitchEnvelope = (param, value, begin, end, now = -Infinity) => pitch(param, value, begin, end, now);
