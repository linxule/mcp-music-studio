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
import { createOwnSoundsPanel, createOwnSoundsSessionLog } from "./strudel-app/own-sounds";
import {
  initRecording, startRecording, stopRecording, handleDownload, teardownRecording, disconnectRecordingTap,
  canRecordVideo, noteSetlistChange, paintVideoFrameAfterHydraTick, noteSounds,
} from "./strudel-app/recording";
import {
  SUPPORTED_DISPLAY_MODES,
  createDisplayController,
} from "./strudel-app/display-controller";
import { createLifecycleController } from "./strudel-app/lifecycle-controller";
import {
  AUDIO_RESUME_TIMEOUT_MS,
  AUDIO_SETTLE_MS,
  createPlaybackCoordinator,
} from "./strudel-app/playback-coordinator";
import * as widgetState from "./strudel-app/state";
import type { StatusType } from "./strudel-app/state";
import { liveStudioSchemas } from "./studio-live-schemas";
import { bindSourceLink } from "./source-link.js";
import { createStudioSession, installStudioBridge } from "./studio-session";
import { registerStudioAppTools } from "./studio-app-tools";
import { installStudioReviewPanel } from "./studio-review-panel";
import { createPieceStagePolicy } from "./stage-request-policy";
import { installStrudelCompanion } from "./studio-strudel-companion";

import "./marks/marks";
import "./strudel-app.css";
import "./lanes/lanes.css";
import "./stage/stage.css";
import { App } from "@modelcontextprotocol/ext-apps";
import {
  applyHostThemeAndVars,
  enablePlaybackAudioSession,
  downloadWidgetResource,
  errorMessage,
  runBusyButton,
  sendWidgetMessage,
} from "./widget-host";
import { detectViz } from "./shared/viz-detect";
import { injectTempo, tempoAfter } from "./shared/tempo";
import { createBrowserStageEnv, createStage } from "./shared/stage-runtime";
import { describeSung } from "./shared/sing";
import { DEFAULT_SHARE_ORIGIN } from "./shared/share-url";
import { SessionClient, type ApplyOutcome, type SessionStatus } from "./session-client";
import { SESSION_ID_RE, withoutSoundData, type QueuedPattern } from "./shared/session";
import { COMBINERS, Listener, Reading, type Trace } from "./lanes";
import { rewrite } from "./lanes/editor";
import { LanesView } from "./lanes/view";
import { playMark, press as word, sentence } from "./marks/marks";
import { BandFigure } from "./pattern/band-figure";
import { buildControls } from "./pattern/controls";
import { hold } from "./pattern/held";
import { keep } from "./pattern/keep";
import { carried } from "./pattern/other-sound";
import { savingWith, told } from "./pattern/saving";
import { soundsInFull, soundsLine } from "./strudel/sounds/used";
import { listensTo } from "./strudel/files";
import { Take } from "./pattern/take";
import { beatsOf, placeOfMistake, stepped } from "./pattern/look";
import {
  INLINE_CAP,
  applyFrameSize,
  applySafeAreaInsets,
  screenAvailHeight,
} from "./frame-size";
import { bytesToBase64Async } from "./bytes-to-base64";
import {
  listenForAudioGestures,
  playTapAction,
  resumeAudioContext,
} from "./audio-unlock";
import { browserStorage } from "./view-memory";
import { VERSION } from "./version";

const app = new App(
  { name: "Strudel Live Pattern", version: VERSION },
  { availableDisplayModes: [...SUPPORTED_DISPLAY_MODES], tools: { listChanged: true } },
  { autoResize: true, webMcpBridge: false },
);

const byId = (id: string) => document.getElementById(id)!;
const main = document.querySelector<HTMLElement>(".main")!;
const titleEl = byId("pattern-title");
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
const sessionBadge = byId("session-badge");
sessionBadge.hidden = true;

let companion: ReturnType<typeof installStrudelCompanion> | undefined;
let canSendMessage = false;
let lastLoggedEdit = "";
let lastControlSurface = "";
let sessionStatus: SessionStatus = "connecting";
let claudeListening = false;
let ownBeats = 120;
let dialled = false;
let paceLog: ReturnType<typeof setTimeout> | undefined;
let withoutBand = false;

const reducedMotionQuery =
  typeof window.matchMedia === "function"
    ? window.matchMedia("(prefers-reduced-motion: reduce)")
    : null;

const watchMode = new URLSearchParams(location.search).get("watch") === "1";

function prefersReducedMotion(): boolean {
  return reducedMotionQuery?.matches === true && !watchMode;
}

const hostIsDark = () =>
  (document.documentElement.dataset.theme ??
    (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light")) === "dark";

const playback = createPlaybackCoordinator<typeof sheet>({
  playing: () => widgetState.isPlaying,
  blocked: () => widgetState.audioBlocked,
  setPlayState(playing, blocked) {
    widgetState.setIsPlaying(playing);
    widgetState.setAudioBlocked(blocked);
  },
  started: isSchedulerStarted,
  audioState: () => replAudioContext()?.state,
  recording: () => widgetState.isRecording,
  statusText: () => statusEl.textContent ?? "",
  hasError: () => statusEl.classList.contains("error"),
  stopMissing: stopMissingSounds,
  wake: () => { lanes.run(); band.wake(); },
  clearLayers: clearDrawLayers,
  watchAudio: () => watchAudioContext(replAudioContext()),
  rest: () => rest(),
  renderPlay: renderPlayButton,
  reportState: scheduleStateReport,
  nudge: () => widgetState.session?.nudge(),
  quietSpeech: () => {
    try {
      stageSpeech.cancel();
    } catch { /* not initialised yet */ }
  },
  setStatus,
  loadEditor: () => loadStrudel().catch(() => null),
  hasEngine: () => engine !== null,
  putCode,
  commitSwap(nextCode, sentCode) {
    lifecycle.programmaticCode = lifecycle.code = nextCode;
    widgetState.setSentCode(sentCode);
  },
  clock: () => ({
    asked: engine!.clock.asked(),
    heard: engine!.clock.heard(),
    cps: engine!.cps,
  }),
  cycle: () => stageEnv.audibleCycle(),
  clearReport: () => widgetState.setLastReportText(""),
  lastReport: () => widgetState.lastReportText,
  liveCode: getLiveCode,
  evaluate: ({ at, signal }) => evaluate(true, { at, signal }),
});
const { gestureLatch } = playback;

const display = createDisplayController({
  requestMode: (mode) => app.requestDisplayMode({ mode }),
  hostContext: () => app.getHostContext(),
  screenHeight: screenAvailHeight,
  inlineCap: INLINE_CAP,
  hostDark: hostIsDark,
  themeDark: themeIsDark,
  hasEditor: () => text !== null,
  setTheme: (wanted) => text!.theme(wanted),
  themeSurface(explicitTheme, darkTheme, ownGround) {
    container.classList.toggle("themed", explicitTheme);
    container.classList.toggle("by-night", explicitTheme && darkTheme);
    container.classList.toggle("by-day", explicitTheme && !darkTheme);
    groundPicture(ownGround);
  },
  setCompact(compact) {
    container.classList.toggle("compact", compact);
    getEditor()?.editor?.requestMeasure?.();
  },
  hostThemeVars: applyHostThemeAndVars,
  safeInsets: applySafeAreaInsets,
  onFrameSize: (size) => applyFrameSize(size),
  onFullscreen: (fullscreen) => controls.showFullscreen(fullscreen),
  onResized: () => void requestAnimationFrame(syncVizCanvasSize),
  metrics: () => ({
    coarsePointer: window.matchMedia("(pointer: coarse)").matches,
    screenShortSide: Math.min(screen.width, screen.height),
  }),
  setStatus,
});

const lifecycle = createLifecycleController({
  store: browserStorage,
  defaultOrigin: DEFAULT_SHARE_ORIGIN,
  loadEditor: loadStrudel,
  getEditor,
  liveCode: getLiveCode,
  putCode,
  setStatus,
  setStarting,
  pressPlay,
  withdraw: () => playback.withdraw(),
  onTitle(title) {
    titleEl.textContent = title;
    titleEl.title = title;
    titleEl.hidden = title.length === 0;
  },
  onTheme: (theme) => { display.pendingTheme = theme; },
  applyTheme: (code) => void display.applyEditorTheme(code),
  onPartial() {
    mistakeEl.hidden = true;
    controls.foot.classList.add("empty");
  },
  commitSource(sentCode, prepared) {
    widgetState.setSentCode(sentCode);
    widgetState.setHydraPresetSkippedForMotion(prepared.skipped);
    forgetPlayed();
    dress(prepared.code);
  },
  commitCode(initialBeats) {
    playback.by = "piece";
    controls.foot.classList.remove("empty");
    controls.show({ ready: true, saved: null });
    if (initialBeats && !isSchedulerStarted()) {
      controls.showPace(initialBeats, initialBeats);
      engine!.cps = initialBeats / beatsOf(1);
    }
  },
  cancelStop(emptyCode) {
    if (widgetState.isRecording) stopRecording();
    playback.updatePlayState(false);
    controls.foot.classList.toggle("empty", emptyCode);
  },
  bootError(message, retry) {
    const again = word("Try again");
    again.addEventListener("click", retry);
    mistakeEl.append(". ", again);
    reportToModel(`Strudel widget: nothing plays. ${message}. The listener can press "Try again".`);
  },
  reducedMotion: prefersReducedMotion,
  canMessage: () => canSendMessage,
});

const standDown = (): number => playback.standDown();

initRecording({
  app, changed: controls.show, setStatus, showPlayingStatus: playback.showPlayingStatus,
  replAudioContext, output: () => engine?.output ?? null, recordingFileStem: () => lifecycle.fileStem(),
  visualLayers: getVisualLayers, stageFrame,
  hydraTicking: isHydraLive,
  currentCode: getLiveCode,
  audibleCycle: () => stageEnv.audibleCycle(),
  inSession: () => widgetState.session !== null,
});

const ownSounds = createOwnSoundsPanel({
  mount: controls.own,
  dropTarget: main,
  getCode: getLiveCode,
  getSelection() {
    const range = getEditor()?.editor?.state?.selection?.main;
    return range ? { from: range.from, to: range.to } : null;
  },
  applyEdit({ from, to, insert, selectEnd }) {
    const editor = getEditor();
    if (!editor) return;
    standDown();
    const anchor = selectEnd ? from + insert.length : from;
    editor.editor.dispatch({
      changes: { from, to, insert },
      selection: { anchor },
      scrollIntoView: true,
    });
    controls.foot.classList.remove("empty");
    syncChanged();
    document.dispatchEvent(new Event("music-studio-draft-changed"));
    if (selectEnd) editor.editor.focus();
  },
  reportToModel,
  onSessionSounds: (list) => logOwnSounds(list),
  press: word,
  watchPage: watchMode,
  prefersReducedMotion,
});

initReports({
  app, piece: () => playback.piece,
  currentPlaybackState: () => playback.playbackState(),
  isSchedulerStarted,
  followAudio: () => void playback.followAudio(),
  renderPlayButton,
  updatePlayState: (playing) => void playback.updatePlayState(playing),
  setStatus,
  showPlayingStatus: playback.showPlayingStatus,
  sensorNotes,
  singNote: () => describeSung(stage.sung({ noted: true })),
  ownSoundsNote: (code) => ownSounds.reportNote(code),
});
initMissingSounds({
  setStatus, reportToModel, playing: () => widgetState.isPlaying,
  calm: () => { widgetState.isRecording ? (mistakeEl.hidden = true) : setStatus("Playing...", "playing"); },
});

enablePlaybackAudioSession();

let engine: Engine | null = null;
let text: Editor | null = null;

const sheet = {
  get code() { return text!.code; },
  get editor() { return text!.view; },
  evaluate: (play = true) => evaluate(play),
  stop() { playback.withdraw(); engine!.stop(); },
};
(globalThis as any).__player = {
  get code() { return getLiveCode(); },
  set code(code: string) { text!.code = code; },
  get view() { return text?.view; },
  get playing() { return isSchedulerStarted(); },
  get cps() { return tempoNow(); },
  get piece() { return playback.piece; },
  cycle: () => stageEnv.audibleCycle() ?? 0,
  get ready() { return text !== null; },
  get engine() { return engine; },
  evaluate: sheet.evaluate,
  stop: sheet.stop,
};
function getEditor(): typeof sheet | null { return text && sheet; }
function getLiveCode(): string { return text?.code ?? lifecycle.code; }

prepareEngine();
let loading: Promise<typeof sheet> | null = null;
function loadStrudel(): Promise<typeof sheet> {
  return (loading ??= (async () => {
    engine = await loadEngine({
      canvas: vizCanvas,
      onCanvas: placeCanvas,
      onShaderFrame: paintVideoFrameAfterHydraTick,
      master: ceiling,
      even: true,
      sight,
      onPlaying: (playing) => void playback.followMusic(playing),
      onNote: (note) => noteSounds(engine!.sounds.taken(note)),
      onMissing: noteMissingSound,
      onLate(sound) { if (!statusEl.classList.contains("error")) setStatus(`${sound} is still on its way`); },
      onUnfetched: noteUnfetchedSound,
      onFetched: noteFetchedSound,
      onProblem: noteProblem,
    });
    if (engine.own) {
      ownSounds.attach(engine.own);
      controls.show({ ownSounds: true });
    }
    text = await engine.editor(container, {
      lights: false,
      onChange(_code, byHand) {
        syncChanged();
        if (widgetState.isPlaying && !playback.back.waits && statusEl.classList.contains("error")) setStatus("Playing...", "playing");
        if (byHand && !putting) standDown();
      },
      onEvaluate: () => void evaluate(true),
      onStop: sheet.stop,
    });
    putCode(text, lifecycle.code);
    display.applyEditorTheme();
    syncEditorToWidth();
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
  back: () => { if (playback.piece) void engine!.sounds.load(playback.piece, 0, 1); },
});

const UNSEEN = new Set(["Playing...", "Ready", "Evaluating...", "Initializing...", "Stopped", "Tap Play to start audio"]);
function setStatus(text: string, type: StatusType = "normal") {
  statusEl.className = `said status ${type}`;
  controls.voice.say(text, type === "error" || UNSEEN.has(text) ? "not" : /(?:…|\.\.\.)$/.test(text) ? "until" : "a moment");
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

function renderPlayButton(): void {
  const view = playback.playButton();
  controls.play.show(view.playing, view.starting);
  syncChanged();
}

function setStarting(on: boolean): void {
  playback.setStarting(on);
}

let watchedAudioContext: AudioContext | null = null;

function replAudioContext(): AudioContext | null { return engine?.audio ?? null; }

const audioIsBlockedNow = (): boolean => playback.isAudioBlocked();
const syncAudioState = (): void => void playback.syncAudioState();

function watchAudioContext(ctx: AudioContext | null): void {
  if (!ctx || ctx === watchedAudioContext) return;
  watchedAudioContext?.removeEventListener("statechange", syncAudioState);
  ctx.addEventListener("statechange", syncAudioState);
  watchedAudioContext = ctx;
}

function ensureAudioRunning(timeoutMs = AUDIO_RESUME_TIMEOUT_MS): Promise<boolean> {
  const ctx = replAudioContext();
  watchAudioContext(ctx);
  rest();
  return resumeAudioContext(ctx, timeoutMs);
}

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
    if (info?.changedState) return;
    widgetState.session?.log({ t: "tap", ...tap });
  },
  observeRemembered(change) {
    lanes.refresh();
    widgetState.session?.remembered(change);
  },
  observeRememberedState() {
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
    reportToModel(`Strudel widget: ${describeSung([report])}`);
  },
  observeSensor(sensor, state) {
    reportSensor(sensor, state);
  },
  reportError(api, error) {
    const msg = (error as Error)?.message ?? String(error);
    console.error(`[stage] ${api} callback threw:`, error);
    if (!playback.claimReportOnce("stage")) return;
    reportToModel(
      `Strudel widget: a ${api} callback threw "${msg}". The callback keeps being called; ` +
        "the error is reported once per callback. Fix it and re-run.",
    );
  },
  ttsOrigin: DEFAULT_SHARE_ORIGIN,
  reportSpeech(url, reason) {
    const text = new URL(url).searchParams.get("text") ?? "";
    console.warn(`[stage] say("${text}") could not load: ${reason}`);
    if (!playback.claimReportOnce("speech")) return;
    reportToModel(
      `Strudel widget: a say() line could not be rendered ("${text.slice(0, 60)}": ${reason}). ` +
        "That line stays silent; the rest plays. Re-running the piece retries it.",
    );
  },
});
const stage = createStage(stageEnv);

const listener = new Listener();
const lanes = new LanesView({
  cycle: () => (widgetState.audioBlocked ? null : stageEnv.audibleCycle()),
  change(edit) {
    const editor = getEditor();
    if (!editor) return;
    standDown();
    playback.by = "sign";
    const own = playback.ownLevel();
    editor.editor.dispatch({ changes: edit });
    void evaluate(isSchedulerStarted(), { own });
  },
  covered: () => ({ top: Math.max(0, overEl.getBoundingClientRect().bottom - main.getBoundingClientRect().top) + 8, bottom: main.getBoundingClientRect().bottom - controls.top() + 8 }),
  bar: controls.showBar,
  silent: (note) => engine?.sounds.silent(note) ?? false,
  turned(page) {
    band.show(page, lifecycle.title, page.reading !== seatedFor);
    if (page.reading !== seatedFor) shownSounds.clear();
    seatedFor = page.reading;
    for (const sound of page.lanes.flatMap(({ notes }) => notes.flatMap((note) => engine?.sounds.taken(note) ?? []))) shownSounds.add(sound);
    controls.show({ made: { line: soundsLine(shownSounds), full: soundsInFull(shownSounds) } });
    syncFigure();
    leadToMusic();
  },
});

const band = new BandFigure({
  cycle: () => (widgetState.audioBlocked ? null : stageEnv.audibleCycle()),
  cps: tempoNow,
  has: (sound) => engine?.sounds.has(sound) ?? false,
  strike(like, pitch, velocity) {
    if (!engine) return () => {};
    void ensureAudioRunning();
    noteSounds(engine.sounds.taken({ ...like, pitch }));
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
    const own = playback.ownLevel();
    editor.editor.dispatch({ changes });
    void evaluate(isSchedulerStarted(), { own });
    return true;
  },
  sight,
  sits(on) {
    controls.show({ along: on });
    if (on) main.scrollTo({ top: 0, behavior: prefersReducedMotion() ? "auto" : "smooth" });
  },
});
controls.along.addEventListener("click", () => band.playAlong(!band.along));
const take = new Take();
function forgetPlayed(): void {
  take.clear();
  controls.show({ played: false });
}
controls.forget.addEventListener("click", forgetPlayed);
controls.keep.addEventListener("click", async (event) => {
  const editor = getEditor();
  if (!editor) return;
  playback.playIntent = event.isTrusted;
  standDown();
  lead = "last";
  const own = playback.ownLevel();
  const how = await keep(take, {
    code: getLiveCode, cps: tempoNow, reading: () => seatedFor, heard: () => !playback.back.waits,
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
const shownSounds = new Set<string>();
overEl.append(band.el);
const LANE_PX = 70;
const tall = () => overEl.offsetHeight > Math.min(main.clientHeight * 0.62, main.clientHeight - controls.foot.offsetHeight - LANE_PX);
const standOver = new ResizeObserver(() => overEl.classList.toggle("tall", tall()));
standOver.observe(overEl);
for (const part of [main, controls.foot]) standOver.observe(part);

function syncFigure(): void {
  const shown = widgetState.vizVisible ? "picture" : band.there && !withoutBand ? "band" : null;
  band.setVisible(shown === "band");
  const code = getLiveCode();
  controls.show({ shown, draws: detectViz(code).any, band: band.there, watching: widgetState.stageMode, hands: listensTo(code).length > 0 });
}

let lead: "first" | "last" | null = "first";
for (const kind of ["wheel", "touchmove", "keydown"]) main.addEventListener(kind, () => { lead = null; }, { passive: true });
function leadToMusic(): void {
  if (!lead || !isSchedulerStarted() || lanes.foot(lead) === null) return;
  const which = lead;
  lead = null;
  requestAnimationFrame(() => {
    if (which === "first" && tall()) return;
    const below = (lanes.foot(which) ?? 0) - controls.top();
    if (below > 0) main.scrollBy({ top: below + main.clientHeight * 0.15, behavior: prefersReducedMotion() ? "auto" : "smooth" });
  });
}

function showLanes(shown: Piece, trace: Trace, boundary: number): void {
  try {
    lanes.attach(text!);
    lanes.show(new Reading(shown, trace), boundary);
  } catch (error) {
    console.warn("[strudel] no lanes for this pattern:", error);
    lanes.clear();
  }
}
let putting = false;
function putCode(_: unknown, code: string): void {
  if (!text) return;
  putting = true;
  try { rewrite(text.view, code); } finally { putting = false; }
}

Object.assign(globalThis, stage.globals);

const stopGestureUnlock = listenForAudioGestures(document, {
  press(kind, event) {
    gestureLatch.begin(widgetState.isPlaying && audioIsBlockedNow() && playBtn.contains(event.target as Node));
    if (kind !== "touch") {
      void ensureAudioRunning();
      stageSpeech.unlock();
    }
  },
  activate() {
    void ensureAudioRunning();
    stageSpeech.unlock();
  },
});

function tempoNow(): number { return engine?.cps ?? 0.5; }
function showPace(ran = ""): void {
  if (ran === lifecycle.programmaticCode) dialled = false;
  if (!dialled) ownBeats = beatsOf(tempoNow());
  controls.showPace(beatsOf(tempoNow()), ownBeats);
}
function setPace(byStep: -1 | 0 | 1): void {
  const editor = getEditor();
  if (!editor || !engine) return;
  const beats = byStep ? stepped(beatsOf(tempoNow()), byStep) : ownBeats, code = getLiveCode();
  const { code: next, policy, cps } = injectTempo(code, beats);
  dialled = byStep !== 0;
  if (policy === "replaced" || policy === "inserted") {
    lifecycle.leftTempo = null;
    if (!playback.back.waits) playback.back.plays(next, "sign");
    putCode(editor, next);
  } else lifecycle.leftTempo = { code, cps };
  engine.cps = cps;
  showPace();
  syncChanged();
  clearTimeout(paceLog);
  paceLog = setTimeout(() => { if (!playback.back.waits) noteHumanEdit(getLiveCode()); }, 1000);
}

function syncChanged(): void {
  controls.show(playback.readChanged(getLiveCode()));
}
controls.run.addEventListener("click", (event) => {
  playback.playIntent = event.isTrusted;
  standDown();
  void getEditor()?.evaluate(true);
});
controls.undo.addEventListener("click", () => {
  const editor = getEditor(), undone = playback.takeUndo();
  if (!editor || !undone) return;
  putCode(editor, undone.to);
  if (statusEl.classList.contains("error")) setStatus("Playing...", "playing");
  if (undone.evaluate) {
    void evaluate(isSchedulerStarted(), { own: undone.own });
  }
  syncChanged();
});

function applyRuntimeTempo(code: string): string {
  const tempo = tempoAfter(code, lifecycle.leftTempo);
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

function isHydraLive(): boolean { return widgetState.hydraActive || getHydraCanvas() !== null; }
function setHydraActive(active: boolean): void { widgetState.setHydraActive(active); }

const LISTENING = {
  around: Object.fromEntries(COMBINERS.map((name) => [name, listener.combiner(name)])),
  methods: { p: listener.register, hush: listener.hush },
};

function dress(code: string): void {
  display.applyEditorTheme(code);
  stageVisuals(code);
}

function syncEditorToWidth(): void {
  display.syncEditorToWidth(main.clientWidth);
}

function isSchedulerStarted(): boolean { return engine?.playing != null; }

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
  if (/ tilt\s*\(/.test(code)) parts.push(describeSensor("tilt", states.tilt));
  if (/ mic\s*\(/.test(code)) parts.push(describeSensor("mic", states.mic));
  return parts.join("; ");
}

const reportedSensor: Record<string, string> = {};
const sensorSilenceTimer: Record<string, ReturnType<typeof setTimeout> | undefined> = {};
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

async function evaluate(play = true, { at, signal, own: another }: Omit<RunOptions, "play"> = {}): Promise<Ran> {
  const code = getLiveCode(), generation = lifecycle.generation;
  const { byPress, who, brings, signal: own, over } = playback.beginEval({ signal, own: another });
  let ran: Ran;
  try {
    if (!engine || !text) return { mistake: null, arrived: false };
    companion?.stop();
    dress(code);
    resetMissingSounds();
    await ownSounds.prepareFor(code);
    if (own.aborted) return { mistake: null, arrived: false };
    ran = await run({
      engine, stage, listener,
      listening: LISTENING,
      voice(voicedCode) {
        if (!/\b(?:say|sing)\s*\(/.test(voicedCode)) return null;
        setStatus("loading the voice…", "normal");
        return stageSpeechReady(SAY_PRELOAD_TIMEOUT_MS);
      },
      arrived(next, trace, from) {
        playback.noteArrived(next, code, who);
        resetMissingSounds();
        noteHumanEdit(code);
        pruneDrawLayers(code);
        text!.show(next);
        showLanes(next, trace, from);
        logControlSurface();
      },
    }, code, { play, at, own: brings, signal: own });
  } finally {
    over();
  }
  if (own.aborted && !ran.arrived) return ran;
  if (ran.mistake) reportEvaluation(code, asError(ran.mistake));
  if (!ran.arrived) return ran;
  playback.finishEval(true, byPress, play);
  const tempoNote = applyRuntimeTempo(code);
  showPace(code);
  if (engine.playing) await ensureAudioRunning(AUDIO_SETTLE_MS);
  if (generation === lifecycle.generation) reportEvaluation(code, null, tempoNote);
  return ran;
}
const asError = ({ cause, message }: Problem): Error => (cause instanceof Error ? cause : new Error(message));

playBtn.addEventListener("click", (event) => void pressPlay(event.isTrusted));

async function pressPlay(trusted: boolean): Promise<void> {
  const editor = getEditor();
  if (!editor) {
    lifecycle.pressBeforeReady(trusted, playback.starting);
    return;
  }
  const mine = lifecycle.notePlayPress();
  if (playback.starting && !widgetState.isPlaying) {
    editor.stop();
    setStarting(false);
    setStatus("Ready");
    return;
  }
  const audioRunning = ensureAudioRunning();
  const action = playTapAction(widgetState.isPlaying, gestureLatch.consume() || widgetState.audioBlocked);
  try {
    if (action === "resume-audio") {
      await audioRunning;
      syncAudioState();
    } else if (action === "stop") {
      if (widgetState.isRecording) stopRecording();
      editor.stop();
      playback.updatePlayState(false);
      scheduleStateReport();
    } else {
      setStatus("Evaluating...");
      setStarting(true);
      playback.playIntent = trusted;
      await editor.evaluate(true);
    }
  } catch (err) {
    setStatus(`Playback error: ${(err as Error).message}`, "error");
  } finally {
    if (mine === lifecycle.playPresses) setStarting(false);
  }
}

document.addEventListener("keydown", (event) => {
  if (event.key !== " " || event.defaultPrevented || event.repeat || event.ctrlKey || event.metaKey || event.altKey) return;
  if ((event.target as Element | null)?.closest?.("button, a, input, select, textarea, [contenteditable], .stage")) return;
  event.preventDefault();
  void pressPlay(event.isTrusted);
});

container.addEventListener(
  "keydown",
  (event) => {
    if (!event.isTrusted || event.key !== "Enter" || !(event.ctrlKey || event.metaKey || event.altKey)) return;
    if (!(event.target instanceof Element) || !event.target.closest(".cm-editor")) return;
    playback.playIntent = true;
    setTimeout(() => {
      playback.playIntent = false;
    }, 0);
  },
  { capture: true },
);

controls.record.addEventListener("click", () => {
  const decision = playback.decideRecord("audio", widgetState.isRecording, widgetState.canDownload);
  if (decision === "stop") stopRecording();
  else if (decision === "start") startRecording();
});

controls.video.addEventListener("click", () => {
  const decision = playback.decideRecord("video", widgetState.isRecording, widgetState.canDownload);
  if (typeof decision === "object") setStatus(decision.text, decision.type);
  else if (decision === "stop") stopRecording();
  else startRecording("video");
});

controls.save.addEventListener("click", () => {
  void handleDownload();
});

const saving = savingWith({
  reading: () => seatedFor ?? lanes.reading,
  cps: tempoNow,
  title: () => lifecycle.title,
  engine: () => engine,
  save: async (ending, type, bytes) => downloadWidgetResource(app, { uri: `file:///${lifecycle.fileStem()}${ending}`, mimeType: type, blob: await bytesToBase64Async(bytes) }),
});
const saveSound = (loopOnly: boolean) => void runBusyButton(controls.wav, null, async () => {
  controls.showSaving("saving");
  controls.show({ saved: null });
  if (playback.beginWav(Boolean(lanes.reading))) await getEditor()?.evaluate(false);
  const much = await saving.sound(loopOnly);
  const done = playback.completeWav(much, told);
  controls.showSaving(done.saving);
  if (done.saved) controls.show({ saved: done.saved });
  if (done.status) setStatus(done.status.text, done.status.type);
}, (err) => {
  const failed = playback.failWav(errorMessage(err));
  controls.showSaving("");
  setStatus(failed.text, failed.type);
});
controls.wav.addEventListener("click", () => saveSound(false));
controls.loop.addEventListener("click", () => saveSound(true));
for (const [button, make] of [[controls.midi, saving.midi], [controls.sheet, saving.sheet]] as const) button.addEventListener("click", () => void runBusyButton(button, null, async () => {
  setStatus("saving…");
  if (!lanes.reading) await getEditor()?.evaluate(false);
  const left = await make();
  setStatus(left.length ? `saved, without ${left.join(", ")}` : "saved");
}, (err) => setStatus(`Save failed: ${errorMessage(err)}`, "error")));

controls.send.addEventListener("click", () => {
  const code = getLiveCode().trim();
  if (!code) return;
  void runBusyButton(
    controls.send,
    null,
    async () => {
      await sendWidgetMessage(app, "Here's my edited Strudel pattern:\n```\n" + withoutSoundData(code) + "\n```");
      setStatus("sent");
    },
    (err) => setStatus(`Send failed: ${errorMessage(err)}`, "error"),
  );
});

controls.fullscreen.addEventListener("click", () => {
  void display.toggleDisplayMode();
});

display.syncFrameSize();

controls.figure.addEventListener("click", () => {
  if (detectViz(getLiveCode()).any) {
    widgetState.setVizManual(true);
    widgetState.setVizVisible(!widgetState.vizVisible);
    applyVizVisibility();
  } else {
    withoutBand = !withoutBand;
    syncFigure();
  }
});

const pieceStage = createPieceStagePolicy();
function requestStageFromPiece(attempt = 0): void {
  const code = getLiveCode();
  if (!pieceStage.requested(code, widgetState.stageMode)) return;
  if (document.activeElement?.closest?.(".cm-editor") || !isSchedulerStarted()) return;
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

document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && widgetState.stageMode && !watchMode) {
    pieceStage.left();
    widgetState.setStageMode(false);
    applyStageMode();
  } else if (event.key === "Escape" && !event.defaultPrevented && display.mode === "fullscreen") {
    void display.toggleDisplayMode();
  }
});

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

function sessionClock() {
  return {
    cycle: stageEnv.audibleCycle(),
    cps: engine?.cps ?? null,
    state: playback.playbackState(),
  };
}

const SESSION_BADGE_TITLES: Partial<Record<SessionStatus, string>> = {
  ended: "This live session was ended. The pattern keeps playing here; Claude can no longer change this player.",
  gone: "This live session has ended (2 hours idle). The pattern keeps playing here.",
  parked: "Stopped and untouched for 30 minutes, so the player stopped checking in. Play or edit to rejoin; the session lasts 2 hours idle.",
};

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

const ownSoundsSession = createOwnSoundsSessionLog((list) => {
  widgetState.session?.log({ t: "sounds", list }, true);
});

function logOwnSounds(list = ownSounds.sessionSounds()): void {
  if (!widgetState.session) return;
  ownSoundsSession.publish(list);
}

function noteHumanEdit(code: string): void {
  if (!widgetState.session) return;
  if (code.trim() === lifecycle.programmaticCode.trim() || code === lastLoggedEdit) return;
  lastLoggedEdit = code;
  const cycle = stageEnv.audibleCycle();
  const safeCode = withoutSoundData(code);
  widgetState.session.log({ t: "edit", cycle, code: safeCode, chars: code.length }, true);
  noteSetlistChange({ by: "you", cycle, code: safeCode });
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
    widget: VERSION,
  });
  if (widgetState.lastReportText) widgetState.session!.log({ t: "report", text: withoutSoundData(widgetState.lastReportText) }, true);
  lastControlSurface = "";
  logControlSurface();
  ownSoundsSession.reset(ownSounds.sessionSounds());
  const remembered = stage.remembered();
  if (remembered.length) widgetState.session!.rememberedState(remembered);
}

async function applySessionPattern(pattern: QueuedPattern): Promise<ApplyOutcome> {
  const code = lifecycle.sessionCode(getLiveCode(), pattern.code);
  const outcome = await playback.quantizedSwap(
    code,
    pattern.quantize,
    () => (widgetState.session ? null : "the player closed"),
    { onQueued: (boundary) => widgetState.session?.log({ t: "scheduled", rev: pattern.rev, boundary }, true) },
    pattern.code,
  );
  if (outcome.ok) noteSetlistChange({ by: "claude", rev: pattern.rev, cycle: outcome.cycle, code: withoutSoundData(code) });
  return outcome;
}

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

app.ontoolresult = (result) => {
  const { session } = lifecycle.onToolResult(result);
  if (session) startSession(session.id, session.origin, session.rev);
};

app.ontoolinput = (params) => {
  void lifecycle.onToolInput(params.arguments, app.getHostContext()?.toolInfo?.id);
};

app.ontoolinputpartial = (params) => {
  lifecycle.onToolPartial(params.arguments);
};

app.ontoolcancelled = (params) => {
  lifecycle.onToolCancelled(params);
};

app.onteardown = () => {
  try {
    widgetState.session?.stop();
    widgetState.setSession(null);
    studioSession.dispose();
    lifecycle.teardown();
    teardownRecording();
    const editor = getEditor();
    editor?.stop();
    playback.updatePlayState(false);
    disconnectRecordingTap();
    disconnectVisualObservers();
    cancelMissingSoundReport();
    cancelStateReport();
    ownSounds.dispose();
    teardownAudioAnalyser();
    void engine?.dispose();
    stopGestureUnlock();
    stage.stop();
    lanes.dispose();
    removeDrawLayers();
    watchedAudioContext?.removeEventListener("statechange", syncAudioState);
    watchedAudioContext = null;
  } catch { /* best-effort cleanup */ }
  return {};
};

app.onerror = console.error;
app.onhostcontextchanged = display.onHostContextChanged;

bindSourceLink(app);

const studioSession = createStudioSession({
  read: () => {
    const liveCode = getLiveCode();
    return {
      args: {
        code: liveCode,
        title: titleEl.textContent ?? "",
        ...(tempoAfter(liveCode, lifecycle.leftTempo)
          ? { bpm: lifecycle.leftTempo!.cps * 240 }
          : {}),
        ...(display.pendingTheme ? { theme: display.pendingTheme } : {}),
      },
      selection: (() => {
        const range = getEditor()?.editor?.state?.selection?.main;
        const from = range?.from ?? 0;
        const to = range?.to ?? from;
        return { from, to, text: liveCode.slice(from, to) };
      })(),
      playback: playback.playbackState(),
      status: statusEl.textContent ?? "",
      error: statusEl.classList.contains("error") ? statusEl.textContent : null,
      playPressed: playback.playPressed,
    };
  },
  ownSounds: () => ownSounds.sessionSounds(),
  apply: async (args, _settings, isCancelled, onCommit) => {
    if (isCancelled?.()) throw new Error("The review request changed. Review the current question before applying.");
    standDown();
    if (widgetState.isRecording) stopRecording();
    getEditor()?.stop();
    playback.updatePlayState(false);
    const before = getLiveCode();
    if (args.code === "") {
      lifecycle.clearPattern(args);
      putCode(getEditor(), "");
      lanes.clear();
      band.clear();
      syncFigure();
      display.applyEditorTheme("");
      setStatus("Enter a Strudel pattern");
      onCommit?.();
      return;
    }
    await lifecycle.renderPattern(
      { ...args, autoplay: false },
      {
        canReplace: () => !isCancelled?.() && getLiveCode() === before,
        onCommit,
      },
    );
  },
  swap: async (code, quantize, isCancelled, hooks) => {
    if (!isSchedulerStarted()) {
      throw new Error("The player is stopped: swap-pattern changes a PLAYING pattern on the bar. Use set-pattern, then play-current-music.");
    }
    const outcome = await playback.quantizedSwap(
      code,
      quantize,
      () => (isCancelled() ? "replaced before it played by a newer edit, swap, play, undo or stop" : null),
      hooks,
    );
    if (outcome.ok && widgetState.session) {
      widgetState.session.log({
        t: "report",
        text: `swap-pattern (a tool on the user's page) swapped new code in${outcome.cycle !== null ? ` at cycle ${outcome.cycle.toFixed(1)}` : ""}.`,
      });
      lastLoggedEdit = code;
      const safeCode = withoutSoundData(code);
      widgetState.session.log({ t: "edit", cycle: outcome.cycle, code: safeCode, chars: code.length }, true);
      noteSetlistChange({ by: "tool", cycle: outcome.cycle, code: safeCode });
    }
    return outcome;
  },
  play: async () => {
    const editor = getEditor();
    if (!editor) throw new Error("The editor has not loaded yet.");
    standDown();
    lifecycle.notePlayPress();
    void ensureAudioRunning();
    await editor.evaluate(true);
  },
  stop: () => {
    companion?.stop();
    standDown();
    lifecycle.overtake();
    lifecycle.notePlayPress();
    if (widgetState.isRecording) stopRecording();
    getEditor()?.stop();
    playback.updatePlayState(false);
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

function offer(can: { download: boolean; report: boolean; message: boolean }): void {
  widgetState.setCanDownload(can.download);
  widgetState.setCanUpdateModelContext(can.report);
  controls.show({ files: can.download, film: canRecordVideo(), renders: can.download });

  if (can.message) canSendMessage = true;
  syncChatButtons();
}

if (alone) {
  beItsOwnHost(app);
  offer({ download: true, report: false, message: false });
  display.mode = "fullscreen";
  display.syncFrameSize();
  controls.show({ window: false });
  void lifecycle.renderPattern({ ...alone, autoplay: false });
  const { session } = alone as { session?: { id: string; origin: string } };
  if (session) startSession(session.id, session.origin);
} else void app.connect().then(() => {
  const caps = app.getHostCapabilities();
  offer({ download: !!caps?.downloadFile, report: !!caps?.updateModelContext, message: !!caps?.message });
  const ctx = app.getHostContext();
  if (ctx) display.onHostContextChanged(ctx);
});

if (document.documentElement.dataset.audition) container.inert = true;

if (document.documentElement.dataset.studio === "true" && !document.documentElement.dataset.audition) {
  companion = installStrudelCompanion({
    container, stage: document.querySelector<HTMLElement>(".body")!, status: statusEl, editor: getEditor,
    mistakeIn: (code) => engine?.check(code)?.message ?? null,
    playing: isSchedulerStarted, recording: () => widgetState.isRecording,
  });
  studioSession.onDispose(() => companion?.dispose());
  playBtn.addEventListener("click", () => companion?.stop(), { capture: true });
}
