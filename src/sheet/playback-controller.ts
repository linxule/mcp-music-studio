/**
 * @file Pure, DOM-free playback, loop, cursor/bar follow, and edit/listening
 * report controller for the sheet music widget (`src/mcp-app.ts`).
 *
 * Parameterized over `TDrawing extends { readonly score: Score }` so unit and
 * property tests can drive real parsed `Score` and `Performance` timelines in
 * Node without SVG/Worker/WebAudio globals while `src/mcp-app.ts` retains full
 * `Drawing` typing.
 */
import { arrange, isKit, type Wishes } from "../score/arrange.js";
import { beatOf } from "../score/metre.js";
import type { Performance } from "../score/perform.js";
import { ratio, toNumber, type Ratio } from "../score/ratio.js";
import type { Score } from "../score/read.js";
import { soundsOf, type Sound } from "../score/sounds.js";
import type { Loop, PlayerEvent } from "../sound/player.js";
import { editReport } from "./report.js";
import {
  barsPlayed,
  fourAround,
  headsAt,
  notesIn,
  notesOf,
  passageOf,
  renamed,
  stretchOf,
  type Passage,
} from "./timeline.js";

/** One press of Slower or Faster, and the range of the two. */
export const PACE_STEP = 0.05;
export const SLOWEST = 0.25;
export const FASTEST = 2;
export const LOAD_FAILED = "Couldn't load sounds — ▶ to retry";
/** Somebody who is written down and has nearly nothing to play has left room for the listener. */
export const LEFT_ROOM = 1 / 8;

export type LoopSide = "from" | "to";
export type SeenMode = "not" | "a moment" | "until";

export interface StatusUpdate {
  text: string;
  isError: boolean;
  seen: SeenMode;
}

export interface LoadedPiece<TDrawing extends { readonly score: Score }> {
  abc: string;
  drawing: TDrawing;
  performance: Performance;
  sounds: Sound[];
}

export interface LoopResolution {
  loop: Loop | null;
  showLoop: { from: number; to: number; bars: readonly [number, number] } | null;
  highlightedNotes: Set<number> | null;
  labels: [string, string];
  passage: Passage | null;
}

export interface PlaybackSyncInput {
  playing: boolean;
  waiting: boolean;
  audioRunning: boolean;
  event?: PlayerEvent | string;
  currentStatusText?: string;
}

export interface PlaybackSyncResult {
  audible: boolean;
  loading: boolean;
  becameBegun: boolean;
  emitPlayPressed: boolean;
  status: StatusUpdate | null;
}

export interface CursorUpdate {
  heads: Set<number>;
  litChanged: boolean;
  updatePosition: boolean;
}

export interface LoopStepOutcome {
  resolved: LoopResolution | null;
  seekTo: number | null;
  statusMessage: string | null;
}

export type EditValidation =
  | { ok: true; warnings: string | null }
  | { ok: false; editorError: string; statusError: string };

export type ListeningPlan =
  | { action: "keep" }
  | { action: "none" }
  | { action: "savedata"; reportToSend: string }
  | {
      action: "start";
      signal: AbortSignal;
      initialReportToSend: string | null;
      markWorks: () => void;
      finish: (soundReport: string) => string | null;
    };

export interface SheetPlaybackController<
  TDrawing extends { readonly score: Score } = { readonly score: Score },
> {
  readonly piece: LoadedPiece<TDrawing> | null;
  readonly played: readonly { at: number; bar: number }[];
  readonly chosen: ReadonlySet<number>;
  readonly lit: ReadonlySet<number>;
  readonly isLooping: boolean;
  readonly loopChosen: ReadonlySet<number> | null;
  readonly activeLoop: Loop | null;
  readonly asked: number | null;
  readonly presses: number;
  readonly pressed: boolean;
  readonly playPressed: boolean;
  readonly begun: boolean;
  readonly failed: boolean;
  readonly seeking: boolean;
  readonly reported: string;
  readonly told: Readonly<{ edit: string; sound: string }>;

  resetForInput(): void;
  markUnbegun(): void;
  adopt(abc: string, drawing: TDrawing, wishes: Wishes, prearranged?: Performance): LoadedPiece<TDrawing>;
  clear(): void;
  beginArrange(): { ticket: number; target: LoadedPiece<TDrawing> } | null;
  commitArrange(ticket: number, target: LoadedPiece<TDrawing>, performance: Performance): LoadedPiece<TDrawing> | null;
  updateDrawing(abc: string, drawing: TDrawing): boolean;
  setFailed(isError: boolean): void;
  onLoadFailed(): StatusUpdate;
  isAudioBlocked(playing: boolean, waiting: boolean, audioRunning: boolean): boolean;
  decidePlayToggle(input: { playing: boolean; waiting: boolean; audioRunning: boolean; latchConsumed: boolean }): "start" | "pause";
  recordStart(): number;
  recordPause(): number;
  recordStop(): number;
  recordPress(): number;
  syncPlayback(input: PlaybackSyncInput): PlaybackSyncResult;
  studioPlaybackState(playing: boolean, audioRunning: boolean): "playing" | "audio-blocked" | "stopped";
  beginSeek(): void;
  endSeek(): void;
  updateCursor(position: number, playing: boolean): CursorUpdate | null;
  rulerMarks(): { at: number; name: number }[];
  barAt(t: number): number;
  barStartTime(barIndex: number): number | null;
  beat(): Ratio;
  beatSeconds(): number;
  updateSelection(editorValue: string, from: number, to: number): { chosen: Set<number>; passage: Passage | null };
  noteSelectionRange(noteId: number, extend: boolean, selStart: number, selEnd: number): { from: number; to: number } | null;
  loopBars(): readonly [number, number];
  loopSaid(): string;
  resolveLoop(position: number): LoopResolution | null;
  enableWholeLoop(position: number): LoopResolution | null;
  loopOver(from: number, to: number, position: number): LoopResolution | null;
  intoLoopTarget(loop: Loop | null, position: number): number | null;
  toggleLoop(position: number): { active: boolean; resolved: LoopResolution; seekTo: number | null } | null;
  setLoopEnd(side: LoopSide, bar: number, done: boolean, position: number): LoopStepOutcome | null;
  dragLoopEnd(side: LoopSide, t: number, done: boolean, position: number): LoopStepOutcome | null;
  stepLoopEnd(side: LoopSide, by: number, position: number): LoopStepOutcome | null;
  goTo(t: number, position: number, exactly?: boolean): { seekTo: number; loopResolved: LoopResolution | null; statusMessage: string | null };
  moveLoopToStaffBar(bar: number, position: number): { resolved: LoopResolution; seekTo: number | null; statusMessage: string } | null;
  pickJoinTarget<TPlayer extends { readonly id: string; readonly parts: readonly string[] }>(closeTo: TPlayer | null, players: readonly TPlayer[]): string | null;
  validateEditedScore(score: Score): EditValidation;
  setReportedBaseline(abc: string): void;
  updateReport(news: Partial<{ edit: string; sound: string }>): string;
  reportEditIfChanged(abc: string, score: Score): string | null;
  abortListening(): void;
  planListening(opts: { slow: boolean; playing: boolean; waiting: boolean; contextSupported: boolean; disposed: boolean; saveData: boolean }): ListeningPlan;
}

interface ActiveListening {
  to: Performance;
  stop: AbortController;
  at: "waits" | "works" | "done";
}

/** Whether there is an engraved note glyph for this beat duration (with or without dot). */
export const isBeatNote = ({ n, d }: Ratio): boolean =>
  (n === 1n && d <= 16n) || (n === 3n && d >= 2n && d <= 16n);

/** Clamp playback pace multiplier into `[SLOWEST, FASTEST]` rounded to 3 decimals. */
export function clampPace(rate: number): number {
  return Math.min(FASTEST, Math.max(SLOWEST, Math.round(rate * 1000) / 1000));
}

/** Compute next pace for a dial step (`by === 0` resets to `1`). */
export function stepPace(currentRate: number, by: number): number {
  return by ? clampPace(currentRate + by * PACE_STEP) : 1;
}

/** Format severe or non-severe parser/musicology problems with optional line prefixes. */
export function problemsIn(score: Score, severe: boolean): string[] {
  return score.problems
    .filter((p) => p.severe === severe)
    .map((p) => (p.line ? `Line ${p.line}: ${p.message}` : p.message));
}

/** Why nothing is known about how the current version sounds. */
export function unheard(why = ""): string {
  return `How this version sounds has not been measured${why ? `: ${why}` : " yet"}.`;
}

/** True when a written non-drum performer plays in at most `LEFT_ROOM` of their bars. */
export function hasLeftRoom(score: Score, partKeys: readonly string[]): boolean {
  const theirs = score.voices.filter(
    (v) => partKeys.includes(`voice ${v.id}`) && !isKit(v),
  );
  return (
    theirs.length > 0 &&
    theirs.every(
      (v) =>
        new Set(v.notes.filter((n) => n.pitches.length).map((n) => n.bar)).size <=
        v.bars.length * LEFT_ROOM,
    )
  );
}

export function createSheetPlaybackController<
  TDrawing extends { readonly score: Score } = { readonly score: Score },
>(): SheetPlaybackController<TDrawing> {
  let piece: LoadedPiece<TDrawing> | null = null;
  let looping: { chosen: Set<number> | null } | null = null;
  let activeLoop: Loop | null = null;
  let played: { at: number; bar: number }[] = [];
  let chosen: Set<number> = new Set();
  let lit: ReadonlySet<number> = new Set();
  let asked: number | null = null;
  let arranging = 0;

  let presses = 0;
  let pressed = false;
  let playPressed = false;
  let begun = false;
  let failed = false;
  let seeking = false;

  let reported = "";
  let told: { edit: string; sound: string } = { edit: "", sound: "" };
  let listening: ActiveListening | null = null;

  const isAudioBlocked = (playing: boolean, waiting: boolean, audioRunning: boolean): boolean =>
    (playing || waiting) && !audioRunning;

  const barAt = (t: number): number =>
    (played.findLast((p) => p.at <= t + 1e-3) ?? played[0])?.bar ?? 0;

  const beat = (): Ratio => {
    const { tempo, voices } = piece?.drawing.score ?? {};
    const bar = voices?.[0]?.bars[0];
    const named = tempo?.[0]?.beat ?? (bar ? beatOf(bar.signature) : ratio(1, 4));
    return isBeatNote(named) ? named : ratio(1, 4);
  };

  const loopBars = (): readonly [number, number] => {
    const score = piece!.drawing.score;
    return (
      (looping?.chosen && passageOf(score, looping.chosen)?.bars) || [
        0,
        Math.max(...score.voices.map((v) => v.bars.length)) - 1,
      ]
    );
  };

  const loopSaid = (): string => {
    const [from, to] = loopBars();
    return from === to
      ? `Looping bar ${from + 1}`
      : `Looping bars ${from + 1} to ${to + 1}`;
  };

  const resolveLoop = (position: number): LoopResolution | null => {
    if (!piece) return null;
    const { heads, seconds } = piece.performance;
    const { score } = piece.drawing;
    const stretch = looping?.chosen && stretchOf(heads, looping.chosen, score, position);
    if (looping && !stretch) looping.chosen = null;
    const goes = looping ? (stretch ?? { from: 0, to: seconds }) : null;
    activeLoop = goes;
    const bars = loopBars();
    return {
      loop: goes,
      showLoop: goes && { ...goes, bars },
      highlightedNotes: goes && (looping!.chosen ?? notesOf(score, bars)),
      labels: [String(bars[0] + 1), String(bars[1] + 1)],
      passage: passageOf(score, chosen),
    };
  };

  const loopOver = (from: number, to: number, position: number): LoopResolution | null => {
    if (!piece) return null;
    looping = { chosen: notesOf(piece.drawing.score, [from, to]) };
    return resolveLoop(position);
  };

  const intoLoopTarget = (loop: Loop | null, position: number): number | null =>
    loop && (position >= loop.to || (position < loop.from && loop.from > 1e-3))
      ? loop.from
      : null;

  const setLoopEnd = (
    side: LoopSide,
    bar: number,
    done: boolean,
    position: number,
  ): LoopStepOutcome | null => {
    if (!piece || !looping) return null;
    const [from, to] = loopBars();
    const next =
      side === "from"
        ? ([Math.max(0, Math.min(bar, to)), to] as const)
        : ([from, Math.max(bar, from)] as const);
    const resolved =
      next[0] !== from || next[1] !== to
        ? loopOver(next[0], next[1], position)
        : null;
    if (!done) return { resolved, seekTo: null, statusMessage: null };
    return {
      resolved,
      seekTo: intoLoopTarget(activeLoop, position),
      statusMessage: loopSaid(),
    };
  };

  const moveLoopWindow = (
    bar: number,
    exactly: boolean,
    position: number,
  ): { resolved: LoopResolution; statusMessage: string } => {
    const [from, to] = loopBars();
    const long = to - from + 1;
    const begin = exactly ? bar : from + Math.floor((bar - from) / long) * long;
    const resolved = loopOver(Math.max(0, begin), begin + long - 1, position)!;
    return { resolved, statusMessage: loopSaid() };
  };

  const updateReport = (news: Partial<{ edit: string; sound: string }>): string => {
    Object.assign(told, news);
    return [told.edit, told.sound].filter(Boolean).join("\n");
  };

  const abortListening = (): void => {
    listening?.stop.abort();
    listening = null;
  };

  return {
    get piece() { return piece; },
    get played() { return played; },
    get chosen() { return chosen; },
    get lit() { return lit; },
    get isLooping() { return looping !== null; },
    get loopChosen() { return looping?.chosen ?? null; },
    get activeLoop() { return activeLoop; },
    get asked() { return asked; },
    get presses() { return presses; },
    get pressed() { return pressed; },
    get playPressed() { return playPressed; },
    get begun() { return begun; },
    get failed() { return failed; },
    get seeking() { return seeking; },
    get reported() { return reported; },
    get told() { return told; },

    resetForInput() {
      told = { edit: "", sound: "" };
      asked = null;
      looping = null;
      activeLoop = null;
    },

    markUnbegun() {
      begun = false;
    },

    adopt(abc, drawing, wishes, prearranged) {
      if (looping?.chosen && piece) {
        looping.chosen = renamed(looping.chosen, piece.drawing.score, drawing.score);
      }
      chosen = new Set();
      lit = new Set();
      const performance = prearranged ?? arrange(drawing.score, wishes);
      const sounds = soundsOf(performance);
      piece = { abc, drawing, performance, sounds };
      played = barsPlayed(performance.heads, drawing.score);
      return piece;
    },

    clear() {
      piece = null;
      looping = null;
      activeLoop = null;
      abortListening();
      played = [];
      chosen = new Set();
      lit = new Set();
    },

    beginArrange: () => (piece ? { ticket: ++arranging, target: piece } : null),

    commitArrange(ticket, target, performance) {
      if (ticket !== arranging || piece !== target) return null;
      piece.performance = performance;
      piece.sounds = soundsOf(performance);
      played = barsPlayed(performance.heads, piece.drawing.score);
      return piece;
    },

    updateDrawing(abc, drawing) {
      if (!piece || piece.abc !== abc) return false;
      piece.drawing = drawing;
      lit = new Set();
      return true;
    },

    setFailed(isError) {
      failed = isError;
    },

    onLoadFailed() {
      pressed = false;
      failed = true;
      return { text: LOAD_FAILED, isError: true, seen: "until" };
    },

    isAudioBlocked,

    decidePlayToggle(input) {
      const wasBlocked =
        input.latchConsumed ||
        isAudioBlocked(input.playing, input.waiting, input.audioRunning);
      return !(input.playing || input.waiting) || wasBlocked ? "start" : "pause";
    },

    recordStart() {
      pressed = true;
      return ++presses;
    },
    recordPause: () => ++presses,
    recordStop() {
      pressed = false;
      return ++presses;
    },
    recordPress: () => ++presses,

    syncPlayback(input) {
      const audible = input.playing && input.audioRunning;
      const loading = input.waiting && input.audioRunning;
      let becameBegun = false;
      if (audible) {
        becameBegun = !begun;
        begun = true;
      }
      let emitPlayPressed = false;
      if (audible && pressed) {
        pressed = false;
        if (!playPressed) {
          playPressed = true;
          emitPlayPressed = true;
        }
      }

      let status: StatusUpdate | null = null;
      // An error stays up, except a failed load, which another try answers.
      if (
        input.event !== "failed" &&
        piece &&
        (!failed || ((audible || input.waiting) && input.currentStatusText === LOAD_FAILED))
      ) {
        failed = false;
        if (!audible && loading) {
          status = { text: "Loading sounds…", isError: false, seen: "until" };
        } else {
          const text = audible
            ? looping?.chosen
              ? loopSaid()
              : "Playing..."
            : input.event === "paused"
              ? "Paused"
              : input.event === "finished"
                ? "Finished — ▶ to play again"
                : "Click ▶ to play";
          status = { text, isError: false, seen: "not" };
        }
      }

      return { audible, loading, becameBegun, emitPlayPressed, status };
    },

    studioPlaybackState: (playing, audioRunning) =>
      playing && audioRunning ? "playing" : playing ? "audio-blocked" : "stopped",

    beginSeek() {
      seeking = true;
    },
    endSeek() {
      seeking = false;
    },

    updateCursor(position, playing) {
      if (!piece) return null;
      const now =
        playing || position > piece.performance.begins
          ? headsAt(piece.performance.heads, position)
          : new Set<number>();
      const litChanged = now.size !== lit.size || ![...now].every((id) => lit.has(id));
      if (litChanged) lit = now;
      return { heads: now, litChanged, updatePosition: !seeking };
    },

    rulerMarks: () => played.map(({ at, bar }) => ({ at, name: bar + 1 })),
    barAt,

    barStartTime(barIndex) {
      if (!piece) return null;
      const bars = new Map(
        piece.drawing.score.voices.flatMap((v) =>
          v.notes.filter((n) => n.bar === barIndex).map((n) => [n.id, n] as const),
        ),
      );
      const start = piece.performance.heads.find((h) => bars.has(h.id));
      return start ? start.from : null;
    },

    beat,
    beatSeconds: () =>
      (piece?.drawing.score.tempo[0]?.secondsPerWhole ?? 2) * toNumber(beat()),

    updateSelection(editorValue, from, to) {
      chosen =
        piece && editorValue === piece.abc && to > from
          ? notesIn(piece.drawing.score, from, to)
          : new Set();
      return { chosen, passage: piece ? passageOf(piece.drawing.score, chosen) : null };
    },

    noteSelectionRange(noteId, extend, selStart, selEnd) {
      if (!piece) return null;
      const notes = piece.drawing.score.voices.flatMap((v) => v.notes);
      const note = notes.find((n) => n.id === noteId);
      if (!note) return null;
      let { start: from, end: to } = note.span;
      const [only] = chosen;
      const second =
        chosen.size === 1 &&
        only !== noteId &&
        notes.find((n) => n.id === only)?.voice === note.voice;
      if ((extend || second) && selEnd > selStart) {
        from = Math.min(from, selStart);
        to = Math.max(to, selEnd);
      }
      return { from, to };
    },

    loopBars,
    loopSaid,
    resolveLoop,

    enableWholeLoop(position) {
      if (!piece) return null;
      looping = { chosen: null };
      return resolveLoop(position);
    },

    loopOver,
    intoLoopTarget,

    toggleLoop(position) {
      if (!piece) return null;
      if (looping) {
        looping = null;
      } else {
        const { score } = piece.drawing;
        const here = barAt(position);
        const bars = Math.max(...score.voices.map((v) => v.bars.length));
        const [one] = chosen;
        if (chosen.size === 1) {
          asked = score.voices.flatMap((v) => v.notes).find((n) => n.id === one)!.bar;
        }
        const four =
          asked !== null && (chosen.size || (here >= asked && here < asked + 4))
            ? ([asked, asked + 3] as const)
            : fourAround(score, here);
        looping = {
          chosen:
            chosen.size > 1
              ? passageOf(score, chosen)!.notes
              : chosen.size || bars > 8
                ? notesOf(score, four)
                : null,
        };
      }
      const resolved = resolveLoop(position)!;
      const seekTo = looping ? intoLoopTarget(resolved.loop, position) : null;
      return { active: looping !== null, resolved, seekTo };
    },

    setLoopEnd,

    dragLoopEnd(side, t, done, position) {
      if (!piece || !played.length) return null;
      const at = [...played.map((p) => p.at), piece.performance.seconds];
      const near = at.reduce(
        (best, x, i) => (Math.abs(x - t) < Math.abs(at[best]! - t) ? i : best),
        0,
      );
      const index = Math.min(
        played.length - 1,
        Math.max(0, side === "from" ? near : near - 1),
      );
      return setLoopEnd(side, played[index]!.bar, done, position);
    },

    stepLoopEnd(side, by, position) {
      if (!piece || !looping) return null;
      return setLoopEnd(side, loopBars()[side === "from" ? 0 : 1] + by, true, position);
    },

    goTo(t, position, exactly = false) {
      asked = barAt(t);
      if (
        looping?.chosen &&
        activeLoop &&
        (t < activeLoop.from - 1e-3 || t >= activeLoop.to - 1e-3)
      ) {
        const moved = moveLoopWindow(asked, exactly, position);
        return {
          seekTo: t,
          loopResolved: moved.resolved,
          statusMessage: moved.statusMessage,
        };
      }
      return { seekTo: t, loopResolved: null, statusMessage: null };
    },

    moveLoopToStaffBar(bar, position) {
      if (!piece || !looping?.chosen) return null;
      const firstId =
        piece.drawing.score.voices.flatMap((v) => v.notes).find((n) => n.bar === bar)?.id ?? -1;
      if (looping.chosen.has(firstId)) return null;
      const moved = moveLoopWindow(bar, false, position);
      asked = loopBars()[0];
      return {
        resolved: moved.resolved,
        seekTo: moved.resolved.loop?.from ?? null,
        statusMessage: moved.statusMessage,
      };
    },

    pickJoinTarget(closeTo, players) {
      if (closeTo) return closeTo.id;
      const score = piece?.drawing.score;
      const sparse = score ? players.find((p) => hasLeftRoom(score, p.parts)) : undefined;
      return (sparse ?? players[0])?.id ?? null;
    },

    validateEditedScore(score) {
      const severe = problemsIn(score, true);
      if (severe.length || !score.voices.some((v) => v.notes.length)) {
        return {
          ok: false,
          editorError: severe.join("\n") || "There are no notes in this.",
          statusError: "ABC has errors — the last good version is still on the page",
        };
      }
      return { ok: true, warnings: problemsIn(score, false).join("\n") || null };
    },

    setReportedBaseline(abc) {
      reported = abc;
    },
    updateReport,

    reportEditIfChanged(abc, score) {
      if (abc === reported) return null;
      reported = abc;
      return updateReport({ edit: editReport(score) });
    },

    abortListening,

    planListening(opts) {
      const plays = opts.slow && (opts.playing || opts.waiting);
      if (
        listening &&
        listening.to === piece?.performance &&
        !(plays && listening.at === "works")
      ) {
        return { action: "keep" };
      }
      abortListening();
      if (!piece || !begun || opts.disposed || !opts.contextSupported) {
        return { action: "none" };
      }
      const stop = new AbortController();
      const now: ActiveListening = { to: piece.performance, stop, at: "waits" };
      listening = now;
      if (opts.saveData) {
        now.at = "done";
        return {
          action: "savedata",
          reportToSend: updateReport({
            sound: unheard("this device is set to save data"),
          }),
        };
      }
      const initialReportToSend =
        told.sound || opts.slow ? updateReport({ sound: unheard() }) : null;
      return {
        action: "start",
        signal: stop.signal,
        initialReportToSend,
        markWorks: () => {
          if (!stop.signal.aborted) now.at = "works";
        },
        finish: (soundReport: string) => {
          if (stop.signal.aborted) return null;
          now.at = "done";
          return updateReport({ sound: soundReport });
        },
      };
    },
  };
}
