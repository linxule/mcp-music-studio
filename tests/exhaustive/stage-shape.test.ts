/**
 * Every way out ends at the whole band, as large as the picture allows and uncut, however fast somebody goes
 * in and out and however few pictures a machine draws meanwhile. The picture itself (src/stage/picture.ts),
 * on a page that is only a width and a height, with a chip that draws nothing.
 */
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Sound } from "../../src/score/sounds";
import { playersFrom } from "../../src/stage/stage-model";
import { everySequence, LONG } from "./every";

vi.mock("../../src/stage/ink/ink", async (original) => ({ ...(await original<object>()), InkRenderer: class { dpr = 1; foot = 0; constructor(readonly canvas: unknown) {} show() {} draw() {} free() {} pose() {} light() {} } }));
vi.mock("../../src/stage/words", () => ({ wordsOf: () => [], write() {} }));
vi.mock("../../src/stage/ink/colours", () => ({ paletteFor: () => ({}), coloursFor: () => ({}) }));
const { Picture } = await import("../../src/stage/picture");

/** What the page is just now, and what time it is there. */
const page = { width: 612, height: 250 };
let clock = 0;
beforeEach(() => {
  const nothing: unknown = new Proxy(() => nothing, { get: () => nothing, set: () => true });
  const canvas = () => ({ width: 300, height: 150, get clientWidth() { return page.width; }, get clientHeight() { return page.height; }, getContext: () => nothing, addEventListener() {}, getBoundingClientRect: () => ({ left: 0, top: 0, width: page.width, height: page.height }) });
  vi.stubGlobal("document", { createElement: canvas, body: {}, documentElement: {} });
  vi.stubGlobal("MutationObserver", class { observe() {} });
  vi.stubGlobal("matchMedia", () => ({ addEventListener() {} }));
  vi.stubGlobal("devicePixelRatio", 2);
  vi.spyOn(performance, "now").mockImplementation(() => clock);
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const band = (...programs: number[]) => playersFrom(programs.flatMap((program, voice) => [0, 1, 2].map((k): Sound => ({ id: 3 * voice + k, voice, program, pitch: 60 + 3 * k, at: k, hold: 1, release: 0.5, gain: 1, fades: 1 }))));
const BANDS = [band(73, 40, 42, 0), band(27, 33, 128)];

/** Close to somebody the Stage is taller; and the window may have another width. Both come when the page has time for it. */
const STEPS = ["near", "out", "nearer", "tall", "flat", "narrow", "names", "another band", "a picture"] as const;
type Step = (typeof STEPS)[number];

/** One picture for all of them: each begins where the last one has ended, which is the whole band. */
function stage(playing: boolean) {
  Object.assign(page, { width: 612, height: 250 });
  clock = 1000;
  let which = 0;
  const picture = new Picture(), draw = () => { clock += 40; picture.draw({ t: playing ? (clock / 1000) % 3 : 0, running: playing, begun: playing, waiting: !playing }); };
  picture.setPlayers(BANDS[0]!, false);
  draw();
  const does: Record<Step, () => void> = {
    near: () => { picture.camera!.go(1); picture.glide(); },
    out: () => { picture.camera!.go(null); picture.glide(); },
    nearer: () => { const from = picture.take(true); picture.camera!.closer(from, 1.5); picture.glide(); },
    tall: () => { page.height = 330; },
    flat: () => { page.height = 250; },
    narrow: () => { page.width = page.width === 612 ? 412 : 612; },
    names: () => { for (const seat of picture.seats) picture.footOf(seat.player.id, true); },
    "another band": () => picture.setPlayers(BANDS[(which = 1 - which)]!, false),
    "a picture": draw,
  };
  return (steps: readonly Step[]): { filled: number; cut: number } => {
    for (const step of [...steps, "out", "flat"] as const) does[step]();
    // As long as the longest way takes, in few pictures.
    for (let k = 0; k < 6; k++) { clock += 400; draw(); }
    const all = picture.seats.map((s) => picture.box(s.player.id)!), left = Math.min(...all.map((b) => b.left)), right = Math.max(...all.map((b) => b.right)), top = Math.min(...all.map((b) => b.top)), bottom = Math.max(...all.map((b) => b.bottom));
    return { filled: Math.max((right - left) / page.width, (bottom - top) / page.height), cut: Math.max(-left, -top, right - page.width, bottom - page.height) };
  };
}

for (const playing of [false, true]) it(`ends at the whole band, ${playing ? "while the music plays" : "at rest"}`, LONG, () => {
  let runs = 0;
  const wrong: string[] = [], run = stage(playing);
  for (const steps of everySequence(STEPS, 3)) {
    runs++;
    const { filled, cut } = run(steps);
    if (!(filled > 0.86) || !(cut <= 0.5)) wrong.push(`${steps.join(", ")}: ${filled.toFixed(2)} of the picture, ${cut.toFixed(0)} px over its edge`);
  }
  expect(runs).toBe(9 + 9 ** 2 + 9 ** 3);
  expect(wrong.length, `${wrong.length} of ${runs}, the first: ${wrong.slice(0, 6).join("; ")}`).toBe(0);
});

it("asking where somebody will stand leaves the camera as it is", () => {
  Object.assign(page, { width: 612, height: 250 });
  // Two of them: four are as wide as the picture, whatever its height.
  const picture = new Picture();
  picture.setPlayers(band(0, 40), false);
  picture.draw({ t: 0, running: false, begun: false, waiting: true });
  const before = picture.camera!.view(0, false), here = picture.footOf(picture.seats[0]!.player.id, true)!;
  page.height = 330;
  // In a taller picture they come closer, and so stand further from its middle.
  expect(Math.abs(picture.footOf(picture.seats[0]!.player.id, true)!)).toBeGreaterThan(Math.abs(here));
  expect(picture.camera!.view(0, false)).toEqual(before);
});
