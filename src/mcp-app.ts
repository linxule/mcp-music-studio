/**
 * @file The sheet music player.
 *
 * ABC goes to the reader, which gives back a Score and its page. The Score, with what
 * the listener asked for, becomes one list of sounds; the player, the cursor, the
 * Stage and both downloads follow that list. Only new notation is read again: a new
 * style, instrument, swing or tempo is a new arrangement of the same Score, and the
 * music goes on under it.
 */
import { App, applyHostFonts, type McpUiHostContext } from "@modelcontextprotocol/ext-apps";
import "./global.css";
import "./page/page.css";
import "./mcp-app.css";
import "./stage/stage.css";
import { GestureAudioLatch, listenForAudioGestures, resumeAudioContext } from "./audio-unlock";
import { bytesToBase64, sanitizeFileStem } from "./bytes-to-base64";
import { SHEET_INLINE_CAP, applyFrameSize, applySafeAreaInsets, resolveFrameSize, screenAvailHeight } from "./frame-size";
import { DEFAULT_SOUNDFONT, INSTRUMENTS, SOUNDFONTS, isSoundFontName, isStyleName, prepareToolInput } from "./music-logic";
import { Reader, type Drawing } from "./page/reader";
import { LiveRoom, ROOM_PREF_KEY } from "./room-reverb";
import { arrange, type Wishes } from "./score/arrange";
import type { Performance } from "./score/perform";
import { beatOf } from "./score/metre";
import { toNumber } from "./score/ratio";
import { soundsOf, type Sound } from "./score/sounds";
import { transposed } from "./score/source";
import { FROM_SCORE, buildControls } from "./sheet/controls";
import { editReport } from "./sheet/report";
import { headsAt, notesIn, renamed, stretchOf } from "./sheet/timeline";
import { SheetView } from "./sheet/view";
import { toMidi } from "./sound/midi";
import { Player, type PlayerEvent } from "./sound/player";
import { render } from "./sound/render";
import { Samples } from "./sound/samples";
import { bindSourceLink } from "./source-link.js";
import { LiveVoice } from "./stage/live-voice";
import { playersFrom, type Player as StagePlayer } from "./stage/stage-model";
import { StageView } from "./stage/stage-view";
import { PIECE_ID } from "./shared/standalone";
import { registerStudioAppTools } from "./studio-app-tools";
import { installStudioReviewPanel } from "./studio-review-panel";
import { scoreStudioSchemas } from "./studio-score-schemas";
import { createStudioSession, installStudioBridge } from "./studio-session";
import { VERSION } from "./version";
import { AutoplayMemory, ViewIdChannel, browserStorage, claimAutoplay, toolCallKey, viewIdOf } from "./view-memory";
import { audioBufferToWavBase64 } from "./wav-encoder";
import {
  applyHostThemeAndVars, createModelContextSender, downloadWidgetResource, el, enablePlaybackAudioSession, errorMessage,
  readBoolPref, runBusyButton, sendWidgetMessage, writeBoolPref, type WidgetDisplayMode,
} from "./widget-host";

const STAGE_PREF_KEY = "music-studio-stage";
/** After a keystroke, the page follows; after a pause, what is wrong is said. Half a note is not a mistake. */
const [FOLLOW_MS, SAY_MS] = [50, 500];
/** How long an edit waits for the sounds it needs while the music plays. */
const SOUND_WAIT_MS = 2000;
const PARTIAL_DEBOUNCE_MS = 120;
/** One press of Slower or Faster, and the range of the two. */
const PACE_STEP = 0.05;
const [SLOWEST, FASTEST] = [0.25, 2];
const RESUME_MS = 1500;

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const statusEl = $("status");
const titleEl = $("piece-title");
const editorPane = $("editor-pane");
const editor = $<HTMLTextAreaElement>("abc-editor");
const editorMessage = $("editor-message");
const sheetEl = $("sheet-music");
const sheetSection = document.querySelector<HTMLElement>(".sheet-section")!;
const [transportEl, toolbarEl, moreEl, partsEl] = [$("transport"), $("toolbar"), $("more"), $("parts")];
const controls = buildControls({ transport: transportEl, toolbar: toolbarEl, more: moreEl, parts: partsEl });

// -----------------------------------------------------------------------------
// The piece
// -----------------------------------------------------------------------------

interface Piece {
  abc: string;
  drawing: Drawing;
  performance: Performance;
  sounds: Sound[];
}

/** What is on the page and in the player. */
let piece: Piece | null = null;
/** The tool's title, which outranks the tune's own. */
let toolTitle: string | null = null;
let wishes: Wishes & { instrument: number } = { instrument: 0 };
let instrumentName = "Acoustic Grand Piano";
const muted = new Set<string>();
let looping: { chosen: Set<number> | null } | null = null;
let chosen: Set<number> = new Set();

/** Every new intent (a tool call, an edit, a cancel) outdates whatever is still being read for an older one. */
let intent = 0;
let disposed = false;
/** Presses of Play so far: an autoplay still waiting for leave stands down once there has been one. */
let presses = 0;

function setStatus(text: string, isError = false): void {
  statusEl.textContent = text;
  statusEl.classList.toggle("error", isError);
}
const failedStatus = () => statusEl.classList.contains("error");

const title = () => toolTitle ?? piece?.drawing.score.title ?? "";
/** Above the controls, unless the page says it already. */
function showTitle(): void {
  titleEl.textContent = title();
  titleEl.hidden = !title() || title() === piece?.drawing.score.title;
}
/** What the mute buttons remember a part by, so it stays muted when the band around it changes. */
const partKey = ({ voices }: Performance, i: number) => voices[i]!.band ?? `voice ${voices[i]!.id}`;

/** Read `abc`, and put it on the page if nothing newer has been asked for meanwhile. */
async function read(abc: string, mine: number): Promise<Drawing | null> {
  const drawing = await reader.read(abc, view.width);
  return mine === intent && !disposed ? drawing : null;
}

/** Make `drawing` the piece: the page, the arrangement and everything that follows them. */
function adopt(abc: string, drawing: Drawing, position?: number, performance = arrange(drawing.score, wishes)): void {
  // A passage that is going round goes on going round, wherever its notes have moved to.
  if (looping?.chosen && piece) looping.chosen = renamed(looping.chosen, piece.abc, drawing.score);
  chosen = new Set();
  view.show(drawing.page);
  drawnWidth = view.width;
  piece = { abc, drawing, performance, sounds: [] };
  showTitle();
  for (const part of [transportEl, toolbarEl]) part.hidden = false;
  perform(position);
}

let arranging = 0;
/** The same Score, arranged as it is wished for now. Music that is playing goes on as it was until the new sounds are here. */
async function rearrange(): Promise<void> {
  if (!piece) return;
  const [mine, before] = [++arranging, piece];
  const performance = arrange(piece.drawing.score, wishes);
  if (player.playing) await player.ready(soundsOf(performance)).catch(() => {}); // what fails is said when it is played
  if (mine !== arranging || piece !== before || disposed) return;
  piece.performance = performance;
  perform();
}

function perform(position?: number): void {
  const { performance } = piece!;
  const sounds = (piece!.sounds = soundsOf(performance));
  player.load({ sounds, begins: performance.begins, seconds: performance.seconds }, position);
  performance.voices.forEach((_, i) => player.mute(i, muted.has(partKey(performance, i))));
  applyLoop();
  controls.showRange(performance.begins, performance.seconds);
  controls.showPosition(player.position);
  showPace();
  showParts();
  showInstrument();
  feedStage();
  if (!disposed) player.preload(performance.begins + 4).catch(() => {}); // so that Play answers at once
}

// -----------------------------------------------------------------------------
// Sound
// -----------------------------------------------------------------------------

enablePlaybackAudioSession();
let ctx: AudioContext | null = null;
function audio(): AudioContext {
  if (!ctx) {
    ctx = new AudioContext();
    ctx.addEventListener("statechange", showPlayback);
  }
  return ctx;
}
const wake = () => (disposed ? Promise.resolve(false) : resumeAudioContext(audio(), RESUME_MS));

const room = new LiveRoom(readBoolPref(ROOM_PREF_KEY, true));
const output = (context: AudioContext) => room.inputFor(context);
const samples = new Samples(audio, SOUNDFONTS[DEFAULT_SOUNDFONT]);
let soundFont = DEFAULT_SOUNDFONT;
const player = new Player({ context: audio, output, samples, on: onPlayer, hidden: () => document.hidden });
const reader = new Reader();
reader.warm();

/** Playing, and the browser lets it be heard. */
const audible = () => player.playing && ctx?.state === "running";

/**
 * Play was pressed here and the music started. The share page offers playing to the
 * browser's agent only after that (src/share-relay-policy.ts).
 */
let playPressed = false;
let pressed = false;

const LOAD_FAILED = "Couldn't load sounds — ▶ to retry";
function onPlayer(event: PlayerEvent, error?: unknown): void {
  if (event === "failed") {
    console.error("Couldn't load sounds:", error);
    pressed = false;
    setStatus(LOAD_FAILED, true);
  }
  showPlayback(event);
}

/** Bring the button, the status and the cursor in line with the player. */
function showPlayback(event?: PlayerEvent | globalThis.Event): void {
  if (disposed) return;
  const on = audible();
  controls.showPlaying(on);
  if (on && pressed) {
    pressed = false;
    if (!playPressed) {
      playPressed = true;
      // The share page answers this by reading get-studio-state, so the log itself is trusted for nothing.
      void app.sendLog({ level: "info", logger: "music-studio", data: { event: "play-pressed" } }).catch(() => {});
    }
  }
  // An error stays up, except a failed load, which another try answers.
  if (event !== "failed" && (!failedStatus() || ((on || event === "loading") && statusEl.textContent === LOAD_FAILED)))
    setStatus(on ? (looping?.chosen ? "Looping the selection" : "Playing...") : event === "loading" ? "Loading sounds…" : event === "paused" ? "Paused" : event === "finished" ? "Finished — ▶ to play again" : player.playing || piece ? "Click ▶ to play" : statusEl.textContent!);
  if (on) requestAnimationFrame(follow);
  else moveCursor();
}

let following = false;
function follow(): void {
  if (following) return;
  following = true;
  const step = () => {
    moveCursor();
    if (audible() && !disposed) requestAnimationFrame(step);
    else following = false;
  };
  step();
}

function moveCursor(): void {
  if (!piece) return;
  if (!seeking) controls.showPosition(player.position);
  view.light(player.playing || player.position > piece.performance.begins ? headsAt(piece.performance.heads, player.position) : new Set());
}

// A press that woke blocked audio means "let me hear it": the click it ends in must not pause.
const latch = new GestureAudioLatch();
const blocked = () => player.playing && !audible();
listenForAudioGestures(document, {
  press: () => latch.begin(blocked()),
  activate: () => { latch.extend(blocked()); void wake(); },
});

function start(): void {
  presses++;
  pressed = true;
  void wake();
  if (!player.playing) void player.play();
  else showPlayback();
}
controls.play.addEventListener("click", () => {
  const wasBlocked = latch.consume();
  if (player.playing && !wasBlocked) player.pause();
  else start();
});

let seeking = false;
controls.seek.addEventListener("input", () => {
  seeking = true;
  controls.showPosition(Number(controls.seek.value));
});
controls.seek.addEventListener("change", () => {
  seeking = false;
  player.seek(Number(controls.seek.value));
  moveCursor();
});

/** How long a beat is, as the score writes it: a fermata on the first note does not change that. */
function beatSeconds(): number | null {
  const { tempo, voices } = piece?.drawing.score ?? {};
  const bar = voices?.[0]?.bars[0];
  return tempo?.[0] && bar ? tempo[0].secondsPerWhole * toNumber(beatOf(bar.signature)) : null;
}
function showPace(): void {
  const beat = beatSeconds();
  if (beat) controls.showPace(60 / beat, player.rate);
}
function setPace(rate: number): void {
  player.setRate(Math.min(FASTEST, Math.max(SLOWEST, Math.round(rate * 1000) / 1000)));
  showPace();
}
controls.slower.addEventListener("click", () => setPace(player.rate - PACE_STEP));
controls.faster.addEventListener("click", () => setPace(player.rate + PACE_STEP));
controls.pace.addEventListener("click", () => setPace(1));

/** Loop what was chosen when Loop was pressed; if that is gone, or nothing was, the whole piece. */
function applyLoop(): void {
  const { heads, seconds } = piece!.performance;
  const stretch = looping?.chosen && stretchOf(heads, looping.chosen);
  if (looping && !stretch) looping.chosen = null;
  player.setLoop(looping ? (stretch ?? { from: 0, to: seconds }) : null);
  controls.press(controls.loop, looping !== null);
}
controls.loop.addEventListener("click", () => {
  if (!piece) return;
  looping = looping ? null : { chosen: chosen.size ? new Set(chosen) : null };
  applyLoop();
  if (looping?.chosen) {
    if (player.loop) player.seek(player.loop.from);
    if (!player.playing) start();
  }
  showPlayback();
});

controls.style.addEventListener("change", () => {
  const { style: _, ...rest } = wishes;
  wishes = isStyleName(controls.style.value) ? { ...rest, style: controls.style.value } : rest;
  void rearrange();
});

/** The menu shows what the first voice will play: the score's own choice, until the listener makes one. */
function showInstrument(): void {
  const score = piece?.drawing.score;
  const own = score?.directives.find((d) => d.command === "program" && (d.voice === null || d.voice === score.voices[0]?.id));
  const program = own && Number(own.params.at(-1));
  const asWritten = program !== undefined && !wishes.override;
  const name = asWritten ? Object.keys(INSTRUMENTS).find((k) => INSTRUMENTS[k] === program) : instrumentName;
  controls.fromScore.hidden = Boolean(name);
  controls.fromScore.textContent = `Program ${program} (from the score)`;
  controls.instrument.value = name ?? FROM_SCORE;
  controls.instrumentChip.title = asWritten ? "The score chooses this instrument. Pick another to replace it in the first voice." : "";
}
controls.instrument.addEventListener("change", () => {
  instrumentName = controls.instrument.value;
  wishes = { ...wishes, instrument: INSTRUMENTS[instrumentName] ?? 0, override: true };
  void rearrange();
});

/** Music that is playing goes on in the old sound until the new one is here. */
async function setSoundFont(name: string): Promise<void> {
  if (!isSoundFontName(name)) return;
  const before = soundFont;
  soundFont = name;
  controls.sound.value = name;
  if (piece && player.playing) {
    const here = await player.ready(piece.sounds, samples.in(SOUNDFONTS[name])).then(() => true, () => false);
    if (soundFont !== name || disposed) return;
    if (!here) {
      controls.sound.value = soundFont = before;
      return setStatus(`Couldn't load ${SOUNDFONTS[name].label} — still playing ${SOUNDFONTS[before].label}`, true);
    }
  }
  samples.font = SOUNDFONTS[name];
  if (piece) player.preload(player.position + 4).catch(() => {});
}
controls.sound.value = soundFont;
controls.sound.addEventListener("change", () => {
  void setSoundFont(controls.sound.value);
});

function setRoom(on: boolean): void {
  room.setEnabled(on, ctx);
  controls.press(controls.room, on);
}
setRoom(room.isEnabled);
controls.room.addEventListener("click", () => {
  setRoom(!room.isEnabled);
  writeBoolPref(ROOM_PREF_KEY, room.isEnabled);
});

// -----------------------------------------------------------------------------
// Parts, and the Stage
// -----------------------------------------------------------------------------

const BAND = { bass: "Bass", chords: "Chords", drums: "Drums" };
/** The voices with a button of their own: not the count-in, nor the second line in a voice, which goes with it. */
const partsOf = ({ voices }: Performance) => voices.flatMap((voice, i) => (voice.name === "count-in" || voice.over !== null ? [] : [{ voice, i }]));

function showParts(): void {
  if (!piece) return;
  const { performance } = piece;
  const parts = partsOf(performance);
  controls.showParts(parts.map(({ voice, i }, k) => ({
    name: voice.band ? BAND[voice.band] : /^\d*$/.test(voice.name) ? (parts.filter((p) => !p.voice.band).length > 1 ? `Voice ${k + 1}` : "Melody") : voice.name,
    muted: muted.has(partKey(performance, i)),
  })), (k) => { const key = partKey(performance, parts[k]!.i); mutePart(key, !muted.has(key)); });
}

function mutePart(key: string, off: boolean): void {
  if (!piece) return;
  if (off) muted.add(key);
  else muted.delete(key);
  piece.performance.voices.forEach((_, v) => { if (partKey(piece!.performance, v) === key) player.mute(v, off); });
  showParts();
  feedStage();
}

const liveVoice = new LiveVoice({ context: audio, output, samples });
/** Parts that were muted by joining them. One the listener had muted already stays muted when they leave. */
let joined: string[] = [];
const stage = new StageView({
  position: () => ({ t: player.position, running: audible() }),
  noteOn(program, pitch, velocity) {
    if (disposed) return;
    void wake();
    liveVoice.noteOn(program, pitch, velocity);
  },
  noteOff: (program, pitch) => liveVoice.noteOff(program, pitch),
  join(who: StagePlayer | null) {
    const before = joined;
    joined = [];
    for (const key of before) mutePart(key, false);
    if (!who || !piece) return;
    const { performance } = piece;
    joined = [...new Set((who.tracks ?? []).map((i) => partKey(performance, i)))].filter((key) => !muted.has(key));
    for (const key of joined) mutePart(key, true);
    void liveVoice.preload(who.program, who.low, who.high);
  },
  canJoin: () => true,
  warm: (program, low, high) => void liveVoice.preload(program, low, high),
});
sheetSection.before(stage.el);

function feedStage(): void {
  if (!stage.visible) return;
  const performance = piece?.performance;
  stage.setPlayers(performance ? playersFrom(piece!.sounds.filter((s) => s.at >= 0), (v) => muted.has(partKey(performance, v))) : [], title(), beatSeconds() ?? 0.5);
}
function showStage(on: boolean): void {
  stage.setVisible(on);
  if (on) feedStage();
  controls.press(controls.stage, on);
}
showStage(readBoolPref(STAGE_PREF_KEY, false));
controls.stage.addEventListener("click", () => {
  showStage(!stage.visible);
  writeBoolPref(STAGE_PREF_KEY, stage.visible);
});

// -----------------------------------------------------------------------------
// The page and the editor
// -----------------------------------------------------------------------------

const view = new SheetView(sheetEl, sheetSection, (id, extend, byMouse) => {
  if (!piece) return;
  void wake();
  const note = piece.drawing.score.voices.flatMap((v) => v.notes).find((n) => n.id === id);
  if (!note) return;
  if (editor.value === piece.abc) {
    let { start: from, end: to } = note.span;
    if (extend && editor.selectionEnd > editor.selectionStart) {
      from = Math.min(from, editor.selectionStart);
      to = Math.max(to, editor.selectionEnd);
    }
    selectSource(from, to, byMouse);
    const text = editor.value.slice(from, to).trim();
    if (text) setStatus(`Selected ${text.length > 40 ? `${text.slice(0, 40)}…` : text}`);
  } else setStatus("The editor has changes that are not on the page yet");
  if (!audible()) player.hear(id).catch((error) => console.debug("Couldn't sound the note:", error));
});

/** Select part of the ABC, scrolled into view. Not focused for a finger: that would raise the keyboard over the page. */
function selectSource(from: number, to: number, focus: boolean): void {
  if (focus && !editorPane.hidden) editor.focus({ preventScroll: true });
  editor.setSelectionRange(from, to);
  if (!editorPane.hidden) {
    const lineHeight = parseFloat(getComputedStyle(editor).lineHeight) || 18;
    const top = (editor.value.slice(0, from).split("\n").length - 1) * lineHeight;
    if (top < editor.scrollTop || top > editor.scrollTop + editor.clientHeight - lineHeight) editor.scrollTop = Math.max(0, top - editor.clientHeight / 3);
  }
  editor.dispatchEvent(new Event("select", { bubbles: true })); // the review tools read it too
}

function chooseSelection(): void {
  const { selectionStart: from, selectionEnd: to } = editor;
  chosen = piece && editor.value === piece.abc && to > from ? notesIn(piece.drawing.score, from, to) : new Set();
  view.choose(chosen);
}
editor.addEventListener("select", chooseSelection);
editor.addEventListener("keyup", chooseSelection);
editor.addEventListener("pointerup", () => setTimeout(chooseSelection, 0));

function setEditorMessage(text: string | null, isError = true): void {
  editorMessage.textContent = text;
  editorMessage.hidden = !text;
  editorMessage.classList.toggle("warn", !isError);
}
function showEditor(open: boolean, focus = open): void {
  editorPane.hidden = !open;
  controls.press(controls.edit, open);
  controls.edit.setAttribute("aria-expanded", String(open));
  if (focus) editor.focus();
}
controls.edit.addEventListener("click", () => showEditor(Boolean(editorPane.hidden)));

const problemsIn = ({ score }: Drawing, severe: boolean) => score.problems.filter((p) => p.severe === severe)
  .map((p) => (p.line ? `Line ${p.line}: ${p.message}` : p.message));

let editTimer: ReturnType<typeof setTimeout> | undefined;
/** Last edit the model was told about. */
let reported = "";

/** Put the editor's text on the page. The last good page stays until the text can be read; `typing` says nothing about it yet. */
async function applyEdit({ play = false, typing = false } = {}): Promise<boolean> {
  clearTimeout(editTimer);
  const abc = editor.value;
  const wrong = (message: string, status: string) => {
    if (typing) return false;
    setEditorMessage(message);
    setStatus(status, true);
    return false;
  };
  if (!abc.trim()) return wrong("Nothing to show: the editor is empty.", "The last version is still on the page");
  if (abc !== piece?.abc) {
    const mine = ++intent;
    let drawing: Drawing | null;
    try {
      drawing = await read(abc, mine);
    } catch (error) {
      return mine === intent && !disposed && wrong(errorMessage(error), "The last good version is still on the page");
    }
    if (!drawing) return false;
    const severe = problemsIn(drawing, true);
    if (severe.length || !drawing.score.voices.some((v) => v.notes.length))
      return wrong(severe.join("\n") || "There are no notes in this.", "ABC has errors — the last good version is still on the page");
    const performance = arrange(drawing.score, wishes);
    if (player.playing) {
      // A new instrument in the edit: the music goes on as it was for a moment, not the page for long.
      await Promise.race([player.ready(soundsOf(performance)), new Promise((done) => setTimeout(done, SOUND_WAIT_MS))]).catch(() => {});
      if (mine !== intent || disposed) return false;
    }
    adopt(abc, drawing, undefined, performance);
    setStatus(audible() ? "Playing..." : player.waiting ? "Loading sounds…" : "Edit applied — click ▶ to play");
  } else if (failedStatus()) setStatus(audible() ? "Playing..." : "Click ▶ to play");
  if (typing) {
    if (!editorMessage.classList.contains("warn")) setEditorMessage(null); // it is mended
    return true;
  }
  if (abc !== reported) {
    reported = abc;
    modelContext.send(editReport(piece!.drawing.score));
  }
  setEditorMessage(problemsIn(piece!.drawing, false).join("\n") || null, false);
  if (play) start();
  return true;
}
editor.addEventListener("input", () => {
  clearTimeout(editTimer);
  editTimer = setTimeout(async () => {
    const abc = editor.value;
    await applyEdit({ typing: true });
    if (editor.value === abc && !disposed) editTimer = setTimeout(() => void applyEdit(), SAY_MS - FOLLOW_MS);
  }, FOLLOW_MS);
});
editor.addEventListener("keydown", (event) => {
  if (!(event.metaKey || event.ctrlKey) || event.key !== "Enter") return;
  event.preventDefault();
  void applyEdit({ play: true });
});

/** A new width is a new page: the lines break where they fit. */
let drawnWidth = 0;
let resizeTimer: ReturnType<typeof setTimeout> | undefined;
new ResizeObserver(() => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(async () => {
    if (!piece || Math.abs(view.width - drawnWidth) < 6) return;
    const { abc } = piece;
    drawnWidth = view.width;
    const drawing = await reader.read(abc, view.width).catch(() => null);
    if (!drawing || disposed || piece.abc !== abc) return;
    piece.drawing = drawing;
    view.show(drawing.page);
    view.choose(chosen);
    moveCursor();
  }, 100);
}).observe(sheetSection);

// -----------------------------------------------------------------------------
// The host
// -----------------------------------------------------------------------------

/** The piece this page was made for, if it is a page of its own (src/shared/standalone.ts). */
const alone = document.getElementById(PIECE_ID);

const app = new App(
  { name: "Music Studio", version: VERSION },
  { availableDisplayModes: ["inline", "fullscreen"], tools: { listChanged: true } },
  // The SDK's own WebMCP bridge stays off (webmcp-relay.ts does this job): it would
  // offer play and swap on a shared page before anyone has pressed Play, hide why a
  // call failed, and drop the hint that a stranger wrote the content.
  { autoResize: true, webMcpBridge: false },
);
const supported = { download: false, message: false, context: false };
const modelContext = createModelContextSender(() => app, () => supported.context);

// A host may rebuild a widget it scrolled away and replay the same call, so a tool
// call autoplays once per view, not once per mount (src/view-memory.ts).
const autoplayMemory = new AutoplayMemory(browserStorage);
const viewIds = new ViewIdChannel();
app.ontoolresult = (result) => viewIds.put(viewIdOf(result));

app.ontoolinput = ({ arguments: args = {} }) => {
  const permit = claimAutoplay(autoplayMemory, toolCallKey(app.getHostContext()?.toolInfo?.id, args), viewIds.take());
  // `autoplay` is not in the tool's schema: a host that plays only on a press sends it (src/share-host.ts).
  void applyInput(args, args.autoplay === false ? null : permit).catch(console.error);
};

/** Take a tool call's arguments, or a studio command's in the same shape, as the piece. */
async function applyInput(args: Record<string, unknown>, permit: Promise<boolean> | null, override = false, onCommit?: () => void): Promise<void> {
  const mine = ++intent;
  clearTimeout(partialTimer);
  clearTimeout(editTimer);
  const pressesBefore = presses;
  const input = prepareToolInput(args);
  toolTitle = (typeof args.title === "string" && args.title.trim()) || null;
  instrumentName = input.instrument;
  wishes = {
    instrument: INSTRUMENTS[input.instrument] ?? 0, override,
    ...(isStyleName(input.style) ? { style: input.style } : {}), ...(input.swing ? { swing: input.swing } : {}), ...(input.countIn ? { countIn: input.countIn } : {}),
  };
  controls.style.value = input.style;
  stage.setJoined(null);
  joined = [];
  muted.clear();
  looping = null;
  if (!input.abcNotation) return setStatus("No ABC notation provided", true);

  const abc = transposed(input.abcNotation, input.transpose);
  if (editor.value !== abc) editor.value = abc;
  reported = abc;
  setEditorMessage(null);
  onCommit?.();
  let drawing: Drawing | null;
  try {
    drawing = await read(abc, mine);
  } catch (error) {
    if (mine === intent && !disposed) setStatus(errorMessage(error), true);
    return;
  }
  if (!drawing) return;
  player.pause();
  adopt(abc, drawing, -Infinity);
  const wrong = problemsIn(drawing, true);
  setStatus(wrong[0] ?? "Click ▶ to play", wrong.length > 0);
  setEditorMessage([...wrong, ...problemsIn(drawing, false)].join("\n") || null, wrong.length > 0);
  if (!permit || !(await permit) || mine !== intent || disposed || presses !== pressesBefore) return;
  void player.play();
}

/** Notation as it is being written: shown, not yet played. */
let partialTimer: ReturnType<typeof setTimeout> | undefined;
app.ontoolinputpartial = ({ arguments: args = {} }) => {
  const abc = args.abcNotation;
  if (typeof args.title === "string" && args.title.trim()) {
    toolTitle = args.title.trim();
    showTitle();
  }
  if (typeof abc !== "string" || abc === editor.value) return;
  editor.value = abc;
  setStatus("Composing…");
  const mine = ++intent;
  clearTimeout(partialTimer);
  if (!/^\s*K:.+\n/m.test(abc)) return;
  partialTimer = setTimeout(async () => {
    const drawing = await read(abc, mine).catch(() => null);
    if (!drawing?.page.length) return;
    view.show(drawing.page);
    view.showEnd();
  }, PARTIAL_DEBOUNCE_MS);
};

function stop(): void {
  intent++;
  clearTimeout(partialTimer);
  clearTimeout(editTimer);
  presses++;
  player.pause();
}
app.ontoolcancelled = ({ reason }) => {
  stop();
  viewIds.abandon();
  setStatus(`Composition cancelled${reason ? ` (${reason})` : ""}.`);
};
app.onteardown = () => {
  stop();
  disposed = true;
  stage.setVisible(false); // stops its frame loop; the preference is untouched
  liveVoice.allOff();
  studio.dispose();
  modelContext.cancel();
  player.dispose();
  void ctx?.close();
  return {};
};
app.onerror = console.error;

let displayMode: WidgetDisplayMode = "inline";
let displayModes: readonly string[] | null = null;
/** Inline, grow with the page up to a cap and scroll inside it; fullscreen or a fixed container, fill it. */
function fitFrame(): void {
  applyFrameSize(resolveFrameSize({ ...app.getHostContext(), displayMode }, screenAvailHeight(), SHEET_INLINE_CAP));
  controls.press(controls.fullscreen, displayMode === "fullscreen");
}
fitFrame();
controls.fullscreen.addEventListener("click", async () => {
  const wanted = displayMode === "fullscreen" ? "inline" : "fullscreen";
  if (displayModes && !displayModes.includes(wanted)) return setStatus(`This host doesn't offer ${wanted} mode`);
  try {
    displayMode = (await app.requestDisplayMode({ mode: wanted }))?.mode ?? displayMode;
    fitFrame();
    if (displayMode !== wanted) setStatus("This host kept the layout as it was");
  } catch {
    setStatus("Fullscreen isn't available here");
  }
});

app.onhostcontextchanged = (context: McpUiHostContext) => {
  applyHostThemeAndVars(context);
  if (context.displayMode) displayMode = context.displayMode;
  if (context.availableDisplayModes) displayModes = context.availableDisplayModes;
  if (context.styles?.css?.fonts) applyHostFonts(context.styles.css.fonts);
  if (context.safeAreaInsets) applySafeAreaInsets(context.safeAreaInsets);
  if (context.displayMode || context.containerDimensions) fitFrame();
};

const fileStem = () => sanitizeFileStem(title());
/** Hand a file over: through the host, or, on a page of our own, straight to the browser. */
async function save(name: string, mimeType: string, blob: string): Promise<void> {
  if (!alone) return downloadWidgetResource(app, { uri: `file:///${name}`, mimeType, blob });
  el("a", { attrs: { href: `data:${mimeType};base64,${blob}`, download: name } }).click();
}
controls.wav.addEventListener("click", () => piece && void runBusyButton(controls.wav, "Saving…", async () => {
  const { performance, sounds } = piece!;
  const silent = new Set(performance.voices.flatMap((_, i) => (muted.has(partKey(performance, i)) ? [i] : [])));
  const buffer = await render({ sounds, begins: performance.begins, seconds: performance.seconds }, samples, { rate: player.rate, room: room.isEnabled, muted: silent });
  await save(`${fileStem()}.wav`, "audio/wav", audioBufferToWavBase64(buffer));
}, (error) => setStatus(`Download failed: ${errorMessage(error)}`, true)));
controls.midi.addEventListener("click", () => piece && void runBusyButton(controls.midi, "Saving…", async () => {
  await save(`${fileStem()}.mid`, "audio/midi", bytesToBase64(toMidi(piece!.performance, title())));
}, (error) => setStatus(`Download failed: ${errorMessage(error)}`, true)));
controls.send.addEventListener("click", () => piece && void runBusyButton(controls.send, "Sending…", () =>
  sendWidgetMessage(app, `Here's my ABC notation:\n\`\`\`\n${piece!.abc}\n\`\`\``), (error) => setStatus(`Send failed: ${errorMessage(error)}`, true)));
for (const control of [controls.wav, controls.midi, controls.send]) control.hidden = true;

bindSourceLink(app);

// -----------------------------------------------------------------------------
// The studio: the same player, driven by an agent or the review panel
// -----------------------------------------------------------------------------

const studio = createStudioSession({
  read: () => {
    const { selectionStart: from, selectionEnd: to, value } = editor;
    const status = statusEl.textContent ?? "";
    return {
      args: {
        abcNotation: value, title: toolTitle ?? "", instrument: instrumentName,
        ...(wishes.style ? { style: wishes.style } : {}), swing: wishes.swing ?? 0, drumIntro: wishes.countIn ?? 0,
      },
      selection: { from, to, text: value.slice(from, to) },
      playback: audible() ? "playing" : player.playing ? "audio-blocked" : "stopped",
      status, error: failedStatus() ? status : null, playPressed,
      settings: { soundFont, room: room.isEnabled, instrumentOverride: wishes.override ?? false, warp: player.rate * 100, loop: looping !== null },
    };
  },
  apply: async (args, settings, isCancelled, onCommit) => {
    if (isCancelled?.()) throw new Error("The review request changed. Review the current question before applying.");
    if (typeof settings?.soundFont === "string") void setSoundFont(settings.soundFont);
    if (typeof settings?.room === "boolean") setRoom(settings.room);
    // A tempo of its own replaces the listener's.
    player.setRate(typeof args.tempo === "number" ? 1 : Number(settings?.warp ?? 100) / 100);
    if (args.abcNotation === "") {
      stop();
      piece = null;
      editor.value = "";
      toolTitle = null;
      player.load({ sounds: [], begins: 0, seconds: 0 }, 0);
      view.clear();
      showTitle();
      setEditorMessage(null);
      setStatus("Enter ABC notation");
      onCommit?.();
      return;
    }
    await applyInput(args, null, settings?.instrumentOverride === true, onCommit);
    if (settings?.loop === true && piece) {
      looping = { chosen: null };
      applyLoop();
    }
  },
  play: async (isCancelled) => {
    const source = editor.value;
    if (!source.trim()) {
      setEditorMessage("Nothing to show: the editor is empty.");
      setStatus("Enter ABC notation before playing", true);
      return;
    }
    const mine = ++presses;
    const running = await wake();
    const superseded = () => isCancelled() || disposed || presses !== mine || editor.value !== source;
    if (superseded()) return;
    if (!running) return setStatus("Tap Play to start audio");
    if (!(await applyEdit()) || superseded() || player.playing) return;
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
installStudioReviewPanel(app, studio);

showPlayback();
if (alone) {
  controls.wav.hidden = controls.midi.hidden = false;
  displayMode = "fullscreen";
  fitFrame();
  controls.fullscreen.hidden = true;
  void applyInput(JSON.parse(alone.textContent!), null);
} else void app.connect().then(() => {
  const can = app.getHostCapabilities();
  Object.assign(supported, { download: Boolean(can?.downloadFile), message: Boolean(can?.message), context: Boolean(can?.updateModelContext) });
  controls.wav.hidden = controls.midi.hidden = !supported.download;
  controls.send.hidden = !supported.message;
  const context = app.getHostContext();
  if (context) app.onhostcontextchanged?.(context);
}).catch(console.error);

// The local webpage has room for the notation beside the page. Feedback gets a region
// of its own; moving the existing nodes keeps their live updates.
if (document.documentElement.dataset.studio) {
  const feedback = el("div", { className: "feedback-content", attrs: { role: "region", "aria-label": "Current editor feedback", tabindex: "0" } }, statusEl, editorMessage);
  editorPane.after(el("section", { className: "editor-feedback", attrs: { "aria-label": "Notation and playback feedback" } },
    el("h2", { className: "feedback-title", text: "Notation and playback" }), feedback, $("editor-hint")));
  editor.setAttribute("wrap", "off");
  showEditor(true, false);
}
