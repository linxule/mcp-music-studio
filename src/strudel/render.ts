/** @file A piece as sound, faster than it plays, in a context of its own. */
import { breathing } from "./breath.js";
import type { Note, Piece, RenderOptions } from "./engine.js";
import type { Setting, Sound } from "./sound.js";

/** Notes are given to the context a few seconds at a time: a thousand that wait cost as much as a thousand that sound. */
const AT_ONCE_SECONDS = 2;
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
export function timing(piece: Piece, from: number, to: number, cps?: number): { seconds(cycle: number): number; cpsAt(cycle: number): number } {
  let sum = 0;
  const steps = piece.tempo(from, to, cps).map((tempo, i, all) => {
    const before = all[i - 1];
    if (before) sum += (tempo.at - before.at) / before.cps;
    return { ...tempo, seconds: sum };
  });
  const stepAt = (cycle: number) => steps.findLast((step) => step.at <= cycle) ?? steps[0]!;
  return { seconds: (cycle) => stepAt(cycle).seconds + (cycle - stepAt(cycle).at) / stepAt(cycle).cps, cpsAt: (cycle) => stepAt(cycle).cps };
}

export async function render(piece: Piece, { from, to, cps, sampleRate = 48000, tailSeconds = 2, level = 1, onProgress, onLeftOut, signal }: RenderOptions, into: (context: BaseAudioContext) => Sound, settings: readonly Setting[]): Promise<AudioBuffer> {
  const time = timing(piece, from, to, cps), seconds = time.seconds(to) + tailSeconds;
  const context = new OfflineAudioContext(2, Math.ceil((LEAD_SECONDS + seconds + LATE_SECONDS) * sampleRate), sampleRate);
  const sound = into(context);
  sound.level.value = level;
  // Notes that are given ahead count as sounding, and the first of too many would be cut off.
  sound.set([["setMaxPolyphony", [1e6]], ...settings]);
  await sound.ready();
  signal?.throwIfAborted();

  const { notes, problem } = piece.notes(from, to, { cps: piece.tempo(from, to, cps) });
  if (problem !== null) throw new Error(problem);
  // Strudel plays none of these either: a triangle in their place would be a sound that nobody has heard.
  const elsewhere = ({ context }: Note) => !!context.onSchedule && !!context.dominantSchedule;
  for (const note of notes) if (elsewhere(note)) onLeftOut?.(note, "played elsewhere");
  const due = notes.filter((note) => !elsewhere(note)).map((note) => ({ note, at: LEAD_SECONDS + time.seconds(note.from), cps: time.cpsAt(note.from) }));
  // All there is to fetch, at once and before the first of it is needed. A note whose sound does not come is left out: nothing waits for it twice.
  const without = new Set<Note>(), never = new Set<string>();
  await orGivenUp(Promise.all(due.map(({ note, cps }) => sound.load(note, cps).catch(() => without.add(note)))), signal);
  let next = 0;
  const breath = breathing();
  /** In the order they come: one can cut another off. */
  const give = async (until: number) => {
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
  };

  // Firefox cannot stop on the way.
  const stops = typeof context.suspend === "function";
  await give(stops ? AT_ONCE_SECONDS * 2 : Infinity);
  const rendered = await new Promise<AudioBuffer>((resolve, reject) => {
    const stopAt = (at: number) => {
      if (next >= due.length || at >= LEAD_SECONDS + seconds) return;
      void context.suspend(at).then(async () => {
        signal?.throwIfAborted();
        onProgress?.(at / seconds);
        await give(at + AT_ONCE_SECONDS * 2);
        stopAt(at + AT_ONCE_SECONDS);
        await context.resume();
      }).catch(reject);
    };
    if (stops) stopAt(AT_ONCE_SECONDS);
    context.startRendering().then(resolve, reject);
  });
  signal?.throwIfAborted();
  onProgress?.(1);

  const skip = Math.round((LEAD_SECONDS + sound.late) * sampleRate), length = Math.ceil(seconds * sampleRate);
  const cut = new AudioBuffer({ numberOfChannels: rendered.numberOfChannels, length, sampleRate });
  for (let c = 0; c < rendered.numberOfChannels; c++) cut.copyToChannel(rendered.getChannelData(c).subarray(skip, skip + length), c);
  return cut;
}
