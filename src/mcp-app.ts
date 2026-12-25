/**
 * @file The sheet music player.
 *
 * ABC goes to the reader, which gives back a Score and its page. The Score, with what
 * the listener asked for, becomes one list of sounds; the player, the cursor, the
 * Stage and both downloads follow that list. Only new notation is read again: a new
 * style, instrument, swing or tempo is a new arrangement of the same Score, and the
 * music goes on under it.
 */
import { App, type McpUiHostContext } from "@modelcontextprotocol/ext-apps";
import { facesReady, press, type Choice, type Side } from "./marks/marks";
import "./page/page.css";
import "./stage/stage.css";
import "./mcp-app.css";
import { alone, beItsOwnHost } from "./alone";
import { atRest, watchSight } from "./at-rest";
import { GestureAudioLatch, listenForAudioGestures, resumeAudioContext } from "./audio-unlock";
import { bytesToBase64, bytesToBase64Async, sanitizeFileStem } from "./bytes-to-base64";
import { INLINE_CAP, applyFrameSize, applySafeAreaInsets, resolveFrameSize, screenAvailHeight } from "./frame-size";
import { describeHeard } from "./ears/heard";
import { hearScore } from "./hearing/listener";
import { DEFAULT_SOUNDFONT, INSTRUMENTS, SOUNDFONTS, instrumentNamed, isSoundFontName, isStyleName, prepareToolInput } from "./music-logic";
import { Reader, type Drawing } from "./page/reader";
import { LiveRoom, ROOM_PREF_KEY } from "./room-reverb";
import { arrange, isKit, startsOn, type Wishes } from "./score/arrange";
import type { Performance } from "./score/perform";
import { beatOf } from "./score/metre";
import { ratio, toNumber, type Ratio } from "./score/ratio";
import { soundsOf, type Sound } from "./score/sounds";
import { transposed } from "./score/source";
import { buildControls, instrumentChoice, isNote } from "./sheet/controls";
import { newest } from "./sheet/newest";
import { editReport } from "./sheet/report";
import { barsPlayed, fourAround, headsAt, notesIn, notesOf, passageOf, renamed, stretchOf } from "./sheet/timeline";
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
import { AutoplayMemory, ViewIdChannel, browserStorage, claimAutoplay, fnv1a, toolCallKey, viewIdOf } from "./view-memory";
import { audioBufferToWavBytesAsync } from "./wav-encoder";
import {
  applyHostThemeAndVars, createModelContextSender, downloadWidgetResource, el, enablePlaybackAudioSession, errorMessage,
  readBoolPref, sendWidgetMessage, writeBoolPref, type WidgetDisplayMode,
  whileBusy,
} from "./widget-host";

/** The pieces whose band was put away. */
const WITHOUT_BAND_KEY = "music-studio-without-band";
const MOST_REMEMBERED = 100;
/** In a frame lower than this there is no room for a band over the music. */
const LOWEST_FOR_A_BAND = 340;
/** After a keystroke, the page follows; after a pause, what is wrong is said. Half a note is not a mistake. */
const [FOLLOW_MS, SAY_MS] = [50, 500];
/** How long an edit waits for the sounds it needs while the music plays. */
const SOUND_WAIT_MS = 2000;
/** While music is being written, it is drawn no more often than this. */
const DRAFT_MS = 120;
/** One press of Slower or Faster, and the range of the two. */
const PACE_STEP = 0.05;
const [SLOWEST, FASTEST] = [0.25, 2];
const RESUME_MS = 1500;
/** Somebody who is still changing the piece need not know yet how it sounds. */
const LISTEN_MS = 1500;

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
  pace: (by) => setPace(by ? player.rate + by * PACE_STEP : 1),
  part: (key) => togglePart(key),
  drag(side, t, done) {
    // The bar line nearest to it: the end of a bar is the beginning of the next.
    const at = [...played.map((p) => p.at), piece!.performance.seconds];
    const near = at.reduce((best, x, i) => (Math.abs(x - t) < Math.abs(at[best]! - t) ? i : best), 0);
    setEnd(side, played[Math.min(played.length - 1, Math.max(0, side === "from" ? near : near - 1))]!.bar, done);
  },
  step: (side, by) => setEnd(side, loopBars()[side === "from" ? 0 : 1] + by, true),
});
titleEl.after(controls.foot);
controls.showNothing(true);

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
const parts = new Parts((voice, off) => player.mute(voice, off));
/** What goes round: these notes, or everything. */
let looping: { chosen: Set<number> | null } | null = null;
/** The bars as they come, repeats and all. */
let played: ReturnType<typeof barsPlayed> = [];
let chosen: Set<number> = new Set();

/** Every new intent (a tool call, an edit, a cancel) outdates whatever is still being read for an older one. */
let intent = 0;
let disposed = false;
/** Presses of Play so far, to start or to stop: whatever was about to start the music stands down after one. */
let presses = 0;

let failed = false;
/** Everything the player says is read out. At the foot it is seen only where the page does not show it anyway. */
function setStatus(text: string, isError = false, seen: "not" | "a moment" | "until" = isError ? "until" : "not"): void {
  failed = isError;
  controls.voice.say(text, seen);
}

const title = () => toolTitle ?? piece?.drawing.score.title ?? "";
function showTitle(): void {
  const under = (piece?.drawing.score.subtitles ?? []).filter((text) => text !== title());
  titleEl.replaceChildren(title(), ...under.map((text) => el("small", { text })));
  titleEl.hidden = !titleEl.textContent;
}

/** The reader stays for as long as somebody may write. */
const draw = (abc: string) => reader.read(abc, view.width).finally(() => { if (sight.away) reader.rest(); });
/** Read `abc`, and put it on the page if nothing newer has been asked for meanwhile. */
async function read(abc: string, mine: number): Promise<Drawing | null> {
  await facesReady; // the page measures its words
  const drawing = await draw(abc);
  return mine === intent && !disposed ? drawing : null;
}

/** Which serif to take for letters that ours does not have. */
function writeIn(abc: string): void {
  const script = /[\u3040-\u30ff]/.test(abc) ? "ja" : /[\uac00-\ud7a3]/.test(abc) ? "ko" : "";
  if ((document.documentElement.dataset.script ?? "") !== script) document.documentElement.dataset.script = script;
}

/** Make `drawing` the piece: the page, the arrangement and everything that follows them. */
function adopt(abc: string, drawing: Drawing, position?: number, performance = arrange(drawing.score, wishes)): void {
  // A passage that is going round goes on going round, wherever its notes have moved to.
  if (looping?.chosen && piece) looping.chosen = renamed(looping.chosen, piece.drawing.score, drawing.score);
  chosen = new Set();
  lit = new Set();
  writeIn(abc);
  sentence.hidden = lastEl.hidden = false;
  controls.showNothing(false);
  view.show(drawing.page, drawing.score);
  drawnWidth = view.width;
  piece = { abc, drawing, performance, sounds: [] };
  showTitle();
  controls.showPiece(drawing.score.tempo[0]?.words ?? "", drawing.score.composer ?? "");
  rewrite();
  perform(position);
  moveCursor(); // what sounds has other names now
}

/** Nothing is on the page, nor in the player. */
function clear(): void {
  player.pause();
  piece = looping = null;
  under.clear();
  listen();
  played = [];
  chosen = new Set();
  lit = new Set();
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
  parts.follow(performance.voices, sounds);
  played = barsPlayed(performance.heads, piece!.drawing.score);
  controls.showRange(performance.begins, performance.seconds, played.map(({ at, bar }) => ({ at, name: bar + 1 })));
  applyLoop();
  controls.showPosition(player.position);
  showPace();
  showParts();
  if (!disposed && !sight.away) player.preload().catch(() => {}); // so that Play answers at once
  listen();
}

/** What the model is told. A host keeps the last word only, so everything that still holds is said each time. */
const told = { edit: "", sound: "" };
function tell(news: Partial<typeof told>): void {
  Object.assign(told, news);
  modelContext.send([told.edit, told.sound].filter(Boolean).join("\n"));
}
/** Rendering takes what playing needs, on what is held in the hand and on a small processor. */
const slow = matchMedia("(pointer: coarse)").matches || (navigator.hardwareConcurrency || 8) <= 4;
/** Why nothing is known. It is said, for silence would be read as praise. */
const unheard = (why = "") => `How this version sounds has not been measured${why ? `: ${why}` : " yet"}.`;
interface Listening { to: Performance; stop: AbortController; at: "waits" | "works" | "done" }
let listening: Listening | null = null;
/**
 * How the piece really sounds, for whoever wrote it without hearing it: rendered aside and heard by a thread
 * of its own, once for each version, and never before somebody has heard the piece: the privacy page says so.
 * Nothing that plays is disturbed: on a slow device it waits until the music rests, and gives way when it goes on.
 */
function listen(): void {
  const plays = slow && (player.playing || player.waiting);
  if (listening && listening.to === piece?.performance && !(plays && listening.at === "works")) return;
  listening?.stop.abort();
  listening = null;
  if (!piece || !begun || disposed || !supported.context) return;
  const { performance, sounds, drawing: { score } } = piece, stop = new AbortController(), { signal } = stop;
  const now: Listening = { to: performance, stop, at: "waits" };
  listening = now;
  const say = (sound: string) => { now.at = "done"; tell({ sound }); };
  // What was said of the version before is not true of this one; and where it has to wait, that may be long.
  if (told.sound || slow) tell({ sound: unheard() });
  if ((navigator as { connection?: { saveData?: boolean } }).connection?.saveData) return say(unheard("this device is set to save data"));
  const begin = async () => {
    if (signal.aborted) return;
    if (slow && (player.playing || player.waiting)) return void setTimeout(begin, LISTEN_MS);
    now.at = "works";
    try {
      const heard = await hearScore({ score, performance, sounds }, samples, { signal, room: room.isEnabled });
      if (!signal.aborted) say(describeHeard(heard) ?? unheard(heard ? "it is too short" : "this browser cannot do it"));
    } catch (error) {
      console.debug("Couldn't listen:", error);
      if (!signal.aborted) say(unheard("its sounds did not come"));
    }
  };
  setTimeout(begin, LISTEN_MS);
}

// -----------------------------------------------------------------------------
// Sound
// -----------------------------------------------------------------------------

enablePlaybackAudioSession();
let ctx: AudioContext | null = null;
function audio(): AudioContext {
  if (!ctx) {
    ctx = new AudioContext();
    // While nothing plays, it stops when it has been silent for a while.
    ctx.addEventListener("statechange", () => { if (player.playing || player.waiting) showPlayback(); });
  }
  return ctx;
}
function wake(): Promise<boolean> {
  if (disposed) return Promise.resolve(false);
  rest();
  return resumeAudioContext(audio(), RESUME_MS);
}

const room = new LiveRoom(readBoolPref(ROOM_PREF_KEY, true));
const output = (context: AudioContext) => room.inputFor(context);
const readFile = readers(() => audio().sampleRate);
let samples = new Samples(readFile, SOUNDFONTS[DEFAULT_SOUNDFONT]);
let soundFont = DEFAULT_SOUNDFONT;
const sight = watchSight();
const player = new Player({ context: audio, output, get samples() { return samples; }, on: onPlayer, sight, level: (gain) => room.setLevel(gain, ctx) });
const reader = new Reader();
reader.warm();
const rest = atRest({
  sight,
  context: () => ctx,
  out: () => room.outputOf(audio()),
  plays: () => player.playing || player.waiting,
  leave() {
    samples = new Samples(readFile, samples.font);
    reader.rest();
  },
  back() {
    reader.warm();
    player.preload().catch(() => {});
  },
});

/** Playing, and the browser lets it be heard. */
const audible = () => player.playing && ctx?.state === "running";
/** It will be, once the sounds are here. */
const loading = () => player.waiting && ctx?.state === "running";

/**
 * Play was pressed here and the music started. The share page offers playing to the
 * browser's agent only after that (src/share-relay-policy.ts).
 */
let playPressed = false;
let pressed = false;
/** This piece has been heard. The Stage lights nothing before that. */
let begun = false;

const LOAD_FAILED = "Couldn't load sounds — ▶ to retry";
function onPlayer(event: PlayerEvent, error?: unknown): void {
  if (event === "failed") {
    console.error("Couldn't load sounds:", error);
    pressed = false;
    setStatus(LOAD_FAILED, true);
  }
  rest();
  showPlayback(event);
}

/** Bring the button, the status and the cursor in line with the player. */
function showPlayback(event?: PlayerEvent | globalThis.Event): void {
  if (disposed) return;
  const on = audible();
  if (on) {
    begun = true;
    listen();
  }
  controls.play.show(on, loading());
  stage.wake();
  if (on && pressed) {
    pressed = false;
    if (!playPressed) {
      playPressed = true;
      // The share page answers this by reading get-studio-state, so the log itself is trusted for nothing.
      void app.sendLog({ level: "info", logger: "music-studio", data: { event: "play-pressed" } }).catch(() => {});
    }
  }
  // An error stays up, except a failed load, which another try answers.
  if (event !== "failed" && piece && (!failed || ((on || player.waiting) && statusEl.textContent === LOAD_FAILED))) {
    if (!on && loading()) setStatus("Loading sounds…", false, "until");
    else setStatus(on ? (looping?.chosen ? loopSaid() : "Playing...") : event === "paused" ? "Paused" : event === "finished" ? "Finished — ▶ to play again" : "Click ▶ to play");
  }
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
  const now = player.playing || player.position > piece.performance.begins ? headsAt(piece.performance.heads, player.position) : new Set<number>();
  view.light(now);
  if (now.size === lit.size && [...now].every((id) => lit.has(id))) return;
  lit = now;
  lightSource(lit);
}
/** The notes that sound. */
let lit: ReadonlySet<number> = new Set();

// A press that woke blocked audio means "let me hear it": the click it ends in must not pause.
const latch = new GestureAudioLatch();
const blocked = () => (player.playing || player.waiting) && ctx?.state !== "running";
listenForAudioGestures(document, {
  // Pressed anywhere else, it wakes the audio all the same, but no click on Play comes of it.
  press: (_kind, event) => latch.begin(blocked() && controls.play.el.contains(event.target as Node)),
  activate: () => void wake(),
});

function start(): void {
  presses++;
  pressed = true;
  view.release();
  void wake();
  if (!player.playing && !player.waiting) void player.play();
  else showPlayback();
}
controls.play.el.addEventListener("click", () => {
  // A click can also come without a press before it, from a screen reader for one.
  const wasBlocked = latch.consume() || blocked();
  if (!(player.playing || player.waiting) || wasBlocked) return start();
  presses++;
  player.pause();
});

let seeking = false;
controls.seek.addEventListener("input", () => {
  seeking = true;
  controls.showPosition(Number(controls.seek.value));
});
controls.seek.addEventListener("change", () => {
  seeking = false;
  goTo(Number(controls.seek.value));
});
/** Somebody asked for this place: the page goes there with the music, and so does what goes round. */
function goTo(t: number, exactly = false): void {
  asked = barAt(t);
  const { loop } = player;
  if (looping?.chosen && loop && (t < loop.from - 1e-3 || t >= loop.to - 1e-3)) loopAt(asked, exactly);
  seekTo(t);
  view.release();
}
/** The music goes there, and so does all that shows where it is. */
function seekTo(t: number): void {
  player.seek(t);
  moveCursor();
  // While the music rests the Stage sleeps.
  stage.wake();
}
/** What goes round goes elsewhere, as long as it is: to begin with this bar, or by as many of its own lengths as it takes to have it in. */
function loopAt(bar: number, exactly: boolean): void {
  const [from, to] = loopBars();
  const long = to - from + 1;
  const begin = exactly ? bar : from + Math.floor((bar - from) / long) * long;
  loopOver(Math.max(0, begin), begin + long - 1);
  setStatus(loopSaid());
}
/** The bar that is played at a moment. */
const barAt = (t: number) => (played.findLast((p) => p.at <= t + 1e-3) ?? played[0])?.bar ?? 0;
/** The bar somebody last asked for. */
let asked: number | null = null;

/** The note the tempo counts in: the one the tune names, or the beat of its metre; and quarters, if that is not a note. */
function beat(): Ratio {
  const { tempo, voices } = piece?.drawing.score ?? {};
  const bar = voices?.[0]?.bars[0];
  const named = tempo?.[0]?.beat ?? (bar ? beatOf(bar.signature) : ratio(1, 4));
  return isNote(named) ? named : ratio(1, 4);
}
/** How long it is, as the score writes it: a fermata on the first note does not change that. */
const beatSeconds = () => (piece?.drawing.score.tempo[0]?.secondsPerWhole ?? 2) * toNumber(beat());
const showPace = () => controls.showPace(beat(), 60 / beatSeconds(), player.rate);
function setPace(rate: number): void {
  player.setRate(Math.min(FASTEST, Math.max(SLOWEST, Math.round(rate * 1000) / 1000)));
  showPace();
}

/** What was asked for goes round; if none of it is left, everything does. */
function applyLoop(): void {
  const { heads, seconds } = piece!.performance;
  const stretch = looping?.chosen && stretchOf(heads, looping.chosen, piece!.drawing.score, player.position);
  if (looping && !stretch) looping.chosen = null;
  const goes = looping ? (stretch ?? { from: 0, to: seconds }) : null;
  player.setLoop(goes);
  const bars = loopBars();
  controls.showLoop(goes && { ...goes, bars });
  view.goRound(goes && (looping!.chosen ?? notesOf(piece!.drawing.score, bars)), [String(bars[0] + 1), String(bars[1] + 1)]);
  showPassage();
}
/** The first bar that goes round and the last, or of the piece. */
function loopBars(): readonly [number, number] {
  const { score } = piece!.drawing;
  return (looping?.chosen && passageOf(score, looping.chosen)?.bars) || [0, Math.max(...score.voices.map((v) => v.bars.length)) - 1];
}
function loopSaid(): string {
  const [from, to] = loopBars();
  return from === to ? `Looping bar ${from + 1}` : `Looping bars ${from + 1} to ${to + 1}`;
}
function loopOver(from: number, to: number): void {
  looping = { chosen: notesOf(piece!.drawing.score, [from, to]) };
  applyLoop();
}
/** One end is moved to this bar. The other stays, and there is always a bar between them. */
function setEnd(side: Side, bar: number, done: boolean): void {
  if (!piece || !looping) return;
  const [from, to] = loopBars();
  const next = side === "from" ? [Math.max(0, Math.min(bar, to)), to] as const : [from, Math.max(bar, from)] as const;
  if (next[0] !== from || next[1] !== to) loopOver(...next);
  if (!done) return;
  intoLoop();
  setStatus(loopSaid());
}
/** Whoever is not in it goes to its beginning; from the beginning of the piece that is with the bars that are counted in. */
function intoLoop(): void {
  const { loop, position } = player;
  if (loop && (position >= loop.to || (position < loop.from && loop.from > 1e-3))) seekTo(loop.from);
}
const showPassage = () => controls.showPassage(passageOf(piece!.drawing.score, chosen));
controls.loop.addEventListener("click", () => {
  if (!piece) return;
  if (looping) looping = null;
  else {
    const { score } = piece.drawing;
    const here = barAt(player.position);
    const bars = Math.max(...score.voices.map((v) => v.bars.length));
    const [one] = chosen;
    if (chosen.size === 1) asked = score.voices.flatMap((v) => v.notes).find((n) => n.id === one)!.bar;
    // What is chosen; or four bars: from the one that was asked for, or around the one that is played. A short piece goes round whole.
    const four = asked !== null && (chosen.size || (here >= asked && here < asked + 4)) ? ([asked, asked + 3] as const) : fourAround(score, here);
    looping = { chosen: chosen.size > 1 ? passageOf(score, chosen)!.notes : chosen.size || bars > 8 ? notesOf(score, four) : null };
  }
  applyLoop();
  if (looping) {
    intoLoop();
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
  const { style: _, ...rest } = wishes;
  const { value } = controls.style.select;
  wishes = isStyleName(value) ? { ...rest, style: value } : rest;
  void rearrange();
});
/** What each player plays on, and the voices of theirs that it goes for. */
const menus = new Map<string, Choice & { voices: string[] }>();
/** Any written part can be given another instrument. The band's go with the style, and nothing here would change a drum part. */
function instrumentMenu(player: Performer): HTMLElement | null {
  const { score } = piece!.drawing;
  const read = player.parts.map((key) => score.voices.findIndex((v) => `voice ${v.id}` === key));
  // Whatever a tune changes to later is the tune's.
  if (player.id !== player.parts[0] || read.some((v) => v < 0 || isKit(score.voices[v]!))) return null;
  let menu = menus.get(player.id);
  if (!menu) {
    const made = (menu = { ...instrumentChoice(), voices: [] as string[] });
    made.select.addEventListener("change", () => give(made.voices, INSTRUMENTS[made.select.value] ?? 0));
    menus.set(player.id, made);
  }
  menu.voices = read.map((v) => score.voices[v]!.id);
  menu.select.setAttribute("aria-label", `Instrument of ${player.label}`);
  menu.set(instrumentNamed(startsOn(score.voices[read[0]!], read[0]!, wishes).program));
  // Checks and agents know one by name: that of whoever is close, or else of the first voice.
  menu.select.id = (stage.closeTo ? stage.closeTo.id === player.id : read.includes(0)) ? "instrument-select" : "";
  return menu.el;
}
function give(voices: readonly string[], program: number): void {
  const [first] = piece!.drawing.score.voices;
  for (const id of voices)
    // The first voice's has always been the piece's own setting, which an agent can read and change too.
    if (id === first!.id) wishes = { ...wishes, instrument: program, override: true };
    else wishes = { ...wishes, chosen: { ...wishes.chosen, [id]: program } };
  void rearrange();
}

/** Music that is playing goes on in the old sound until the new one is here. */
async function setSoundFont(name: string): Promise<void> {
  if (!isSoundFontName(name)) return;
  const before = soundFont;
  soundFont = name;
  controls.sound.set(name);
  if (piece && player.playing) {
    const here = await player.ready(piece.sounds, samples.in(SOUNDFONTS[name])).then(() => true, () => false);
    if (soundFont !== name || disposed) return;
    if (!here) {
      controls.sound.set((soundFont = before));
      return setStatus(`Couldn't load ${SOUNDFONTS[name].label} — still playing ${SOUNDFONTS[before].label}`, true);
    }
  }
  samples.font = SOUNDFONTS[name];
  if (piece) (player.playing || player.waiting ? player.fetch() : player.preload()).catch(() => {});
}
controls.sound.set(soundFont);
controls.sound.select.addEventListener("change", () => void setSoundFont(controls.sound.select.value));

function setRoom(on: boolean): void {
  room.setEnabled(on, ctx);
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
  stage.fifths = piece?.drawing.score.fifths;
  stage.setPlayers(players, title(), beatSeconds());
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
  const alone = isAlone(stage.closeTo);
  hear(true, (p) => alone || isOf(stage.closeTo, p));
  if (!alone) hear(false, (p) => !isOf(stage.closeTo, p));
});
type Part = ReturnType<Parts["list"]>[number];
const isOf = (player: Performer | null, part: Part) => Boolean(player?.parts.includes(part.key));
const isHeard = (player: Performer | null) => parts.list().some((p) => isOf(player, p) && !p.muted);
const isAlone = (player: Performer | null) => parts.list().every((p) => p.muted !== isOf(player, p));
function hear(on: boolean, which: (part: Part) => boolean): void {
  for (const p of parts.list()) if (which(p) && p.muted === on) parts.toggle(p.key);
  showParts();
}
function wordsFor(player: Performer): HTMLElement[] {
  silence.textContent = isHeard(player) ? "silence it" : "hear it";
  only.textContent = isAlone(player) ? "everybody again" : "only this one";
  return parts.list().some((p) => !isOf(player, p)) ? [silence, only] : [silence];
}

// The same as for a note of the page: it may come late.
const liveVoice = new LiveVoice({ context: () => (rest(), audio()), output, get samples() { return samples; } });
const stage = new StageView({
  position: () => ({ t: player.position, running: audible(), begun, over: player.over }),
  noteOn(program, pitch, velocity) {
    if (disposed) return;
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
/** Somebody who is written down and has nearly nothing to play has left room for the listener. */
const LEFT_ROOM = 1 / 8;
function leftRoom(player: Performer): boolean {
  const { voices } = piece!.drawing.score;
  const theirs = voices.filter((v) => player.parts.includes(`voice ${v.id}`) && !isKit(v));
  return theirs.length > 0 && theirs.every((v) => new Set(v.notes.filter((n) => n.pitches.length).map((n) => n.bar)).size <= v.bars.length * LEFT_ROOM);
}
/** The place of whoever is close, or else the one that was left free, or else the first; or back it goes. */
controls.along.addEventListener("click", () => {
  if (stage.joinedPart) return stage.setJoined(null);
  if (!stage.visible) showStage(true);
  const players = parts.players();
  stage.setJoined((stage.closeTo ?? players.find(leftRoom) ?? players[0])?.id ?? null);
  main.scrollTo({ top: 0, behavior: "smooth" }); // where the instrument is
});

/** The band is there from the start. Put away, it stays away for that piece. */
let pieceKey = "";
const withoutBand = (): string[] => {
  try {
    const kept = JSON.parse(browserStorage()?.getItem(WITHOUT_BAND_KEY) ?? "[]");
    return Array.isArray(kept) ? kept : [];
  } catch { return []; }
};
function showStage(on: boolean): void {
  stage.setVisible(on);
  controls.showStage(on);
}
controls.stage.addEventListener("click", () => {
  showStage(!stage.visible);
  const others = withoutBand().filter((key) => key !== pieceKey);
  try { browserStorage()?.setItem(WITHOUT_BAND_KEY, JSON.stringify(stage.visible ? others : [...others, pieceKey].slice(-MOST_REMEMBERED))); } catch { /* it is just not remembered */ }
  if (stage.visible) main.scrollTo({ top: 0, behavior: "smooth" });
});

// -----------------------------------------------------------------------------
// The page and the editor
// -----------------------------------------------------------------------------

const view = new SheetView({ scroller: main, band: stage.el, room: stage.room, body: bodyEl, sheet: sheetEl, foot: controls.foot }, {
  note(id, extend, byMouse) {
    if (!piece) return;
    void wake();
    const notes = piece.drawing.score.voices.flatMap((v) => v.notes);
    const note = notes.find((n) => n.id === id);
    if (!note) return;
    if (editor.value === piece.abc) {
      let { start: from, end: to } = note.span;
      // One note, and then another in the same part: everything between them.
      const [only] = chosen;
      const second = chosen.size === 1 && only !== id && notes.find((n) => n.id === only)?.voice === note.voice;
      if ((extend || second) && editor.selectionEnd > editor.selectionStart) {
        from = Math.min(from, editor.selectionStart);
        to = Math.max(to, editor.selectionEnd);
      }
      selectSource(from, to, byMouse);
      const text = editor.value.slice(from, to).trim();
      if (text) setStatus(`Selected ${text.length > 40 ? `${text.slice(0, 40)}…` : text}`);
    } else setStatus("The notation has changes that are not on the page yet", false, "a moment");
    // Its recording may have been so long on its way that the clock of the sound stands by now.
    if (!audible()) player.hear(id).then(rest).catch((error) => console.debug("Couldn't sound the note:", error));
  },
  part: togglePart,
  end: setEnd,
  bar(index) {
    if (!piece) return;
    const bars = new Map(piece.drawing.score.voices.flatMap((v) => v.notes.filter((n) => n.bar === index).map((n) => [n.id, n])));
    const start = piece.performance.heads.find((h) => bars.has(h.id));
    if (start) goTo(start.from, true);
  },
  staff(bar) {
    // While something goes round, a press on the music takes it there.
    if (!piece || !looping?.chosen || looping.chosen.has(piece.drawing.score.voices.flatMap((v) => v.notes).find((n) => n.bar === bar)?.id ?? -1)) return false;
    loopAt(bar, false);
    if (player.loop) seekTo(player.loop.from);
    asked = loopBars()[0];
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
  const { selectionStart: from, selectionEnd: to } = editor;
  chosen = piece && editor.value === piece.abc && to > from ? notesIn(piece.drawing.score, from, to) : new Set();
  view.choose(chosen);
  if (piece) showPassage();
}
editor.addEventListener("select", chooseSelection);
editor.addEventListener("keyup", chooseSelection);
editor.addEventListener("pointerup", () => setTimeout(chooseSelection, 0));

/** How the notation is shown: the text of each bar under it, or all of it as one text; or not. */
let notation: "" | "bars" | "text" = "";
const under = new UnderBars({ view, sheet: sheetEl, editor, scroller: main }, (from, to) => selectSource(from, to, true));
/** On a new page, under its bars again; and as one text, if that cannot be. */
function rewrite(): void {
  if (notation === "bars" && !under.draw(piece!.drawing.score) && !sheetEl.classList.contains("written")) showEditor(true, false, true);
  placeMessage();
}
/** What is wrong is said where somebody writes, or else under the heading. */
function placeMessage(): void {
  if (notation === "bars" && under.row) under.row.after(editorMessage);
  else (notation === "text" ? editorPane : sheetSection).before(editorMessage);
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
  const spans = notation && text && piece?.abc === editor.value ? piece.drawing.score.voices.flatMap((v) => v.notes.filter((n) => ids.has(n.id)).map((n) => n.span)) : [];
  CSS.highlights.set("sounding", new Highlight(...(notation === "bars" ? under.rangesOf(spans) : spans.map(({ start, end }) => {
    const range = new Range();
    range.setStart(text!, start);
    range.setEnd(text!, end);
    return range;
  }))));
}

/** What is wrong, said where the eyes are: under the heading, or over the notation if it is open. "Line 7" opens it there. */
function setEditorMessage(text: string | null, isError = true): void {
  editorMessage.replaceChildren(...(text ?? "").split("\n").flatMap((said, i) => {
    const [, line, rest] = /^Line (\d+)(: .*)$/s.exec(said) ?? [];
    const row: (Node | string)[] = i ? ["\n"] : [];
    if (!line) return [...row, said];
    const place = el("button", { className: "press", text: `Line ${line}`, title: "Show it in the notation", attrs: { type: "button" } });
    place.addEventListener("click", () => showLine(Number(line)));
    return [...row, place, rest!];
  }));
  if (text) placeMessage();
  editorMessage.hidden = !text;
  editorMessage.classList.toggle("warn", !isError);
  under.moved();
  if (text && notation === "bars") view.reveal(editorMessage);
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
  notation = !open ? "" : !asText && piece && under.draw(piece.drawing.score) ? "bars" : "text";
  if (notation !== "bars") {
    under.clear();
    editor.removeAttribute("style");
  }
  editorPane.hidden = !open;
  editorPane.classList.toggle("bars", notation === "bars");
  placeMessage();
  controls.showNotation(open);
  controls.edit.setAttribute("aria-expanded", String(open));
  lightSource(lit);
  if (!focus) return;
  editor.focus({ preventScroll: true });
  if (notation === "bars") under.begin();
  else editorPane.scrollIntoView({ block: "nearest" });
}
controls.edit.addEventListener("click", () => showEditor(!notation));
$("all-notation").addEventListener("click", () => showEditor(true, true, true));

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
    setStatus(status, true, "not"); // the line above the notation says more
    return false;
  };
  const pressesBefore = presses;
  if (!abc.trim()) return wrong("There is nothing here. The last version is still on the page.", "The last version is still on the page");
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
    setStatus(audible() ? "Playing..." : loading() ? "Loading sounds…" : "Edit applied — click ▶ to play");
  } else if (failed) setStatus(audible() ? "Playing..." : "Click ▶ to play");
  if (typing) {
    if (!editorMessage.classList.contains("warn")) setEditorMessage(null); // it is mended
    return true;
  }
  if (abc !== reported) {
    reported = abc;
    tell({ edit: editReport(piece!.drawing.score) });
  }
  setEditorMessage(problemsIn(piece!.drawing, false).join("\n") || null, false);
  if (play && presses === pressesBefore) start();
  return true;
}
editor.addEventListener("input", () => {
  mirror();
  under.write();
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
    const drawing = await draw(abc).catch(() => null);
    if (!drawing || disposed || piece.abc !== abc) return;
    piece.drawing = drawing;
    view.show(drawing.page, drawing.score);
    rewrite();
    applyLoop();
    view.choose(chosen);
    lit = new Set();
    moveCursor();
  }, 100);
}).observe(sheetSection);

// -----------------------------------------------------------------------------
// The host
// -----------------------------------------------------------------------------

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
async function applyInput(args: Record<string, unknown>, permit: Promise<boolean> | null, { override = false, chosen: given }: Pick<Wishes, "override" | "chosen"> = {}, onCommit?: () => void): Promise<void> {
  const mine = ++intent;
  drafts.stop();
  clearTimeout(editTimer);
  const pressesBefore = presses;
  const input = prepareToolInput(args);
  stage.setJoined(null);
  parts.clear();
  toolTitle = (typeof args.title === "string" && args.title.trim()) || null;
  Object.assign(told, { edit: "", sound: "" });
  asked = null;
  wishes = {
    instrument: INSTRUMENTS[input.instrument] ?? 0, override, ...(given ? { chosen: given } : {}),
    ...(isStyleName(input.style) ? { style: input.style } : {}), ...(input.swing ? { swing: input.swing } : {}), ...(input.countIn ? { countIn: input.countIn } : {}),
  };
  controls.style.set(input.style);
  looping = null;
  if (!input.abcNotation) return setStatus("No ABC notation provided", true);

  const abc = transposed(input.abcNotation, input.transpose);
  pieceKey = fnv1a(input.abcNotation);
  showStage(!withoutBand().includes(pieceKey));
  setSource(abc);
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
  begun = false;
  adopt(abc, drawing, -Infinity);
  if (notation === "bars") showEditor(true, false); // if there is room in this one
  view.release(); // wherever somebody had scrolled the piece before it
  main.scrollTo({ top: 0 }); // written, the page rests at its beginning
  const wrong = problemsIn(drawing, true);
  setStatus(wrong[0] ?? "Click ▶ to play", wrong.length > 0, "not"); // its own line says it
  setEditorMessage([...wrong, ...problemsIn(drawing, false)].join("\n") || null, wrong.length > 0);
  if (!permit || !(await permit) || mine !== intent || disposed || presses !== pressesBefore) return;
  void player.play();
}

/** Notation as it is being written: shown, not yet played. */
let writing = -1;
let draft: Record<string, unknown> = {};
const drafts = newest(async (abc: string) => {
  const drawing = await read(abc, writing).catch(() => null);
  if (!drawing?.page.length) return;
  view.show(drawing.page, drawing.score, false);
  view.showEnd();
}, DRAFT_MS);
app.ontoolinputpartial = ({ arguments: args = {} }) => {
  const abc = args.abcNotation;
  draft = args;
  if (writing !== intent) {
    toolTitle = null;
    clear(); // what is seen and what is heard are one piece
    writing = ++intent;
  }
  if (typeof args.title === "string" && args.title.trim()) {
    toolTitle = args.title.trim();
    showTitle();
  }
  if (typeof abc !== "string" || abc === editor.value) return;
  setSource(abc);
  setStatus("Composing…", false, "until");
  writeIn(abc);
  if (/^\s*K:.+\n/m.test(abc)) drafts.put(abc);
};

function stop(): void {
  intent++;
  drafts.stop();
  clearTimeout(editTimer);
  presses++;
  player.pause();
}
app.ontoolcancelled = async ({ reason }) => {
  const written = writing === intent && /^\s*K:.+\n/m.test(editor.value);
  stop();
  viewIds.abandon();
  // As far as it was written, it is a piece like any other.
  if (written) await applyInput({ ...draft, abcNotation: editor.value }, null).catch(console.error);
  setStatus(`Composition cancelled${reason ? ` (${reason})` : ""}.`, false, "a moment");
};
app.onteardown = () => {
  stop();
  disposed = true;
  stage.setVisible(false); // stops its frame loop; the preference is untouched
  liveVoice.allOff();
  studio.dispose();
  listening?.stop.abort();
  modelContext.cancel();
  player.dispose();
  void ctx?.close();
  return {};
};
app.onerror = console.error;

let displayMode: WidgetDisplayMode = "inline";
/** Inline, grow with the page up to a cap and scroll inside it; fullscreen or a fixed container, fill it. */
function fitFrame(): void {
  const size = resolveFrameSize({ ...app.getHostContext(), displayMode }, screenAvailHeight(), INLINE_CAP);
  applyFrameSize(size);
  document.documentElement.toggleAttribute("data-short", (size.mode === "flow" ? size.maxHeight : size.height ?? innerHeight) < LOWEST_FOR_A_BAND);
  controls.showFullscreen(displayMode === "fullscreen");
}
fitFrame();
addEventListener("resize", () => { if (document.documentElement.dataset.frame === "fill") fitFrame(); });
controls.fullscreen.addEventListener("click", async () => {
  const wanted = displayMode === "fullscreen" ? "inline" : "fullscreen";
  try {
    displayMode = (await app.requestDisplayMode({ mode: wanted }))?.mode ?? displayMode;
    fitFrame();
    // It begins where the piece does, or goes where the music is.
    if (audible()) view.release();
    else main.scrollTo({ top: 0 });
    if (displayMode !== wanted) setStatus("This host kept the layout as it was", false, "a moment");
  } catch {
    setStatus("Fullscreen isn't available here", false, "a moment");
  }
});

app.onhostcontextchanged = (context: McpUiHostContext) => {
  applyHostThemeAndVars(context);
  if (context.displayMode) displayMode = context.displayMode;
  // Nothing that is underlined is dead.
  if (context.availableDisplayModes) controls.offer({ window: context.availableDisplayModes.includes("fullscreen") });
  if (context.safeAreaInsets) applySafeAreaInsets(context.safeAreaInsets);
  if (context.displayMode || context.containerDimensions) fitFrame();
};

const fileStem = () => sanitizeFileStem(title());
const save = (name: string, mimeType: string, blob: string) => downloadWidgetResource(app, { uri: `file:///${name}`, mimeType, blob });
/** While it is made, a second press does nothing. What came of it is said at the foot, and what it lacks, if `make` knows of anything. */
async function handOver(button: HTMLButtonElement, doing: string, done: string, what: string, make: () => Promise<string[] | void>, show?: typeof controls.showSaving): Promise<void> {
  if (!piece) return;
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
  const [{ performance, sounds }, name] = [piece!, fileStem()]; // another piece may come while this one is made
  const silent = new Set(performance.voices.flatMap((_, i) => (parts.isQuiet(i) ? [i] : [])));
  const buffer = await render({ sounds, begins: performance.begins, seconds: performance.seconds }, samples, { rate: player.rate, room: room.isEnabled, muted: silent, level: player.level });
  const wav = await audioBufferToWavBytesAsync(buffer);
  giveBack(channelsOf(buffer));
  await save(`${name}.wav`, "audio/wav", await bytesToBase64Async(wav));
}, controls.showSaving));
controls.midi.addEventListener("click", () => void handOver(controls.midi, "making the MIDI…", "saved", "Download", async () => {
  const { file, left } = toMidi(piece!.performance, title());
  await save(`${fileStem()}.mid`, "audio/midi", bytesToBase64(file));
  return left;
}));
controls.send.addEventListener("click", () => void handOver(controls.send, "sending…", "sent", "Send", () =>
  sendWidgetMessage(app, `Here's my ABC notation:\n\`\`\`\n${piece!.abc}\n\`\`\``)));

/** Space plays and pauses, wherever it means nothing else. */
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && !event.defaultPrevented && chosen.size) return letGo();
  if (event.key !== " " || event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey || !piece) return;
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
      args: {
        abcNotation: value, title: toolTitle ?? "", instrument: instrumentNamed(wishes.instrument),
        ...(wishes.style ? { style: wishes.style } : {}), swing: wishes.swing ?? 0, drumIntro: wishes.countIn ?? 0,
      },
      selection: { from, to, text: value.slice(from, to) },
      playback: audible() ? "playing" : player.playing ? "audio-blocked" : "stopped",
      status, error: failed ? status : null, playPressed,
      settings: {
        soundFont, room: room.isEnabled, instrumentOverride: wishes.override ?? false, warp: player.rate * 100, loop: looping !== null,
        ...(wishes.chosen ? { instruments: Object.fromEntries(Object.entries(wishes.chosen).map(([id, program]) => [id, instrumentNamed(program)])) } : {}),
      },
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
      toolTitle = null;
      clear();
      setSource("");
      setEditorMessage(null);
      setStatus("Enter ABC notation", false, "until");
      onCommit?.();
      return;
    }
    const instruments = Object.entries((settings?.instruments ?? {}) as Record<string, string>).map(([id, name]) => [id, INSTRUMENTS[name] ?? 0]);
    await applyInput(args, null, { override: settings?.instrumentOverride === true, ...(instruments.length ? { chosen: Object.fromEntries(instruments) } : {}) }, onCommit);
    if (settings?.loop === true && piece) {
      looping = { chosen: null };
      applyLoop();
    }
  },
  play: async (isCancelled) => {
    const source = editor.value;
    if (!source.trim()) {
      setStatus("Enter ABC notation before playing", true);
      return;
    }
    const mine = ++presses;
    const running = await wake();
    const superseded = () => isCancelled() || disposed || presses !== mine || editor.value !== source;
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
  displayMode = "fullscreen";
  fitFrame();
  void applyInput(alone, null);
} else void app.connect().then(() => {
  const can = app.getHostCapabilities();
  Object.assign(supported, { download: Boolean(can?.downloadFile), message: Boolean(can?.message), context: Boolean(can?.updateModelContext) });
  controls.offer({ files: supported.download, chat: supported.message });
  const context = app.getHostContext();
  if (context) app.onhostcontextchanged?.(context);
}).catch(console.error);

// The local studio is for writing: its notation is open from the start.
if (document.documentElement.dataset.studio && !document.documentElement.dataset.audition) showEditor(true, false);
