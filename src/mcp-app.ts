/**
 * @file The sheet music player.
 *
 * ABC goes to the reader, which gives back a Score and its page. The Score, with what
 * the listener asked for, becomes one list of sounds; the player, the cursor, the
 * Stage and both downloads follow that list. Only new notation is read again: a new
 * style, instrument, swing or tempo is a new arrangement of the same Score, and the
 * music goes on under it.
 */
import { SUPPORTED_DISPLAY_MODES } from "./shared/display-modes";
import { App, type McpUiHostContext } from "./shared/mcp-ui-app";
import { facesReady, press, type Choice, type Side } from "./marks/marks";
import "./page/page.css";
import "./stage/stage.css";
import "./mcp-app.css";
import { alone, beItsOwnHost } from "./alone";
import { atRest, watchSight } from "./at-rest";
import { GestureAudioLatch, listenForAudioGestures, resumeAudioContext } from "./audio-unlock";
import { bytesToBase64, bytesToBase64Async, sanitizeFileStem } from "./bytes-to-base64";
import { applyFrameSize, applySafeAreaInsets, screenAvailHeight } from "./frame-size";
import { describeHeard } from "./ears/heard";
import { hearScore } from "./hearing/listener";
import { DEFAULT_SOUNDFONT, INSTRUMENTS, SOUNDFONTS, instrumentNamed } from "./music-logic";
import { Reader, type Drawing } from "./page/reader";
import { LiveRoom, ROOM_PREF_KEY } from "./room-reverb";
import { arrange, isKit, startsOn, type Wishes } from "./score/arrange";
import type { Performance } from "./score/perform";
import { soundsOf } from "./score/sounds";
import { buildControls, instrumentChoice } from "./sheet/controls";
import {
  createSheetLifecycleController,
  parseStudioWishOverrides,
  resolveStudioRate,
  scriptForAbc,
} from "./sheet/lifecycle-controller";
import { newest } from "./sheet/newest";
import {
  createSheetPlaybackController,
  clampPace,
  problemsIn,
  stepPace,
  unheard,
  type LoadedPiece,
  type LoopResolution,
  type SeenMode,
} from "./sheet/playback-controller";
import { UnderBars } from "./sheet/under";
import { SheetView } from "./sheet/view";
import { channelsOf, giveBack } from "./sound/give-back";
import { toMidi } from "./sound/midi";
import { Player, type PlayerEvent } from "./sound/player";
import { render } from "./sound/render";
import { readers, Samples } from "./sound/samples";
import { bindSourceLink } from "./source-link.js";
import { LiveVoice } from "./stage/live-voice";
import { Parts } from "./stage/parts";
import type { Player as Performer } from "./stage/stage-model";
import { StageView } from "./stage/stage-view";
import { registerStudioAppTools } from "./studio-app-tools";
import { installStudioReviewPanel } from "./studio-review-panel";
import { scoreStudioSchemas } from "./studio-score-schemas";
import { createStudioSession, installStudioBridge } from "./studio-session";
import { VERSION } from "./version";
import { audioBufferToWavBytesAsync } from "./wav-encoder";
import {
  applyHostThemeAndVars, createModelContextSender, downloadWidgetResource, el, enablePlaybackAudioSession, errorMessage,
  readBoolPref, sendWidgetMessage, writeBoolPref, whileBusy,
} from "./widget-host";

/** After a keystroke, the page follows; after a pause, what is wrong is said. Half a note is not a mistake. */
const [FOLLOW_MS, SAY_MS] = [50, 500];
/** How long an edit waits for the sounds it needs while the music plays. */
const SOUND_WAIT_MS = 2000;
/** While music is being written, it is drawn no more often than this. */
const DRAFT_MS = 120;
const RESUME_MS = 1500;
/** Somebody who is still changing the piece need not know yet how it sounds. */
const LISTEN_MS = 1500;

const lifecycle = createSheetLifecycleController();
const playback = createSheetPlaybackController<Drawing>();

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const main = document.querySelector<HTMLElement>(".main")!;
const bodyEl = main.querySelector<HTMLElement>(".body")!;
const titleEl = $("piece-title");
const statusEl = $("status");
const sentence = $("transport");
const editorPane = $("editor-pane");
const editor = $<HTMLTextAreaElement>("abc-editor");
const editorMirror = editorPane.querySelector("pre")!;
const editorMessage = $("editor-message");
const sheetEl = $("sheet-music");
const sheetSection = sheetEl.parentElement!;
const lastEl = $("toolbar");
const controls = buildControls({ sentence, status: statusEl, last: lastEl }, {
  pace: (by) => setPace(stepPace(player.rate, by)),
  part: (key) => togglePart(key),
  drag(side, t, done) {
    const next = playback.dragLoopEnd(side, t, done, player.position);
    if (!next) return;
    if (next.resolved) applyResolvedLoop(next.resolved);
    if (next.seekTo !== null) seekTo(next.seekTo);
    if (next.statusMessage) setStatus(next.statusMessage);
  },
  step(side, by) {
    const next = playback.stepLoopEnd(side, by, player.position);
    if (!next) return;
    if (next.resolved) applyResolvedLoop(next.resolved);
    if (next.seekTo !== null) seekTo(next.seekTo);
    if (next.statusMessage) setStatus(next.statusMessage);
  },
});
titleEl.after(controls.foot);
controls.showNothing(true);

// -----------------------------------------------------------------------------
// Sound & shell runtime handles
// -----------------------------------------------------------------------------

enablePlaybackAudioSession();
const room = new LiveRoom(readBoolPref(ROOM_PREF_KEY, true));
const output = (context: AudioContext) => room.inputFor(context);
const readFile = readers(() => audio().sampleRate);
const sight = watchSight();
const reader = new Reader();
reader.warm();

interface ShellRuntime {
  ctx: AudioContext | null;
  samples: Samples;
  following: boolean;
  /** How the notation is shown: the text of each bar under it, or all of it as one text; or not. */
  notation: "" | "bars" | "text";
  editTimer: ReturnType<typeof setTimeout> | undefined;
  drawnWidth: number;
  resizeTimer: ReturnType<typeof setTimeout> | undefined;
}
const shell: ShellRuntime = {
  ctx: null,
  samples: new Samples(readFile, SOUNDFONTS[DEFAULT_SOUNDFONT]),
  following: false,
  notation: "",
  editTimer: undefined,
  drawnWidth: 0,
  resizeTimer: undefined,
};

function audio(): AudioContext {
  if (!shell.ctx) {
    shell.ctx = new AudioContext();
    // While nothing plays, it stops when it has been silent for a while.
    shell.ctx.addEventListener("statechange", () => { if (player.playing || player.waiting) showPlayback(); });
  }
  return shell.ctx;
}
function wake(): Promise<boolean> {
  if (lifecycle.disposed) return Promise.resolve(false);
  rest();
  return resumeAudioContext(audio(), RESUME_MS);
}

const player = new Player({
  context: audio,
  output,
  get samples() { return shell.samples; },
  on: onPlayer,
  sight,
  level: (gain) => room.setLevel(gain, shell.ctx),
});
const parts = new Parts((voice, off) => player.mute(voice, off));
const rest = atRest({
  sight,
  context: () => shell.ctx,
  out: () => room.outputOf(audio()),
  plays: () => player.playing || player.waiting,
  leave() {
    shell.samples = new Samples(readFile, shell.samples.font);
    reader.rest();
  },
  back() {
    reader.warm();
    player.preload().catch(() => {});
  },
});

/** Playing, and the browser lets it be heard. */
const audible = () => player.playing && shell.ctx?.state === "running";
/** It will be, once the sounds are here. */
const loading = () => player.waiting && shell.ctx?.state === "running";

// -----------------------------------------------------------------------------
// The piece
// -----------------------------------------------------------------------------

/** Everything the player says is read out. At the foot it is seen only where the page does not show it anyway. */
function setStatus(text: string, isError = false, seen: SeenMode = isError ? "until" : "not"): void {
  playback.setFailed(isError);
  controls.voice.say(text, seen);
}

const title = () => lifecycle.titleFor(playback.piece?.drawing.score.title);
function showTitle(): void {
  const current = title();
  const under = (playback.piece?.drawing.score.subtitles ?? []).filter((text) => text !== current);
  titleEl.replaceChildren(current, ...under.map((text) => el("small", { text })));
  titleEl.hidden = !titleEl.textContent;
}

/** The reader stays for as long as somebody may write. */
const draw = (abc: string) => reader.read(abc, view.width).finally(() => { if (sight.away) reader.rest(); });
/** Read `abc`, and put it on the page if nothing newer has been asked for meanwhile. */
async function read(abc: string, mine: number): Promise<Drawing | null> {
  await facesReady; // the page measures its words
  const drawing = await draw(abc);
  return lifecycle.isCurrent(mine) ? drawing : null;
}

/** Which serif to take for letters that ours does not have. */
function writeIn(abc: string): void {
  const script = scriptForAbc(abc);
  if ((document.documentElement.dataset.script ?? "") !== script) document.documentElement.dataset.script = script;
}

/** Make `drawing` the piece: the page, the arrangement and everything that follows them. */
function adopt(abc: string, drawing: Drawing, position?: number, performance?: Performance): void {
  const adopted = playback.adopt(abc, drawing, lifecycle.wishes, performance);
  writeIn(abc);
  sentence.hidden = lastEl.hidden = false;
  controls.showNothing(false);
  view.show(drawing.page, drawing.score);
  shell.drawnWidth = view.width;
  showTitle();
  controls.showPiece(drawing.score.tempo[0]?.words ?? "", drawing.score.composer ?? "");
  rewrite();
  perform(adopted, position);
  moveCursor(); // what sounds has other names now
}

/** Nothing is on the page, nor in the player. */
function clear(): void {
  player.pause();
  playback.clear();
  under.clear();
  player.load({ sounds: [], begins: 0, seconds: 0 }, 0);
  parts.follow([], []);
  view.clear();
  showParts();
  showTitle();
  controls.showPiece("", "");
  controls.showLoop(null);
  controls.showPassage(null);
  sentence.hidden = true;
  controls.showNothing(true);
}

/** The same Score, arranged as it is wished for now. Music that is playing goes on as it was until the new sounds are here. */
async function rearrange(): Promise<void> {
  const started = playback.beginArrange();
  if (!started) return;
  const performance = arrange(started.target.drawing.score, lifecycle.wishes);
  if (player.playing) await player.ready(soundsOf(performance)).catch(() => {}); // what fails is said when it is played
  if (lifecycle.disposed) return;
  const committed = playback.commitArrange(started.ticket, started.target, performance);
  if (!committed) return;
  perform(committed);
}

function applyResolvedLoop(resolved: LoopResolution): void {
  player.setLoop(resolved.loop);
  controls.showLoop(resolved.showLoop);
  view.goRound(resolved.highlightedNotes, resolved.labels);
  controls.showPassage(resolved.passage);
}

function applyLoop(): void {
  const resolved = playback.resolveLoop(player.position);
  if (resolved) applyResolvedLoop(resolved);
}

function perform(current: LoadedPiece<Drawing> = playback.piece!, position?: number): void {
  const { performance, sounds } = current;
  player.load({ sounds, begins: performance.begins, seconds: performance.seconds }, position);
  parts.follow(performance.voices, sounds);
  controls.showRange(performance.begins, performance.seconds, playback.rulerMarks());
  applyLoop();
  controls.showPosition(player.position);
  showPace();
  showParts();
  if (!lifecycle.disposed && !sight.away) player.preload().catch(() => {}); // so that Play answers at once
  listen();
}

/** Rendering takes what playing needs, on what is held in the hand and on a small processor. */
const slow = matchMedia("(pointer: coarse)").matches || (navigator.hardwareConcurrency || 8) <= 4;
/**
 * How the piece really sounds, for whoever wrote it without hearing it: rendered aside and heard by a thread
 * of its own, once for each version, and never before somebody has heard the piece: the privacy page says so.
 * Nothing that plays is disturbed: on a slow device it waits until the music rests, and gives way when it goes on.
 */
function listen(): void {
  const current = playback.piece;
  const plan = playback.planListening({
    slow,
    playing: player.playing,
    waiting: player.waiting,
    contextSupported: lifecycle.capabilities.context,
    disposed: lifecycle.disposed,
    saveData: Boolean((navigator as { connection?: { saveData?: boolean } }).connection?.saveData),
  });
  if (plan.action === "keep" || plan.action === "none") return;
  if (plan.action === "savedata") {
    modelContext.send(plan.reportToSend);
    return;
  }
  if (plan.initialReportToSend !== null) modelContext.send(plan.initialReportToSend);
  const { performance, sounds, drawing: { score } } = current!;
  const { signal, markWorks, finish } = plan;
  const send = (sound: string) => {
    const payload = finish(sound);
    if (payload !== null) modelContext.send(payload);
  };
  const begin = async () => {
    if (signal.aborted) return;
    if (slow && (player.playing || player.waiting)) return void setTimeout(begin, LISTEN_MS);
    markWorks();
    try {
      const heard = await hearScore({ score, performance, sounds }, shell.samples, { signal, room: room.isEnabled });
      if (!signal.aborted) send(describeHeard(heard) ?? unheard(heard ? "it is too short" : "this browser cannot do it"));
    } catch (error) {
      console.debug("Couldn't listen:", error);
      if (!signal.aborted) send(unheard("its sounds did not come"));
    }
  };
  setTimeout(begin, LISTEN_MS);
}

// -----------------------------------------------------------------------------
// Transport, seek, loop, and settings
// -----------------------------------------------------------------------------

function onPlayer(event: PlayerEvent, error?: unknown): void {
  if (event === "failed") {
    console.error("Couldn't load sounds:", error);
    const status = playback.onLoadFailed();
    controls.voice.say(status.text, status.seen);
  }
  rest();
  showPlayback(event);
}

/** Bring the button, the status and the cursor in line with the player. */
function showPlayback(event?: PlayerEvent | globalThis.Event): void {
  if (lifecycle.disposed) return;
  const synced = playback.syncPlayback({
    playing: player.playing,
    waiting: player.waiting,
    audioRunning: shell.ctx?.state === "running",
    event: typeof event === "string" ? event : undefined,
    currentStatusText: statusEl.textContent ?? "",
  });
  if (synced.audible) listen();
  controls.play.show(synced.audible, synced.loading);
  stage.wake();
  if (synced.emitPlayPressed) {
    // The share page answers this by reading get-studio-state, so the log itself is trusted for nothing.
    void app.sendLog({ level: "info", logger: "music-studio", data: { event: "play-pressed" } }).catch(() => {});
  }
  if (synced.status) {
    controls.voice.say(synced.status.text, synced.status.seen);
  }
  if (synced.audible) requestAnimationFrame(follow);
  else moveCursor();
}

function follow(): void {
  if (shell.following) return;
  shell.following = true;
  const step = () => {
    moveCursor();
    if (audible() && !lifecycle.disposed) requestAnimationFrame(step);
    else shell.following = false;
  };
  step();
}

function moveCursor(): void {
  const cursor = playback.updateCursor(player.position, player.playing);
  if (!cursor) return;
  if (cursor.updatePosition) controls.showPosition(player.position);
  view.light(cursor.heads);
  if (cursor.litChanged) lightSource(cursor.heads);
}

// A press that woke blocked audio means "let me hear it": the click it ends in must not pause.
const latch = new GestureAudioLatch();
const blocked = () => playback.isAudioBlocked(player.playing, player.waiting, shell.ctx?.state === "running");
listenForAudioGestures(document, {
  // Pressed anywhere else, it wakes the audio all the same, but no click on Play comes of it.
  press: (_kind, event) => latch.begin(blocked() && controls.play.el.contains(event.target as Node)),
  activate: () => void wake(),
});

function start(): void {
  playback.recordStart();
  view.release();
  void wake();
  if (!player.playing && !player.waiting) void player.play();
  else showPlayback();
}
controls.play.el.addEventListener("click", () => {
  // A click can also come without a press before it, from a screen reader for one.
  const action = playback.decidePlayToggle({
    playing: player.playing,
    waiting: player.waiting,
    audioRunning: shell.ctx?.state === "running",
    latchConsumed: latch.consume(),
  });
  if (action === "start") return start();
  playback.recordPause();
  player.pause();
});

controls.seek.addEventListener("input", () => {
  playback.beginSeek();
  controls.showPosition(Number(controls.seek.value));
});
controls.seek.addEventListener("change", () => {
  playback.endSeek();
  goTo(Number(controls.seek.value));
});
/** Somebody asked for this place: the page goes there with the music, and so does what goes round. */
function goTo(t: number, exactly = false): void {
  const plan = playback.goTo(t, player.position, exactly);
  if (plan.loopResolved) applyResolvedLoop(plan.loopResolved);
  if (plan.statusMessage) setStatus(plan.statusMessage);
  seekTo(plan.seekTo);
  view.release();
}
/** The music goes there, and so does all that shows where it is. */
function seekTo(t: number): void {
  player.seek(t);
  moveCursor();
  // While the music rests the Stage sleeps.
  stage.wake();
}

const showPace = () => controls.showPace(playback.beat(), 60 / playback.beatSeconds(), player.rate);
function setPace(rate: number): void {
  player.setRate(clampPace(rate));
  showPace();
}

/** One end is moved to this bar. The other stays, and there is always a bar between them. */
function setEnd(side: Side, bar: number, done: boolean): void {
  const next = playback.setLoopEnd(side, bar, done, player.position);
  if (!next) return;
  if (next.resolved) applyResolvedLoop(next.resolved);
  if (next.seekTo !== null) seekTo(next.seekTo);
  if (next.statusMessage) setStatus(next.statusMessage);
}

controls.loop.addEventListener("click", () => {
  const toggled = playback.toggleLoop(player.position);
  if (!toggled) return;
  applyResolvedLoop(toggled.resolved);
  if (toggled.active) {
    if (toggled.seekTo !== null) seekTo(toggled.seekTo);
    if (!player.playing) start();
  }
  showPlayback();
});
controls.letGo.addEventListener("click", () => {
  letGo();
  sheetSection.focus({ preventScroll: true });
});
function letGo(): void {
  editor.setSelectionRange(editor.selectionEnd, editor.selectionEnd);
  chooseSelection();
}

controls.style.select.addEventListener("change", () => {
  lifecycle.setStyle(controls.style.select.value);
  void rearrange();
});
/** What each player plays on, and the voices of theirs that it goes for. */
const menus = new Map<string, Choice & { voices: string[] }>();
/** Any written part can be given another instrument. The band's go with the style, and nothing here would change a drum part. */
function instrumentMenu(performer: Performer): HTMLElement | null {
  const { score } = playback.piece!.drawing;
  const readVoices = performer.parts.map((key) => score.voices.findIndex((v) => `voice ${v.id}` === key));
  // Whatever a tune changes to later is the tune's.
  if (performer.id !== performer.parts[0] || readVoices.some((v) => v < 0 || isKit(score.voices[v]!))) return null;
  let menu = menus.get(performer.id);
  if (!menu) {
    const made = (menu = { ...instrumentChoice(), voices: [] as string[] });
    made.select.addEventListener("change", () => give(made.voices, INSTRUMENTS[made.select.value] ?? 0));
    menus.set(performer.id, made);
  }
  menu.voices = readVoices.map((v) => score.voices[v]!.id);
  menu.select.setAttribute("aria-label", `Instrument of ${performer.label}`);
  menu.set(instrumentNamed(startsOn(score.voices[readVoices[0]!], readVoices[0]!, lifecycle.wishes).program));
  // Checks and agents know one by name: that of whoever is close, or else of the first voice.
  menu.select.id = (stage.closeTo ? stage.closeTo.id === performer.id : readVoices.includes(0)) ? "instrument-select" : "";
  return menu.el;
}
function give(voices: readonly string[], program: number): void {
  const [first] = playback.piece!.drawing.score.voices;
  lifecycle.assignVoiceInstruments(voices, first?.id, program);
  void rearrange();
}

/** Music that is playing goes on in the old sound until the new one is here. */
async function setSoundFont(name: string): Promise<void> {
  const change = lifecycle.beginSoundFontChange(name);
  if (!change.valid) return;
  controls.sound.set(change.next);
  const current = playback.piece;
  if (current && player.playing) {
    const here = await player.ready(current.sounds, shell.samples.in(SOUNDFONTS[change.next])).then(() => true, () => false);
    if (!lifecycle.canCommitSoundFont(change.next)) return;
    if (!here) {
      lifecycle.revertSoundFont(change.next, change.previous);
      controls.sound.set(change.previous);
      return setStatus(`Couldn't load ${SOUNDFONTS[change.next].label} — still playing ${SOUNDFONTS[change.previous].label}`, true);
    }
  }
  shell.samples.font = SOUNDFONTS[change.next];
  if (playback.piece) (player.playing || player.waiting ? player.fetch() : player.preload()).catch(() => {});
}
controls.sound.set(lifecycle.soundFont);
controls.sound.select.addEventListener("change", () => void setSoundFont(controls.sound.select.value));

function setRoom(on: boolean): void {
  room.setEnabled(on, shell.ctx);
  controls.showRoom(on);
}
setRoom(room.isEnabled);
controls.room.addEventListener("click", () => {
  setRoom(!room.isEnabled);
  writeBoolPref(ROOM_PREF_KEY, room.isEnabled);
});

// -----------------------------------------------------------------------------
// Parts, and the Stage
// -----------------------------------------------------------------------------

/** The names in the margin, the band in the heading and the Stage, after anything that changes who is heard. */
function showParts(): void {
  const list = parts.list();
  controls.showBand(list.filter((p) => !p.key.startsWith("voice ")));
  // Somebody who plays alone is named under the figure.
  view.nameParts(list.length < 2 ? [] : list.flatMap((p) => (p.key.startsWith("voice ") ? [{ ...p, voice: p.key.slice("voice ".length) }] : [])));
  const players = parts.players();
  stage.fifths = playback.piece?.drawing.score.fifths;
  stage.setPlayers(players, title(), playback.beatSeconds());
  for (const id of menus.keys()) if (!players.some((p) => p.id === id)) menus.delete(id);
  controls.showStage(stage.visible);
  if (stage.closeTo) wordsFor(stage.closeTo);
}
function togglePart(key: string): void {
  parts.toggle(key);
  showParts();
}
/** For whoever is close: all of their parts at once, since they have one instrument. */
const [silence, only] = [press("", "silence"), press("", "only")];
silence.addEventListener("click", () => hear(!isHeard(stage.closeTo), (p) => isOf(stage.closeTo, p)));
only.addEventListener("click", () => {
  const aloneNow = isAlone(stage.closeTo);
  hear(true, (p) => aloneNow || isOf(stage.closeTo, p));
  if (!aloneNow) hear(false, (p) => !isOf(stage.closeTo, p));
});
type Part = ReturnType<Parts["list"]>[number];
const isOf = (performer: Performer | null, part: Part) => Boolean(performer?.parts.includes(part.key));
const isHeard = (performer: Performer | null) => parts.list().some((p) => isOf(performer, p) && !p.muted);
const isAlone = (performer: Performer | null) => parts.list().every((p) => p.muted !== isOf(performer, p));
function hear(on: boolean, which: (part: Part) => boolean): void {
  for (const p of parts.list()) if (which(p) && p.muted === on) parts.toggle(p.key);
  showParts();
}
function wordsFor(performer: Performer): HTMLElement[] {
  silence.textContent = isHeard(performer) ? "silence it" : "hear it";
  only.textContent = isAlone(performer) ? "everybody again" : "only this one";
  return parts.list().some((p) => !isOf(performer, p)) ? [silence, only] : [silence];
}

// The same as for a note of the page: it may come late.
const liveVoice = new LiveVoice({ context: () => (rest(), audio()), output, get samples() { return shell.samples; } });
const stage = new StageView({
  position: () => ({ t: player.position, running: audible(), begun: playback.begun, over: player.over }),
  noteOn(program, pitch, velocity) {
    if (lifecycle.disposed) return;
    void wake();
    liveVoice.noteOn(program, pitch, velocity);
  },
  noteOff: (program, pitch) => liveVoice.noteOff(program, pitch),
  join(who) {
    parts.join(who);
    controls.showAlong(Boolean(who));
    showParts();
    if (who) void liveVoice.preload(who.program, who.low, who.high);
  },
  canJoin: () => true,
  warm: (program, low, high) => void liveVoice.preload(program, low, high),
  menu: instrumentMenu,
  words: wordsFor,
  sight,
});
bodyEl.before(stage.el);
/** The place of whoever is close, or else the one that was left free, or else the first; or back it goes. */
controls.along.addEventListener("click", () => {
  if (stage.joinedPart) return stage.setJoined(null);
  if (!stage.visible) showStage(true);
  stage.setJoined(playback.pickJoinTarget(stage.closeTo, parts.players()));
  main.scrollTo({ top: 0, behavior: "smooth" }); // where the instrument is
});

function showStage(on: boolean): void {
  stage.setVisible(on);
  controls.showStage(on);
}
controls.stage.addEventListener("click", () => {
  showStage(!stage.visible);
  lifecycle.rememberBandVisible(stage.visible);
  if (stage.visible) main.scrollTo({ top: 0, behavior: "smooth" });
});

// -----------------------------------------------------------------------------
// The page and the editor
// -----------------------------------------------------------------------------

const view = new SheetView({ scroller: main, band: stage.el, room: stage.room, body: bodyEl, sheet: sheetEl, foot: controls.foot }, {
  note(id, extend, byMouse) {
    const current = playback.piece;
    if (!current) return;
    void wake();
    const range = playback.noteSelectionRange(id, extend, editor.selectionStart, editor.selectionEnd);
    if (!range) return;
    if (editor.value === current.abc) {
      selectSource(range.from, range.to, byMouse);
      const text = editor.value.slice(range.from, range.to).trim();
      if (text) setStatus(`Selected ${text.length > 40 ? `${text.slice(0, 40)}…` : text}`);
    } else setStatus("The notation has changes that are not on the page yet", false, "a moment");
    // Its recording may have been so long on its way that the clock of the sound stands by now.
    if (!audible()) player.hear(id).then(rest).catch((error) => console.debug("Couldn't sound the note:", error));
  },
  part: togglePart,
  end: setEnd,
  bar(index) {
    const from = playback.barStartTime(index);
    if (from !== null) goTo(from, true);
  },
  staff(bar) {
    // While something goes round, a press on the music takes it there.
    const moved = playback.moveLoopToStaffBar(bar, player.position);
    if (!moved) return false;
    applyResolvedLoop(moved.resolved);
    setStatus(moved.statusMessage);
    if (moved.seekTo !== null) seekTo(moved.seekTo);
    return true;
  },
});

/** Select part of the ABC. Not focused for a finger: that would raise the keyboard over the page. */
function selectSource(from: number, to: number, focus: boolean): void {
  if (focus && !editorPane.hidden) editor.focus({ preventScroll: true });
  editor.setSelectionRange(from, to);
  under.write();
  editor.dispatchEvent(new Event("select", { bubbles: true })); // the review tools read it too
}

function chooseSelection(): void {
  const { chosen, passage } = playback.updateSelection(editor.value, editor.selectionStart, editor.selectionEnd);
  view.choose(chosen);
  if (playback.piece) controls.showPassage(passage);
}
editor.addEventListener("select", chooseSelection);
editor.addEventListener("keyup", chooseSelection);
editor.addEventListener("pointerup", () => setTimeout(chooseSelection, 0));

const under = new UnderBars({ view, sheet: sheetEl, editor, scroller: main }, (from, to) => selectSource(from, to, true));
/** On a new page, under its bars again; and as one text, if that cannot be. */
function rewrite(): void {
  if (shell.notation === "bars" && !under.draw(playback.piece!.drawing.score) && !sheetEl.classList.contains("written")) showEditor(true, false, true);
  placeMessage();
}
/** What is wrong is said where somebody writes, or else under the heading. */
function placeMessage(): void {
  if (shell.notation === "bars" && under.row) under.row.after(editorMessage);
  else (shell.notation === "text" ? editorPane : sheetSection).before(editorMessage);
  under.moved();
}

/** The text again, under the one that is written in: that one cannot be coloured. */
function mirror(): void { editorMirror.textContent = /(^|\n)$/.test(editor.value) ? `${editor.value} ` : editor.value; }
function setSource(abc: string): void {
  if (editor.value !== abc) editor.value = abc;
  mirror();
  under.write();
}
/** What sounds lights in the notation too. */
function lightSource(ids: ReadonlySet<number>): void {
  if (!("highlights" in CSS)) return;
  const text = editorMirror.firstChild;
  const current = playback.piece;
  const spans = shell.notation && text && current?.abc === editor.value ? current.drawing.score.voices.flatMap((v) => v.notes.filter((n) => ids.has(n.id)).map((n) => n.span)) : [];
  CSS.highlights.set("sounding", new Highlight(...(shell.notation === "bars" ? under.rangesOf(spans) : spans.map(({ start, end }) => {
    const range = new Range();
    range.setStart(text!, start);
    range.setEnd(text!, end);
    return range;
  }))));
}

/** What is wrong, said where the eyes are: under the heading, or over the notation if it is open. "Line 7" opens it there. */
function setEditorMessage(text: string | null, isError = true): void {
  editorMessage.replaceChildren(...(text ?? "").split("\n").flatMap((said, i) => {
    const [, line, restText] = /^Line (\d+)(: .*)$/s.exec(said) ?? [];
    const row: (Node | string)[] = i ? ["\n"] : [];
    if (!line) return [...row, said];
    const place = el("button", { className: "press", text: `Line ${line}`, title: "Show it in the notation", attrs: { type: "button" } });
    place.addEventListener("click", () => showLine(Number(line)));
    return [...row, place, restText!];
  }));
  if (text) placeMessage();
  editorMessage.hidden = !text;
  editorMessage.classList.toggle("warn", !isError);
  under.moved();
  if (text && shell.notation === "bars") view.reveal(editorMessage);
}
function showLine(line: number): void {
  showEditor(true, false, true);
  const lines = editor.value.split("\n");
  const from = lines.slice(0, line - 1).join("\n").length + (line > 1 ? 1 : 0);
  editor.focus({ preventScroll: true });
  editor.setSelectionRange(from, from + (lines[line - 1]?.length ?? 0));
  const range = new Range();
  range.setStart(editorMirror.firstChild!, from);
  main.scrollBy({ top: range.getBoundingClientRect().top - main.getBoundingClientRect().bottom + main.clientHeight * 0.4 });
}
function showEditor(open: boolean, focus = open, asText = false): void {
  const current = playback.piece;
  shell.notation = !open ? "" : !asText && current && under.draw(current.drawing.score) ? "bars" : "text";
  if (shell.notation !== "bars") {
    under.clear();
    editor.removeAttribute("style");
  }
  editorPane.hidden = !open;
  editorPane.classList.toggle("bars", shell.notation === "bars");
  placeMessage();
  controls.showNotation(open);
  controls.edit.setAttribute("aria-expanded", String(open));
  lightSource(playback.lit);
  if (!focus) return;
  editor.focus({ preventScroll: true });
  if (shell.notation === "bars") under.begin();
  else editorPane.scrollIntoView({ block: "nearest" });
}
controls.edit.addEventListener("click", () => showEditor(!shell.notation));
$("all-notation").addEventListener("click", () => showEditor(true, true, true));

/** Put the editor's text on the page. The last good page stays until the text can be read; `typing` says nothing about it yet. */
async function applyEdit({ play = false, typing = false } = {}): Promise<boolean> {
  clearTimeout(shell.editTimer);
  const abc = editor.value;
  const wrong = (message: string, status: string) => {
    if (typing) return false;
    setEditorMessage(message);
    setStatus(status, true, "not"); // the line above the notation says more
    return false;
  };
  const pressesBefore = playback.presses;
  if (!abc.trim()) return wrong("There is nothing here. The last version is still on the page.", "The last version is still on the page");
  if (abc !== playback.piece?.abc) {
    const mine = lifecycle.beginIntent();
    let drawing: Drawing | null;
    try {
      drawing = await read(abc, mine);
    } catch (error) {
      return lifecycle.isCurrent(mine) && wrong(errorMessage(error), "The last good version is still on the page");
    }
    if (!drawing) return false;
    const check = playback.validateEditedScore(drawing.score);
    if (!check.ok) return wrong(check.editorError, check.statusError);
    const performance = arrange(drawing.score, lifecycle.wishes);
    if (player.playing) {
      // A new instrument in the edit: the music goes on as it was for a moment, not the page for long.
      await Promise.race([player.ready(soundsOf(performance)), new Promise((done) => setTimeout(done, SOUND_WAIT_MS))]).catch(() => {});
      if (!lifecycle.isCurrent(mine)) return false;
    }
    adopt(abc, drawing, undefined, performance);
    setStatus(audible() ? "Playing..." : loading() ? "Loading sounds…" : "Edit applied — click ▶ to play");
  } else if (playback.failed) setStatus(audible() ? "Playing..." : "Click ▶ to play");
  if (typing) {
    if (!editorMessage.classList.contains("warn")) setEditorMessage(null); // it is mended
    return true;
  }
  const current = playback.piece!;
  const report = playback.reportEditIfChanged(abc, current.drawing.score);
  if (report !== null) modelContext.send(report);
  setEditorMessage(problemsIn(current.drawing.score, false).join("\n") || null, false);
  if (play && playback.presses === pressesBefore) start();
  return true;
}
editor.addEventListener("input", () => {
  mirror();
  under.write();
  clearTimeout(shell.editTimer);
  shell.editTimer = setTimeout(async () => {
    const abc = editor.value;
    await applyEdit({ typing: true });
    if (editor.value === abc && !lifecycle.disposed) shell.editTimer = setTimeout(() => void applyEdit(), SAY_MS - FOLLOW_MS);
  }, FOLLOW_MS);
});
editor.addEventListener("keydown", (event) => {
  if (!(event.metaKey || event.ctrlKey) || event.key !== "Enter") return;
  event.preventDefault();
  void applyEdit({ play: true });
});

/** A new width is a new page: the lines break where they fit. */
new ResizeObserver(() => {
  clearTimeout(shell.resizeTimer);
  shell.resizeTimer = setTimeout(async () => {
    const current = playback.piece;
    if (!current || Math.abs(view.width - shell.drawnWidth) < 6) return;
    const { abc } = current;
    shell.drawnWidth = view.width;
    const drawing = await draw(abc).catch(() => null);
    if (!drawing || lifecycle.disposed || !playback.updateDrawing(abc, drawing)) return;
    view.show(drawing.page, drawing.score);
    rewrite();
    applyLoop();
    view.choose(playback.chosen);
    moveCursor();
  }, 100);
}).observe(sheetSection);

// -----------------------------------------------------------------------------
// The host
// -----------------------------------------------------------------------------

const app = new App(
  { name: "Music Studio", version: VERSION },
  { availableDisplayModes: [...SUPPORTED_DISPLAY_MODES], tools: { listChanged: true } },
  // The SDK's own WebMCP bridge stays off (webmcp-relay.ts does this job): it would
  // offer play and swap on a shared page before anyone has pressed Play, hide why a
  // call failed, and drop the hint that a stranger wrote the content.
  { autoResize: true, webMcpBridge: false },
);
const modelContext = createModelContextSender(() => app, () => lifecycle.capabilities.context);

app.ontoolresult = (result) => lifecycle.onToolResult(result);

app.ontoolinput = ({ arguments: args = {} }) => {
  const permit = lifecycle.claimInput(app.getHostContext()?.toolInfo?.id, args);
  // `autoplay` is not in the tool's schema: a host that plays only on a press sends it (src/share-host.ts).
  void applyInput(args, args.autoplay === false ? null : permit).catch(console.error);
};

/** Take a tool call's arguments, or a studio command's in the same shape, as the piece. */
async function applyInput(
  args: Record<string, unknown>,
  permit: Promise<boolean> | null,
  overrides: Pick<Wishes, "override" | "chosen"> = {},
  onCommit?: () => void,
): Promise<void> {
  drafts.stop();
  clearTimeout(shell.editTimer);
  const pressesBefore = playback.presses;
  stage.setJoined(null);
  parts.clear();
  playback.resetForInput();
  const prepared = lifecycle.prepareInput(args, overrides);
  controls.style.set(prepared.style);
  if (!prepared.ok) return setStatus(prepared.error, true);

  showStage(prepared.stageVisible);
  setSource(prepared.abc);
  playback.setReportedBaseline(prepared.abc);
  setEditorMessage(null);
  onCommit?.();
  let drawing: Drawing | null;
  try {
    drawing = await read(prepared.abc, prepared.mine);
  } catch (error) {
    if (lifecycle.isCurrent(prepared.mine)) setStatus(errorMessage(error), true);
    return;
  }
  if (!drawing) return;
  player.pause();
  playback.markUnbegun();
  adopt(prepared.abc, drawing, -Infinity);
  if (shell.notation === "bars") showEditor(true, false); // if there is room in this one
  view.release(); // wherever somebody had scrolled the piece before it
  main.scrollTo({ top: 0 }); // written, the page rests at its beginning
  const wrong = problemsIn(drawing.score, true);
  setStatus(wrong[0] ?? "Click ▶ to play", wrong.length > 0, "not"); // its own line says it
  setEditorMessage([...wrong, ...problemsIn(drawing.score, false)].join("\n") || null, wrong.length > 0);
  if (!permit || !(await permit) || !lifecycle.canAutoplay(prepared.mine, pressesBefore, playback.presses)) return;
  void player.play();
}

/** Notation as it is being written: shown, not yet played. */
const drafts = newest(async (abc: string) => {
  const drawing = await read(abc, lifecycle.writing).catch(() => null);
  if (!drawing?.page.length) return;
  view.show(drawing.page, drawing.score, false);
  view.showEnd();
}, DRAFT_MS);
app.ontoolinputpartial = ({ arguments: args = {} }) => {
  const step = lifecycle.onPartialInput(args, editor.value);
  if (step.startedWriting) clear(); // what is seen and what is heard are one piece
  if (step.titleChanged) showTitle();
  if (step.abc === null) return;
  setSource(step.abc);
  setStatus("Composing…", false, "until");
  writeIn(step.abc);
  if (step.readyToDraft) drafts.put(step.abc);
};

function stopRuntime(): void {
  drafts.stop();
  clearTimeout(shell.editTimer);
  playback.recordStop();
  player.pause();
}
function stop(): void {
  lifecycle.beginIntent();
  stopRuntime();
}
app.ontoolcancelled = async ({ reason }) => {
  const cancelled = lifecycle.cancelTool(reason, editor.value);
  stopRuntime();
  // As far as it was written, it is a piece like any other.
  if (cancelled.salvagedArgs) await applyInput(cancelled.salvagedArgs, null).catch(console.error);
  setStatus(cancelled.message, false, "a moment");
};
app.onteardown = () => {
  lifecycle.teardown();
  stopRuntime();
  stage.dispose(); // stops its frame loop and cancels any pending deferred figures work; preference is untouched
  liveVoice.allOff();
  studio.dispose();
  playback.abortListening();
  modelContext.cancel();
  player.dispose();
  void shell.ctx?.close();
  return {};
};
app.onerror = console.error;

/** Inline, grow with the page up to a cap and scroll inside it; fullscreen or a fixed container, fill it. */
function fitFrame(): void {
  const layout = lifecycle.computeFrameLayout(app.getHostContext(), screenAvailHeight(), innerHeight);
  applyFrameSize(layout.size);
  document.documentElement.toggleAttribute("data-short", layout.short);
  controls.showFullscreen(layout.fullscreen);
}
fitFrame();
addEventListener("resize", () => { if (document.documentElement.dataset.frame === "fill") fitFrame(); });
controls.fullscreen.addEventListener("click", async () => {
  const wanted = lifecycle.nextDisplayMode();
  try {
    const granted = (await app.requestDisplayMode({ mode: wanted }))?.mode;
    const result = lifecycle.commitDisplayMode(wanted, granted);
    fitFrame();
    // It begins where the piece does, or goes where the music is.
    if (audible()) view.release();
    else main.scrollTo({ top: 0 });
    if (result.statusMessage) setStatus(result.statusMessage, false, "a moment");
  } catch {
    setStatus("Fullscreen isn't available here", false, "a moment");
  }
});

app.onhostcontextchanged = (context: McpUiHostContext) => {
  applyHostThemeAndVars(context);
  const update = lifecycle.applyHostContext(context);
  // Nothing that is underlined is dead.
  if (update.offerWindow !== undefined) controls.offer({ window: update.offerWindow });
  if (update.safeAreaInsets) applySafeAreaInsets(update.safeAreaInsets);
  if (update.needsRefit) fitFrame();
};

const fileStem = () => sanitizeFileStem(title());
const save = (name: string, mimeType: string, blob: string) => downloadWidgetResource(app, { uri: `file:///${name}`, mimeType, blob });
/** While it is made, a second press does nothing. What came of it is said at the foot, and what it lacks, if `make` knows of anything. */
async function handOver(button: HTMLButtonElement, doing: string, done: string, what: string, make: () => Promise<string[] | void>, show?: typeof controls.showSaving): Promise<void> {
  if (!playback.piece) return;
  await whileBusy(button, async () => {
    show?.("saving");
    setStatus(doing, false, show ? "not" : "until");
    try {
      const left = await make();
      show?.("saved");
      if (left?.length) setStatus(`${done}, without ${left.join("; ")}`, false, "a moment");
      else setStatus(done, false, show ? "not" : "a moment");
    } catch (error) {
      show?.("");
      setStatus(`${what} failed: ${errorMessage(error)}`, true);
    }
  });
}
controls.wav.addEventListener("click", () => void handOver(controls.wav, "making the audio…", "saved", "Download", async () => {
  const [{ performance, sounds }, name] = [playback.piece!, fileStem()]; // another piece may come while this one is made
  const silent = new Set(performance.voices.flatMap((_, i) => (parts.isQuiet(i) ? [i] : [])));
  const buffer = await render({ sounds, begins: performance.begins, seconds: performance.seconds }, shell.samples, { rate: player.rate, room: room.isEnabled, muted: silent, level: player.level });
  const wav = await audioBufferToWavBytesAsync(buffer);
  giveBack(channelsOf(buffer));
  await save(`${name}.wav`, "audio/wav", await bytesToBase64Async(wav));
}, controls.showSaving));
controls.midi.addEventListener("click", () => void handOver(controls.midi, "making the MIDI…", "saved", "Download", async () => {
  const { file, left } = toMidi(playback.piece!.performance, title());
  await save(`${fileStem()}.mid`, "audio/midi", bytesToBase64(file));
  return left;
}));
controls.send.addEventListener("click", () => void handOver(controls.send, "sending…", "sent", "Send", () =>
  sendWidgetMessage(app, `Here's my ABC notation:\n\`\`\`\n${playback.piece!.abc}\n\`\`\``)));

/** Space plays and pauses, wherever it means nothing else. */
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && !event.defaultPrevented && playback.chosen.size) return letGo();
  if (event.key !== " " || event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey || !playback.piece) return;
  if ((event.target as Element).closest("button, select, textarea, input, a, summary, [contenteditable]")) return;
  event.preventDefault();
  if (!event.repeat) controls.play.el.click();
});

bindSourceLink(app);

// -----------------------------------------------------------------------------
// The studio: the same player, driven by an agent or the review panel
// -----------------------------------------------------------------------------

const studio = createStudioSession({
  read: () => {
    const { selectionStart: from, selectionEnd: to, value } = editor;
    const status = statusEl.textContent ?? "";
    return {
      args: lifecycle.studioArgs(value),
      selection: { from, to, text: value.slice(from, to) },
      playback: playback.studioPlaybackState(player.playing, shell.ctx?.state === "running"),
      status,
      error: playback.failed ? status : null,
      playPressed: playback.playPressed,
      settings: lifecycle.studioSettings({
        room: room.isEnabled,
        rate: player.rate,
        loop: playback.isLooping,
      }),
    };
  },
  apply: async (args, settings, isCancelled, onCommit) => {
    if (isCancelled?.()) throw new Error("The review request changed. Review the current question before applying.");
    if (typeof settings?.soundFont === "string") void setSoundFont(settings.soundFont);
    if (typeof settings?.room === "boolean") setRoom(settings.room);
    player.setRate(resolveStudioRate(args, settings));
    if (args.abcNotation === "") {
      stop();
      lifecycle.clearToolTitle();
      clear();
      setSource("");
      setEditorMessage(null);
      setStatus("Enter ABC notation", false, "until");
      onCommit?.();
      return;
    }
    await applyInput(args, null, parseStudioWishOverrides(settings), onCommit);
    if (settings?.loop === true && playback.piece) {
      const resolved = playback.enableWholeLoop(player.position);
      if (resolved) applyResolvedLoop(resolved);
    }
  },
  play: async (isCancelled) => {
    const source = editor.value;
    if (!source.trim()) {
      setStatus("Enter ABC notation before playing", true);
      return;
    }
    const mine = playback.recordPress();
    const running = await wake();
    const superseded = () => isCancelled() || lifecycle.disposed || playback.presses !== mine || editor.value !== source;
    if (superseded()) return;
    if (!running) return setStatus("Tap Play to start audio");
    if (!(await applyEdit()) || superseded() || player.playing || player.waiting) return;
    await player.play();
    if (isCancelled()) player.pause();
  },
  stop: () => {
    stop();
    setStatus("Stopped");
  },
}, { mode: "score", schemas: scoreStudioSchemas });
registerStudioAppTools(app, studio);
installStudioBridge(studio);
installStudioReviewPanel(app, studio, { button: controls.ask, say: (text) => setStatus(text, false, "a moment") });

showPlayback();
setStatus(statusEl.textContent!, false, "until");
controls.offer({ ask: !document.documentElement.dataset.studio });
if (alone) {
  beItsOwnHost(app);
  controls.offer({ files: true, window: false, ask: false }); // there is nobody to ask
  lifecycle.setDisplayMode("fullscreen");
  fitFrame();
  void applyInput(alone, null);
} else void app.connect().then(() => {
  const { offer } = lifecycle.applyHostCapabilities(app.getHostCapabilities());
  controls.offer(offer);
  const context = app.getHostContext();
  if (context) app.onhostcontextchanged?.(context);
}).catch(console.error);

// The local studio is for writing: its notation is open from the start.
if (document.documentElement.dataset.studio && !document.documentElement.dataset.audition) showEditor(true, false);
