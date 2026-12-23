import "./home.css";
import "../stage/stage.css";
import pieces from "../generated/home-pieces.json";
import { SOUNDFONTS } from "../music-logic.js";
import { LiveRoom } from "../room-reverb.js";
import type { Sound } from "../score/sounds.js";
import { encodeShareParam } from "../shared/share-url.js";
import { Player } from "../sound/player.js";
import { Samples } from "../sound/samples.js";
import { LiveVoice } from "../stage/live-voice.js";
import { playersFrom } from "../stage/stage-model.js";
import { StageView } from "../stage/stage-view.js";
import type { PackedSound } from "./pieces.js";

interface Piece { ask: string; tempo: string; band: string; title: string; seconds: number; beat: number; sounds: Sound[] }

const PIECES: Piece[] = pieces.map((piece) => ({
  ...piece,
  sounds: (piece.sounds as PackedSound[]).map(([voice, program, pitch, at, hold, release, gain, fades], id) => ({ id, voice, program, pitch, at, hold, release, gain, fades })),
}));
const PATTERN = `// Change anything while it plays
setcpm(30)
stack(
  s("bd*4, [~ cp]*2, hh*8").gain(0.8),
  note("<c2 ab1 f1 g1>*8").s("sawtooth").lpf(sine.range(300, 1400).slow(4)),
  note("<[eb4,g4,c5] [c4,eb4,ab4]>").s("triangle").struct("x ~ x ~ ~ x ~ ~").room(0.5).gain(0.5)
).pianoroll()`;
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
// Sounds can be fetched and decoded before anyone presses anything. The context that plays them waits for a press.
let ctx: AudioContext | undefined;
const audio = () => (ctx ??= new AudioContext());
const decoder = new OfflineAudioContext(1, 1, 44100);
const samples = new Samples(() => decoder, SOUNDFONTS.default);
const room = new LiveRoom();
const output = (context: AudioContext) => room.inputFor(context);
const player = new Player({ context: audio, output, samples, on: () => reflect(player.playing), hidden: () => document.hidden });
const hands = new LiveVoice({ context: audio, output, samples });
const stage = new StageView({
  position: () => ({ t: player.position, running: player.playing }),
  noteOn(program, pitch, velocity) {
    void audio().resume();
    hands.noteOn(program, pitch, velocity);
  },
  noteOff: (program, pitch) => hands.noteOff(program, pitch),
  warm: (program, low, high) => void hands.preload(program, low, high),
});
$("stage").append(stage.el);
stage.setVisible(true);

const play = $<HTMLButtonElement>("play");
const list = $("movements");
let current = 0;

function show(index: number): void {
  current = index;
  const { sounds, seconds, title, beat } = PIECES[index]!;
  player.pause();
  player.load({ sounds, begins: 0, seconds }, 0);
  stage.setPlayers(playersFrom(sounds), title, beat);
  $("ask").textContent = `\u201c${PIECES[index]!.ask}\u201d`;
  $("tempo").textContent = PIECES[index]!.tempo;
  list.querySelectorAll("button").forEach((b, i) => b.setAttribute("aria-pressed", String(i === index)));
}

function reflect(on: boolean): void {
  play.classList.toggle("playing", on);
  play.setAttribute("aria-label", on ? "Stop" : `Play ${PIECES[current]!.title}`);
  $("play-word").textContent = on ? "Stop" : "Play";
}

function start(): void {
  void audio().resume();
  void player.play();
}
/** Fetch a piece's sounds, in the order it needs them. */
const warm = (piece: Piece) => { for (const s of piece.sounds) samples.load(s.program, s.pitch).catch(() => {}); };

PIECES.forEach((piece, i) => {
  const item = document.createElement("li");
  const button = document.createElement("button");
  const ask = document.createElement("span");
  const who = document.createElement("span");
  button.type = "button";
  ask.className = "m-ask";
  ask.textContent = piece.ask;
  who.className = "m-band";
  who.textContent = piece.band;
  button.append(ask, who);
  button.addEventListener("pointerenter", () => warm(piece));
  button.addEventListener("click", () => {
    show(i);
    start();
    if ($("stage").getBoundingClientRect().top < 0) $("system").scrollIntoView({ behavior: "smooth", block: "start" });
  });
  item.append(button);
  list.append(item);
});

play.addEventListener("click", () => {
  if (!player.playing) return start();
  player.pause();
  player.seek(0);
});

for (const button of document.querySelectorAll<HTMLButtonElement>("[data-copy]"))
  button.addEventListener("click", async () => {
    const text = $(button.dataset.copy!).textContent ?? "";
    try {
      await navigator.clipboard.writeText(text.trim());
      button.textContent = "Copied";
    } catch {
      getSelection()?.selectAllChildren($(button.dataset.copy!));
      button.textContent = "Selected";
    }
    setTimeout(() => (button.textContent = "Copy"), 1800);
  });

$<HTMLAnchorElement>("pattern").href = `/play?c=${encodeShareParam(PATTERN)}`;
show(0);
reflect(false);
// The first piece's notes are here before the first press.
requestIdleCallback?.(() => warm(PIECES[0]!)) ?? setTimeout(() => warm(PIECES[0]!), 300);
