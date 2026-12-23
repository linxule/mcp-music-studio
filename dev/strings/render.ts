// Renders a score to samples in the browser, offline, through the same graph that plays live.
import { perform } from "../../src/score/perform.js";
import { play, prepare, type Recording } from "../../src/score/player.js";
import { readScore } from "../../src/score/read.js";

declare global {
  interface Window { renderScore(abc: string, solo?: number): Promise<{ seconds: number; files: number; prepareMs: number; renderMs: number; wav: string }> }
}

function wav(buffer: AudioBuffer): Uint8Array {
  const [n, channels] = [buffer.length, buffer.numberOfChannels];
  const view = new DataView(new ArrayBuffer(44 + n * channels * 2));
  const text = (at: number, s: string) => [...s].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)));
  text(0, "RIFF"); view.setUint32(4, 36 + n * channels * 2, true); text(8, "WAVEfmt ");
  view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, channels, true);
  view.setUint32(24, buffer.sampleRate, true); view.setUint32(28, buffer.sampleRate * channels * 2, true);
  view.setUint16(32, channels * 2, true); view.setUint16(34, 16, true); text(36, "data"); view.setUint32(40, n * channels * 2, true);
  const data = Array.from({ length: channels }, (_, c) => buffer.getChannelData(c));
  for (let i = 0, at = 44; i < n; i++) for (const d of data) { view.setInt16(at, Math.max(-1, Math.min(1, d[i]!)) * 32767, true); at += 2; }
  return new Uint8Array(view.buffer);
}

window.renderScore = async (abc, solo) => {
  const recordings = (await (await fetch("/strings/index.json")).json()) as Recording[];
  const performance_ = perform(readScore(abc));
  if (solo !== undefined) performance_.voices.forEach((v, i) => { if (i !== solo) v.notes = []; });
  const ctx = new OfflineAudioContext(2, Math.ceil(44100 * (performance_.seconds + 2.5)), 44100);
  const t0 = performance.now();
  const ready = await prepare(performance_, {
    recordings,
    load: async (file) => ctx.decodeAudioData(await (await fetch(`/strings/notes/${file}.m4a`)).arrayBuffer()),
  });
  const t1 = performance.now();
  play(ctx, ready, { zero: 0.1 });
  const rendered = await ctx.startRendering();
  const t2 = performance.now();
  const bytes = wav(rendered);
  let binary = "";
  for (let i = 0; i < bytes.length; i += 32768) binary += String.fromCharCode(...bytes.subarray(i, i + 32768));
  return { seconds: performance_.seconds, files: ready.files.length, prepareMs: t1 - t0, renderMs: t2 - t1, wav: btoa(binary) };
};
