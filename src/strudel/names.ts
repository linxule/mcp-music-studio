/**
 * @file All that a pattern's code can name in the player, and how that code is run.
 *
 * The code gets the names it uses as the parameters of its function: nobody can take one away while
 * it runs, and what one piece is given the next one does not see. They are on the page as well,
 * for code that says `window.s`, and for whoever looks in the console.
 */
import { registerWidget, setWidget } from "@strudel/codemirror/widget.mjs";
import { slider, sliderWithID } from "@strudel/codemirror/slider.mjs";
import * as core from "@strudel/core";
import * as draw from "@strudel/draw";
import * as edo from "@strudel/edo";
import * as mini from "@strudel/mini";
import * as tonal from "@strudel/tonal";
import { complex, simple } from "@strudel/tonal/ireal.mjs";
import * as scope from "@strudel/webaudio/scope.mjs";
import * as spectrum from "@strudel/webaudio/spectrum.mjs";
import * as superdough from "superdough";
import { gone } from "./gone.js";
import { H, HYDRA_NAMES } from "./hydra.js";
import { SHELF_URL } from "./sounds/shelf.js";

/** Our own list is for Strudel's page. Here its sounds are there already, in their layers and as long as their notes. */
const samples = async (list: unknown, ...more: unknown[]) => (list === `${SHELF_URL}strudel.json` ? undefined : superdough.samples(list, ...more));

export const names: Record<string, unknown> = {
  ...core, ...draw, ...mini, ...edo, ...tonal, ...superdough, ...scope, ...spectrum,
  ...gone(core, { complex, simple }, samples), samples,
  H, registerWidget, setWidget, slider, sliderWithID, ...core.registerControl("markcss"),
  // The player has seen to these.
  initAudio: async () => {},
  initAudioOnFirstClick: async () => {},
  loadWorklets: async () => {},
};
// `register` adds here: a piece can use what another one before it registered.
Object.assign(core.strudelScope, names);

/** Strudel's piano, from its prebake.mjs: each key where it is on the instrument, from left to right. */
core.Pattern.prototype.piano = function () {
  const highest = core.noteToMidi("C8");
  return this.fmap((value: Record<string, unknown>) => ({ ...value, clip: value.clip ?? 1 }))
    .s("piano")
    .release(0.1)
    .fmap((value: Record<string, unknown>) => ({ ...value, pan: (Number(value.pan) || 1) * (Math.min(Math.round(core.valueToMidi(value)) / highest, 1) * 0.5 + 0.25) }));
};

/** Parts of Strudel that few pieces name, and that are read only for those. */
const RARE: [said: RegExp, load: () => Promise<Record<string, unknown>>][] = [
  [/midi/i, () => import("@strudel/midi")],
  [/\bloadSoundfont\b|\.soundfont\(|\bsoundfontList\b|\bstartPresetNote\b/, async () => ({
    ...(await import("@strudel/soundfonts/sfumato.mjs")), soundfontList: (await import("@strudel/soundfonts/list.mjs")).default,
  })],
];
export async function fetchRare(code: string): Promise<void> {
  for (const [said, load] of RARE) if (said.test(code)) Object.assign(core.strudelScope, await load());
}

/** What this code can name. Where Hydra has the same name, code that starts Hydra finds that one, on the page. */
export function namesFor(code: string): Record<string, unknown> {
  if (!/\binitHydra\b/.test(code)) return core.strudelScope;
  return Object.fromEntries(Object.entries(core.strudelScope).filter(([name]) => !HYDRA_NAMES.has(name)));
}

/** The page's own, from before: `open`, `close` and `focus` are Strudel's names too, and stay the browser's. */
const pages = new Set(Object.getOwnPropertyNames(globalThis));

/**
 * Put Strudel's names on the page, for the console and for what is written as text and run later: the code itself
 * gets them as it runs. A Hydra that runs reads its speed there at every frame, so it keeps its own.
 */
export function publish(hydra: boolean): void {
  for (const [name, value] of Object.entries(core.strudelScope)) if (!pages.has(name) && !(hydra && HYDRA_NAMES.has(name))) (globalThis as Record<string, unknown>)[name] = value;
}

/** What one piece has changed for all patterns there are, back to how Strudel begins. */
export function reset(): void {
  core.setDefaultJoin("in");
  core.useRNG("legacy");
  tonal.resetVoicings();
}

const RESERVED = new Set(["arguments", "await", "enum", "eval", "implements", "interface", "let", "package", "private", "protected", "public", "static", "yield"]);

export function execute(body: string, all: Record<string, unknown>): Promise<unknown> {
  const said = new Set(body.match(/[A-Za-z_$][\w$]*/g));
  const used = Object.keys(all).filter((name) => said.has(name) && !RESERVED.has(name));
  // The code of a pattern is run as it is: see "Trust boundary" in CLAUDE.md.
  return new Function(...used, `"use strict";return (async()=>{${body}\n})()`)(...used.map((name) => all[name]));
}
