/** @file Pieces of code, each with a file of what it plays: one press to hear, one word to open it and change it. */
import { Staff } from "../lanes/staff.js";
import type { Lane } from "../lanes/lanes.js";
import { SEAMS } from "../lanes/seams.js";
import { clockText, playMark } from "../marks/marks.js";
import { el } from "../widget-host.js";
import { begins } from "./only-one.js";
import { audio, decoder, places, trouble } from "./parts.js";
import type { SoundPiece } from "./sounds-data.js";

/** Each file is fetched once, and whole: only then can one begin in the middle of it. One that failed is asked for again. */
const files = new Map<string, Promise<AudioBuffer>>();
function recording(file: string): Promise<AudioBuffer> {
  const asked = files.get(file) ?? fetch(file).then(async (answer) => {
    if (!answer.ok) throw new Error(`${file}: ${answer.status}`);
    return decoder.decodeAudioData(await answer.arrayBuffer());
  });
  files.set(file, asked);
  asked.catch(() => files.delete(file));
  return asked;
}
const HUSH = 0.03;

/** Its Play. `at` is told where it is, in seconds, for as long as it sounds, and null when it stops. */
function playing(piece: SoundPiece, at: (seconds: number | null) => void): { el: HTMLElement; nothing: HTMLElement; from(seconds: number): Promise<void> } {
  const nothing = trouble();
  const play = playMark("");
  play.el.removeAttribute("id");
  const show = (on: boolean, waits = false) => {
    play.show(on && !waits, waits);
    play.el.setAttribute("aria-label", `${on ? "Stop" : "Play"} ${piece.title}`);
  };
  /** Whatever was asked for last; and what sounds, if it does yet. */
  let [asked, on, sound] = [0, false, null as { source: AudioBufferSourceNode; gain: GainNode } | null];
  const hush = () => {
    if (!sound) return;
    const now = audio().currentTime;
    sound.gain.gain.setTargetAtTime(0, now, HUSH / 4);
    sound.source.stop(now + HUSH);
    sound = null;
  };
  const stop = () => {
    asked++;
    if (!on) return;
    on = false;
    hush();
    show(false);
    at(null);
  };
  const from = async (seconds: number) => {
    begins(stop);
    nothing.show(false);
    const mine = ++asked, context = audio();
    void context.resume(); // now, while the press is still going on
    hush();
    on = true;
    show(true, true);
    at(seconds);
    const buffer = await recording(piece.file).catch(() => null);
    if (mine !== asked) return;
    if (!buffer) {
      stop();
      return nothing.show(true);
    }
    const [source, gain] = [new AudioBufferSourceNode(context, { buffer }), new GainNode(context)];
    source.connect(gain).connect(context.destination);
    sound = { source, gain };
    source.start(0, seconds);
    const zero = context.currentTime - seconds;
    const follow = () => {
      if (mine !== asked) return;
      const now = Math.max(seconds, context.currentTime - zero);
      if (now >= buffer.duration) return stop();
      at(now);
      requestAnimationFrame(follow);
    };
    show(true);
    follow();
  };
  play.el.addEventListener("click", () => (on ? stop() : void from(0)));
  play.el.addEventListener("pointerenter", () => void recording(piece.file).catch(() => {}), { once: true });
  show(false);
  return { el: play.el, nothing: nothing.el, from };
}

const openIt = (piece: SoundPiece, className = "press") => el("a", { className, text: "open it", title: "Its code, in a player where you can change it", attrs: { href: piece.href } });

const SVG = "http://www.w3.org/2000/svg";
const HEIGHT = 44;
/** What one hears, as a row of strokes. What has been heard is lit. */
function outline(strokes: readonly number[]): { el: SVGSVGElement; at(part: number): void } {
  const picture = document.createElementNS(SVG, "svg");
  picture.setAttribute("viewBox", `0 0 ${strokes.length} ${HEIGHT}`);
  picture.setAttribute("preserveAspectRatio", "none");
  picture.setAttribute("aria-hidden", "true");
  picture.classList.add("outline");
  const drawn = strokes.map((p, i) => { const half = (HEIGHT / 2) * Math.max(0.03, p / 100); return `M${i + 0.5} ${(HEIGHT / 2 - half).toFixed(1)}V${(HEIGHT / 2 + half).toFixed(1)}`; });
  const [all, past] = [document.createElementNS(SVG, "path"), document.createElementNS(SVG, "path")];
  all.setAttribute("d", drawn.join(""));
  past.classList.add("past");
  picture.append(all, past);
  let heard = 0;
  return { el: picture, at(part) {
    const now = Math.round(part * strokes.length);
    if (now !== heard) past.setAttribute("d", drawn.slice(0, (heard = now)).join(""));
  } };
}

export function soundRow(piece: SoundPiece): HTMLElement {
  const line = outline(piece.strokes);
  const play = playing(piece, (seconds) => { line.at((seconds ?? 0) / piece.seconds); way.at(seconds === null ? null : Math.floor(seconds)); });
  const way = places(piece.title, Math.floor(piece.seconds), (second) => `${clockText(second)} of ${clockText(piece.seconds)}`, (second) => void play.from(second));
  line.el.addEventListener("click", (event) => {
    const { left, width } = line.el.getBoundingClientRect();
    void play.from(((event.clientX - left) / width) * piece.seconds);
  });
  return el("li", { className: "sound" }, play.el, el("div", {}, el("h3", { text: piece.title }), el("div", { className: "says" }, el("p", { text: piece.say }), play.nothing)), el("div", { className: "wave" }, line.el, way.el), openIt(piece));
}

/** Code breaks here where it does in the player, and never inside a word that has a place to break beside it. */
const written = (code: string) => el("pre", {}, ...code.split(SEAMS).flatMap((part, i) => (i ? [el("span", { className: "seam", text: ")" }), part] : [part])));

/** With its code, and under each line what it plays: the same drawing as in the player. */
export function codePiece({ code = "", cps = 1, lanes = [], ...piece }: SoundPiece): HTMLElement {
  const text = el("div", { className: "code" });
  const drawn: { lane: Lane; staff: Staff }[] = [];
  let from = 0;
  for (const lane of [...lanes].sort((a, b) => a.to - b.to)) {
    const end = code.indexOf("\n", lane.to), to = end < 0 ? code.length : end;
    const staff = new Staff();
    text.append(written(code.slice(from, to)), el("div", { className: "lane" }, el("span", { className: "name", text: lane.name }), staff.el));
    drawn.push({ lane: lane as unknown as Lane, staff });
    from = to + 1;
  }
  if (from < code.length) text.append(written(code.slice(from)));
  let [wide, tall] = [0, 0];
  const at = (seconds: number | null) => { for (const { lane, staff } of drawn) staff.light(lane, seconds === null ? null : seconds * cps, 0, wide, tall); };
  new ResizeObserver(() => {
    const now = drawn[0]?.staff.el.parentElement?.clientWidth ?? 0;
    if (!now || now === wide) return;
    [wide, tall] = [now, now < 480 ? 30 : 34];
    for (const { lane, staff } of drawn) staff.draw(lane, 0, wide, tall);
  }).observe(text);
  const play = playing(piece, at);
  return el("div", { className: "line" }, play.el, el("h3", { text: piece.title }), text, play.nothing, openIt(piece, "press open"));
}
