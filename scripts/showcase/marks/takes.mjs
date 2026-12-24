// node scripts/showcase/marks/takes.mjs [under] [under-dark] [live]
// The pictures of the player in the README, made of the built player itself: who presses what, and when. They land in WORK/cuts.
import fs from "node:fs";
import path from "node:path";
import { WORK, openSet } from "./set.mjs";

/** Three bars and an empty one, in six seconds, and what somebody writes into it while the others are played. */
const FOUR_BARS = { title: "Four Bars", abcNotation: "X:1\nT:Four Bars\nM:4/4\nL:1/8\nQ:1/4=160\nK:D\nD2 F2 A2 d2 | c2 A2 F4 | G2 B2 A2 F2 | z8 |]\n" };
const WRITTEN = "E2 C2 D4";

const WASHING_UP = {
  autoplay: false,
  title: "Washing Up",
  bpm: 120,
  code: `drums: s("bd*4, [~ cp]*2, hh*8")

bass: note("<c2 ab1 f1 g1>(2,8)").s("gm_acoustic_bass")

keys: note("<[eb4,g4,c5] [c4,eb4,ab4] [c4,f4,ab4] [b3,d4,g4]>(5,8)").s("gm_epiano1")

vibes: note("c6 <g5 ab5> eb6 ~ d6 ~ <c6 b5> ~").s("gm_vibraphone").room(1)
`,
};

async function under(name, theme, ground, file) {
  const set = await openSet({ name, css: [800, 190], dpr: 2, room: [620, 700], theme, ground });
  await set.give(FOUR_BARS);
  await set.run(1);
  await set.wait(() => Boolean(document.querySelector("#sheet-music [data-note]")), "the page");
  await set.unseen("#edit");
  await set.run(1.6);
  await set.look("#sheet-music .system svg, #sheet-music .system .cell", { up: 0.42 });
  await set.unseen("#play");
  set.begins();
  set.press(0.95, "#sheet-music .cell:nth-of-type(4)", { stay: 0.35, times: 2 });
  [...WRITTEN].forEach((c, i) => set.at(1.6 + i * 0.16, () => set.page.keyboard.type(c)));
  await set.run(6, { pictures: true });
  await set.loop(file);
  return set;
}

/** The whole pattern player, on the first beat of the third bar. */
async function live(name, file) {
  const set = await openSet({ name, css: [1068, 900], dpr: 1.5, kind: "pattern" });
  await set.give(WASHING_UP);
  await set.run(2);
  await set.wait(() => Boolean(document.querySelector(".cm-content")?.textContent.includes("vibes")), "the pattern");
  await set.unseen("#play-btn");
  const bar = () => set.widget().evaluate(() => (window.__player.playing ? window.__player.cycle() : -1));
  while (set.t < 20 && (await bar()) < 2.1) await set.run(set.t + 1 / 60);
  await set.still(file);
  return set;
}

const TAKES = {
  under: (file) => under("under", "light", "#ffffff", file("under-the-bars.gif")),
  "under-dark": (file) => under("under-dark", "dark", "#0d1117", file("under-the-bars-dark.gif")), // GitHub's own dark
  live: (file) => live("live", file("washing-up.png")),
};
fs.mkdirSync(path.join(WORK, "cuts"), { recursive: true });
for (const name of process.argv.length > 2 ? process.argv.slice(2) : Object.keys(TAKES)) {
  let made;
  const said = await (await TAKES[name]((file) => (made = path.join(WORK, "cuts", file)))).close();
  console.log(made, `${(fs.statSync(made).size / 1e3).toFixed(0)} kB`, ...said);
}
