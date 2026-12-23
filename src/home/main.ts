import "./home.css";
import "../stage/stage.css";
import pieces from "../generated/home-pieces.json";
import { playersFrom } from "../stage/stage-model.js";
import { StageView } from "../stage/stage-view.js";
import { encodeShareParam } from "../shared/share-url.js";
import { Band, type TimedNote } from "./band.js";

interface Piece { ask: string; tempo: string; band: string; title: string; seconds: number; beat: number; notes: TimedNote[] }

const PIECES = pieces as unknown as Piece[];
const PATTERN = `// Change anything while it plays
setcpm(30)
stack(
  s("bd*4, [~ cp]*2, hh*8").gain(0.8),
  note("<c2 ab1 f1 g1>*8").s("sawtooth").lpf(sine.range(300, 1400).slow(4)),
  note("<[eb4,g4,c5] [c4,eb4,ab4]>").s("triangle").struct("x ~ x ~ ~ x ~ ~").room(0.5).gain(0.5)
).pianoroll()`;
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const band = new Band();
const stage = new StageView({
  position: () => band.position(),
  noteOn: (program, pitch, velocity) => void band.press(program, pitch, velocity),
  noteOff: (program, pitch) => band.release(program, pitch),
  warm: (program, low, high) => band.warm(Array.from({ length: high - low + 1 }, (_, i) => [program, low + i] as const)),
});
$("stage").append(stage.el);
stage.setVisible(true);

const play = $<HTMLButtonElement>("play");
const list = $("movements");
let current = 0;
let playing = false;

const notesOf = (piece: Piece) => piece.notes.map((n) => [n[0], n[1]] as const);

function show(index: number): void {
  current = index;
  const piece = PIECES[index]!;
  const tracks = new Map<number, { pitch: number; instrument: number; start: number; end: number; volume: number }[]>();
  for (const [instrument, pitch, start, seconds] of piece.notes) {
    const track = tracks.get(instrument) ?? [];
    track.push({ pitch, instrument, start, end: start + seconds, volume: 80 });
    tracks.set(instrument, track);
  }
  stage.setPlayers(playersFrom([...tracks.values()], 1), piece.title, piece.beat);
  $("ask").textContent = `\u201c${piece.ask}\u201d`;
  $("tempo").textContent = piece.tempo;
  list.querySelectorAll("button").forEach((b, i) => b.setAttribute("aria-pressed", String(i === index)));
}

function reflect(on: boolean): void {
  playing = on;
  play.classList.toggle("playing", on);
  play.setAttribute("aria-label", on ? "Stop" : `Play ${PIECES[current]!.title}`);
  $("play-word").textContent = on ? "Stop" : "Play";
}

async function start(): Promise<void> {
  const piece = PIECES[current]!;
  reflect(true);
  if (!(await band.play(piece.notes, piece.seconds + 1.5))) return;
  const watch = setInterval(() => {
    if (band.position().running && playing) return;
    clearInterval(watch);
    if (playing && !band.position().running) {
      band.stop();
      reflect(false);
    }
  }, 200);
}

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
  button.addEventListener("pointerenter", () => band.warm(notesOf(piece)));
  button.addEventListener("click", () => {
    band.stop();
    show(i);
    void start();
    if ($("stage").getBoundingClientRect().top < 0) $("system").scrollIntoView({ behavior: "smooth", block: "start" });
  });
  item.append(button);
  list.append(item);
});

play.addEventListener("click", () => {
  if (playing) {
    band.stop();
    reflect(false);
  } else void start();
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
requestIdleCallback?.(() => band.warm(notesOf(PIECES[0]!))) ?? setTimeout(() => band.warm(notesOf(PIECES[0]!)), 300);
