/** @file What a pattern's code says about its look and its tempo, read off the text: nothing is run for it. */
import { stripNonCode } from "../shared/viz-detect";

/** The author draws, or names colours: then the picture needs the dark ground that Strudel gives it everywhere. */
const OWN = /\b(?:getDrawContext|initHydra|onFrame)\s*\(|\.(?:onPaint|draw|animate|color|colour)\s*\(|\b(?:active|inactive|background|playheadColor|stroke|fillActive)\s*:/;
export const drawsByHand = (code: string): boolean => OWN.test(stripNonCode(code));

/** Strudel's theme for a pattern that asks for none: ink on the page, or the ground its own picture was made for. */
export const themeFor = (code: string, dark: boolean): string => (drawsByHand(code) ? "strudelTheme" : dark ? "blackscreen" : "whitescreen");

/** What a pattern may do besides playing: speak, listen, draw, fetch, remember. */
const DOES = /(?<![\w$.])(?:say|sing|tilt|mic|initHydra|openStage|onFrame|onEvent|onTap|remember|getDrawContext|fetch|samples|score|import|XMLHttpRequest|WebSocket|midin|midikeys|loadOrc|loadCsound)\s*\(/;
/** Whether it can be run without a sound, before anybody has pressed Play, only to see who plays in it. */
export const readsQuietly = (code: string): boolean => !DOES.test(stripNonCode(code));

const BEATS = 4;
export const beatsOf = (cps: number): number => cps * 60 * BEATS;
/** Beats a minute, before the code has run: when it sets its tempo once, in plain numbers, or not at all. Null: it will have to be seen. */
export function writtenBeats(code: string): number | null {
  const bare = stripNonCode(code), calls = [...bare.matchAll(/(?<![\w$])setcp([sm])\b(\s*\(\s*([\d.]+(?:\s*[/*]\s*[\d.]+)*)\s*\))?/g)];
  if (!calls.length) return beatsOf(0.5);
  const [, unit, , sum] = calls[0]!;
  if (calls.length > 1 || !sum) return null;
  const [first, ...rest] = sum.split(/([/*])/), value = rest.reduce((all, part, i) => (i % 2 ? (rest[i - 1] === "/" ? all / Number(part) : all * Number(part)) : all), Number(first));
  return Number.isFinite(value) && value > 0 ? beatsOf(unit === "m" ? value / 60 : value) : null;
}
/** The next round number of beats, slower or faster. A piece outside 20 to 400 stays where it is rather than go the other way. */
export function stepped(beats: number, by: -1 | 1): number {
  const is = Math.round(beats) / 5;
  return by > 0 ? Math.max(beats, Math.min(400, (Math.floor(is) + 1) * 5)) : Math.min(beats, Math.max(20, (Math.ceil(is) - 1) * 5));
}

export { placeOfMistake } from "./mistake";
