/** @file What scripts/hear.mjs runs in a browser: a score, rendered and listened to. */
import { BANDS } from "../../src/hearing/bands.js";
import { Ear, hear } from "../../src/hearing/index.js";
import { hearPattern, hearScore } from "../../src/hearing/listener.js";
import { Weighing } from "../../src/hearing/loudness.js";
import { barsOf, notesOf, partsOf, RATE, soundOf } from "../../src/hearing/score.js";
import { SOUNDFONTS } from "../../src/music-logic.js";
import { arrange, type Wishes } from "../../src/score/arrange.js";
import { drawScore } from "../../src/score/read.js";
import { soundsOf } from "../../src/score/sounds.js";
import { Samples } from "../../src/sound/samples.js";

const samples = new Samples(() => new OfflineAudioContext(2, 1, RATE), SOUNDFONTS.default);

/** `spoil` changes what is played, and not what is written: a check must find it. */
export async function score(abc: string, wishes: Wishes = {}, spoil?: string, keep?: (name: string, channels: Float32Array[]) => Promise<void>) {
  const { score } = drawScore(abc, 700), performance_ = arrange(score, wishes), sounds = soundsOf(performance_);
  const playable = { score, performance: performance_, sounds }, parts = partsOf(performance_), notes = notesOf(playable);
  const played = spoil ? (new Function("sounds", spoil)(structuredClone(sounds)) as typeof sounds) : sounds;
  const mix = new Ear(RATE), before = [new Weighing(RATE), new Weighing(RATE)] as const, ears = parts.map(({ name }) => new Ear(RATE, notes.filter((n) => n.part === name)));
  let [began, rendering, listening] = [performance.now(), 0, 0];
  const tick = () => { const now = performance.now(), took = now - began; began = now; return took; };
  for await (const slice of soundOf({ ...playable, sounds: played }, samples)) {
    rendering += tick();
    mix.push(slice.mix);
    before.forEach((weighing, c) => weighing.push(slice.before[c]!));
    slice.parts.forEach((channels, p) => ears[p]!.push(channels));
    listening += tick();
    if (keep) { await keep("mix", slice.mix); for (const [p, channels] of slice.parts.entries()) await keep(parts[p]!.name, channels); tick(); }
  }
  const asked = { mix: mix.done(), before: [before[0].done(), before[1].done()] as [Float32Array, Float32Array], parts: parts.map(({ name }, p) => ({ name, trace: ears[p]!.done() })), bars: barsOf(playable) };
  const heard = hear(asked);
  return { heard, bars: asked.bars, notes, ms: { rendering, listening, hearing: tick() }, bytes: asked.mix.bands.left.length / BANDS };
}

/** The same as the player does it: in a thread of its own. */
export async function threaded(abc: string, wishes: Wishes = {}, options: Parameters<typeof hearScore>[2] = {}) {
  const { score } = drawScore(abc, 700), performance_ = arrange(score, wishes), began = performance.now();
  let [longest, last, on] = [0, began, true];
  // How long the page stood still while it was listened to.
  const channel = new MessageChannel();
  channel.port1.onmessage = () => { const now = performance.now(); longest = Math.max(longest, now - last); last = now; if (on) channel.port2.postMessage(0); };
  channel.port2.postMessage(0);
  const heard = await hearScore({ score, performance: performance_, sounds: soundsOf(performance_) }, samples, options);
  on = false;
  return { heard, ms: performance.now() - began, stood: longest };
}

export { hearPattern };
