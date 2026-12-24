/**
 * The Stage in motion, picture by picture: `take(t)` draws the moment t of a piece, whenever it is asked.
 * ?piece=evening, ?theme=dark, ?play=1 (goes by itself, silent), ?whole=1, ?near=<player's number>
 */
import "../src/marks/marks.css";
import { arrange } from "../src/score/arrange";
import { readScore } from "../src/score/read";
import { soundsOf } from "../src/score/sounds";
import { Camera, blend, breathing, shotOf, type View } from "../src/stage/camera";
import { paletteFor } from "../src/stage/ink/colours";
import { InkRenderer } from "../src/stage/ink/ink";
import { Scene } from "../src/stage/scene";
import { playersFrom } from "../src/stage/stage-model";
import { smooth } from "../src/stage/playing";
import { PIECES } from "./stage-pieces";
import { render } from "../src/sound/render";
import { Samples } from "../src/sound/samples";
import { DEFAULT_SOUNDFONT, SOUNDFONTS } from "../src/music-logic";

const q = new URLSearchParams(location.search);
document.documentElement.dataset.theme = q.get("theme") ?? "light";
const piece = PIECES[q.get("piece") ?? "evening"]!, performance_ = arrange(readScore(piece.abc), piece.wishes);
/** ?until=<seconds>: what begins later is not played. */
const sounds = soundsOf(performance_).filter((s) => s.at < Number(q.get("until") ?? Infinity) - 0.01), players = playersFrom(sounds, () => false, performance_.voices);
const canvas = document.querySelector("canvas")!, ink = new InkRenderer(canvas), palette = paletteFor(document.body);
const size = () => { const dpr = Number(q.get("dpr") ?? devicePixelRatio); canvas.width = Math.round(canvas.clientWidth * dpr); canvas.height = Math.round(canvas.clientHeight * dpr); return canvas.width / canvas.height; };
let aspect = size();
const scene = new Scene(players, aspect);
for (const seat of scene.seats) scene.refine(seat);
ink.show(scene.things, scene.corners);
const camera = new Camera(scene.seats, players, 17 + 6 * (scene.rows - 1));
camera.aspect = aspect;
if (q.get("near")) camera.go(Number(q.get("near")));
const whole = (): View => camera.home();
const near = (i: number): View => camera.near(i);
let view: (t: number) => View = q.get("whole") ? () => whole() : (t) => camera.view(t);
function take(t: number, v: View = view(t)): void {
  scene.show(ink, t, t < 0);
  ink.draw(shotOf(v), palette, [v.away * (0.9 + 0.35 * v.close), (0.5 + 0.05 * v.close) / v.away], {});
}
/** What the player plays, as 16 bits, left and right in turn. */
async function sound(from: number, to: number): Promise<number[]> {
  const buffer = await render({ sounds, seconds: performance_.seconds, begins: performance_.begins } as Parameters<typeof render>[0], new Samples(() => new AudioContext(), SOUNDFONTS[DEFAULT_SOUNDFONT]));
  const [l, r] = [buffer.getChannelData(0), buffer.getChannelData(1)], out: number[] = [];
  for (let i = Math.round(from * buffer.sampleRate); i < to * buffer.sampleRate; i++) out.push(Math.round((l[i] ?? 0) * 32767), Math.round((r[i] ?? 0) * 32767));
  return out;
}
Object.assign(window, { sound, take, scene, players, whole, near, camera, blend, breathing, smooth, seconds: performance_.seconds, sounds, look(f: (t: number) => View) { view = f; }, resize() { camera.aspect = aspect = size(); }, ink });
take(Number(q.get("t") ?? 0));
if (q.get("play") === "1") { const t0 = performance.now(); const go = () => { take(((performance.now() - t0) / 1000) % performance_.seconds); requestAnimationFrame(go); }; go(); }
