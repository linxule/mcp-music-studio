/** @file What the model is told about the ABC it sent, from the same reading the player will make. */
import type { CallToolResult } from "@modelcontextprotocol/server";
import { INSTRUMENTS, instrumentNamed, resolveInvocationSettings, type InvocationSettings } from "./music-logic.js";
import { isKit, startsOn, type Wishes } from "./score/arrange.js";
import { STYLES, withBand, type StyleName } from "./score/band.js";
import { checkScore, notATune } from "./score/check.js";
import { metreOf } from "./score/metre.js";
import { perform } from "./score/perform.js";
import type { Score } from "./score/read.js";
import { lostJumps } from "./score/unroll.js";
import { oneLine, quoted } from "./shared/theirs.js";
import { PLAY_SHEET_NEUTRAL_TEXT } from "./shared/tool-defs.js";

const SYNTAX_TIP = '\n\nTip: Use get-music-guide("abc-syntax") for notation reference.';
/** A score that is wrong everywhere is described well enough by its first faults. */
const MOST_FINDINGS = 8;

const line = (p: Score["problems"][number]) => (p.line === undefined ? oneLine(p.message, 240) : `Line ${p.line}: ${oneLine(p.message, 240)}`);
const plural = (n: number, thing: string) => `${n} ${thing}${n === 1 ? "" : "s"}`;
const fail = (text: string): CallToolResult => ({ isError: true, content: [{ type: "text", text }] });

/** Who plays: one instrument for each written voice. */
function players(score: Score, wishes: Wishes): string {
  const names = score.voices.flatMap((voice, v) => {
    if (voice.over !== null) return [];
    return [isKit(voice) ? "drum kit" : instrumentNamed(startsOn(voice, v, wishes).program)];
  });
  return names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}` : names[0] ?? "";
}

/** Who plays beside the written voices, as the player will have it; and why not, where a style was asked for. */
function band(score: Score, asked: string | undefined): string {
  const style = asked && Object.hasOwn(STYLES, asked) ? (asked as StyleName) : undefined;
  const has = new Set(withBand(score, style).voices.flatMap((voice) => (voice.band && voice.notes.length ? [voice.band] : [])));
  const who = (["bass", "chords", "drums"] as const).filter((part) => has.has(part)), symbols = has.has("bass") || has.has("chords");
  if (!style) return symbols ? ` Beside it ${who.join(" and ")}, from the chord symbols.` : "";
  const knows = STYLES[style] as { four?: { drums?: unknown }; three?: { drums?: unknown }; six?: { drums?: unknown } };
  const metres = [knows.four?.drums && "4/4", knows.three?.drums && "3/4", knows.six?.drums && "6/8"].filter(Boolean);
  const noDrums = has.has("drums") ? "" : metres.length ? `${style} has drums for ${metres.join(" and ")}, not for ${metreOf(score.voices[0]!.bars[0]?.signature ?? "4/4")}` : `${style} has ${who.length ? "none" : "no drums"}`;
  const noChords = symbols ? "" : "bass and chords play from chord symbols, and there are none";
  if (!who.length) return ` No band plays: ${[noChords, noDrums].filter(Boolean).join("; ")}.`;
  return ` The ${style} band: ${who.length > 1 ? `${who.slice(0, -1).join(", ")} and ${who.at(-1)}` : who[0]}${noDrums ? `, no drums: ${noDrums}` : noChords ? `; ${noChords}` : ""}.`;
}

/** The commonest surprise of all: a lullaby without a tempo is over in seconds. */
const pace = (score: Score) => (score.tempo[0]?.written === false ? " No tempo is written, so it plays at 180 quarter notes a minute; tempo: 70 would be a lullaby's." : "");

/** Whoever asked for a song thinks that it will be sung. */
const words = (score: Score) => (score.voices.some((voice) => voice.notes.some((note) => note.lyrics.length)) ? " Its words are printed under the notes, not sung (sing() in a pattern sings: get-strudel-guide, topic 'interactive')." : "");

/** How the instrument that was asked for came out, if not simply as asked. */
function instrumentNote(score: Score, asked: string | undefined, settings: InvocationSettings): string {
  if (!asked?.trim()) return "";
  const fuzzy = settings.warning ? `\n\nInstrument: ${settings.instrument} (requested ${quoted(settings.requestedInstrument, 60)}). ${oneLine(settings.warning, 300)}` : "";
  // The score's own choice for the first voice outranks the parameter.
  const { program, says } = startsOn(score.voices[0], 0, { instrument: INSTRUMENTS[settings.instrument]! });
  if (says === "wish" || INSTRUMENTS[settings.instrument] === program) return fuzzy;
  const why = says === "score" ? `the ABC's own "%%MIDI program ${program}"` : `the voice's name, ${quoted(score.voices[0]!.name, 60)},`;
  return `${fuzzy}\n\nInstrument: ${why} (${instrumentNamed(program)}, GM program ${program}) sets the first voice ` +
    `and takes precedence over instrument ${quoted(asked, 60)}. ${says === "score" ? "Remove that line or change its number" : `Write "%%MIDI program ${INSTRUMENTS[settings.instrument]}" under that voice`} to hear ${settings.instrument}.`;
}

export function playSheetMusicResult(args: { abcNotation: string; instrument?: string; style?: string }, score: Score): CallToolResult {
  const noTune = notATune(score);
  if (noTune) return fail(noTune);
  const severe = [...new Set(score.problems.filter((p) => p.severe).map(line))];
  if (severe.length) return fail(`ABC notation has errors:\n${severe.slice(0, 2 * MOST_FINDINGS).join("\n")}${severe.length > 2 * MOST_FINDINGS ? `\nand ${severe.length - 2 * MOST_FINDINGS} more` : ""}${SYNTAX_TIP}`);
  if (!score.voices.some((v) => v.notes.length))
    return fail(`ABC parsed, but the score has no notes or rests — nothing would play or render. Check that there is a tune body after the K: line.${SYNTAX_TIP}`);

  const settings = resolveInvocationSettings({ instrument: args.instrument });
  const performance = perform(score);
  const seconds = Math.round(performance.seconds);
  const voices = score.voices.filter((v) => v.over === null);
  const size = `${voices.length > 1 ? `${voices.length} voices, ` : ""}${plural(Math.max(...voices.map((v) => v.bars.length)), "bar")}, ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
  const silent = performance.unplayed.filter((mark) => mark.startsWith("!"));
  const strays = performance.unplayed.filter((mark) => mark.startsWith('"'));
  const lost = lostJumps(score);
  const findings = [
    ...checkScore(score).map((f) => oneLine(f.message, 300)), ...score.problems.filter((p) => !p.severe).map(line),
    ...(silent.length ? [`printed but not played: ${oneLine(silent.join(" "), 300)}`] : []), ...(strays.length ? [`written where a chord goes, but not chords: ${oneLine(strays.join(" "), 300)}`] : []), ...(lost.length ? [`cannot be followed: ${oneLine(lost.join("; "), 300)}`] : []),
  ];
  const tunes = args.abcNotation.match(/^[ \t]*X:/gm)?.length ?? 1;
  return { content: [{ type: "text", text: [
    `${PLAY_SHEET_NEUTRAL_TEXT}\n\nRead as ${size}, played by ${players(score, { instrument: INSTRUMENTS[settings.instrument] })}.${band(score, args.style)}${words(score)}${pace(score)}`,
    findings.length ? `\n\nCheck these, which you cannot hear but a listener will:\n${findings.slice(0, MOST_FINDINGS).map((f) => `- ${f}`).join("\n")}${findings.length > MOST_FINDINGS ? `\n- and ${findings.length - MOST_FINDINGS} more` : ""}` : "",
    tunes > 1 ? `\n\n${tunes} tunes found in this ABC; only the first is rendered. Send the others as separate calls.` : "",
    instrumentNote(score, args.instrument, settings),
  ].join("") }] };
}
