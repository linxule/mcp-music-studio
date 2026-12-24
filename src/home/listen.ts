/** @file `/listen`: the twelve sounds alone, and who made them. */
import "../marks/marks.css";
import "./home.css";
import data from "../generated/home-sounds.json";
import { el } from "../widget-host.js";
import type { SoundPiece } from "./sounds-data.js";
import { soundRow } from "./sounds.js";

const pieces = data as unknown as SoundPiece[];
document.getElementById("sounds")!.append(...pieces.map(soundRow));
/** The last word of a line is its address. */
const credit = (line: string) => {
  const cut = line.lastIndexOf(", http");
  return el("p", {}, `${line.slice(0, cut)} `, el("a", { className: "press", text: "source", attrs: { href: line.slice(cut + 2) } }));
};
document.getElementById("credits")!.append(...pieces.map(({ title, made }) => el("div", {}, el("dt", { text: title }), el("dd", {}, ...made.map(credit)))));
