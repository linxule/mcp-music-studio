/**
 * @file Bounded shape and sanitization for the listener's own sounds (`mine`, `my_*`),
 * shared by remote live sessions and the widget studio controller without pulling
 * the JavaScript parser into the sheet widget.
 */

import { isOwnName } from "../core/own-name.js";
import { oneLine as cleaned } from "./theirs.js";

const PITCH_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"] as const;

/** A MIDI pitch number as a note name (48 → "C3", 60 → "C4", 69 → "A4"). */
export function midiToNoteName(midi: number): string {
  const n = Math.round(midi);
  return `${PITCH_NAMES[((n % 12) + 12) % 12]!}${Math.floor(n / 12) - 1}`;
}

/** Max own sounds carried in a session or studio snapshot. */
export const SESSION_MAX_SOUNDS = 16;
const SESSION_MAX_SOUND_SECONDS = 60;
const SESSION_MAX_SOUND_CUTS = 64;
export const SESSION_SOUND_NAME_CHARS = 40;
export const SESSION_SOUND_TITLE_CHARS = 80;
export const SESSION_SOUND_LINE_CHARS = 160;
const SOUND_SOURCES = new Set(["file", "microphone", "score"]);
const AUDIO_URI_HEAD =
  "(data:audio\\/[a-z0-9.+-]+(?:[ \\t]*;[ \\t]*(?!base64,)[^;,'\"`\\s)=]+(?:=(?:[^;,'\"`\\s)]+|\"[^\"\\r\\n;]*\"))?){0,3}[ \\t]*;[ \\t]*base64,)";
const AUDIO_DATA_URI_RE = new RegExp(`${AUDIO_URI_HEAD}([A-Za-z0-9+/=_-]+)`, "gi");
const ELIDED_AUDIO_URI_RE = new RegExp(`${AUDIO_URI_HEAD}(?:…|\\.\\.\\.)\\((\\d+) chars\\)`, "gi");

/**
 * Replace inline `data:audio/...;base64,<payload>` runs with an elided length marker at
 * model-facing boundaries (session descriptions, studio tool results, chat messages, and
 * model context/reports) while keeping the rest of the code intact. Stored/transported
 * session code stays whole so live screens can play it. Non-audio data URIs and empty or
 * non-base64 payloads are left untouched.
 */
export function withoutSoundData(code: string): string {
  return code.replace(AUDIO_DATA_URI_RE, (_match, head: string, payload: string) => `${head}…(${payload.length} chars)`);
}

/** Whether `code` contains an elided audio data-URI marker produced by `withoutSoundData`. */
export function hasElidedSoundData(code: string): boolean {
  if (!code.includes(" chars)")) return false;
  ELIDED_AUDIO_URI_RE.lastIndex = 0;
  const hit = ELIDED_AUDIO_URI_RE.test(code);
  ELIDED_AUDIO_URI_RE.lastIndex = 0;
  return hit;
}

/**
 * Restore elided `data:audio/...;base64,…(N chars)` markers in `incoming` from the full audio
 * data URIs present in `current` (matching payload length N, first unused match, preferring a
 * matching header). Unmatched markers stay as they are.
 */
export function restoreSoundData(incoming: string, current: string): string {
  if (!current || !incoming.includes(" chars)")) return incoming;
  const available: Array<{ full: string; head: string; len: number; used: boolean }> = [];
  for (const match of current.matchAll(AUDIO_DATA_URI_RE)) {
    available.push({ full: match[0], head: match[1]!.toLowerCase(), len: match[2]!.length, used: false });
  }
  if (!available.length) return incoming;
  return incoming.replace(ELIDED_AUDIO_URI_RE, (fullMatch, head: string, chars: string) => {
    const len = Number(chars);
    const lowerHead = head.toLowerCase();
    const pick =
      available.find((entry) => !entry.used && entry.len === len && entry.head === lowerHead) ??
      available.find((entry) => !entry.used && entry.len === len);
    if (!pick) return fullMatch;
    pick.used = true;
    return pick.full;
  });
}

/** One of the listener's own sounds on their device, bounded for session/studio state. */
export interface SessionSound {
  name: string;
  title: string;
  seconds: number;
  pitch: number | null;
  cuts: number;
  from: "file" | "microphone" | "score";
  line: string;
}

const finite = (v: unknown): number | null =>
  typeof v === "number" && Number.isFinite(v) ? v : null;

const cleanText = (v: unknown, max: number): string =>
  typeof v === "string" ? cleaned(v, max) : "";

/**
 * Coerce and bound an untrusted list of own sounds from a widget or adapter.
 * Invalid names are dropped; numbers are clamped; third-party text is single-lined and bounded.
 */
export function coerceSessionSounds(raw: unknown): SessionSound[] {
  if (!Array.isArray(raw)) return [];
  const byName = new Map<string, SessionSound>();
  for (const entry of raw.slice(0, SESSION_MAX_SOUNDS * 4)) {
    if (!entry || typeof entry !== "object") continue;
    const item = entry as Record<string, unknown>;
    const name = cleanText(item.name, SESSION_SOUND_NAME_CHARS).toLowerCase();
    if (!name || !isOwnName(name)) continue;
    const rawSeconds = finite(item.seconds);
    const rawPitch = finite(item.pitch);
    const rawCuts = finite(item.cuts);
    const sound: SessionSound = {
      name,
      title: cleanText(item.title, SESSION_SOUND_TITLE_CHARS),
      seconds: rawSeconds === null ? 0 : Math.round(Math.min(SESSION_MAX_SOUND_SECONDS, Math.max(0, rawSeconds)) * 100) / 100,
      pitch: rawPitch === null ? null : Math.round(Math.min(127, Math.max(0, rawPitch)) * 10) / 10,
      cuts: rawCuts === null ? 1 : Math.min(SESSION_MAX_SOUND_CUTS, Math.max(0, Math.floor(rawCuts))),
      from: typeof item.from === "string" && SOUND_SOURCES.has(item.from) ? (item.from as SessionSound["from"]) : "file",
      line: cleanText(item.line, SESSION_SOUND_LINE_CHARS),
    };
    byName.delete(name);
    byName.set(name, sound);
  }
  return [...byName.values()].slice(0, SESSION_MAX_SOUNDS);
}
