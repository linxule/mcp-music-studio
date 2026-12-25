/** @file A piece as sound, faster than it plays, in a context of its own. */
import { cutOut, renderBit } from "../sound/offline.js";
import { breathing } from "./breath.js";
import { notesOf, tempoReader } from "./ahead.js";
import type { Note, Piece, RenderOptions, Tempo } from "./engine.js";
import { elsewhere } from "./piece.js";
import type { Setting, Sound } from "./sound.js";

/** Strudel moves some notes forward a little, and a limiter begins shut (src/sound/ceiling.ts). The first notes need somewhere to go; it is cut off again. */
const LEAD_SECONDS = 0.25;
/** The most that a master may be behind. */
const LATE_SECONDS = 0.05;

/** Nothing but a sound that never comes takes this long to begin. Its notes are left out from there on. */
const PATIENCE_MS = 10_000;

function orGivenUp<T>(work: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return work;
  signal.throwIfAborted();
  let stop!: () => void;
  const given = new Promise<never>((_, reject) => { stop = () => reject(signal.reason); });
  signal.addEventListener("abort", stop, { once: true });
  return Promise.race([work, given]).finally(() => signal.removeEventListener("abort", stop));
}
/** What became of a note. */
async function endOf(work: Promise<unknown>): Promise<"played" | "failed" | "never"> {
  let timer: ReturnType<typeof setTimeout>;
  const late = new Promise<"never">((resolve) => { timer = setTimeout(resolve, PATIENCE_MS, "never"); });
  return Promise.race([work.then(() => "played" as const, () => "failed" as const), late]).finally(() => clearTimeout(timer));
}

/** Seconds from the beginning, for any cycle after it. */
export function timing(tempi: readonly Tempo[]): { seconds(cycle: number): number; cpsAt(cycle: number): number } {
  let sum = 0;
  const steps = tempi.map((tempo, i, all) => {
    const before = all[i - 1];
    if (before) sum += (tempo.at - before.at) / before.cps;
    return { ...tempo, seconds: sum };
  });
  const stepAt = (cycle: number) => steps.findLast((step) => step.at <= cycle) ?? steps[0]!;
  return { seconds: (cycle) => stepAt(cycle).seconds + (cycle - stepAt(cycle).at) / stepAt(cycle).cps, cpsAt: (cycle) => stepAt(cycle).cps };
}

export async function render(piece: Piece, { from, to, cps, sampleRate = 48000, tailSeconds = 2, level = 1, onProgress, onLeftOut, signal, tempoOf = tempoReader() }: RenderOptions, into: (context: BaseAudioContext) => Sound, settings: readonly Setting[]): Promise<AudioBuffer> {
  const tempi = await tempoOf(piece, from, to, cps, signal), time = timing(tempi), seconds = time.seconds(to) + tailSeconds;
  const context = new OfflineAudioContext(2, Math.ceil((LEAD_SECONDS + seconds + LATE_SECONDS) * sampleRate), sampleRate);
  const sound = into(context);
  sound.level.value = level;
  // Notes that are given ahead count as sounding, and the first of too many would be cut off.
  sound.set([["setMaxPolyphony", [1e6]], ...settings]);
  await sound.ready();
  signal?.throwIfAborted();

  const { notes, problem } = await notesOf(piece, from, to, tempi, signal);
  if (problem !== null) throw new Error(problem);
  // Strudel plays none of these either: a triangle in their place would be a sound that nobody has heard.
  for (const note of notes) if (elsewhere(note)) onLeftOut?.(note, "played elsewhere");
  const due = notes.filter((note) => !elsewhere(note)).map((note) => ({ note, at: LEAD_SECONDS + time.seconds(note.from), cps: time.cpsAt(note.from) }));
  // All there is to fetch, at once and before the first of it is needed. A note whose sound does not come is left out: nothing waits for it twice.
  const without = new Set<Note>(), never = new Set<string>();
  await orGivenUp(Promise.all(due.map(({ note, cps }) => sound.load(note, cps).catch(() => without.add(note)))), signal);
  let next = 0;
  const breath = breathing();
  /** In the order they come: one can cut another off. */
  const rendered = await renderBit(context, async (until, from) => {
    signal?.throwIfAborted();
    if (from) onProgress?.(from / seconds);
    const some = due.slice(next, (next = due.findIndex(({ at }) => at >= until)) < 0 ? (next = due.length) : next);
    for (const { note, at, cps } of some) {
      await breath();
      signal?.throwIfAborted();
      // One note that fails is one note less, as when it plays.
      const end = without.has(note) || never.has(note.sound) || sound.missing(note) ? "failed" : await endOf(sound.play(note, at, cps));
      if (end === "never") never.add(note.sound);
      if (end !== "played") onLeftOut?.(note, "no sound");
    }
    await sound.rooms();
    return next < due.length;
  });
  // Chromium never lets go of a context that has had worklets, nor of what leads to it.
  sound.output.disconnect();
  signal?.throwIfAborted();
  onProgress?.(1);

  return cutOut(rendered, Math.round((LEAD_SECONDS + sound.late) * sampleRate), Math.ceil(seconds * sampleRate));
}
