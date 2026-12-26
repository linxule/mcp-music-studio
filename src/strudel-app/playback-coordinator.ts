import {
  GestureAudioLatch,
  playbackState,
  type PlaybackState,
} from "../audio-unlock";
import { Back, type By } from "../pattern/back";
import type { ApplyOutcome } from "../session-client";
import { sourceLineNote } from "../shared/line-map";
import { withoutSoundData } from "../shared/own-sound-shape";
import { swapBar } from "../shared/session";
import type { Piece, Problem } from "../strudel/engine";
import type { StudioSwapHooks } from "../studio-session";
import type { StatusType } from "./state";

export const AUDIO_RESUME_TIMEOUT_MS = 1500;
export const AUDIO_SETTLE_MS = 300;
export const AUDIO_BLOCKED_STATUS = "Tap Play to start audio";
export const SWAP_REPLACED_ERROR =
  "replaced before it played by a newer edit, swap, update, play, undo or stop";
export const VIDEO_SAVE_UNAVAILABLE_STATUS =
  "Nothing can be saved in this app. Ask Claude for a link to share: its page can record this.";

export function combineAbortSignals(
  ...signals: (AbortSignal | undefined)[]
): { signal: AbortSignal; over(): void } {
  const both = new AbortController();
  const end = () => both.abort();
  const over = () => {
    for (const signal of signals) signal?.removeEventListener("abort", end);
  };
  for (const signal of signals) {
    if (signal?.aborted) end();
    else signal?.addEventListener("abort", end, { once: true });
  }
  return { signal: both.signal, over };
}

export interface StatusUpdate {
  text: string;
  type: StatusType;
}

export interface FollowMusicOptions {
  started?: boolean;
  audioState?: string | null | undefined;
  recording?: boolean;
  hasError?: boolean;
  stopMissing?: () => boolean;
}

export type RecordButtonDecision = "start" | "stop" | StatusUpdate;

export interface SavedSummary {
  what: string;
  loop: string;
}

export interface PlaybackHost<TEditor = unknown> {
  playing?(): boolean;
  blocked?(): boolean;
  setPlayState?(playing: boolean, blocked: boolean): void;
  started?(): boolean;
  audioState?(): string | null | undefined;
  recording?(): boolean;
  statusText?(): string;
  hasError?(): boolean;
  stopMissing?(): boolean;
  wake?(): void;
  clearLayers?(): void;
  watchAudio?(): void;
  rest?(): void;
  renderPlay?(): void;
  reportState?(): void;
  nudge?(): void;
  quietSpeech?(): void;
  setStatus?(text: string, type?: StatusType): void;
  loadEditor?(): Promise<TEditor | null>;
  hasEngine?(): boolean;
  putCode?(editor: TEditor, code: string): void;
  commitSwap?(code: string, sent: string): void;
  clock?(): { asked: number | null; heard: number | null; cps: number };
  cycle?(): number | null;
  clearReport?(): void;
  lastReport?(): string;
  liveCode?(): string;
  evaluate?(options: { at?: () => number; signal: AbortSignal }): Promise<{
    mistake: Problem | null;
    arrived: boolean;
  }>;
  pollMs?: number;
}

export interface PlaybackCoordinator {
  readonly back: Back;
  readonly gestureLatch: GestureAudioLatch;
  by: By;
  playIntent: boolean;
  playPressed: boolean;
  starting: boolean;
  piece: Piece | null;
  playing: boolean;
  blocked: boolean;
  heldStatus: StatusUpdate | null;
  swapSeq: number;
  withdraw(): void;
  standDown(): number;
  ownLevel(): false | undefined;
  beginEval(options?: { signal?: AbortSignal; own?: boolean }): {
    byPress: boolean;
    who: By;
    brings: boolean | undefined;
    signal: AbortSignal;
    over(): void;
  };
  noteArrived(nextPiece: Piece, code: string, who: By): void;
  finishEval(arrived: boolean, byPress: boolean, play: boolean): boolean;
  claimReportOnce(kind: "stage" | "speech"): boolean;
  readChanged(liveCode: string): { waits: boolean; back: boolean };
  takeUndo(): { to: string; evaluate: boolean; own: boolean | undefined } | null;
  setStarting(on: boolean): void;
  playButton(): { playing: boolean; starting: boolean };
  playbackState(started?: boolean, ctxState?: string | null | undefined): PlaybackState;
  isAudioBlocked(started?: boolean, ctxState?: string | null | undefined): boolean;
  followAudio(started?: boolean, ctxState?: string | null | undefined): boolean;
  showPlayingStatus(text: string, type: StatusType): StatusUpdate;
  followMusic(playing: boolean, options?: FollowMusicOptions): StatusUpdate | null;
  updatePlayState(
    playing: boolean,
    options?: { started?: boolean; audioState?: string | null | undefined; recording?: boolean },
  ): StatusUpdate | null;
  syncAudioState(options?: {
    started?: boolean;
    audioState?: string | null | undefined;
    recording?: boolean;
    statusText?: string;
    hasError?: boolean;
  }): StatusUpdate | null;
  decideRecord(
    kind: "audio" | "video",
    recordingNow: boolean,
    canDownloadNow: boolean,
  ): RecordButtonDecision;
  beginWav(hasReading: boolean): boolean;
  completeWav<TMuch extends { left: readonly string[] }>(
    much: TMuch | null,
    formatSaved: (much: TMuch) => SavedSummary,
  ): {
    saving: "" | "saved";
    saved: SavedSummary | null;
    status: StatusUpdate | null;
  };
  failWav(errorMsg: string): StatusUpdate;
  quantizedSwap(
    code: string,
    quantize: number,
    cancelled: () => string | null,
    hooks?: StudioSwapHooks,
    sent?: string,
  ): Promise<ApplyOutcome>;
}

export function createPlaybackCoordinator<TEditor = unknown>(
  host: PlaybackHost<TEditor> = {},
): PlaybackCoordinator {
  const {
    playing: readPlaying,
    blocked: readBlocked,
    setPlayState,
    started: readStarted,
    audioState: readAudioState,
    recording: readRecording,
    statusText: readStatusText,
    hasError: readHasError,
    stopMissing,
    wake,
    clearLayers,
    watchAudio,
    rest,
    renderPlay,
    reportState,
    nudge,
    quietSpeech,
    setStatus,
    loadEditor,
    hasEngine,
    putCode,
    commitSwap,
    clock,
    cycle,
    clearReport,
    lastReport,
    liveCode,
    evaluate,
    pollMs = 250,
  } = host;

  const back = new Back();
  const gestureLatch = new GestureAudioLatch();
  let calls = new AbortController();
  let waitingSwap: AbortController | null = null;
  let playsBy: By = "hand";
  let stageErr = false;
  let speechErr = false;

  const pull = () => {
    if (readPlaying) ctrl.playing = readPlaying();
    if (readBlocked) ctrl.blocked = readBlocked();
  };

  // The context is read only once the scheduler has started: reading it can build one.
  const getPlaybackState = (
    started = readStarted?.() ?? false,
    ctxState?: string | null | undefined,
  ): PlaybackState =>
    playbackState(started, started ? (ctxState === undefined ? readAudioState?.() : ctxState) : null);

  const isAudioBlocked = (
    started = readStarted?.() ?? false,
    ctxState?: string | null | undefined,
  ): boolean => getPlaybackState(started, ctxState) === "audio-blocked";

  const applyBlocked = (
    opts?: { started?: boolean; audioState?: string | null | undefined },
    fallbackStarted?: boolean,
  ) => {
    const started = opts?.started ?? readStarted?.() ?? fallbackStarted ?? false;
    ctrl.blocked = ctrl.playing && isAudioBlocked(started, opts?.audioState);
    setPlayState?.(ctrl.playing, ctrl.blocked);
    if (ctrl.playing) wake?.();
  };

  const withdraw = (): void => {
    calls.abort();
    calls = new AbortController();
  };

  const standDown = (): number => {
    waitingSwap?.abort();
    waitingSwap = null;
    return ++ctrl.swapSeq;
  };

  const ownLevel = (): false | undefined => (back.waits ? undefined : false);

  const beginEval = (options: { signal?: AbortSignal; own?: boolean } = {}) => {
    const byPress = ctrl.playIntent;
    const who = ctrl.by;
    ctrl.playIntent = false;
    ctrl.by = "hand";
    speechErr = false;
    if (byPress) standDown();
    const brings = options.own ?? (who === "model" || who === "piece" || undefined);
    const { signal, over } = combineAbortSignals(options.signal, calls.signal);
    return { byPress, who, brings, signal, over };
  };

  const noteArrived = (nextPiece: Piece, code: string, who: By): void => {
    ctrl.piece = nextPiece;
    back.plays(code, who);
    playsBy = who;
    stageErr = false;
  };

  const claimReportOnce = (kind: "stage" | "speech"): boolean =>
    kind === "stage" ? !stageErr && (stageErr = true) : !speechErr && (speechErr = true);

  const finishEval = (arrived: boolean, byPress: boolean, play: boolean): boolean => {
    if (arrived && byPress && play) ctrl.playPressed = true;
    return ctrl.playPressed;
  };

  const readChanged = (code: string) => {
    pull();
    back.reads(code);
    return { waits: back.waits && ctrl.playing, back: back.to !== null };
  };

  const takeUndo = () => {
    const { to, waits } = back;
    if (to === null) return null;
    standDown();
    if (!waits) ctrl.by = "sign";
    return { to, evaluate: !waits, own: playsBy === "model" ? true : undefined };
  };

  const playButton = () => {
    pull();
    return { playing: ctrl.playing && !ctrl.blocked, starting: ctrl.starting };
  };

  const setStarting = (on: boolean): void => {
    ctrl.starting = on;
    renderPlay?.();
  };

  const followAudio = (
    started?: boolean,
    ctxState?: string | null | undefined,
  ): boolean => {
    pull();
    applyBlocked({ started, audioState: ctxState });
    return ctrl.blocked;
  };

  const resolvePlayingStatus = (text: string, type: StatusType): StatusUpdate => {
    pull();
    if (ctrl.blocked) {
      ctrl.heldStatus = { text, type };
      return { text: AUDIO_BLOCKED_STATUS, type: "normal" };
    }
    return { text, type };
  };

  const showPlayingStatus = (text: string, type: StatusType): StatusUpdate => {
    const next = resolvePlayingStatus(text, type);
    setStatus?.(next.text, next.type);
    return next;
  };

  const followMusic = (
    nextPlaying: boolean,
    options: FollowMusicOptions = {},
  ): StatusUpdate | null => {
    pull();
    if (nextPlaying === ctrl.playing) return null;
    ctrl.playing = nextPlaying;
    // Published before rest(): it asks whether anything still plays.
    setPlayState?.(ctrl.playing, ctrl.blocked);
    const nobodyMisses = !nextPlaying && ((options.stopMissing ?? stopMissing)?.() ?? false);
    if (nextPlaying) watchAudio?.();
    rest?.();
    applyBlocked(options, nextPlaying);
    if (!nextPlaying) {
      ctrl.heldStatus = null;
      clearLayers?.();
    }
    renderPlay?.();
    const rec = options.recording ?? readRecording?.() ?? false;
    const errOnScreen = options.hasError ?? readHasError?.() ?? false;
    const status: StatusUpdate | null =
      !nextPlaying && !rec && (nobodyMisses || !errOnScreen)
        ? { text: "Ready", type: "normal" }
        : null;
    if (status) setStatus?.(status.text, status.type);
    reportState?.();
    return status;
  };

  const updatePlayState = (
    nextPlaying: boolean,
    options: { started?: boolean; audioState?: string | null | undefined; recording?: boolean } = {},
  ): StatusUpdate | null => {
    pull();
    if (nextPlaying !== ctrl.playing) nudge?.();
    if (!nextPlaying) {
      clearLayers?.();
      quietSpeech?.();
    }
    ctrl.playing = nextPlaying;
    applyBlocked(options, nextPlaying);
    ctrl.heldStatus = null;
    renderPlay?.();
    const rec = options.recording ?? readRecording?.() ?? false;
    if (rec) return null;
    const status = nextPlaying
      ? resolvePlayingStatus("Playing...", "playing")
      : { text: "Ready", type: "normal" as const };
    setStatus?.(status.text, status.type);
    return status;
  };

  const syncAudioState = (
    options: {
      started?: boolean;
      audioState?: string | null | undefined;
      recording?: boolean;
      statusText?: string;
      hasError?: boolean;
    } = {},
  ): StatusUpdate | null => {
    pull();
    const started = options.started ?? readStarted?.() ?? false;
    const nextBlocked = ctrl.playing && isAudioBlocked(started, options.audioState);
    if (nextBlocked === ctrl.blocked) return null;
    ctrl.blocked = nextBlocked;
    setPlayState?.(ctrl.playing, ctrl.blocked);
    if (ctrl.playing) wake?.();
    renderPlay?.();
    const rec = options.recording ?? readRecording?.() ?? false;
    const errOnScreen = options.hasError ?? readHasError?.() ?? false;
    const curText = options.statusText ?? readStatusText?.() ?? "";
    let status: StatusUpdate | null = null;
    if (nextBlocked) {
      if (!rec && !errOnScreen && curText !== AUDIO_BLOCKED_STATUS) {
        status = resolvePlayingStatus(curText || "Playing...", "playing");
      }
    } else {
      if (curText === AUDIO_BLOCKED_STATUS) {
        status = ctrl.heldStatus ?? { text: "Playing...", type: "playing" };
      }
      ctrl.heldStatus = null;
    }
    if (status) setStatus?.(status.text, status.type);
    reportState?.();
    return status;
  };

  const decideRecord = (
    kind: "audio" | "video",
    recordingNow: boolean,
    canDownloadNow: boolean,
  ): RecordButtonDecision => {
    if (kind === "video" && !canDownloadNow) {
      return { text: VIDEO_SAVE_UNAVAILABLE_STATUS, type: "normal" };
    }
    return recordingNow ? "stop" : "start";
  };

  const beginWav = (hasReading: boolean): boolean => !hasReading;

  const completeWav = <TMuch extends { left: readonly string[] }>(
    much: TMuch | null,
    formatSaved: (much: TMuch) => SavedSummary,
  ) => ({
    saving: (much ? "saved" : "") as "" | "saved",
    saved: much ? formatSaved(much) : null,
    status: much?.left.length
      ? { text: `saved, without ${much.left.join(", ")}`, type: "normal" as const }
      : null,
  });

  const failWav = (errorMsg: string): StatusUpdate => ({
    text: `Save failed: ${errorMsg}`,
    type: "error",
  });

  const quantizedSwap = async (
    code: string,
    quantize: number,
    cancelled: () => string | null,
    hooks: StudioSwapHooks = {},
    sent = code,
  ): Promise<ApplyOutcome> => {
    const noLoad = "the player could not load Strudel";
    const not = (error: string): ApplyOutcome => ({ ok: false, cycle: null, error });
    if (!loadEditor || !hasEngine || !putCode || !evaluate) return not(noLoad);
    const mine = standDown();
    const editor = await loadEditor().catch(() => null);
    if (!editor || !hasEngine()) return not(noLoad);
    if (mine !== ctrl.swapSeq) return not(SWAP_REPLACED_ERROR);
    hooks.beforeLoad?.();
    ctrl.by = "model";
    commitSwap?.(code, sent);
    putCode(editor, code);
    if (!(readStarted?.() ?? false)) {
      return {
        ok: true,
        cycle: null,
        report:
          "Loaded into the editor, but the player is stopped — it plays when the user taps Play.",
      };
    }
    let at: number | undefined;
    const bar = () => {
      const { asked, heard, cps } = clock!();
      at = swapBar({ asked, heard, cps }, quantize);
      hooks.onQueued?.(at, (at - (heard ?? 0)) / cps);
      setStatus?.(`the next one comes in at bar ${Math.round(at) + 1}…`, "playing");
      return at;
    };
    clearReport?.();
    const own = (waitingSwap = new AbortController());
    const watch = setInterval(() => {
      if (cancelled()) own.abort();
    }, pollMs);
    own.signal.addEventListener("abort", () => clearInterval(watch));
    const { mistake, arrived } = await evaluate({
      at: quantize > 0 ? bar : undefined,
      signal: own.signal,
    }).finally(() => clearInterval(watch));
    if (mistake) return not(withoutSoundData(mistake.message + sourceLineNote(mistake.message, code, sent)));
    if (arrived) {
      return {
        ok: true,
        cycle: at ?? cycle?.() ?? null,
        report: lastReport?.() || undefined,
      };
    }
    const reason = cancelled();
    if (reason) return not(reason);
    if ((liveCode?.() ?? code) !== code) {
      return not("the code was edited before the bar; not swapped");
    }
    if (mine !== ctrl.swapSeq) return not(SWAP_REPLACED_ERROR);
    return {
      ok: true,
      cycle: null,
      report:
        "Loaded into the editor, but someone stopped the player before the bar — it plays when Play is pressed.",
    };
  };

  const ctrl: PlaybackCoordinator = {
    back,
    gestureLatch,
    by: "hand",
    playIntent: false,
    playPressed: false,
    starting: false,
    piece: null,
    playing: false,
    blocked: false,
    heldStatus: null,
    swapSeq: 0,
    withdraw,
    standDown,
    ownLevel,
    beginEval,
    noteArrived,
    finishEval,
    claimReportOnce,
    readChanged,
    takeUndo,
    setStarting,
    playButton,
    playbackState: getPlaybackState,
    isAudioBlocked,
    followAudio,
    showPlayingStatus,
    followMusic,
    updatePlayState,
    syncAudioState,
    decideRecord,
    beginWav,
    completeWav,
    failWav,
    quantizedSwap,
  };

  return ctrl;
}
