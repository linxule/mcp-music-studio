import { alone, beItsOwnHost } from "./alone";
import { atRest, watchSight } from "./at-rest";
import { ceiling } from "./sound/ceiling";
import { loadEngine, prepareEngine, type Editor, type Engine, type Piece, type Problem } from "./strudel/engine";
import { run, type Ran, type RunOptions } from "./strudel-app/run";
import {
  initLayers, placeCanvas, syncVizCanvasSize, getHydraCanvas, pruneDrawLayers, clearDrawLayers, applyVizVisibility,
  groundPicture, themeIsDark, applyStageMode, stageVisuals,
  observeVisualSize, disconnectVisualObservers, removeDrawLayers, getVisualLayers, stageFrame,
} from "./strudel-app/layers";
import {
  initAudioReactive, installAudioReactiveGlobals, startAnalyserLoop, teardownAudioAnalyser, hasAudioApi,
} from "./strudel-app/audio-reactive";
import {
  initReports, reportToModel, cancelStateReport, scheduleStateReport, reportEvaluation,
} from "./strudel-app/reports";
import {
  initMissingSounds, noteFetchedSound, noteMissingSound, noteProblem, noteUnfetchedSound, resetMissingSounds, stopMissingSounds, cancelMissingSoundReport,
} from "./strudel-app/missing-sounds";
import {
  initRecording, startRecording, stopRecording, handleDownload, teardownRecording, disconnectRecordingTap,
  canRecordVideo, noteSetlistChange, paintVideoFrameAfterHydraTick, noteSounds,
} from "./strudel-app/recording";
import * as widgetState from "./strudel-app/state";
import type { StatusType } from "./strudel-app/state";
import { liveStudioSchemas } from "./studio-live-schemas";
import { bindSourceLink } from "./source-link.js";
import { createStudioSession, installStudioBridge, type StudioSwapHooks } from "./studio-session";
import { registerStudioAppTools } from "./studio-app-tools";
import { installStudioReviewPanel } from "./studio-review-panel";
import { createPieceStagePolicy } from "./stage-request-policy";
import { installStrudelCompanion } from "./studio-strudel-companion";
// =============================================================================
// The pattern player. src/strudel brings the engine and its editor; the page around them is ours: src/pattern (the words, the band over
// the code), src/lanes (the staves under its lines), src/marks (how it looks).
// What the pattern draws goes into the canvas that waits for it in
// strudel-app.html.
// =============================================================================

import "./marks/marks";
import "./strudel-app.css";
import "./lanes/lanes.css";
import "./stage/stage.css";
import {
  App,
  type McpUiHostContext,
} from "@modelcontextprotocol/ext-apps";
import {
  applyHostThemeAndVars,
  enablePlaybackAudioSession,
  downloadWidgetResource,
  errorMessage,
  runBusyButton,
  sendWidgetMessage,
  type WidgetDisplayMode,
} from "./widget-host";
import { detectViz } from "./shared/viz-detect";
import { injectTempo, tempoAfter, type LeftTempo } from "./shared/tempo";
import { createBrowserStageEnv, createStage } from "./shared/stage-runtime";
import { describeSung } from "./shared/sing";
import { sourceLineNote } from "./shared/line-map";
import { DEFAULT_SHARE_ORIGIN } from "./shared/share-url";
import { SessionClient, type ApplyOutcome, type SessionStatus } from "./session-client";
import { SESSION_ID_RE, swapBar, type QueuedPattern } from "./shared/session";
import { applyVisualPreset, stillShows } from "./shared/visual-presets";
import { COMBINERS, Listener, Reading, type Trace } from "./lanes";
import { rewrite } from "./lanes/editor";
import { LanesView } from "./lanes/view";
import { playMark, press as word, sentence } from "./marks/marks";
import { BandFigure } from "./pattern/band-figure";
import { buildControls } from "./pattern/controls";
import { Back, type By } from "./pattern/back";
import { hold } from "./pattern/held";
import { keep } from "./pattern/keep";
import { carried } from "./pattern/other-sound";
import { savingWith, told } from "./pattern/saving";
import { soundsInFull, soundsLine } from "./strudel/sounds/used";
import { listensTo } from "./strudel/files";
import { Take } from "./pattern/take";
import { beatsOf, drawsByHand, placeOfMistake, readsQuietly, stepped, themeFor, writtenBeats } from "./pattern/look";
import {
  INLINE_CAP,
  applyFrameSize,
  applySafeAreaInsets,
  resolveFrameSize,
  screenAvailHeight,
} from "./frame-size";
import { bytesToBase64Async, sanitizeFileStem } from "./bytes-to-base64";
import {
  GestureAudioLatch,
  listenForAudioGestures,
  playTapAction,
  playbackState,
  resumeAudioContext,
  type PlaybackState,
} from "./audio-unlock";
import {
  AutoplayMemory,
  ViewIdChannel,
  browserStorage,
  claimAutoplay,
  toolCallKey,
  viewIdOf,
} from "./view-memory";
import { VERSION } from "./version";

// The spec has views declare the display modes they support; a host may
// refuse to switch a view into one it didn't list.
const app = new App(
  { name: "Strudel Live Pattern", version: VERSION },
  { availableDisplayModes: ["inline", "fullscreen"], tools: { listChanged: true } },
  // The SDK's own WebMCP bridge stays off (webmcp-relay.ts does this job): it would
  // offer play and swap on a shared page before anyone has pressed Play, hide why a
  // call failed, and drop the hint that a stranger wrote the content.
  { autoResize: true, webMcpBridge: false },
);

const byId = (id: string) => document.getElementById(id)!;
const main = document.querySelector<HTMLElement>(".main")!;
const titleEl = byId("pattern-title");
/** What stands over the code: the picture the pattern draws, or the band. */
const overEl = document.querySelector<HTMLElement>(".over")!;
const pictureEl = document.querySelector<HTMLElement>(".picture")!;
const vizCanvas = byId("test-canvas") as HTMLCanvasElement;
const lastEl = document.querySelector<HTMLElement>(".last")!;
const statusEl = byId("status");
const mistakeEl = byId("mistake");
const container = byId("strudel-container");
const controls = buildControls({ status: statusEl, last: lastEl }, setPace);
titleEl.after(controls.foot);
controls.foot.classList.add("empty");
const playBtn = controls.play.el;
/** The composer's place says who plays along, when somebody does. */
const sessionBadge = byId("session-badge");
sessionBadge.hidden = true;

let companion: ReturnType<typeof installStrudelCompanion> | undefined;
/**
 * Play was pressed on the page (the Play button, or the editor's own
 * Ctrl/Cmd/Alt+Enter inside the editor) and that evaluation succeeded. Share
 * pages relay play/swap tools only after a press of Play: on a link anyone can
 * craft, nothing runs until Play is pressed there. The intent is armed only on
 * the paths that start an evaluation, and only the evaluation they start
 * consumes it (taken synchronously on entry; cleared after the event).
 */
let playPressIntent = false;
let playPressed = false;
let currentCode = "";

/**
 * Bumped by every renderPattern() and by teardown. Async work reads its own
 * generation back after each `await`: if it no longer matches, a newer tool
 * input (or the host discarding the widget) has taken over and the superseded
 * run must stop touching the DOM rather than racing the current one.
 */
let renderGeneration = 0;

/**
 * A viewer who asked for less motion gets no AUTO-revealed backdrop and no
 * Hydra preset — both are continuous, unprompted animation. The manual
 * "Visuals" toggle and hand-written shader code still work: the setting is
 * about what we start on our own, not about what the user asks for.
 */
const reducedMotionQuery =
  typeof window.matchMedia === "function"
    ? window.matchMedia("(prefers-reduced-motion: reduce)")
    : null;

function prefersReducedMotion(): boolean {
  // Whoever opens a page for watching has asked for motion.
  return reducedMotionQuery?.matches === true && !watchMode;
}

// Host capabilities (populated after connect)

let canSendMessage = false;

/** Code WE put in the editor (tool input, a session update); anything else the human ran is an edit. */
let lastProgrammaticCode = "";
let lastLoggedEdit = "";
/** Whatever somebody does to the piece or its text counts up, and what waits for its bar stands down. */
let sessionApplySeq = 0;
let waiting: AbortController | null = null;
function standDown(): number {
  waiting?.abort();
  waiting = null;
  return ++sessionApplySeq;
}

initRecording({
  app, changed: controls.show, setStatus, showPlayingStatus,
  replAudioContext, output: () => engine?.output ?? null, recordingFileStem,
  visualLayers: getVisualLayers, stageFrame,
  hydraTicking: isHydraLive,
  currentCode: getLiveCode,
  audibleCycle: () => stageEnv.audibleCycle(),
  inSession: () => widgetState.session !== null,
});

initReports({
  app, piece: () => piece, currentPlaybackState, isSchedulerStarted, followAudio,
  renderPlayButton, updatePlayState, setStatus, showPlayingStatus, sensorNotes,
  // Read at report time (after the stage below exists).
  singNote: () => describeSung(stage.sung({ noted: true })),
});
initMissingSounds({
  setStatus, reportToModel, playing: () => widgetState.isPlaying,
  // What the recording says stays.
  calm: () => { widgetState.isRecording ? (mistakeEl.hidden = true) : setStatus("Playing...", "playing"); },
});

// Hint to the OS that this app produces audio playback
enablePlaybackAudioSession();

/** Strudel: what plays, and the text it plays from. One of each for the life of the page. */
let engine: Engine | null = null;
let text: Editor | null = null;
/** What the text came to when it last ran without a mistake. */
let piece: Piece | null = null;

/** The text, and what can be done with it. */
const sheet = {
  get code() { return text!.code; },
  /** CodeMirror's view. */
  get editor() { return text!.view; },
  evaluate: (play = true) => evaluate(play),
  /** What plays, and what is still on its way: nothing begins by itself afterwards. */
  stop() { withdraw(); engine!.stop(); },
};
/** For whoever looks in from outside: the checks in scripts/, and the console. */
(globalThis as any).__player = {
  get code() { return getLiveCode(); },
  set code(code: string) { text!.code = code; },
  get view() { return text?.view; },
  get playing() { return isSchedulerStarted(); },
  get cps() { return tempoNow(); },
  get piece() { return piece; },
  cycle: () => stageEnv.audibleCycle() ?? 0,
  get ready() { return text !== null; },
  get engine() { return engine; },
  evaluate: sheet.evaluate,
  stop: sheet.stop,
};
/** Null until it is there. */
function getEditor(): typeof sheet | null { return text && sheet; }
/** The text as it is now, whoever wrote it. */
function getLiveCode(): string { return text?.code ?? currentCode; }

prepareEngine();
let loading: Promise<typeof sheet> | null = null;
/** Once, whoever asks first. */
function loadStrudel(): Promise<typeof sheet> {
  return (loading ??= (async () => {
    engine = await loadEngine({
      canvas: vizCanvas,
      onCanvas: placeCanvas,
      onShaderFrame: paintVideoFrameAfterHydraTick,
      master: ceiling,
      even: true,
      sight,
      onPlaying: followMusic,
      onNote: (note) => noteSounds(engine!.sounds.taken(note)),
      onMissing: noteMissingSound,
      onLate(sound) { if (!statusEl.classList.contains("error")) setStatus(`${sound} is still on its way`); },
      onUnfetched: noteUnfetchedSound,
      onFetched: noteFetchedSound,
      onProblem: noteProblem,
    });
    text = await engine.editor(container, {
      lights: false,
      onChange(_code, byHand) {
        syncChanged();
        // A mistake that is mended by hand: the text is what one hears again.
        if (widgetState.isPlaying && !back.waits && statusEl.classList.contains("error")) setStatus("Playing...", "playing");
        // Whoever types while a swap waits for its bar wants what they type.
        if (byHand && !putting) standDown();
      },
      onEvaluate: () => void evaluate(true),
      onStop: sheet.stop,
    });
    // Whoever changes the piece from outside meanwhile finds the piece, and not an empty page.
    putCode(text, currentCode);
    applyEditorTheme();
    syncEditorToWidth();
    // The names `a`, `bass`… are there for the first piece too.
    installAudioReactiveGlobals();
    return sheet;
  })().catch((error: unknown) => {
    loading = null;
    throw error;
  }));
}

const sight = watchSight();
const rest = atRest({
  sight,
  context: () => watchedAudioContext,
  out: () => engine!.output,
  plays: () => widgetState.isPlaying || widgetState.isRecording,
  leave: () => engine?.rest(),
  back: () => { if (piece) void engine!.sounds.load(piece, 0, 1); },
});

/** The music has begun, or stopped, whoever did it: Play, the editor's key, a `hush()` in the code. */
function followMusic(playing: boolean): void {
  if (playing === widgetState.isPlaying) return;
  widgetState.setIsPlaying(playing);
  const nobodyMisses = !playing && stopMissingSounds();
  if (playing) watchAudioContext(replAudioContext());
  rest();
  followAudio();
  if (!playing) {
    audibleStatus = null;
    clearDrawLayers();
  }
  renderPlayButton();
  // An error stays up, and so does what the recording says.
  if (!playing && !widgetState.isRecording && (nobodyMisses || !statusEl.classList.contains("error"))) setStatus("Ready", "normal");
  scheduleStateReport();
}

/** Said for those who listen. Whoever looks has the mark, the lanes and the band. */
const UNSEEN = new Set(["Playing...", "Ready", "Evaluating...", "Initializing...", "Stopped", "Tap Play to start audio"]);
/** Everything the player has to say. A mistake has a line of its own; the rest is said in the composer's place, for a moment, or, if it ends in "…", until it is over. */
function setStatus(text: string, type: StatusType = "normal") {
  statusEl.className = `said status ${type}`;
  controls.voice.say(text, type === "error" || UNSEEN.has(text) ? "not" : /(?:…|\.\.\.)$/.test(text) ? "until" : "a moment");
  // A mistake stays in sight whatever else is said, until the code runs or other code comes.
  if (type !== "error") {
    if (type === "playing" || UNSEEN.has(text)) mistakeEl.hidden = true;
    return;
  }
  mistakeEl.hidden = false;
  const words = text.replace(/^Error: /, ""), place = placeOfMistake(words, getLiveCode());
  if (!place) return mistakeEl.replaceChildren(words);
  const line = word(`line ${place.line}`, "", "Go there");
  line.addEventListener("click", () => {
    const view = getEditor()?.editor;
    view?.dispatch({ selection: { anchor: Math.min(place.at, view.state.doc.length) }, scrollIntoView: true });
    view?.focus();
  });
  mistakeEl.replaceChildren(...sentence(`${place.text}, `, line), ...(place.said ? [` (${place.said})`] : []));
}

function updatePlayState(playing: boolean) {
  // The session's heartbeat rides on its poll; re-poll so it hears this now.
  if (playing !== widgetState.isPlaying) widgetState.session?.nudge();
  if (!playing) {
    clearDrawLayers();
    // Stop means quiet: a sentence from say() does not outlive the music.
    // (try: stageSpeech is declared further down this module.)
    try {
      stageSpeech.cancel();
    } catch { /* not initialised yet */ }
  }
  widgetState.setIsPlaying(playing);
  followAudio();
  audibleStatus = null;
  renderPlayButton();
  if (!widgetState.isRecording) {
    if (playing) showPlayingStatus("Playing...", "playing");
    else setStatus("Ready", "normal");
  }
}

/** "Playing" only when it can be heard: over blocked audio the tap is still Play. */
function renderPlayButton(): void {
  controls.play.show(widgetState.isPlaying && !widgetState.audioBlocked, starting);
  syncChanged();
}
/** Play was pressed, and nothing sounds yet. */
let starting = false;
function setStarting(on: boolean): void {
  starting = on;
  renderPlayButton();
}

// =============================================================================
// Audio unlock (#30) — src/audio-unlock.ts has why the context starts suspended
// and why nothing upstream ever resumes it.
//
// Every gesture inside the widget resumes the context (capture phase, so it runs
// before any control's own handler and no handler can swallow it). After an
// evaluation, a running scheduler over a context that is still not running shows
// "Tap Play to start audio" instead of "Playing...", and the tap that follows
// resumes audio and keeps the pattern going instead of stopping it. The
// context's statechange puts the normal status back once sound can play.
//
// The gesture listeners stay installed rather than firing once: a gesture before
// the REPL has loaded has no context to resume, and on iOS the context can be
// suspended again later (an interruption), after which the next tap must work.
// =============================================================================

/** A gesture's resume() can never hold the Play button longer than this. */
const AUDIO_RESUME_TIMEOUT_MS = 1500;
/**
 * After an evaluation, how long a context that is merely still starting gets to
 * reach "running" before it counts as blocked. A blocked resume() never settles
 * (measured, WebKit and Chromium), so this is also how long "Tap Play" takes to
 * appear when autoplay was refused.
 */
const AUDIO_SETTLE_MS = 300;
const AUDIO_BLOCKED_STATUS = "Tap Play to start audio";

/** The status an evaluation wanted to show, held back while audio is blocked. */
let audibleStatus: { text: string; type: StatusType } | null = null;
const gestureLatch = new GestureAudioLatch();
let watchedAudioContext: AudioContext | null = null;

/** Whoever asks first makes it: best inside a gesture. Null before Strudel is there. */
function replAudioContext(): AudioContext | null { return engine?.audio ?? null; }

/** Scheduler running, context not: nothing can sound. Never creates a context. */
function audioIsBlockedNow(): boolean {
  return currentPlaybackState() === "audio-blocked";
}

/**
 * Notes that it is held back, or no more. The lanes and the band stand still while it is, so whoever finds out first has to
 * set them going: the browser says so a little later, and then nothing has changed.
 */
function followAudio(): void {
  widgetState.setAudioBlocked(widgetState.isPlaying && audioIsBlockedNow());
  if (widgetState.isPlaying) lanes.run(), band.wake();
}

function currentPlaybackState(): PlaybackState {
  const started = isSchedulerStarted();
  return playbackState(started, started ? replAudioContext()?.state : null);
}

function watchAudioContext(ctx: AudioContext | null): void {
  if (!ctx || ctx === watchedAudioContext) return;
  watchedAudioContext?.removeEventListener("statechange", syncAudioState);
  ctx.addEventListener("statechange", syncAudioState);
  watchedAudioContext = ctx;
}

/**
 * Resume the REPL's context if it isn't running; resolves to whether it is.
 * resume() itself runs synchronously, so call this INSIDE the gesture, before
 * any await.
 */
function ensureAudioRunning(timeoutMs = AUDIO_RESUME_TIMEOUT_MS): Promise<boolean> {
  const ctx = replAudioContext();
  watchAudioContext(ctx);
  rest();
  return resumeAudioContext(ctx, timeoutMs);
}

/** A status that promises sound — held back behind "Tap Play" while it can't. */
function showPlayingStatus(text: string, type: StatusType): void {
  if (widgetState.audioBlocked) {
    audibleStatus = { text, type };
    setStatus(AUDIO_BLOCKED_STATUS, "normal");
  } else {
    setStatus(text, type);
  }
}

/**
 * Follow the context between evaluations: audio unlocked by a tap (restore the
 * held-back status), or suspended under a running pattern by the host or the OS.
 * One debounced model report per real transition, like the stop reports.
 */
function syncAudioState(): void {
  const blocked = widgetState.isPlaying && audioIsBlockedNow();
  if (blocked === widgetState.audioBlocked) return;
  followAudio();
  renderPlayButton();
  if (blocked) {
    const text = statusEl.textContent ?? "";
    if (!widgetState.isRecording && !statusEl.classList.contains("error") && text !== AUDIO_BLOCKED_STATUS) {
      showPlayingStatus(text || "Playing...", "playing");
    }
  } else {
    if (statusEl.textContent === AUDIO_BLOCKED_STATUS) {
      const held = audibleStatus ?? { text: "Playing...", type: "playing" as const };
      setStatus(held.text, held.type);
    }
    audibleStatus = null;
  }
  scheduleStateReport();
}

// A key, a click or a TAP resumes audio; a touch that scrolled does not — on a
// phone the finger scrolling the conversation past the widget used to unmute
// an audio-blocked pattern (src/audio-unlock.ts). A touch press only records
// what the gesture began over; its activation arrives with the tap's end.
// =============================================================================
// The stage runtime — cycle(), onFrame, onEvent, onTap, say()
// (src/shared/stage-runtime.ts has why each exists). Registrations belong to
// the evaluation that made them: the evaluate hook begins/commits/rolls back.
// =============================================================================

let stageErrorReported = false;
let speechFailureReported = false;
/** How long a voiced piece waits for its say() clips before starting anyway. */
const SAY_PRELOAD_TIMEOUT_MS = 4000;
const {
  env: stageEnv,
  speech: stageSpeech,
  speechReady: stageSpeechReady,
} = createBrowserStageEnv({
  clock: () => engine && { heard: engine.clock.heard(), asked: engine.clock.asked(), cps: engine.cps },
  isPlaying: () => isSchedulerStarted(),
  tapArea: overEl,
  tapSurface: () => (pictureEl.hidden ? overEl : pictureEl),
  observeTap(tap, info) {
    // A tap that changed remembered state is logged as that change (its label
    // says what it meant); logging the raw tap too would count it twice.
    if (info?.changedState) return;
    widgetState.session?.log({ t: "tap", ...tap });
  },
  observeRemembered(change) {
    lanes.refresh();
    widgetState.session?.remembered(change);
  },
  observeRememberedState() {
    // The session client throttles and keeps only the latest list.
    widgetState.session?.rememberedState(stage.remembered());
  },
  requestStage() {
    requestStageFromPiece();
  },
  observeControl(change) {
    lanes.refresh();
    widgetState.session?.log({ t: "control", ...change });
  },
  observeSurface() {
    logControlSurface();
  },
  observeSung(report) {
    // The evaluation's report said "still loading"; in a session this lands in
    // the log, so get-session shows the octave (2026-10-04 field test).
    reportToModel(`Strudel widget: ${describeSung([report])}`);
  },
  observeSensor(sensor, state) {
    reportSensor(sensor, state);
  },
  reportError(api, error) {
    const msg = (error as Error)?.message ?? String(error);
    console.error(`[stage] ${api} callback threw:`, error);
    if (stageErrorReported) return;
    stageErrorReported = true;
    reportToModel(
      `Strudel widget: a ${api} callback threw "${msg}". The callback keeps being called; ` +
        "the error is reported once per callback. Fix it and re-run.",
    );
  },
  ttsOrigin: DEFAULT_SHARE_ORIGIN,
  reportSpeech(url, reason) {
    const text = new URL(url).searchParams.get("text") ?? "";
    console.warn(`[stage] say("${text}") could not load: ${reason}`);
    if (speechFailureReported) return;
    speechFailureReported = true;
    reportToModel(
      `Strudel widget: a say() line could not be rendered ("${text.slice(0, 60)}": ${reason}). ` +
        "That line stays silent; the rest plays. Re-running the piece retries it.",
    );
  },
});
const stage = createStage(stageEnv);

/** The lanes under the code, drawn from the pattern that runs (src/lanes). */
const listener = new Listener();
const lanes = new LanesView({
  cycle: () => (widgetState.audioBlocked ? null : stageEnv.audibleCycle()),
  change(edit) {
    const editor = getEditor();
    if (!editor) return;
    // Like any other change by hand: a swap still waiting for its bar stands down.
    standDown();
    by = "sign";
    const own = ownLevel();
    editor.editor.dispatch({ changes: edit });
    void evaluate(isSchedulerStarted(), { own });
  },
  covered: () => ({ top: Math.max(0, overEl.getBoundingClientRect().bottom - main.getBoundingClientRect().top) + 8, bottom: main.getBoundingClientRect().bottom - controls.top() + 8 }),
  bar: controls.showBar,
  silent: (note) => engine?.sounds.silent(note) ?? false,
  turned(page) {
    band.show(page, patternTitle, page.reading !== seatedFor);
    if (page.reading !== seatedFor) shownSounds.clear();
    seatedFor = page.reading;
    for (const sound of page.lanes.flatMap(({ notes }) => notes.flatMap((note) => engine?.sounds.taken(note) ?? []))) shownSounds.add(sound);
    controls.show({ made: { line: soundsLine(shownSounds), full: soundsInFull(shownSounds) } });
    syncFigure();
    leadToMusic();
  },
});

/** The band over the code, playing what the lanes show. */
const band = new BandFigure({
  cycle: () => (widgetState.audioBlocked ? null : stageEnv.audibleCycle()),
  cps: tempoNow,
  has: (sound) => engine?.sounds.has(sound) ?? false,
  strike(like, pitch, velocity) {
    if (!engine) return () => {};
    void ensureAudioRunning();
    // It does not go through the engine, and its part may be silent: whoever made the sound is named all the same.
    noteSounds(engine.sounds.taken({ ...like, pitch }));
    // As it sounds in the piece, but at this pitch, and nobody else gives way to it.
    const { freq: _, duckorbit: __, cut: ___, ...sound } = like.controls;
    return hold(window as any, { ...sound, ...(pitch === null ? {} : { note: pitch }), velocity }, tempoNow(), rest);
  },
  fetch: (notes) => void engine?.sounds.load({ cps: tempoNow(), notes: () => ({ notes, until: 1, problem: null }) }, 0, 1),
  played(player, press) {
    take.add(player, press);
    controls.show({ played: true });
  },
  change(edits, of) {
    const editor = getEditor();
    if (!editor) return false;
    const changes = carried(edits, of, getLiveCode());
    if (!changes) return setStatus("play the change first"), false;
    standDown();
    const own = ownLevel();
    editor.editor.dispatch({ changes });
    void evaluate(isSchedulerStarted(), { own });
    return true;
  },
  sight,
  sits(on) {
    controls.show({ along: on });
    if (on) main.scrollTo({ top: 0, behavior: prefersReducedMotion() ? "auto" : "smooth" }); // where the instrument is
  },
});
controls.along.addEventListener("click", () => band.playAlong(!band.along));
/** A press that changes what one hears leaves its level alone. Where an edit waits that nobody has heard, it plays that as well, and the texts decide. */
const ownLevel = (): false | undefined => (back.waits ? undefined : false);
/** What somebody plays along, until they keep it or let it go. */
const take = new Take();
function forgetPlayed(): void {
  take.clear();
  controls.show({ played: false });
}
controls.forget.addEventListener("click", forgetPlayed);
controls.keep.addEventListener("click", async (event) => {
  const editor = getEditor();
  if (!editor) return;
  playPressIntent = event.isTrusted;
  standDown();
  lead = "last";
  const own = ownLevel();
  const how = await keep(take, {
    code: getLiveCode, cps: tempoNow, reading: () => seatedFor, heard: () => !back.waits,
    change: (edits) => editor.editor.dispatch({ changes: edits }),
    put: (code) => putCode(editor, code),
    async run() {
      const { mistake, arrived } = await evaluate(isSchedulerStarted(), { own });
      return mistake ? "mistake" : arrived ? "arrived" : "withdrawn";
    },
  });
  controls.show({ played: !take.empty });
  if (how === "no place") setStatus("this code has no place for another part");
});
let seatedFor: Reading | null = null;
/** The sounds of this piece as far as its lanes have been shown, for the line that says who made them. */
const shownSounds = new Set<string>();
/** Put away by hand. */
let withoutBand = false;
overEl.append(band.el);
/** A line of code, with its lane. */
const LANE_PX = 70;
/** What stands over the code would leave nothing to see of it: not much more than a third of the page, or on a phone's side not one lane. */
const tall = () => overEl.offsetHeight > Math.min(main.clientHeight * 0.62, main.clientHeight - controls.foot.offsetHeight - LANE_PX);
const standOver = new ResizeObserver(() => overEl.classList.toggle("tall", tall()));
standOver.observe(overEl);
for (const part of [main, controls.foot]) standOver.observe(part);

/** One thing stands over the code: what the pattern draws, or else the band. */
function syncFigure(): void {
  const shown = widgetState.vizVisible ? "picture" : band.there && !withoutBand ? "band" : null;
  band.setVisible(shown === "band");
  const code = getLiveCode();
  controls.show({ shown, draws: detectViz(code).any, band: band.there, watching: widgetState.stageMode, hands: listensTo(code).length > 0 });
}

/** A long piece begins with what its author has to say. Once it plays, its first lane comes into sight, if nobody has gone anywhere yet; and so does a lane somebody has just played in. */
let lead: "first" | "last" | null = "first";
for (const kind of ["wheel", "touchmove", "keydown"]) main.addEventListener(kind, () => { lead = null; }, { passive: true });
function leadToMusic(): void {
  if (!lead || !isSchedulerStarted() || lanes.foot(lead) === null) return;
  const which = lead;
  lead = null;
  requestAnimationFrame(() => {
    // What stands over the code would go out of sight for it, just when it begins to move.
    if (which === "first" && tall()) return;
    const below = (lanes.foot(which) ?? 0) - controls.top();
    if (below > 0) main.scrollBy({ top: below + main.clientHeight * 0.15, behavior: prefersReducedMotion() ? "auto" : "smooth" });
  });
}

/** The lanes of a piece that is heard from `boundary` on. */
function showLanes(shown: Piece, trace: Trace, boundary: number): void {
  try {
    lanes.attach(text!);
    lanes.show(new Reading(shown, trace), boundary);
  } catch (error) {
    // The music does not wait for its picture.
    console.warn("[strudel] no lanes for this pattern:", error);
    lanes.clear();
  }
}
let putting = false;
/** Other code in the editor: only the lines that differ are touched. */
function putCode(_: unknown, code: string): void {
  if (!text) return;
  putting = true;
  try { rewrite(text.view, code); } finally { putting = false; }
}

// The code gets them with each run. Here they are for whoever tries something in the console.
Object.assign(globalThis, stage.globals);

const stopGestureUnlock = listenForAudioGestures(document, {
  press(kind, event) {
    gestureLatch.begin(widgetState.isPlaying && audioIsBlockedNow() && playBtn.contains(event.target as Node));
    if (kind !== "touch") {
      void ensureAudioRunning();
      // Speech needs a speak() inside the gesture itself on WebKit.
      stageSpeech.unlock();
    }
  },
  activate() {
    void ensureAudioRunning();
    stageSpeech.unlock();
  },
});

// =============================================================================
// Tempo  (`bpm` tool parameter)
//
// src/shared/tempo.ts has the one policy: a bpm goes into the code where it can. Where it cannot it is
// set each time the code has run, and that is said.
// =============================================================================

/** The bpm of the last tool call, when its code could not carry it. */
let leftTempo: LeftTempo | null = null;
/** The `visuals` of the last tool call. When Claude sends new code the tempo goes on, and so does the picture. */
let picture: unknown;

/** Cycles a second. */
function tempoNow(): number { return engine?.cps ?? 0.5; }
/** Beats a minute as the piece has them, whatever has been done with the dial since. */
let ownBeats = 120;
let dialled = false;
function showPace(ran = ""): void {
  if (ran === lastProgrammaticCode) dialled = false;
  if (!dialled) ownBeats = beatsOf(tempoNow());
  controls.showPace(beatsOf(tempoNow()), ownBeats);
}
let paceLog: ReturnType<typeof setTimeout> | undefined;
/** Slower, faster, or (0) as the piece has it. Heard at once, and written into the code where it has a place for it. */
function setPace(by: -1 | 0 | 1): void {
  const editor = getEditor();
  if (!editor || !engine) return;
  const beats = by ? stepped(beatsOf(tempoNow()), by) : ownBeats, code = getLiveCode();
  const { code: next, policy, cps } = injectTempo(code, beats);
  dialled = by !== 0;
  if (policy === "replaced" || policy === "inserted") {
    leftTempo = null;
    if (!back.waits) back.plays(next, "sign");
    putCode(editor, next);
  } else leftTempo = { code, cps };
  engine.cps = cps;
  showPace();
  syncChanged();
  clearTimeout(paceLog);
  paceLog = setTimeout(() => { if (!back.waits) noteHumanEdit(getLiveCode()); }, 1000);
}

/** What plays, what the text is now, and the way back. */
const back = new Back();
/** Who asked for the next evaluation. */
let by: By = "hand";
/** Who had asked for what plays. */
let playsBy: By = "hand";
function syncChanged(): void {
  back.reads(getLiveCode());
  controls.show({ waits: back.waits && widgetState.isPlaying, back: back.to !== null });
}
controls.run.addEventListener("click", (event) => {
  playPressIntent = event.isTrusted;
  standDown();
  void getEditor()?.evaluate(true);
});
controls.undo.addEventListener("click", () => {
  const editor = getEditor(), { to, waits } = back;
  if (!editor || to === null) return;
  standDown();
  putCode(editor, to);
  if (statusEl.classList.contains("error")) setStatus("Playing...", "playing");
  // What waits has not been heard: the music goes on. What has been heard is played as it was before.
  if (!waits) {
    by = "sign";
    void evaluate(isSchedulerStarted(), { own: playsBy === "model" || undefined });
  }
  syncChanged();
});

/** Set the tempo `code` should have now that it has run; what to say about it. */
function applyRuntimeTempo(code: string): string {
  const tempo = tempoAfter(code, leftTempo);
  if (!tempo) return "";
  engine!.cps = tempo.cps;
  return tempo.note;
}

initAudioReactive({ picture: pictureEl, isHydraLive, output: () => engine?.output ?? null });

initLayers({
  picture: pictureEl, vizCanvas, changed: syncFigure,
  hasAudioApi, installAudioReactiveGlobals, startAnalyserLoop,
  setHydraActive, prefersReducedMotion,
});

/** A shader is on the page: running, or about to. The engine starts it with its piece and stops it with the next. */
function isHydraLive(): boolean { return widgetState.hydraActive || getHydraCanvas() !== null; }
function setHydraActive(active: boolean): void { widgetState.setHydraActive(active); }

/** `stack`, `$:`, `.hush()`… as the lanes listen to them. */
const LISTENING = {
  around: Object.fromEntries(COMBINERS.map((name) => [name, listener.combiner(name)])),
  methods: { p: listener.register, hush: listener.hush },
};

// =============================================================================
// Editor theme  (`theme` tool parameter), and what the picture stands on
//
// @strudel/codemirror's activateTheme() (reached via StrudelMirror's
// updateSettings({ theme })) does two things: it reconfigures the CodeMirror
// theme extension, and it writes the theme's palette onto :root as
// `--background`, `--foreground`, … with !important, which is also where
// Strudel's own pictures take their ink from.
//
// Verified in the dev harness against the live @strudel/repl@1.3.0 bundle:
// `--background` goes #222 (strudelTheme) → #fff (githubLight).
// =============================================================================

/** The theme currently applied, so a re-render doesn't reconfigure needlessly. */
let currentTheme: string | null = null;
/** Theme requested by the most recent tool input, applied once an editor exists. */
let pendingTheme: string | undefined;

/** The code the theme was chosen for, where nobody named one. */
let editorCode = "";

/**
 * Apply one editor setting WITHOUT saving it.
 *
 * StrudelMirror.updateSettings() also writes the whole settings object to the
 * REPL's "codemirror-settings" localStorage entry, which every later
 * <strudel-editor> on the same origin starts from — so one
 * `theme: "githubLight"` call used to recolour later widgets that asked for no
 * theme. changeSetting() reconfigures the same extension (and, for "theme",
 * runs the same activateTheme()) and stores nothing.
 */
const hostIsDark = () => (document.documentElement.dataset.theme ?? (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light")) === "dark";
/** The theme that was asked for, or the one that goes with this page and this pattern's picture. */
function applyEditorTheme(code = editorCode): void {
  editorCode = code;
  const wanted = pendingTheme || themeFor(code, hostIsDark());
  if (text && wanted !== currentTheme) {
    try {
      text.theme(wanted);
      currentTheme = wanted;
    } catch { /* Strudel says so in the console, and takes its own */ }
  }
  for (const [name, on] of [["themed", true], ["by-night", themeIsDark()], ["by-day", !themeIsDark()]] as const) container.classList.toggle(name, on && Boolean(pendingTheme));
  groundPicture(Boolean(pendingTheme) || drawsByHand(code));
}

/** The page for this code: its ink, and the place for what it draws. */
function dress(code: string): void {
  applyEditorTheme(code);
  stageVisuals(code);
}

// -----------------------------------------------------------------------------
// The editor always wraps, as strudel.cc does on a phone: a line longer than the
// frame could only be reached by panning. On a phone its type is smaller. That is
// decided by the width, and not only: 0.5.8 went by the width alone and missed
// Claude for iOS, whose frame is evidently not always as narrow as the screen.
// -----------------------------------------------------------------------------

const NARROW_STAGE_PX = 520;
/** The mode last applied to the current editor; null until it has had one. */
let editorCompact: boolean | null = null;

function isCompactStage(width: number): boolean {
  if (width < NARROW_STAGE_PX) return true;
  try {
    if (app.getHostContext()?.platform === "mobile") return true;
    return (
      window.matchMedia("(pointer: coarse)").matches &&
      Math.min(screen.width, screen.height) < NARROW_STAGE_PX
    );
  } catch {
    return false;
  }
}

function syncEditorToWidth(): void {
  const editor = getEditor(), width = main.clientWidth;
  if (!editor || width === 0) return;
  const compact = isCompactStage(width);
  if (compact === editorCompact) return;
  editorCompact = compact;
  container.classList.toggle("compact", compact);
  // The type has changed under the editor.
  editor.editor?.requestMeasure?.();
}

// =============================================================================
// Pattern title  (`title` tool parameter)
// =============================================================================

let patternTitle = "";

function setPatternTitle(title: unknown): void {
  patternTitle = typeof title === "string" ? title.trim() : "";
  titleEl.textContent = patternTitle;
  titleEl.title = patternTitle;
  titleEl.hidden = patternTitle.length === 0;
}

/** Filename stem for the WAV export: the pattern's title, or a neutral default. */
function recordingFileStem(): string {
  return sanitizeFileStem(patternTitle, "strudel-recording");
}

// =============================================================================
// Running the text
// =============================================================================

/** Whether the scheduler is actually running (not what we hoped it would do). */
function isSchedulerStarted(): boolean { return engine?.playing != null; }

/** What tilt()/mic() can do in THIS frame, measured — not assumed. */
function describeSensor(sensor: "tilt" | "mic", state: { state: string; detail?: string }): string {
  const what = sensor === "tilt" ? "tilt (motion sensor)" : "mic (microphone loudness)";
  const descriptions: Record<string, string> = {
    live: "LIVE — readings are arriving from the device",
    waiting: "waiting for the user's first tap to ask permission; until then it is played by hand on the strip",
    listening: "asked, but no readings have arrived — in a chat widget the host's frame usually blocks it; the performer plays it by hand on the strip",
    denied: `refused here (${state.detail ?? "denied"}) — the host's frame or the user blocked it; it is played by hand on the strip. A share link opens a page where it may be allowed`,
    unsupported: "this browser has no such sensor — played by hand on the strip",
  };
  return `${what}: ${descriptions[state.state] ?? "not in use"}`;
}

function sensorNotes(code: string): string {
  const states = stage.sensorStates();
  const parts: string[] = [];
  if (/tilt\s*\(/.test(code)) parts.push(describeSensor("tilt", states.tilt));
  if (/mic\s*\(/.test(code)) parts.push(describeSensor("mic", states.mic));
  return parts.join("; ");
}

/** Tell the model when a sensor's state CHANGES (a tap granted it, a host refused it) — once per state. */
const reportedSensor: Record<string, string> = {};
const sensorSilenceTimer: Record<string, ReturnType<typeof setTimeout> | undefined> = {};
/** "Asked but nothing arrived" is only news if it stays that way this long. */
const SENSOR_SILENCE_MS = 3000;
function reportSensor(sensor: "tilt" | "mic", state: { state: string; detail?: string }): void {
  clearTimeout(sensorSilenceTimer[sensor]);
  if (state.state === "off" || state.state === "waiting") return;
  if (state.state === "listening") {
    sensorSilenceTimer[sensor] = setTimeout(() => {
      if (stage.sensorStates()[sensor].state === "listening") sayOnce(sensor, state);
    }, SENSOR_SILENCE_MS);
    return;
  }
  sayOnce(sensor, state);
}
function sayOnce(sensor: "tilt" | "mic", state: { state: string; detail?: string }): void {
  const key = `${state.state}:${state.detail ?? ""}`;
  if (reportedSensor[sensor] === key) return;
  reportedSensor[sensor] = key;
  reportToModel(`Strudel widget: ${describeSensor(sensor, state)}.`);
}

/** Ends the runs that are under way. */
let calls = new AbortController();
function withdraw(): void {
  calls.abort();
  calls = new AbortController();
}
/** A call is cancelled, or a newer one takes over. */
function overtake(): number {
  withdraw();
  return ++renderGeneration;
}
/** `over` is for when the run is: a page may live through thousands of them. */
function either(...signals: (AbortSignal | undefined)[]): { signal: AbortSignal; over(): void } {
  const both = new AbortController(), end = () => both.abort(), over = () => { for (const signal of signals) signal?.removeEventListener("abort", end); };
  for (const signal of signals) signal?.aborted ? end() : signal?.addEventListener("abort", end, { once: true });
  return { signal: both.signal, over };
}

/** Runs the text as it is now (src/strudel-app/run.ts), and says what became of it, here and to the model. */
async function evaluate(play = true, { at, signal, own: another }: Omit<RunOptions, "play"> = {}): Promise<Ran> {
  const code = getLiveCode(), byPress = playPressIntent, who = by, generation = renderGeneration;
  playPressIntent = false;
  by = "hand";
  if (!engine || !text) return { mistake: null, arrived: false };
  const { signal: own, over } = either(signal, calls.signal);
  companion?.stop();
  if (byPress) standDown();
  dress(code);
  resetMissingSounds();
  speechFailureReported = false;
  // Whether it brings its own level: what the model sends does, also where it is a version of this one. Of what somebody typed, the text tells.
  const brings = another ?? (who === "model" || who === "piece" || undefined);
  const ran = await run({
    engine, stage, listener,
    listening: LISTENING,
    voice(code) {
      if (!/\b(?:say|sing)\s*\(/.test(code)) return null;
      setStatus("loading the voice…", "normal");
      return stageSpeechReady(SAY_PRELOAD_TIMEOUT_MS);
    },
    arrived(next, trace, from) {
      piece = next;
      // What the one before went without is nobody's business now.
      resetMissingSounds();
      noteHumanEdit(code);
      back.plays(code, who);
      playsBy = who;
      pruneDrawLayers(code);
      text!.show(next);
      showLanes(next, trace, from);
      logControlSurface();
      stageErrorReported = false;
    },
    }, code, { play, at, own: brings, signal: own }).finally(over);
  // A cancelled call says nothing: whoever cancelled it has.
  if (own.aborted && !ran.arrived) return ran;
  if (ran.mistake) reportEvaluation(code, asError(ran.mistake));
  if (!ran.arrived) return ran;
  // Before the report below goes out: the share page reads it on that report.
  if (byPress && play) playPressed = true;
  const tempoNote = applyRuntimeTempo(code);
  showPace(code);
  // A context that is only still starting gets a moment, so that "blocked" is said only when it is.
  if (engine.playing) await ensureAudioRunning(AUDIO_SETTLE_MS);
  if (generation === renderGeneration) reportEvaluation(code, null, tempoNote);
  return ran;
}
const asError = ({ cause, message }: Problem): Error => (cause instanceof Error ? cause : new Error(message));

// =============================================================================
// Pattern Rendering
// =============================================================================

// -----------------------------------------------------------------------------
// Streaming boot
//
// ontoolinputpartial arrives while the model is still writing the pattern: what it
// has so far is in the editor as it comes.
// -----------------------------------------------------------------------------

let streamingBoot: Promise<void> | null = null;
let pendingPartialCode = "";

function startStreamingBoot(): Promise<void> {
  if (streamingBoot) return streamingBoot;
  const generation = renderGeneration;
  streamingBoot = (async () => {
    try {
      const editor = await loadStrudel();
      // A real tool input (or a teardown) landed while we were booting — it owns
      // the buffer now, so don't write a half-streamed pattern over it.
      if (generation !== renderGeneration) return;
      if (pendingPartialCode) putCode(editor, pendingPartialCode);
    } catch {
      // Speculative: renderPattern() runs the real load with its own error
      // surface (including the CDN retry affordance). Clear the memo so a
      // failure here can't wedge the actual render behind a rejected promise.
      streamingBoot = null;
    }
  })();
  return streamingBoot;
}

/**
 * @param permit a tool call's autoplay also waits for this: false when the
 *   host rebuilt a widget this view already autoplayed in (src/view-memory.ts).
 */
async function renderPattern(args: Record<string, unknown>, permit?: Promise<boolean>, canReplace?: () => boolean, onCommit?: () => void) {
  const code = args.code as string | undefined;
  if (!code) return;

  // Every overlapping tool input gets its own generation; the older one stops
  // at its next checkpoint instead of writing into a buffer it no longer owns.
  const generation = overtake();
  const pressesAtRender = playPresses;
  const superseded = () => generation !== renderGeneration;

  const bpm = args.bpm as number | undefined;
  const autoplay = args.autoplay as boolean | undefined;
  const commitMetadata = () => {
    pendingTheme = typeof args.theme === "string" ? args.theme : undefined;
    setPatternTitle(args.title);
  };
  // Native/local edits commit source and musical settings together, after the
  // live-buffer guard. Ordinary tool rendering retains its existing timing.
  if (!canReplace) commitMetadata();

  try {
    setStatus("loading Strudel…");
    // A streaming boot may already be loading the CDN and building the editor —
    // let it finish rather than racing it with a second <strudel-editor>.
    if (streamingBoot) {
      await streamingBoot.catch(() => { /* falls through to the real load */ });
      if (superseded()) return;
    }
    let finalCode = code;
    let nextLeftTempo: LeftTempo | null = null;
    if (bpm) {
      const tempo = injectTempo(finalCode, bpm);
      finalCode = tempo.code;
      nextLeftTempo = tempo.left;
    }
    // Fold in the `visuals` preset AFTER the tempo injection, so a Hydra recipe
    // keeps `await initHydra()` on the first line where the engine expects it.
    // Reduced motion drops the Hydra presets (a WebGL shader is exactly the
    // continuous animation that setting is asking us not to start).
    const reduced = prefersReducedMotion();
    const skippedForMotion =
      reduced && typeof args.visuals === "string" && args.visuals.startsWith("hydra-");
    finalCode = applyVisualPreset(finalCode, args.visuals, { allowHydra: !reduced });
    const commitSource = () => {
      widgetState.setSentCode(code);
      leftTempo = nextLeftTempo && { ...nextLeftTempo, code: finalCode };
      widgetState.setHydraPresetSkippedForMotion(skippedForMotion);
      picture = args.visuals;
      currentCode = finalCode;
      pendingPartialCode = "";
      forgetPlayed();
      dress(finalCode);
    };

    // What the pattern draws has its place from the start, played or not. (An
    // evaluation does this too, for code that was changed by hand.)
    if (!canReplace) commitSource();

    setStatus("Initializing...");
    const editor = await loadStrudel();
    if (superseded()) return;

    if (canReplace && !canReplace()) {
      setStatus("The editor changed while loading. Read the current session before editing again.", "error");
      return;
    }

    if (canReplace) {
      commitMetadata();
      commitSource();
      applyEditorTheme();
    }

    putCode(editor, finalCode);
    lastProgrammaticCode = finalCode;
    by = "piece";
    onCommit?.();

    controls.foot.classList.remove("empty");
    controls.show({ ready: true, saved: null });
    const beats = nextLeftTempo ? beatsOf(nextLeftTempo.cps) : writtenBeats(finalCode);
    if (beats && !isSchedulerStarted()) {
      controls.showPace(beats, beats);
      // Not only shown: code that comes before the first Play, and has no tempo, goes on at this one.
      engine!.cps = beats / beatsOf(1);
    }

    const mayAutoplay = autoplay !== false && (permit ? await permit : true);
    if (superseded()) return;
    // The user pressed Play while we waited: what plays is theirs to decide.
    if (playPresses !== pressesAtRender) return;
    const early = earlyPress;
    earlyPress = null;
    if (early && early !== "taken back") {
      setStarting(false);
      await pressPlay(early.trusted);
    } else if (mayAutoplay && !early) {
      setStatus("Evaluating...");
      // The hook reports the real outcome (including async eval failures) to the
      // status line and the model — no optimistic "Playing..." here.
      await editor.evaluate(true);
    } else {
      setStatus("Ready", "normal");
      // It came out of this conversation, so its lanes and its band may be there before it plays.
      // A stranger's piece (a link, a file) runs when somebody presses Play, and not before.
      if (canSendMessage && readsQuietly(finalCode)) await editor.evaluate(false);
    }
  } catch (err) {
    if (superseded()) return;
    const { message } = err as Error;
    setStatus(`Error: ${message}`, "error");
    if (getEditor()) return;
    // Strudel has not come. There is nothing to press yet but this.
    const again = word("Try again");
    again.addEventListener("click", () => void renderPattern(args, permit, canReplace, onCommit));
    mistakeEl.append(". ", again);
    reportToModel(`Strudel widget: nothing plays. ${message}. The listener can press "Try again".`);
  }
}

// =============================================================================
// Controls
// =============================================================================

/**
 * Play presses that reached an editor. A tool call's autoplay that is still
 * waiting for its permit stands down if the user pressed Play meanwhile — a
 * late autoplay would restart a pattern they had stopped.
 */
let playPresses = 0;

playBtn.addEventListener("click", (event) => void pressPlay(event.isTrusted));

/** The Play button's press — also the watch page's tap-to-start. */
/** A press made while Strudel was still loading, honoured once it is ready; or taken back by the next one, and then nothing begins by itself. */
let earlyPress: { trusted: boolean } | "taken back" | null = null;

async function pressPlay(trusted: boolean): Promise<void> {
  const editor = getEditor();
  if (!editor) {
    earlyPress = starting ? "taken back" : { trusted };
    setStarting(!starting);
    setStatus("loading Strudel…");
    return;
  }
  const mine = ++playPresses;
  earlyPress = null;
  if (starting && !widgetState.isPlaying) {
    editor.stop();
    setStarting(false);
    setStatus("Ready");
    return;
  }
  // resume() runs here, synchronously inside the gesture — the only place
  // WebKit honours it. Evaluation below does not wait for it.
  const audioRunning = ensureAudioRunning();
  // The capture-phase gesture listener may already have unlocked audio before
  // this click arrived, so ask what the gesture STARTED over, not the live state.
  const action = playTapAction(widgetState.isPlaying, gestureLatch.consume() || widgetState.audioBlocked);
  try {
    if (action === "resume-audio") {
      // The pattern is already running over a suspended context: this tap means
      // "let me hear it". statechange restores the status once audio runs; if
      // the browser still refuses, "Tap Play to start audio" stays up.
      await audioRunning;
      syncAudioState();
    } else if (action === "stop") {
      if (widgetState.isRecording) stopRecording();
      editor.stop();
      updatePlayState(false);
      // The model was last told "playing"; say the music has stopped.
      scheduleStateReport();
    } else {
      // evaluate() always runs the LIVE buffer (editor.code), so a pattern the
      // user edited in the REPL is what plays. The hook stages its visuals and
      // reports the outcome, so there is no optimistic state to set here.
      setStatus("Evaluating...");
      setStarting(true);
      // Armed right before the call that consumes it (synchronously, on entry).
      playPressIntent = trusted;
      await editor.evaluate(true);
    }
  } catch (err) {
    setStatus(`Playback error: ${(err as Error).message}`, "error");
  } finally {
    // Taken back and pressed again, it is the later one that loads now.
    if (mine === playPresses) setStarting(false);
  }
}

// Space plays and stops, as everywhere, when nothing else wants it.
document.addEventListener("keydown", (event) => {
  if (event.key !== " " || event.defaultPrevented || event.repeat || event.ctrlKey || event.metaKey || event.altKey) return;
  if ((event.target as Element | null)?.closest?.("button, a, input, select, textarea, [contenteditable], .stage")) return;
  event.preventDefault();
  void pressPlay(event.isTrusted);
});

// The editor's own evaluate keys (Ctrl/Cmd/Alt+Enter), pressed INSIDE the
// editor: its keymap calls evaluate() synchronously during this same keydown,
// which takes the intent on entry. Cleared after the event, so a press that
// evaluated nothing can't be claimed by a later programmatic run (Kimi review).
container.addEventListener(
  "keydown",
  (event) => {
    if (!event.isTrusted || event.key !== "Enter" || !(event.ctrlKey || event.metaKey || event.altKey)) return;
    if (!(event.target instanceof Element) || !event.target.closest(".cm-editor")) return;
    playPressIntent = true;
    setTimeout(() => {
      playPressIntent = false;
    }, 0);
  },
  { capture: true },
);

controls.record.addEventListener("click", () => {
  if (widgetState.isRecording) {
    stopRecording();
  } else {
    startRecording();
  }
});

controls.video.addEventListener("click", () => {
  if (!widgetState.canDownload) {
    // No downloadFile here (Claude's phone apps): the share page saves files.
    setStatus("Nothing can be saved in this app. Ask Claude for a link to share: its page can record this.", "normal");
  } else if (widgetState.isRecording) {
    stopRecording();
  } else {
    startRecording("video");
  }
});

controls.save.addEventListener("click", () => {
  handleDownload();
});

/** What has not run yet is read for its file. Nothing plays. */
async function readFirst(): Promise<void> {
  if (!lanes.reading) await getEditor()?.evaluate(false);
}
const saving = savingWith({
  reading: () => seatedFor ?? lanes.reading,
  cps: tempoNow,
  title: () => patternTitle,
  engine: () => engine,
  save: async (ending, type, bytes) => downloadWidgetResource(app, { uri: `file:///${recordingFileStem()}${ending}`, mimeType: type, blob: await bytesToBase64Async(bytes) }),
});
const saveSound = (loopOnly: boolean) => void runBusyButton(controls.wav, null, async () => {
  controls.showSaving("saving");
  controls.show({ saved: null });
  await readFirst();
  const much = await saving.sound(loopOnly);
  controls.showSaving(much ? "saved" : "");
  if (much) controls.show({ saved: told(much) });
  if (much?.left.length) setStatus(`saved, without ${much.left.join(", ")}`);
}, (err) => { controls.showSaving(""); setStatus(`Save failed: ${errorMessage(err)}`, "error"); });
controls.wav.addEventListener("click", () => saveSound(false));
controls.loop.addEventListener("click", () => saveSound(true));
for (const [button, make] of [[controls.midi, saving.midi], [controls.sheet, saving.sheet]] as const) button.addEventListener("click", () => void runBusyButton(button, null, async () => {
  setStatus("saving…");
  await readFirst();
  const left = await make();
  setStatus(left.length ? `saved, without ${left.join(", ")}` : "saved");
}, (err) => setStatus(`Save failed: ${errorMessage(err)}`, "error")));

// Send the user's CURRENT (possibly edited) pattern back to the conversation.
controls.send.addEventListener("click", () => {
  const code = getLiveCode().trim();
  if (!code) return;
  void runBusyButton(
    controls.send,
    null,
    async () => {
      await sendWidgetMessage(app, "Here's my edited Strudel pattern:\n```\n" + code + "\n```");
      setStatus("sent");
    },
    (err) => setStatus(`Send failed: ${errorMessage(err)}`, "error"),
  );
});

// Fullscreen toggle.
//
// The call was fire-and-forget, so a host that declines (or doesn't implement
// the method at all — it answers -32601) produced an unhandled rejection and no
// feedback: the button looked broken. Await it, report what the host actually
// granted, and leave the inline layout working either way — fullscreen is an
// enhancement to the stage, never a requirement for it.
controls.fullscreen.addEventListener("click", () => {
  void toggleDisplayMode();
});

/** The mode the host says we are in; drives the toggle and the button state. */
let displayMode: WidgetDisplayMode = "inline";
let availableDisplayModes: readonly string[] | null = null;

/**
 * Fit the host's container (src/frame-size.ts). Inline the page grows with the code up to the
 * host's max or a share of the screen, and scrolls beyond it, so the frame never gets as long as
 * the pattern. In the full window or a fixed container it fills the frame. The canvases follow
 * by the ResizeObserver.
 */
function syncFrameSize(): void {
  applyFrameSize(
    resolveFrameSize(
      { ...app.getHostContext(), displayMode },
      screenAvailHeight(),
      INLINE_CAP,
    ),
  );
}
syncFrameSize();

function syncFullscreenButton(): void {
  controls.showFullscreen(displayMode === "fullscreen");
}

async function toggleDisplayMode(): Promise<void> {
  const wanted = displayMode === "fullscreen" ? "inline" : "fullscreen";
  if (availableDisplayModes && !availableDisplayModes.includes(wanted)) {
    setStatus("this app has no room for more", "normal");
    return;
  }
  try {
    const result = await app.requestDisplayMode({ mode: wanted });
    // Trust what was GRANTED, not what was asked for.
    if (result?.mode) displayMode = result.mode;
    syncFullscreenButton();
    syncFrameSize();
    // A host may answer with the mode it kept: say so, or the button looks broken.
    if (wanted === "fullscreen" && displayMode !== "fullscreen") {
      setStatus("this app kept it as it is", "normal");
    }
    // Fullscreen changes the frame, so the backdrop needs a new backing store.
    requestAnimationFrame(syncVizCanvasSize);
  } catch {
    setStatus("this app has no room for more", "normal");
    syncFullscreenButton();
  }
}

// The picture, the band, or neither. What somebody chose stays when the code is played again.
controls.figure.addEventListener("click", () => {
  const draws = detectViz(getLiveCode()).any;
  if (draws) {
    widgetState.setVizManual(true);
    widgetState.setVizVisible(!widgetState.vizVisible);
    applyVizVisibility();
  } else {
    withoutBand = !withoutBand;
    syncFigure();
  }
});

/**
 * openStage(): a piece that is made to be watched asks for all the room there
 * is, without its code. It gets it once it plays. Honoured unless the
 * listener is typing in the editor or has left the stage this same piece
 * opened (src/stage-request-policy.ts); never binding: a word under it and
 * Escape bring the code back.
 */
const pieceStage = createPieceStagePolicy();
function requestStageFromPiece(attempt = 0): void {
  const code = getEditor()?.code ?? currentCode;
  if (!pieceStage.requested(code, widgetState.stageMode)) return;
  if (document.activeElement?.closest?.(".cm-editor") || !isSchedulerStarted()) return;
  // The visuals the stage shows may appear a moment after the evaluation (Hydra).
  if (!widgetState.vizVisible) {
    if (attempt < 10) setTimeout(() => requestStageFromPiece(attempt + 1), 100);
    return;
  }
  widgetState.setStageMode(true);
  pieceStage.opened(code);
  applyStageMode();
}

controls.watch.addEventListener("click", () => {
  if (widgetState.stageMode) pieceStage.left();
  widgetState.setStageMode(!widgetState.stageMode);
  applyStageMode();
});

// Escape leaves the stage, the way it leaves any other "took over the frame"
// mode. Bound on the document so it works with focus inside CodeMirror.
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && widgetState.stageMode && !watchMode) {
    pieceStage.left();
    widgetState.setStageMode(false);
    applyStageMode();
  } else if (event.key === "Escape" && !event.defaultPrevented && displayMode === "fullscreen") {
    // Leave fullscreen too: a share page's window fill never hears keys typed in
    // this frame. defaultPrevented = the editor used the key (closing a completion).
    void toggleDisplayMode();
  }
});

// =============================================================================
// Watch page — /p/<id>?watch, /s/<id>?watch: the share page frames us with
// ?watch=1. The stage alone (code hidden; the controls strip shows only when
// the piece declares controls, as everywhere), and one tap to start: a shared
// page never runs on its own, so the tap IS the Play press.
// =============================================================================

const watchMode = new URLSearchParams(location.search).get("watch") === "1";
if (watchMode) {
  document.documentElement.dataset.watch = "true";
  controls.show({ watchPage: true });
  widgetState.setStageMode(true);
  applyStageMode();
  const start = playMark("");
  start.el.classList.add("watch-start");
  start.el.addEventListener("click", (event) => {
    if (!getEditor()) {
      setStatus("still loading: press again in a moment", "normal");
      return;
    }
    start.el.remove();
    void pressPlay(event.isTrusted);
  });
  main.append(start.el);
}

observeVisualSize(syncEditorToWidth);

// =============================================================================
// Live session — one player the model keeps changing (src/shared/session.ts)
// =============================================================================

function sessionClock() {
  return {
    cycle: stageEnv.audibleCycle(),
    cps: engine?.cps ?? null,
    state: currentPlaybackState(),
  };
}

const SESSION_BADGE_TITLES: Partial<Record<SessionStatus, string>> = {
  ended: "This live session was ended. The pattern keeps playing here; Claude can no longer change this player.",
  gone: "This live session has ended (2 hours idle). The pattern keeps playing here.",
  parked: "Stopped and untouched for 30 minutes, so the player stopped checking in. Play or edit to rejoin; the session lasts 2 hours idle.",
};

let sessionStatus: SessionStatus = "connecting";
let claudeListening = false;
function setSessionBadge(status: SessionStatus = sessionStatus): void {
  sessionStatus = status;
  sessionBadge.hidden = false;
  sessionBadge.dataset.status = status;
  const labels: Record<SessionStatus, string> = {
    live: claudeListening ? "Claude is listening" : "live with Claude",
    gone: "the session has ended",
    ended: "the session has ended",
    parked: "paused: play to go on together",
    retrying: "reconnecting",
    connecting: "joining",
  };
  controls.voice.is(labels[status] ?? "joining");
  sessionBadge.title =
    SESSION_BADGE_TITLES[status] ??
    "Live session: Claude can change this pattern without opening a new player, and reads what you do.";
  syncChatButtons();
}

/**
 * Say what a press will do. Pass always logs the turn in the session; only
 * when Claude is NOT listening does it also post a chat message (the only
 * way to start Claude's next turn) — the word says so.
 * In a live session sending to the chat is redundant (edits are logged and read
 * with get-session) and was a second button writing into the chat: hidden.
 */
function syncChatButtons(): void {
  const inSession = !!widgetState.session && sessionStatus !== "gone" && sessionStatus !== "ended";
  const toChat = !claudeListening && canSendMessage;
  const what = claudeListening
    ? "Claude is listening: hand it the turn. It reads what you did and answers on this player."
    : canSendMessage
      ? "Claude isn't listening right now: this logs your turn in the session and puts a message in the chat so Claude takes its turn."
      : "Logs your turn in the session. Tell Claude in the chat that it's their turn.";
  controls.show({ chat: canSendMessage, session: inSession ? { word: toChat ? "pass the turn in the chat" : "pass the turn", what } : null });
}

function startSession(id: string, origin: string, startRev = 0): void {
  if (widgetState.session || !SESSION_ID_RE.test(id) || !/^https:\/\/|^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) return;
  widgetState.setSession(new SessionClient(origin.replace(/\/+$/, ""), id, {
    fetch: (url, init) => fetch(url, init),
    setTimeout: (fn, ms) => setTimeout(fn, ms),
    clearTimeout: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
    clock: sessionClock,
    apply: applySessionPattern,
    onStatus: setSessionBadge,
    onListening: (listening) => {
      if (listening === claudeListening) return;
      claudeListening = listening;
      setSessionBadge();
    },
    onPassUnanswered: () => {
      if (claudeListening) return;
      setStatus(
        canSendMessage
          ? "No answer on the player yet — Pass again to send it to the chat"
          : "No answer on the player yet — tell Claude in the chat it's their turn",
        "playing",
      );
    },
  }, startRev));
  const ctx = app.getHostContext() as { platform?: string } | undefined;
  const host = (app as unknown as { getHostVersion?: () => { name?: string; version?: string } | undefined })
    .getHostVersion?.();
  widgetState.session!.start({
    host: host?.name ? `${host.name}${host.version ? ` ${host.version}` : ""}` : undefined,
    platform: ctx?.platform,
    caps: Object.keys(app.getHostCapabilities() ?? {}),
    // So the model can tell a host-cached older widget from the current one.
    widget: VERSION,
  });
  // The first report this widget made may have come before the session existed.
  if (widgetState.lastReportText) widgetState.session!.log({ t: "report", text: widgetState.lastReportText }, true);
  lastControlSurface = "";
  logControlSurface();
  // State a piece already remembers when the session starts.
  const remembered = stage.remembered();
  if (remembered.length) widgetState.session!.rememberedState(remembered);
}

async function applySessionPattern(pattern: QueuedPattern): Promise<ApplyOutcome> {
  if (!stillShows(getLiveCode(), picture)) picture = undefined;
  const code = applyVisualPreset(pattern.code, picture, { allowHydra: !prefersReducedMotion() });
  const outcome = await quantizedSwap(code, pattern.quantize, () => (widgetState.session ? null : "the player closed"), {
    // Tell the service at once which bar THIS player picked: update-session
    // reports it instead of the server's estimate (a field run said "cycle 40"
    // for a swap the player put on 48).
    onQueued: (boundary) => widgetState.session?.log({ t: "scheduled", rev: pattern.rev, boundary }, true),
  }, pattern.code);
  if (outcome.ok) noteSetlistChange({ by: "claude", rev: pattern.rev, cycle: outcome.cycle, code });
  return outcome;
}

/**
 * The swap that update-session and the swap-pattern tool share: the code goes into the text at once and is run at
 * once, so a mistake is known at once; it is heard from the next bar on that `quantize` allows once it is ready. The newest swap of
 * either kind wins, and so does whatever a person does meanwhile. `cancelled` says why the caller has gone away; `sent`
 * is what the caller wrote, for the lines of a mistake.
 */
async function quantizedSwap(code: string, quantize: number, cancelled: () => string | null, hooks: StudioSwapHooks = {}, sent = code): Promise<ApplyOutcome> {
  const not = (error: string): ApplyOutcome => ({ ok: false, cycle: null, error });
  const REPLACED = "replaced before it played by a newer edit, swap, update, play, undo or stop";
  const mine = standDown();
  const editor = await loadStrudel().catch(() => null);
  if (!editor || !engine) return not("the player could not load Strudel");
  if (mine !== sessionApplySeq) return not(REPLACED);
  hooks.beforeLoad?.();
  lastProgrammaticCode = code;
  by = "model";
  widgetState.setSentCode(sent);
  currentCode = code;
  putCode(editor, code);
  if (!isSchedulerStarted()) {
    return { ok: true, cycle: null, report: "Loaded into the editor, but the player is stopped — it plays when the user taps Play." };
  }
  let at: number | undefined;
  const bar = () => {
    const { clock, cps } = engine!, heard = clock.heard();
    at = swapBar({ asked: clock.asked(), heard, cps }, quantize);
    hooks.onQueued?.(at, (at - (heard ?? 0)) / cps);
    setStatus(`the next one comes in at bar ${Math.round(at) + 1}…`, "playing");
    return at;
  };
  widgetState.setLastReportText("");
  // It gives up itself and nobody else: by then `waiting` may be a newer one, and this code may still be running.
  const own = (waiting = new AbortController()), watch = setInterval(() => { if (cancelled()) own.abort(); }, 250);
  own.signal.addEventListener("abort", () => clearInterval(watch));
  const { mistake, arrived } = await evaluate(true, { at: quantize > 0 ? bar : undefined, signal: own.signal }).finally(() => clearInterval(watch));
  if (mistake) return not(mistake.message + sourceLineNote(mistake.message, code, sent));
  if (arrived) return { ok: true, cycle: at ?? stageEnv.audibleCycle(), report: widgetState.lastReportText || undefined };
  if (cancelled()) return not(cancelled()!);
  if (getLiveCode() !== code) return not("the code was edited before the bar; not swapped");
  if (mine !== sessionApplySeq) return not(REPLACED);
  return { ok: true, cycle: null, report: "Loaded into the editor, but someone stopped the player before the bar — it plays when Play is pressed." };
}

/** Tell the session which controls the player now shows (when that changes). */
let lastControlSurface = "";
function logControlSurface(): void {
  const list = stage.controls().map(({ spec, value }) => ({
    name: spec.name,
    kind: spec.kind,
    value,
    ...(spec.kind === "fader" ? { min: spec.min, max: spec.max } : {}),
    ...(spec.sensor ? { sensor: spec.sensor, source: spec.source } : {}),
  }));
  const key = JSON.stringify(list.map(({ name, kind, source }) => [name, kind, source]));
  if (key === lastControlSurface) return;
  lastControlSurface = key;
  widgetState.session?.log({ t: "controls", list }, true);
}

/** A successful evaluation of code we did not put there is the human's edit. */
function noteHumanEdit(code: string): void {
  if (!widgetState.session) return;
  if (code.trim() === lastProgrammaticCode.trim() || code === lastLoggedEdit) return;
  lastLoggedEdit = code;
  const cycle = stageEnv.audibleCycle();
  widgetState.session.log({ t: "edit", cycle, code, chars: code.length }, true);
  noteSetlistChange({ by: "you", cycle, code });
}

// End session: the listener closes it. The pattern keeps playing locally;
// the service is told (a listening model hears it at once) and this player
// stops polling and logging.
controls.end.addEventListener("click", () => {
  if (!widgetState.session) return;
  void runBusyButton(controls.end, null, async () => {
    const ok = await widgetState.session!.end(stageEnv.audibleCycle());
    setStatus(
      ok
        ? "Session ended — the music keeps playing here"
        : "Session closed on this player (the service could not be reached to confirm)",
      isSchedulerStarted() ? "playing" : "normal",
    );
  });
});

controls.pass.addEventListener("click", () => {
  const session = widgetState.session;
  if (!session) return;
  void runBusyButton(
    controls.pass,
    null,
    async () => {
      // A model listening with get-session(wait) reads the Pass straight away:
      // no chat message (one could not land mid-turn anyway).
      const heard = await session.pass(stageEnv.audibleCycle());
      if (heard) {
        setStatus("Passed — Claude is answering", "playing");
      } else if (!canSendMessage) {
        setStatus("Passed — tell Claude it's their turn", "playing");
      } else {
        await sendWidgetMessage(
          app,
          `Your turn (live session ${session.id}). Read what I just did with get-session, ` +
            "then answer on the player with update-session.",
        );
      }
    },
    (err) => setStatus(`Pass failed: ${errorMessage(err)} — tell Claude in the chat`, "error"),
  );
});

// =============================================================================
// MCP ext-apps Integration
// =============================================================================

// Register notification handlers BEFORE connect() — the SDK drops
// notifications that have no handler registered at arrival time.
// A host may rebuild a widget it scrolled away and replay the same call, so a
// tool call autoplays once per view, not once per mount (src/view-memory.ts).
const autoplayMemory = new AutoplayMemory(browserStorage);
const viewIds = new ViewIdChannel();

app.ontoolresult = (result) => {
  viewIds.put(viewIdOf(result));
  const meta = (result as { _meta?: { session?: { id?: unknown; origin?: unknown; rev?: unknown } } })._meta?.session;
  if (meta && typeof meta.id === "string" && typeof meta.origin === "string") {
    startSession(meta.id, meta.origin, typeof meta.rev === "number" ? meta.rev : 0);
    return;
  }
  // A host that drops a result's _meta still shows the widget its text: the
  // session line names the id (the hosted origin is the default).
  const text = (result.content ?? [])
    .map((block) => (block.type === "text" ? block.text : ""))
    .join("\n");
  const named = /Live session: ([a-z2-7]{16})\./.exec(text);
  if (named) startSession(named[1], DEFAULT_SHARE_ORIGIN);
};

app.ontoolinput = (params) => {
  const args = params.arguments ?? {};
  // Claimed for every tool input, so each one pairs with its own result.
  const permit = claimAutoplay(
    autoplayMemory,
    toolCallKey(app.getHostContext()?.toolInfo?.id, args),
    viewIds.take(),
  );
  renderPattern(args, permit);
};

app.ontoolinputpartial = (params) => {
  const code = params.arguments?.code as string | undefined;
  if (!code) return;
  mistakeEl.hidden = true;
  setStatus("being written…");
  controls.foot.classList.add("empty");
  // The title streams too — show it while the pattern is still being written.
  if (typeof params.arguments?.title === "string") {
    setPatternTitle(params.arguments.title);
  }
  if (typeof params.arguments?.theme === "string") {
    pendingTheme = params.arguments.theme as string;
  }
  pendingPartialCode = code;
  const editor = getEditor();
  if (editor) {
    putCode(editor, code);
    return;
  }
  // First tool call: no editor exists yet, so this chunk (and every chunk until
  // the CDN lands) would be dropped. Boot the editor now and replay into it.
  void startStreamingBoot();
};

// Generation cancelled — clear the stuck "Composing pattern..." status and,
// like the ABC widget, make it stick: a renderPattern() still waiting on the
// CDN or the editor used to carry on to evaluate(true) and start the pattern
// the user had just cancelled. Bumping the generation stops it at its next
// checkpoint, and a streaming boot in flight no longer writes its half-pattern.
app.ontoolcancelled = (params) => {
  overtake();
  viewIds.abandon();
  pendingPartialCode = "";
  streamingBoot = null;
  if (widgetState.isRecording) stopRecording();
  getEditor()?.stop();
  updatePlayState(false);
  const reason = params?.reason ? ` (${params.reason})` : "";
  controls.foot.classList.toggle("empty", !getLiveCode());
  setStatus(`Generation cancelled${reason}.`, "normal");
};

// Stop all audio + recording and release the recording tap when the host
// tears this instance down, so a discarded widget leaves nothing running.
app.onteardown = () => {
  try {
    widgetState.session?.stop();
    widgetState.setSession(null);
    studioSession.dispose();
    // Invalidate any in-flight render/boot so a late `await` can't repopulate
    // the DOM of a widget the host has already discarded.
    overtake();
    teardownRecording();
    const editor = getEditor();
    editor?.stop();
    updatePlayState(false);
    disconnectRecordingTap();
    disconnectVisualObservers();
    cancelMissingSoundReport();
    // A pending state report would fire into a host that has already let go.
    cancelStateReport();
    teardownAudioAnalyser();
    void engine?.dispose();
    // A discarded widget must not resume audio on a stray tap.
    stopGestureUnlock();
    // Its loops, tap listener and speech end with it.
    stage.stop();
    lanes.dispose();
    removeDrawLayers();
    watchedAudioContext?.removeEventListener("statechange", syncAudioState);
    watchedAudioContext = null;
  } catch { /* best-effort cleanup */ }
  return {};
};

app.onerror = console.error;

/**
 * Follow the host's own chrome: theme (which may differ from the OS preference),
 * any CSS variable tokens it hands us, and the safe-area insets that keep the
 * toolbar out from under a notch. Mirrors src/mcp-app.ts.
 */
function handleHostContextChanged(ctx: McpUiHostContext) {
  applyHostThemeAndVars(ctx);
  if (ctx.displayMode) {
    displayMode = ctx.displayMode;
    syncFullscreenButton();
    // The frame just changed size; the backdrop's backing store must follow.
    requestAnimationFrame(syncVizCanvasSize);
  }
  if (ctx.availableDisplayModes) {
    availableDisplayModes = ctx.availableDisplayModes;
  }
  if (ctx.theme) applyEditorTheme();
  if (ctx.safeAreaInsets) {
    applySafeAreaInsets(ctx.safeAreaInsets);
  }
  if (ctx.displayMode || ctx.containerDimensions) syncFrameSize();
}

app.onhostcontextchanged = handleHostContextChanged;

// Source access uses the host link API inside sandboxed MCP widgets.
bindSourceLink(app);

const studioSession = createStudioSession({
  read: () => ({
    args: {
      // Read the LIVE buffer, including edits not evaluated yet.
      code: getEditor()?.code ?? currentCode,
      title: titleEl.textContent ?? "",
      ...(tempoAfter(getEditor()?.code ?? currentCode, leftTempo) ? { bpm: leftTempo!.cps * 240 } : {}),
      ...(pendingTheme ? { theme: pendingTheme } : {}),
    },
    selection: (() => {
      const range = getEditor()?.editor?.state?.selection?.main;
      const from = range?.from ?? 0;
      const to = range?.to ?? from;
      return { from, to, text: (getEditor()?.code ?? currentCode).slice(from, to) };
    })(),
    playback: currentPlaybackState(),
    status: statusEl.textContent ?? "",
    error: statusEl.classList.contains("error") ? statusEl.textContent : null,
    playPressed,
  }),
  apply: async (args, _settings, isCancelled, onCommit) => {
    if (isCancelled?.()) throw new Error("The review request changed. Review the current question before applying.");
    // Any waiting swap or session update stands down (it answers "replaced").
    standDown();
    // A replacement is staged stopped; Play is a separate, explicit action.
    if (widgetState.isRecording) stopRecording();
    getEditor()?.stop();
    updatePlayState(false);
    const before = getLiveCode();
    if (args.code === "") {
      overtake();
      putCode(getEditor(), ""); currentCode = "";
      lanes.clear();
      band.clear();
      syncFigure();
      leftTempo = null;
      pendingTheme = typeof args.theme === "string" ? args.theme : undefined;
      setPatternTitle(args.title);
      applyEditorTheme("");
      setStatus("Enter a Strudel pattern");
      onCommit?.();
      return;
    }
    await renderPattern({ ...args, autoplay: false }, undefined, () => !isCancelled?.() && getLiveCode() === before, onCommit);
  },
  swap: async (code, quantize, isCancelled, hooks) => {
    // Edits stage stopped and Play is explicit (studio rule): a swap only
    // changes music that is already playing.
    if (!isSchedulerStarted()) {
      throw new Error("The player is stopped: swap-pattern changes a PLAYING pattern on the bar. Use set-pattern, then play-current-music.");
    }
    const outcome = await quantizedSwap(
      code,
      quantize,
      () => (isCancelled() ? "replaced before it played by a newer edit, swap, play, undo or stop" : null),
      hooks,
    );
    if (outcome.ok && widgetState.session) {
      // The booth's other side sees it like a human edit (it came from the
      // user's page — e.g. their browser agent), and /s/<id> follows it.
      widgetState.session.log({
        t: "report",
        text: `swap-pattern (a tool on the user's page) swapped new code in${outcome.cycle !== null ? ` at cycle ${outcome.cycle.toFixed(1)}` : ""}.`,
      });
      lastLoggedEdit = code;
      widgetState.session.log({ t: "edit", cycle: outcome.cycle, code, chars: code.length }, true);
      noteSetlistChange({ by: "tool", cycle: outcome.cycle, code });
    }
    return outcome;
  },
  play: async () => {
    const editor = getEditor();
    if (!editor) throw new Error("The editor has not loaded yet.");
    standDown();
    playPresses++;
    void ensureAudioRunning();
    await editor.evaluate(true);
  },
  stop: () => {
    companion?.stop();
    standDown();
    overtake();
    playPresses++;
    if (widgetState.isRecording) stopRecording();
    getEditor()?.stop();
    updatePlayState(false);
    scheduleStateReport();
    setStatus("Stopped");
  },
}, { mode: "live", schemas: liveStudioSchemas });
registerStudioAppTools(app, studioSession);
installStudioBridge(studioSession);
installStudioReviewPanel(app, studioSession, { button: controls.ask, say: (text) => setStatus(text) });
document.addEventListener("selectionchange", () => {
  const range = getEditor()?.editor?.state?.selection?.main;
  controls.show({ chosen: Boolean(range && !range.empty) && !document.documentElement.dataset.studio });
});

/** Offer what whoever is around this player can do for it. */
function offer(can: { download: boolean; report: boolean; message: boolean }): void {
  // Files are saved by the host. Where it cannot (Claude's phone apps), nothing offers to.
  widgetState.setCanDownload(can.download);
  // Runtime feedback to the model (eval failures, what's actually playing).
  widgetState.setCanUpdateModelContext(can.report);
  controls.show({ files: can.download, film: canRecordVideo(), renders: can.download });

  // "Send to chat" needs the host to accept ui/message.
  if (can.message) canSendMessage = true;
  syncChatButtons();
}

if (alone) {
  // A file on somebody's disk: it fills its window, and nothing runs before Play.
  beItsOwnHost(app);
  offer({ download: true, report: false, message: false });
  displayMode = "fullscreen";
  syncFrameSize();
  controls.show({ window: false });
  void renderPattern({ ...alone, autoplay: false });
  const { session } = alone as { session?: { id: string; origin: string } };
  if (session) startSession(session.id, session.origin);
} else void app.connect().then(() => {
  const caps = app.getHostCapabilities();
  offer({ download: !!caps?.downloadFile, report: !!caps?.updateModelContext, message: !!caps?.message });
  const ctx = app.getHostContext();
  if (ctx) handleHostContextChanged(ctx);
});

if (document.documentElement.dataset.audition) container.inert = true;

if (document.documentElement.dataset.studio === "true" && !document.documentElement.dataset.audition) {
  companion = installStrudelCompanion({
    container, stage: document.querySelector<HTMLElement>(".body")!, status: statusEl, editor: getEditor,
    mistakeIn: (code) => engine?.check(code)?.message ?? null,
    playing: isSchedulerStarted, recording: () => widgetState.isRecording,
  });
  // Host teardown, not only pagehide: a host can unmount the frame without one (Kimi review).
  studioSession.onDispose(() => companion?.dispose());
  playBtn.addEventListener("click", () => companion?.stop(), { capture: true });
}
