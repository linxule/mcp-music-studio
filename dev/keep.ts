/** The engine, the files that are made with it, and the sheet player's own way to play a note, for scripts/verify-keep.mjs. */
import { SOUNDFONTS } from "../src/music-logic";
import { arrange } from "../src/score/arrange";
import { readScore } from "../src/score/read";
import { soundsOf } from "../src/score/sounds";
import { Player } from "../src/sound/player";
import { render } from "../src/sound/render";
import { Weighing, loudnessOf as loudness, sums } from "../src/hearing/loudness";
import { Peaks } from "../src/hearing/peaks";
import { levelOf, loudnessOf } from "../src/sound/level";
import { goRound } from "../src/sound/recorded";
import { loadAll, RECORDED_ONLY, Samples } from "../src/sound/samples";
import { chair } from "../src/sound/seats";
import { ceiling } from "../src/sound/ceiling";
import { strike } from "../src/sound/strike";
import { loadEngine } from "../src/strudel/engine";
import { guess, Levels } from "../src/strudel/level";
import * as files from "../src/strudel/files";
import { changed } from "./change";

const problems: string[] = [];
const engine = await loadEngine({ master: ceiling, even: true, onMissing: (sound) => problems.push(`no sound ${sound}`), onProblem: (message) => problems.push(message) });
const piece = (abc: string) => { const { begins, seconds, ...performance } = arrange(readScore(abc), {}); return { sounds: soundsOf({ begins, seconds, ...performance }), begins, seconds }; };
/** As broadcasters measure it. */
const weighed = (buffer: AudioBuffer) => {
  const [l, r] = [0, 1].map((c) => { const x = buffer.getChannelData(c), weighing = new Weighing(buffer.sampleRate), peaks = new Peaks(buffer.sampleRate); weighing.push(x); peaks.push(x); return { squares: weighing.done(), peak: peaks.done().true }; });
  return loudness(sums(l!.squares, r!.squares), Math.max(l!.peak, r!.peak));
};
/** LUFS of each tenth of a second. */
const slots = (buffer: AudioBuffer) => {
  const [l, r] = [0, 1].map((c) => { const weighing = new Weighing(buffer.sampleRate); weighing.push(buffer.getChannelData(c)); return weighing.done(); });
  return Array.from({ length: Math.floor(l!.length / 10) }, (_, i) => { let sum = 1e-12; for (let k = 10 * i; k < 10 * i + 10; k++) sum += (l![k]! + r![k]!) / 10; return 10 * Math.log10(sum) - 0.691; });
};
Object.assign(window, { engine, files, changed, Levels, guess, problems, sheet: { loadAll, RECORDED_ONLY, Samples, strike, ceiling, chair, render, Player, piece, goRound, levelOf, loudnessOf, weighed, slots, font: SOUNDFONTS.default } });
