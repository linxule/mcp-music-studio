/** @file What the model is told when the listener edits the score. */
import { checkScore } from "../score/check.js";
import type { Score } from "../score/read.js";

const MOST = 6;

export function editReport(score: Score): string {
  const bars = Math.max(0, ...score.voices.map((v) => v.bars.length));
  const key = /^\s*K:\s*([^\n%]*)/m.exec(score.abc)?.[1]?.trim();
  const findings = checkScore(score).map((f) => f.message);
  return [
    `Sheet-music widget: user edited the ABC (${bars} bar${bars === 1 ? "" : "s"}${key ? `, key ${key}` : ""}). The edited notation is what is now displayed, played and exported; the widget's send-to-chat button will paste the exact text.`,
    ...(findings.length ? [`It now has ${findings.length === 1 ? "a problem" : `${findings.length} problems`}: ${findings.slice(0, MOST).join(" ")}${findings.length > MOST ? " And more." : ""}`] : []),
  ].join(" ");
}
