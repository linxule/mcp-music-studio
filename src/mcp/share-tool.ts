import { z } from "zod";
import type { CallToolResult } from "@modelcontextprotocol/server";
import { MAX_SOURCE_CHARS } from "../shared/input-bounds.js";
import { STYLE_NAMES } from "../music-logic.js";
import { sorted, withLine } from "../shared/strays.js";
import { toPlayShareArgs, VISUAL_PRESETS } from "../shared/visual-presets.js";
import {
  DEFAULT_SHARE_ORIGIN,
  SHARE_NUMBER_BOUNDS,
  type ShareNumberKey,
  SHARE_PARAM_MAX_BYTES,
  type SharePayload,
} from "../shared/share-url.js";

export const CREATE_SHARE_DESCRIPTION =
  "Create a hosted music share link only when the user asks to share or store a piece online, or says yes to your offer. " +
  "Uploads the supplied score or pattern to MCP Music Studio for 30 days; anyone with the link can view and play it without signing in. " +
  "Creating the same share again refreshes its expiry. Playback does not require this tool, and a play result's " +
  "'▶ Play in browser' link already opens the piece for anyone when it fit in the link; this tool gives a short stored link. " +
  "Provide kind 'score' with score, or kind 'play' with pattern. Never include private information or secrets.";

export const CREATE_SHARE_ANNOTATIONS = {
  readOnlyHint: false,
  destructiveHint: false,
  idempotentHint: false,
  openWorldHint: true,
} as const;

// Only what a share actually carries (toPlayShareArgs / ScoreShareArgs), with
// one-line descriptions: the play tools already explain each field. Reusing
// their full schemas here cost 5.3k characters of every first contact (0.11.0)
// and listed theme/session, which a share link drops.
// Bounds come from SHARE_NUMBER_BOUNDS, which tests/share-bounds.test.ts pins
// to the tool schemas; tests/share-tool.test.ts pins the field lists.
const bounded = (key: ShareNumberKey) => {
  const b: { min: number; max: number; int?: boolean } = SHARE_NUMBER_BOUNDS[key];
  return (b.int ? z.number().int() : z.number()).min(b.min).max(b.max).optional();
};

export const scoreShareSchema = z.object({
  abcNotation: z.string().min(1).max(MAX_SOURCE_CHARS).describe("The ABC notation, as for play-sheet-music."),
  title: z.string().optional(),
  instrument: z.string().optional().describe("General MIDI instrument name, as for play-sheet-music."),
  style: z.enum(STYLE_NAMES).optional(),
  tempo: bounded("tempo"),
  swing: bounded("swing"),
  drumIntro: bounded("drumIntro"),
  transpose: bounded("transpose"),
}).describe("The arguments you gave play-sheet-music.");

export const patternShareSchema = z.object({
  code: z.string().max(MAX_SOURCE_CHARS).describe("The Strudel code, as for play-live-pattern."),
  title: z.string().optional(),
  bpm: bounded("bpm"),
  autoplay: z.boolean().optional(),
  visuals: z.enum(VISUAL_PRESETS).optional(),
}).describe("The arguments you gave play-live-pattern (theme and session are not carried).");

export const createShareInputSchema = z.object({
  kind: z.enum(["score", "play"]),
  score: scoreShareSchema.loose().optional(),
  pattern: patternShareSchema.loose().optional(),
}).loose();

const NOTHING_STORED = "Nothing was stored.";

/** `tryOut` is what the play tool says about the piece: what cannot play is not worth a link for thirty days. */
export async function createShareResult(
  args: z.infer<typeof createShareInputSchema>,
  store: (payload: SharePayload) => Promise<string>,
  tryOut: (payload: SharePayload) => CallToolResult | Promise<CallToolResult>,
): Promise<CallToolResult> {
  if ((args.kind === "score" && (!args.score || args.pattern)) ||
      (args.kind === "play" && (!args.pattern || args.score))) {
    return { isError: true, content: [{ type: "text", text:
      "Provide exactly one matching input: kind 'score' with score, or kind 'play' with pattern." }] };
  }
  // That a link carries neither theme nor session is said in the description.
  const { theme: _, session: __, ...pattern } = args.pattern ?? { code: "" };
  const score = sorted(scoreShareSchema, args.score ?? {}), play = sorted(patternShareSchema, pattern), { left } = args.kind === "score" ? score : play;
  const payload: SharePayload = args.kind === "score"
    ? { kind: "score", args: score.known }
    : { kind: "play", args: toPlayShareArgs(play.known) };
  // The local HTTP client and the in-process Worker accept the same byte limit.
  if (new TextEncoder().encode(JSON.stringify(payload)).length > SHARE_PARAM_MAX_BYTES) {
    return { isError: true, content: [{ type: "text", text:
      "This share exceeds the 64 KiB upload limit. Shorten the score or pattern and try again. " + NOTHING_STORED }] };
  }
  const tried = await tryOut(payload);
  if (tried.isError) return withLine(withLine(tried, NOTHING_STORED), left);
  try {
    const url = await store(payload);
    return withLine({ content: [
      { type: "text", text: `Share link created: ${url}\nAnyone with this link can view and play the piece. It is stored for 30 days; creating the same share again refreshes that period. See ${DEFAULT_SHARE_ORIGIN}/privacy.` },
      { type: "resource_link", uri: url, name: "Music share (30 days)", mimeType: "text/html" },
    ] }, left);
  } catch (error) {
    return { isError: true, content: [{ type: "text", text:
      `Could not create the share link. ${error instanceof Error ? error.message : "Please try again later."}` }] };
  }
}

/** Only the explicit share tool uploads local source to the hosted service. */
export async function uploadShare(payload: SharePayload): Promise<string> {
  const response = await fetch(`${DEFAULT_SHARE_ORIGIN}/share`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(15_000),
    redirect: "error",
  });
  if (!response.ok) {
    throw new Error(response.status === 429
      ? "Too many share requests. Try again later."
      : `The share service returned HTTP ${response.status}. Try again later.`);
  }
  const data = await response.json() as { url?: unknown };
  if (typeof data.url !== "string" ||
      !data.url.startsWith(`${DEFAULT_SHARE_ORIGIN}/p/`) ||
      !/^[0-9a-f]{32}$/.test(data.url.slice(`${DEFAULT_SHARE_ORIGIN}/p/`.length))) {
    throw new Error("The share service returned an invalid link.");
  }
  return data.url;
}
