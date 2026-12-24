/** Every mark of src/marks on one page, to look at and to press: http://localhost:5177/marks.html, ?theme=dark. */
import { choice, either, facesReady, heard, press, verb, sentence } from "../src/marks/marks";
import { strip } from "../src/marks/strip";
import { el } from "../src/widget-host";

document.documentElement.dataset.theme = new URLSearchParams(location.search).get("theme") ?? "light";
document.documentElement.style.background = "var(--ground)";
await facesReady;

// Sixteen bars of three seconds, and what goes round among them.
const BAR = 3;
const goes = { from: 5, to: 8 };
const near = (side: "from" | "to", bar: number) => { goes[side] = side === "from" ? Math.max(1, Math.min(goes.to, bar)) : Math.min(16, Math.max(goes.from, bar)); round(); };
let [playing, bpm, looping] = [false, 66, true];
const foot = strip(el("span", { id: "status", attrs: { role: "status", "aria-live": "polite" } }), {
  pace: (by) => show((bpm = by ? bpm + by * 3 : 66)),
  drag: (side, t) => near(side, Math.round(t / BAR) + (side === "from" ? 1 : 0)),
  step: (side, by) => near(side, goes[side] + by),
});
foot.play.el.addEventListener("click", () => foot.play.show((playing = !playing)));
foot.ruler.range(0, 16 * BAR, Array.from({ length: 16 }, (_, i) => ({ at: i * BAR, name: i + 1 })));
foot.ruler.at(14);
foot.ruler.seek.addEventListener("input", () => foot.ruler.at(Number(foot.ruler.seek.value)));
function round() { foot.loop.show(looping); foot.ruler.round(looping ? { from: (goes.from - 1) * BAR, to: goes.to * BAR, names: [String(goes.from), String(goes.to)] } : null); }
foot.loop.el.addEventListener("click", () => { looping = !looping; round(); });
round();
const show = (n: number) => foot.pace.show(["♩ = "], n, `${n} beats a minute`, n === 66 ? "" : "back to 66");
show(bpm);
foot.along.el.addEventListener("click", () => foot.along.show(foot.along.el.getAttribute("aria-pressed") !== "true"));
foot.save.el.addEventListener("click", () => { foot.showSaving("saving"); foot.voice.say("making the audio…"); setTimeout(() => { foot.showSaving("saved"); foot.voice.say("saved"); }, 1500); });
// What a page has open just now: two words of its own.
const [playIt, takeBack] = [press("play the change"), press("take it back")];
for (const word of [playIt, takeBack]) word.addEventListener("click", () => { foot.open(); foot.voice.say(word === playIt ? "The change is playing" : "As it was", "a moment"); });
foot.open(...sentence(playIt, " ", takeBack));

// Something that runs, and says how to end it.
const record = verb("record", "record", "Record");
let since = 0;
record.el.addEventListener("click", () => { since = since ? 0 : Date.now(); tell(); });
const tell = () => { record.show(since > 0, since ? `Stop ${Math.floor((Date.now() - since) / 1000)} s` : "Record", since ? "stop" : "record"); };
setInterval(() => { if (since) tell(); }, 500);

const style = choice("style-select", "Accompaniment", [["", "None", "none"], ["bossa", "Bossa", "bossa nova"], ["rock", "Rock", "rock"]]);
const names = (["heard", "silent", "yours"] as const).map((state, i) => {
  const one = heard(["Vln I", "Vln II", "Vla"][i]!);
  one.show(state);
  one.el.classList.add("name");
  one.el.style.top = `${30 + i * 60}px`;
  let now: typeof state = state;
  one.el.addEventListener("click", () => one.show((now = now === "heard" ? "silent" : "heard")));
  return one.el;
});
const echo = either("room", "Room", ["turn the echo on", "turn the echo off"]);
echo.el.addEventListener("click", () => echo.show(echo.el.getAttribute("aria-pressed") !== "true"));

document.body.append(el("main", { attrs: { style: "width: min(785px, 100% - 28px); margin: 0 auto; padding: 22px 0" } },
  el("h1", {}, "The Long Way Round", el("small", { text: "for flute" })),
  el("div", { className: "heading" }, el("p", { className: "sentence" }, el("span", {}, "Accompaniment: ", style.el), heard("drums").el), el("span", { className: "mono", text: "Antonín Dvořák" })),
  el("div", { attrs: { style: "position: relative; height: 180px; margin-left: var(--margin); border-bottom: 1px solid var(--rule)" } }, ...names),
  el("div", { className: "last" }, "In a line of text, ", press("words that do something"), " are underlined, and ", press("say what it is"), ". ", echo.el, "."),
  el("p", { attrs: { style: "margin: 12px 0 12px var(--margin)" } }, record.el), foot.el));
