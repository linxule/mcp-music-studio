/**
 * @file The front page. Each line of music is what one would ask for, sung to the beginning of the
 * piece that answers it: one press plays that piece, the band beside the title is the one that
 * plays it, and its own player is one press further. Under the scores, the same for code.
 */
import "../marks/marks.css";
import "../lanes/lanes.css";
import "../page/page.css";
import "../stage/stage.css";
import "./home.css";
import pieces from "../generated/home-pieces.json";
import sounds from "../generated/home-sounds.json";
import { watchSight } from "../at-rest.js";
import { facesReady, playMark } from "../marks/marks.js";
import { SOUNDFONTS } from "../music-logic.js";
import { buildPage, type Page } from "../page/page.js";
import { LiveRoom } from "../room-reverb.js";
import type { Sound } from "../score/sounds.js";
import { Player } from "../sound/player.js";
import { readers, Samples } from "../sound/samples.js";
import { LiveVoice } from "../stage/live-voice.js";
import { playersFrom } from "../stage/stage-model.js";
import { StageView } from "../stage/stage-view.js";
import { el } from "../widget-host.js";
import { begins } from "./only-one.js";
import { audio, decoder, places, trouble } from "./parts.js";
import type { Built } from "./pieces.js";
import type { SoundPiece } from "./sounds-data.js";
import { codePiece, soundRow } from "./sounds.js";

/** Narrower than this, a line of music breaks in two. */
const NARROW_PX = 560;
/** Whoever has not scrolled for so long has come to a place. */
const REST_MS = 200;
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

const samples = new Samples(readers(() => decoder.sampleRate), SOUNDFONTS.default);
const room = new LiveRoom();
const output = (context: AudioContext) => room.inputFor(context);
const player = new Player({ context: audio, output, samples, on: (event) => { if (event === "failed") current.trouble.show(true); if (event === "failed" || event === "finished") current.places.at(null); reflect(); }, sight: watchSight() });
const hands = new LiveVoice({ context: audio, output, samples });
/** This piece has been heard. The Stage lights nothing before that. */
let begun = false;
const stage = new StageView({
  position: () => ({ t: player.position, running: player.playing, begun, over: player.over }),
  noteOn(program, pitch, velocity) {
    void audio().resume();
    hands.noteOn(program, pitch, velocity);
  },
  noteOff: (program, pitch) => hands.noteOff(program, pitch),
  warm: (program, low, high) => void hands.preload(program, low, high),
});
$("stage").append(stage.el);
stage.setVisible(true);

interface Line { piece: Omit<Built, "sounds"> & { sounds: Sound[] }; el: HTMLElement; music: HTMLElement; play: ReturnType<typeof playMark>; places: ReturnType<typeof places>; trouble: ReturnType<typeof trouble>; begins: number[]; page: Page; narrow: boolean | null }
const lines: Line[] = (pieces as unknown as Built[]).map((piece) => {
  const play = playMark("");
  play.el.removeAttribute("id");
  const music = el("div", { className: "page" });
  /** When its notes begin. */
  const starts = [...new Set(piece.heads.map(([, from]) => from))].sort((a, b) => a - b);
  const way = places(piece.title, starts.length - 1, (step) => `note ${step + 1} of ${starts.length}`, (step) => start(line, starts[step]));
  const nothing = trouble();
  const line: Line = {
    piece: { ...piece, sounds: piece.sounds.map(([voice, program, pitch, at, hold, release, gain, fades], id) => ({ id, voice, program, pitch, at, hold, release, gain, fades })) },
    play, music, places: way, trouble: nothing, begins: starts, page: { lines: [], notes: new Map() }, narrow: null,
    el: el("li", { className: "line" }, play.el, music, way.el, nothing.el, el("a", { className: "press open", text: "open it", title: "In its own player: loop it, slow it down, play along", attrs: { href: piece.href } })),
  };
  play.el.addEventListener("click", () => (line === current && (player.playing || player.waiting) ? stop() : start(line)));
  // A press on the music plays from there.
  music.addEventListener("click", (event) => {
    const id = Number((event.target as Element).closest<SVGElement>("[data-note]")?.dataset.note ?? NaN);
    start(line, piece.heads.find(([head]) => head >= id)?.[1] ?? 0); // a rest: from the note after it
  });
  line.el.addEventListener("pointerenter", () => warm(line), { once: true });
  return line;
});
let current = lines[0]!;
$("lines").append(...lines.map((line) => line.el));

/** The line drawn for the room there is. */
function draw(line: Line): void {
  const narrow = line.music.clientWidth < NARROW_PX;
  if (narrow === line.narrow) return;
  line.narrow = narrow;
  line.page = buildPage(line.piece.drawn[narrow ? "narrow" : "wide"]);
  const staves = line.page.lines.filter((svg) => svg.querySelector(".slW"));
  line.music.replaceChildren(...staves);
  const [staff, from] = [staves[0]!.querySelector(".slW")!.getBoundingClientRect(), line.el.getBoundingClientRect()];
  line.el.style.setProperty("--middle", `${(staff.top + staff.bottom) / 2 - from.top}px`);
  lit = new Set();
}

function show(line: Line): void {
  current.places.at(null);
  current = line;
  const { sounds: heard, seconds, title, beat } = line.piece;
  player.pause();
  begun = false;
  player.load({ sounds: heard, begins: 0, seconds }, 0);
  stage.setPlayers(playersFrom(heard), title, beat);
}
/** Which note of a line has begun by then. */
const noteAt = ({ begins: starts }: Line, t: number) => Math.max(0, starts.findLastIndex((from) => from <= t));
function start(line: Line, from = 0): void {
  begins(stop);
  line.trouble.show(false);
  if (line !== current) show(line);
  player.seek(from);
  line.places.at(noteAt(line, from));
  void audio().resume();
  if (!player.playing) void player.play(); // or it would begin again where it began before
  reflect();
}
function stop(): void {
  player.pause();
  player.seek(0);
  current.places.at(null);
}

function reflect(): void {
  if (player.playing) begun = true;
  for (const line of lines) {
    const on = line === current;
    line.play.show(on && player.playing, on && player.waiting);
    line.play.el.setAttribute("aria-label", `${on && (player.playing || player.waiting) ? "Stop" : "Play"} ${line.piece.title}: ${line.piece.ask}`);
  }
  stage.wake();
  requestAnimationFrame(follow);
}
let lit: ReadonlySet<number> = new Set();
/** The notes that sound, in the line that plays. */
function follow(): void {
  const { position: t, playing } = player;
  const now = new Set(playing ? current.piece.heads.filter(([, from, to]) => from <= t && t < to).map(([id]) => id) : []);
  for (const line of lines) for (const id of lit) if (line !== current || !now.has(id)) for (const part of line.page.notes.get(id) ?? []) part.classList.remove("sounding");
  for (const id of now) for (const part of current.page.notes.get(id) ?? []) part.classList.add("sounding", "warm");
  lit = now;
  if (!playing) return;
  current.places.at(noteAt(current, t));
  requestAnimationFrame(follow);
}
/** Fetch a piece's sounds, in the order it needs them. */
const warm = ({ piece }: Line) => { for (const s of piece.sounds) samples.load(s.program, s.pitch).catch(() => {}); };

for (const button of document.querySelectorAll<HTMLButtonElement>("[data-copy]"))
  button.addEventListener("click", async () => {
    const what = $(button.dataset.copy!);
    try {
      await navigator.clipboard.writeText(what.textContent!.trim());
      button.textContent = "copied";
    } catch {
      getSelection()?.selectAllChildren(what);
      button.textContent = "selected";
    }
    setTimeout(() => (button.textContent = "copy"), 1800);
  });

const sketches = sounds as unknown as SoundPiece[];
$("code").append(...sketches.filter((piece) => piece.code).map(codePiece));
$("sounds").append(...sketches.filter((piece) => !piece.code).map(soundRow));

await facesReady; // the page measures its words
for (const line of lines) draw(line);
// A picture later: what is drawn makes the list higher, and Safari calls that a loop.
new ResizeObserver(() => requestAnimationFrame(() => { for (const line of lines) draw(line); })).observe($("lines"));
show(current);
reflect();

// Whoever comes back is where they were. A browser goes there while the page is still short, and what is drawn above
// then pushes them to its end. So the page writes the place down, and goes there itself. A link into the page leads to
// its place in the same way.
const goBack = () => {
  if (history.state?.at !== undefined) scrollTo({ top: history.state.at, behavior: "instant" });
  else document.getElementById(location.hash.slice(1))?.scrollIntoView({ behavior: "instant" });
};
const here = () => history.replaceState({ at: scrollY }, "");
/** Within the page the browser knows the way. */
const stay = () => { history.scrollRestoration = "auto"; };
const leave = () => { here(); history.scrollRestoration = "manual"; };
goBack();
requestAnimationFrame(() => requestAnimationFrame(goBack)); // the code is as high as its page is wide, and learns that in the first picture
if (document.readyState === "complete") stay();
addEventListener("pageshow", () => { stay(); goBack(); });
addEventListener("pagehide", leave);
// A phone ends a page that nobody looks at, and does not say so.
document.addEventListener("visibilitychange", () => (document.hidden ? leave() : stay()));
// And Chromium has read what is written there before it says that it loads the page again.
let rests: ReturnType<typeof setTimeout> | undefined;
addEventListener("scroll", () => { clearTimeout(rests); rests = setTimeout(here, REST_MS); }, { passive: true });

// The first piece's notes are here before the first press.
(globalThis.requestIdleCallback ?? ((then: () => void) => setTimeout(then, 300)))(() => warm(current));
