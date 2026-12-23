/** @file What the model is told about the ABC it sent, from the same reading the player will make. */
import type { CallToolResult } from "@modelcontextprotocol/server";
import { INSTRUMENTS, resolveInvocationSettings } from "./music-logic.js";
import { checkScore } from "./score/check.js";
import { perform } from "./score/perform.js";
import type { Score } from "./score/read.js";
import { lostJumps } from "./score/unroll.js";
import { PLAY_SHEET_NEUTRAL_TEXT } from "./shared/tool-defs.js";

/** The local server's tip. The Worker has no such flag. */
export const LOCAL_RENDER_MODE_HINT = " Re-run with --render-mode browser to open a playable version in your browser.";

const SYNTAX_TIP = '\n\nTip: Use get-music-guide("abc-syntax") for notation reference.';
/** A score that is wrong everywhere is described well enough by its first faults. */
const MOST_FINDINGS = 8;

const line = (p: Score["problems"][number]) => (p.line === undefined ? p.message : `Line ${p.line}: ${p.message}`);
const plural = (n: number, thing: string) => `${n} ${thing}${n === 1 ? "" : "s"}`;
const fail = (text: string): CallToolResult => ({ isError: true, content: [{ type: "text", text }] });

/** How the instrument that was asked for came out, if not simply as asked. */
function instrumentNote(score: Score, instrument: string | undefined): string {
  if (!instrument?.trim()) return "";
  const settings = resolveInvocationSettings({ instrument });
  const fuzzy = settings.warning ? `\n\nInstrument: ${settings.instrument} (requested "${settings.requestedInstrument}"). ${settings.warning}` : "";
  // The score's own choice for the first voice outranks the parameter.
  const own = score.directives.find((d) => d.command === "program" && (d.voice === null || d.voice === score.voices[0]?.id));
  const program = Number(own?.params.at(-1));
  if (!own || INSTRUMENTS[settings.instrument] === program) return fuzzy;
  const name = Object.keys(INSTRUMENTS).find((k) => INSTRUMENTS[k] === program);
  return `${fuzzy}\n\nInstrument: the ABC's own "%%MIDI program ${own.params.join(" ")}" (${name ? `${name}, ` : ""}GM program ${program}) sets the first voice ` +
    `and takes precedence over instrument "${instrument.trim()}". Remove that line or change its number to hear ${settings.instrument}.`;
}

export function playSheetMusicResult(args: { abcNotation: string; instrument?: string }, score: Score, { hint = LOCAL_RENDER_MODE_HINT } = {}): CallToolResult {
  const severe = [...new Set(score.problems.filter((p) => p.severe).map(line))];
  if (severe.length) return fail(`ABC notation has errors:\n${severe.join("\n")}${SYNTAX_TIP}`);
  if (!score.voices.some((v) => v.notes.length))
    return fail(`ABC parsed, but the score has no notes or rests — nothing would play or render. Check that there is a tune body after the K: line.${SYNTAX_TIP}`);

  const performance = perform(score);
  const seconds = Math.round(performance.seconds);
  const voices = score.voices.filter((v) => v.over === null);
  const size = `${voices.length > 1 ? `${voices.length} voices, ` : ""}${plural(Math.max(...voices.map((v) => v.bars.length)), "bar")}, ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
  const silent = performance.unplayed.filter((mark) => mark.startsWith("!"));
  const words = performance.unplayed.filter((mark) => mark.startsWith('"'));
  const lost = lostJumps(score);
  const findings = [
    ...checkScore(score).map((f) => f.message), ...score.problems.filter((p) => !p.severe).map(line),
    ...(silent.length ? [`printed but not played: ${silent.join(" ")}`] : []), ...(words.length ? [`written where a chord goes, but not chords: ${words.join(" ")}`] : []), ...(lost.length ? [`cannot be followed: ${lost.join("; ")}`] : []),
  ];
  const tunes = args.abcNotation.match(/^\s*X:/gm)?.length ?? 1;
  return { content: [{ type: "text", text: [
    `${PLAY_SHEET_NEUTRAL_TEXT}${hint}\n\nRead as ${size}.`,
    findings.length ? `\n\nCheck these, which you cannot hear but a listener will:\n${findings.slice(0, MOST_FINDINGS).map((f) => `- ${f}`).join("\n")}${findings.length > MOST_FINDINGS ? `\n- and ${findings.length - MOST_FINDINGS} more` : ""}` : "",
    tunes > 1 ? `\n\n${tunes} tunes found in this ABC; only the first is rendered. Send the others as separate calls.` : "",
    instrumentNote(score, args.instrument),
  ].join("") }] };
}
