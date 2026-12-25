// Both renderers draw everybody in the same place, and red in the same place: every figure there is, from afar, from close by and
// as near as one can go, and at its widest; and one with 2000 moving parts. And in the page's own colours no shadow makes anything lighter:
// what is filled with an ink that has no shade of its own is a white blot there (only the chip has shadows that fall on things).
// Needs a graphics chip, which CI has not: bun scripts/verify-ink.mjs
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { chromium } from "playwright";

/** With fewer dots than this in the picture nothing is shown. */
const SOME = 500;
const root = path.resolve(import.meta.dirname, ".."), dir = mkdtempSync(path.join(tmpdir(), "ink-")), entry = path.join(dir, "entry.ts");
writeFileSync(entry, `
import { Camera, shotOf } from "${root}/src/stage/camera";
import { paletteFor } from "${root}/src/stage/ink/colours";
import { InkRenderer } from "${root}/src/stage/ink/ink";
import { INKS, meshOf } from "${root}/src/stage/ink/mesh";
import { PlainRenderer } from "${root}/src/stage/ink/raster";
import { moved, put, turned } from "${root}/src/stage/ink/space";
import { INSTRUMENTS } from "${root}/src/stage/instruments";
import { Scene } from "${root}/src/stage/scene";
import { box, part } from "${root}/src/stage/solids";
import { playersFrom } from "${root}/src/stage/stage-model";
const [W, H] = [600, 400], SOME = ${SOME}, grey = Object.fromEntries(INKS.map((n) => [n, [0.2, 0.2, 0.2]]));
const PALETTE = { lit: grey, shade: grey, ground: [0, 0, 0], sound: [1, 0, 0], soundShade: [1, 0, 0], hand: [0, 0, 1], shadow: [0, 0, 0], shadowAlpha: 0, board: [0, 0, 0], boardAlpha: 0, heavy: 1 };
const sized = () => Object.assign(document.createElement("canvas"), { width: W, height: H });
const chip = new InkRenderer(sized()), plain = new PlainRenderer(sized());
/** Of the dots that either of them has drawn, or drawn red, how many both have; one dot aside does not count, nor how strong it is. */
function alike(show, shot) {
  const [a, b] = [chip, plain].map((r) => { show(r); r.draw(shot, PALETTE, [1e6, 0]); const c = sized().getContext("2d", { willReadFrequently: true }); c.drawImage(r.canvas, 0, 0); return c.getImageData(0, 0, W, H).data; });
  const share = (on, faintly) => { let [all, both, one, other] = [0, 0, 0, 0]; const near = (d, i) => { for (const o of [0, -1, 1, -W, W, -W - 1, -W + 1, W - 1, W + 1]) if (faintly(d, (i + o) * 4)) return true; return false; };
    for (let i = 0; i < W * H; i++) { const [p, q] = [on(a, i * 4), on(b, i * 4)]; if (!p && !q) continue; all++; one += p; other += q; if ((!p || near(b, i)) && (!q || near(a, i))) both++; } return [all, all ? both / all : 1, one, other]; };
  const [dots, same] = share((d, i) => d[i + 3] > 128, (d, i) => d[i + 3] > 64), [red, sameRed, chipRed, plainRed] = share((d, i) => d[i + 3] > 128 && d[i] - d[i + 1] > 100, (d, i) => d[i] - d[i + 1] > 25);
  return { dots, same, red, sameRed, chipRed, plainRed };
}
for (const [name, colour] of Object.entries({ ground: "#fff", ink: "#222", sound: "#d63e1a", bloom: "#8a6f8a" })) document.documentElement.style.setProperty("--" + name, colour);
const OURS = paletteFor(document.body);
/** How many dots are lighter than if everything were in the light. */
function lighter(show, shot) {
  const [shaded, lit] = [OURS, { ...OURS, shade: OURS.lit, soundShade: OURS.sound }].map((palette) => { show(chip); chip.draw(shot, palette, [1e6, 0]); const c = sized().getContext("2d", { willReadFrequently: true }); c.fillStyle = "#fff"; c.fillRect(0, 0, W, H); c.drawImage(chip.canvas, 0, 0); return c.getImageData(0, 0, W, H).data; });
  let n = 0; for (let i = 0; i < shaded.length; i += 4) if (shaded[i + 1] - lit[i + 1] > 30) n++;
  return n;
}
window.everybody = INSTRUMENTS.flatMap(({ kind, programs }) => Object.entries(programs).map(([program, notes]) => ({ kind, program: Number(program), notes })));
window.figure = (program, notes) => {
  const players = playersFrom(notes.map((pitch, id) => ({ id, voice: 0, program, pitch, at: id, hold: 0.9, release: 0.1, gain: 1, fades: 1 }))), scene = new Scene(players, W / H), seat = scene.seats[0], camera = new Camera(scene.seats, players, 17); camera.aspect = W / H;
  const show = (r) => { r.show(scene.things, scene.corners); scene.show(r, 0.5); }, from = (view) => ({ ...alike(show, shotOf(view)), lighter: lighter(show, shotOf(view)) }), afar = from(camera.home());
  scene.refine(seat); camera.go(0); let view = camera.view(0.5, false); const near = from(view);
  // Along it, so near that much of it goes on behind the eye. (A string that rings is there as wide as its piece of it in the one, and grows along it in the other: of the red nothing is asked.)
  const along = from({ ...view, away: view.away * 0.15, round: view.round + 80, down: 10 });
  // As a hand does it, until the eye is stopped; and where it then looks past something thin, back again until that is in the picture.
  for (let i = 0; i < 6; i++) { camera.zoom(view, 2); view = camera.view(0.5, false); }
  let nearest = from(view);
  for (let i = 0; i < 24 && nearest.dots <= SOME; i++) { camera.zoom(view, 0.8); view = camera.view(0.5, false); nearest = from(view); }
  // Of a string's red neither, for the same reason.
  if (seat.byKey.has("s0")) nearest = { ...nearest, red: 0 };
  return { key: seat.key, moves: Math.max(...scene.things.map((t) => t.poses.length)), views: { afar, near, nearest, along: { ...along, red: 0 } } };
};
window.many = (n) => {
  const thing = { mesh: meshOf(Array.from({ length: n }, () => part("wood", box(-2, -2, -2, 2, 2, 2)))), poses: Array.from({ length: n }, () => moved(0, 0, 0)), of: (p) => p }, wide = Math.ceil(Math.sqrt(n * 1.5));
  const neighbour = { mesh: meshOf([part("wood", box(-6, -6, -6, 6, 6, 6))]), poses: [moved(0, 0, 0)], of: () => 0 };
  return alike((r) => { r.show([thing, neighbour], [[-100, -20, 0], [100, 20, 140]]); for (let k = 0; k < n; k++) { r.pose(0, k, put(moved(((k % wide) - wide / 2) * 6, 0, 20 + Math.floor(k / wide) * 6), turned("z", k * 7))); r.light(0, k, k % 9 ? 0 : 1); } r.pose(1, 0, moved(wide * 3 + 12, 0, 60)); r.light(1, 0, 1); }, { eye: [0, -420, 70], at: [0, 0, 70], lens: 0.24 });
};`);
const built = Bun.spawnSync(["bun", "build", entry, "--outfile", path.join(dir, "ink.js")]);
if (built.exitCode) { console.error(built.stderr.toString()); process.exit(1); }
const browser = await chromium.launch({ channel: "chromium", args: ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"] }), page = await browser.newPage();
let wrong = 0;
const say = (name, { dots, same, red, sameRed, chipRed, plainRed, lighter = 0 }, more = "") => { const ok = !lighter && dots > SOME && same > 0.98 && (1 - sameRed) * red < Math.max(12, red * 0.1); if (!ok) wrong++; console.log(`${ok ? "✓" : "✗"} ${name}: ${(same * 100).toFixed(1)} % of ${dots} dots, ${(sameRed * 100).toFixed(1)} % of ${red} red ones (chip ${chipRed}, plain ${plainRed})${lighter ? `, ${lighter} dots LIGHTER in the shade` : ""}${more}`); };
try {
  page.on("pageerror", (e) => { wrong++; console.log(`✗ ${e.message}`); });
  await page.goto("about:blank"); await page.addScriptTag({ content: readFileSync(path.join(dir, "ink.js"), "utf8"), type: "module" }); await page.waitForFunction(() => window.many, null, { timeout: 10_000 });
  const seen = new Set();
  for (const { kind, program, notes: [low, high] } of await page.evaluate(() => window.everybody)) for (const [how, notes] of [["", [low, high]], [" at its widest", [low, high, 24, 100]]]) {
    const { key, moves, views } = await page.evaluate(([p, n]) => window.figure(p, n), [program, notes]);
    if (!seen.has(key)) { seen.add(key); for (const [view, r] of Object.entries(views)) say(`${kind} (${program})${how}, ${view}`, r, `, ${moves} moving parts`); }
  }
  for (const n of [128, 300, 2000]) say(`${n} moving parts`, await page.evaluate((n) => window.many(n), n));
} finally { await browser.close(); }
process.exit(wrong ? 1 : 0);
