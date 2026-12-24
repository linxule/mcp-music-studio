/** The engine on a page of its own, for scripts/verify-engine.mjs and for trying things in the console. */
import { ceiling } from "../src/sound/ceiling";
import { loadEngine } from "../src/strudel/engine";

const said = document.getElementById("said")!;
const events: [string, unknown][] = [];
const say = (what: string, about: unknown) => { events.push([what, about]); said.textContent = `${what} ${String(about)}\n${said.textContent!.slice(0, 2000)}`; };

const began = performance.now();
const engine = await loadEngine({
  canvas: document.querySelector<HTMLCanvasElement>("#test-canvas")!,
  master: new URLSearchParams(location.search).has("bare") ? undefined : ceiling,
  onPlaying: (playing) => say("playing", playing),
  onMissing: (sound) => say("missing", sound),
  onLate: (sound) => say("late", sound),
  onUnfetched: (sound) => say("unfetched", sound),
  onFetched: (sound) => say("fetched", sound),
  onProblem: (message) => say("problem", message),
});
Object.assign(window, { engine, events, loadedMs: performance.now() - began });
