// =============================================================================
// Shared tool definitions — single source of truth for both transports
//
// Consumed by the local stdio/HTTP server (server.ts) and the Cloudflare Worker
// (worker/src/index.ts) so tool names, schemas, descriptions, annotations,
// _meta, instructions, and the search-docs behavior never drift between them.
//
// Dependency-light by design: no Node.js imports and no ABC parser, so the Worker bundle
// can import it. Transport-specific wiring (render-mode branches, KV cache,
// fs/child_process) stays in each transport's own file.
// =============================================================================

import { z } from "zod";
// The play schemas and the source bound live in small modules the widgets can
// import without pulling this file (its top-level zod calls defeat tree-shaking,
// so importing tool-defs dragged every guide and the gallery into both widgets).
import { MAX_SOURCE_CHARS } from "./input-bounds.js";
import { playLiveInputSchema } from "./play-live-schema.js";
import { playSheetInputSchema } from "./play-sheet-schema.js";
export { MAX_SOURCE_CHARS, playLiveInputSchema, playSheetInputSchema };
import { ResourceTemplate, type CallToolResult } from "@modelcontextprotocol/server";
import { analyzeHarmonyResult, HARMONY_TASKS, irealChordSymbol } from "./harmony.js";
import {
  convertAbcToStrudel,
  DEFAULT_STRUDEL_SOUND,
  type AbcToStrudelArgs,
} from "./abc-to-strudel.js";
import type { Score } from "../score/read.js";
import { ABC_GUIDE_TOPICS, ABC_GUIDES } from "../abc-guide.js";
import { STRUDEL_GUIDE_TOPICS, STRUDEL_GUIDES } from "../strudel-guide.js";
import { GALLERY_IDS, STRUDEL_GALLERY } from "../strudel-gallery.js";
import { held, oneLine, quoted, several, theirs, thrown } from "./theirs.js";
import { STRUDEL_STYLES, STYLE_IDS } from "../strudel-styles.js";
import { searchStrudel } from "./strudel-search.js";
import {
  CREATE_SHARE_ANNOTATIONS,
  CREATE_SHARE_DESCRIPTION,
  createShareInputSchema,
  createShareResult,
} from "./share-tool.js";
import type { SharePayload } from "./share-url.js";
// Type-only: each transport's handler has its own reader of patterns, and this module
// is shared by both. The local one starts a child process (strudel-validate-host.ts),
// which workerd does not have.
import type { StrudelValidation } from "./strudel-validation-types.js";
import { VERSION } from "../version.js";

// -----------------------------------------------------------------------------
// Resource URIs
// -----------------------------------------------------------------------------

/**
 * Versioned per release, in the PATH. Hosts MAY cache a UI resource by its URI
 * (ext-apps spec), and claude.ai kept serving a pre-0.9 widget after 0.9
 * shipped ("tilt is not defined", 2026-10-02): a new URI per release is a new
 * cache entry. The unversioned URIs stay registered as aliases (same HTML), so
 * a host holding a stale tool listing still resolves something current.
 */
export const SHEET_RESOURCE_URI = `ui://sheet-music/${VERSION}/mcp-app.html`;
export const STRUDEL_RESOURCE_URI = `ui://strudel/${VERSION}/strudel-app.html`;
export const LEGACY_SHEET_RESOURCE_URI = "ui://sheet-music/mcp-app.html";
export const LEGACY_STRUDEL_RESOURCE_URI = "ui://strudel/strudel-app.html";

/**
 * EVERY earlier release's URI too (0.11.1): claude.ai keeps a connector's tool
 * listing for a while, so right after a deploy it asks for the PREVIOUS
 * version's URI, got "not found", and showed "Unable to reach music studio"
 * where the player should be (field test, 2026-10-04). Templates resolve any
 * `x.y.z` to the current HTML; the new URI still busts the widget cache.
 */
export const SHEET_RESOURCE_TEMPLATE = "ui://sheet-music/{version}/mcp-app.html";
export const STRUDEL_RESOURCE_TEMPLATE = "ui://strudel/{version}/strudel-app.html";
export const isReleaseVersion = (v: unknown): v is string =>
  typeof v === "string" && /^\d{1,4}\.\d{1,5}\.\d{1,6}$/.test(v);

// -----------------------------------------------------------------------------
// Server-level guidance (flow hint for the model)
// -----------------------------------------------------------------------------

/**
 * Advertise ext-apps UI support on the low-level server, symmetrically across
 * both transports. The `extensions` capability isn't in every bundled SDK's
 * ServerCapabilities type, so the param is widened here to keep the call site
 * clean in both server.ts and the worker.
 */
export function advertiseUiExtension(rawServer: {
  registerCapabilities(capabilities: unknown): void;
}): void {
  rawServer.registerCapabilities({
    extensions: { "io.modelcontextprotocol/ui": {} },
  });
}

// Core first; every optional module gets one line and the guide topic that
// teaches it, so a first contact stays small and nothing is hidden. Budget:
// tests/first-contact.test.ts.
export const SERVER_INSTRUCTIONS =
  "Music Studio plays music in interactive widgets. Two modes: " +
  "play-sheet-music (ABC notation → sheet music with multi-instrument audio; put chord symbols like \"C\" or \"Am7\" " +
  "above the notes and set a style for drums, bass and chords) and " +
  "play-live-pattern (Strudel/TidalCycles code → an editable live-coding player). " +
  "Before composing, read a guide: get-music-guide or get-strudel-guide, topic 'genres'. " +
  "If unsure about chord spelling or the key, call analyze-harmony; " +
  "convert-abc-to-strudel turns a scored melody into a live pattern; " +
  "search-music-docs covers what the guides don't. " +
  "That is the whole core. The rest is optional, for when you and the user want more — each has a " +
  "get-strudel-guide topic: visuals that follow the music, from .pianoroll() to Hydra shaders ('visuals', 'hydra'); " +
  "music videos and short films drawn by the code ('stage', 'film'); controls the user plays — taps, faders, pads, " +
  "grids you draw yourself, and the phone's tilt and mic ('interactive'); complete pieces to learn from — a short film, " +
  "a spoken duet, a drum grid for two ('gallery'); and live " +
  "sessions for jamming back and forth (play-live-pattern session: true, then update-session / get-session). " +
  "Playback stores nothing (a live session keeps its log until 2 hours idle). " +
  "create-share-link uploads a piece for 30 days, only when the user asks for that or agrees to it.";

// -----------------------------------------------------------------------------
// Server identity — icon + website (emitted verbatim in serverInfo by both
// transports). The `icons` field entered the MCP spec in 2025-11-25; SDK 1.27.1
// carries it through the initialize response. Spec-current clients (e.g. MCP
// Inspector) render it; older-protocol clients ignore it harmlessly. Points at a
// 256px square variant — not the 1MB master — so the connect handshake stays light.
// -----------------------------------------------------------------------------

export const WEBSITE_URL = "https://music-studio.linxule.com";

/** Canonical square icon, served from the repo via GitHub raw (direct bytes). */
export const LOGO_URL =
  "https://raw.githubusercontent.com/linxule/mcp-music-studio/main/assets/icons/logo-256.png";

/**
 * serverInfo.icons for the LOCAL (stdio) server. Plain (non-`as const`) array so
 * it stays assignable to the SDK's mutable `Icon[]`, and structurally typed so it
 * satisfies either transport's separately-bundled McpServer.
 */
export const SERVER_ICONS = [
  { src: LOGO_URL, mimeType: "image/png", sizes: ["256x256"] },
];

/**
 * serverInfo.icons for the WORKER (remote). Uses the worker's own /icon.png
 * (same-origin as /mcp, direct bytes — no 301) so clients that restrict icon URLs
 * to the server's domain accept it.
 */
export const WORKER_SERVER_ICONS = [
  { src: `${WEBSITE_URL}/icon.png`, mimeType: "image/png", sizes: ["256x256"] },
];

// -----------------------------------------------------------------------------
// Playback/reference annotations. Explicit sharing has separate write hints.
// -----------------------------------------------------------------------------

/**
 * The play tools never store compositions; long pieces need create-share-link.
 * They are NOT idempotent: each call
 * instantiates a widget and starts audio, so repeating one with the same
 * arguments has an additional effect on the world. `idempotentHint: true` would
 * invite a client to coalesce or silently retry a call the user can hear.
 */
export const PLAY_TOOL_ANNOTATIONS = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: false,
  openWorldHint: false,
} as const;

/**
 * Play-tool annotations for a given local render mode.
 *
 * `readOnlyHint` was hard-coded `true`, which is a lie in `--render-mode
 * browser`: that mode writes an HTML file under `--output-dir` and shells out to
 * the OS to open it. A client reading the hint may decide the call is safe to
 * make without asking — so the hint has to follow the mode.
 *
 * `html` and `auto` stay read-only on purpose: `html` returns the player as an
 * inline resource block (a pure string build, nothing touched), and `auto`
 * returns text plus a link. Neither writes anything, so marking them
 * non-read-only would just be a different inaccuracy.
 */
export function playToolAnnotations(renderMode: "auto" | "html" | "browser") {
  if (renderMode !== "browser") return PLAY_TOOL_ANNOTATIONS;
  return {
    // Writes a file to disk...
    readOnlyHint: false,
    // ...but only ever a new player page; it destroys nothing.
    destructiveHint: false,
    idempotentHint: false,
    // ...and launches the user's browser, which is squarely "the open world".
    openWorldHint: true,
  } as const;
}

export const GUIDE_TOOL_ANNOTATIONS = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
} as const;

export const SEARCH_TOOL_ANNOTATIONS = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
} as const;

// -----------------------------------------------------------------------------
// CSP _meta for the UI resources
// -----------------------------------------------------------------------------

export const SHEET_CSP: { connectDomains: string[] } = {
  // The General MIDI banks, and the recordings of real instruments (src/sound/recorded.ts).
  connectDomains: ["https://paulrosen.github.io", WEBSITE_URL],
};

export const STRUDEL_CSP: { resourceDomains: string[]; connectDomains: string[] } = {
  // Strudel itself, a script of ours: from our Worker, and from our npm package if that does not answer. Hydra too is at unpkg.
  resourceDomains: [WEBSITE_URL, "https://unpkg.com", "https://cdn.jsdelivr.net"],
  connectDomains: [
    "https://unpkg.com",
    "https://raw.githubusercontent.com",
    "https://cdn.jsdelivr.net",
    "https://felixroos.github.io",
    "https://tidalcycles.github.io",
    // samples('shabda:...') resolves through shabda.ndre.gr, which then serves
    // the audio from cdn.freesound.org. Both are needed or the fetch fails and
    // the sound is never registered (silent layer, no error).
    "https://shabda.ndre.gr",
    "https://cdn.freesound.org",
    // score() plays what sheet music is played with: our recordings, and these where we have none.
    ...SHEET_CSP.connectDomains.filter((domain) => domain !== WEBSITE_URL),
    // say(): spoken lines rendered by our own Worker (GET /tts) and loaded as
    // samples. Our origin only — no third-party TTS is reachable from the widget.
    WEBSITE_URL,
  ],
};

// -----------------------------------------------------------------------------
// UI tool _meta — single source for both transports
// -----------------------------------------------------------------------------

/**
 * `_meta` linking a tool to its ext-apps UI resource.
 *
 * Both spellings are emitted: the nested `ui.resourceUri` of the current spec
 * and the flat legacy `"ui/resourceUri"` some hosts still read. `registerAppTool`
 * from @modelcontextprotocol/ext-apps back-fills whichever is missing, but the
 * Worker calls `registerTool` directly (the ext-apps helper isn't in its bundle),
 * so the pair used to be hand-written in two places and could silently drift.
 * tests/transport-parity.test.ts pins the two transports together.
 */
export function uiToolMeta(resourceUri: string): {
  ui: { resourceUri: string };
  "ui/resourceUri": string;
} {
  return {
    ui: { resourceUri },
    "ui/resourceUri": resourceUri,
  };
}

// -----------------------------------------------------------------------------
// play-sheet-music
// -----------------------------------------------------------------------------

export const PLAY_SHEET_BASE_DESCRIPTION =
  "Write a score in ABC notation and play it as sheet music: a melody, a harmonized piece, a multi-voice " +
  "arrangement or a well-known tune, on any of the 128 General MIDI instruments. Put chord symbols above the notes " +
  "and add a style (rock, jazz, bossa, waltz, folk...) for drums, bass and chords. The user can edit the score in " +
  "the player, change its style and instrument, and download WAV or MIDI. The result confirms the parse; it returns no audio. " +
  "Start with get-music-guide topic 'genres'; 'abc-syntax' and 'instruments' for the rest.";

export const PLAY_SHEET_EXT_APPS_SUFFIX =
  "\n\nThe music player renders inline with interactive playback controls.";

export const PLAY_SHEET_FALLBACK_SUFFIX =
  "\n\nThe music player is delivered as HTML or opened in the browser automatically.";

// -----------------------------------------------------------------------------
// The honest tail — and the click-to-play link that can now replace it
// -----------------------------------------------------------------------------
//
// Neither transport can tell whether the user sees a player, so both play tools
// end on what to do if not: hand over the link where one fits (`attachPlayLink`),
// and else offer to store the piece. Storing needs the user's yes.

export const NO_INLINE_PLAYER_TAIL =
  "If the user sees no player (in a terminal, for example), nothing has played yet, and the piece is too long for a link that carries it: " +
  "offer to store it with create-share-link (30 days, anyone with the link can play it), and do that once they say yes.";

export const NO_INLINE_PLAYER_TAIL_WITH_LINK =
  "If the user sees no player (in a terminal, for example), nothing has played yet: give them the link below, which plays it in the browser.";

/** Prefix of the line carrying the hosted player URL. */
export const PLAY_LINK_PREFIX = "\u25b6 Play in browser: ";

/** `name` of the resource_link block, so clients render a sensible label. */
export const PLAY_LINK_NAME = "Play in browser";

/**
 * Honest confirmation for transports that don't server-side validate ABC (the worker).
 * Deliberately does NOT assert that anything played — a terminal client sees only this
 * text (no widget), so claiming playback would mislead the agent.
 */
const PLAY_SHEET_TAIL = `It renders as an interactive, playable score in MCP-app hosts (e.g. Claude Desktop, claude.ai). ${NO_INLINE_PLAYER_TAIL}`;
export const PLAY_SHEET_NEUTRAL_TEXT = `Sheet music ready. ${PLAY_SHEET_TAIL}`;

/**
 * Stamp a play result with a fresh `_meta.viewUUID` — the ext-apps SDK's
 * "Persisting view state" key. A host may rebuild a widget it scrolled out of
 * view and replay this same result; the widget remembers which views it has
 * autoplayed and renders a replay stopped (src/view-memory.ts). Text-only
 * clients ignore `_meta`.
 */
export function withViewId(
  result: CallToolResult,
  viewUUID: string = crypto.randomUUID(),
): CallToolResult {
  return { ...result, _meta: { ...result._meta, viewUUID } };
}

/**
 * Add the "Tier 3" click-to-play link to a play-tool result.
 *
 * Two content blocks, because clients disagree about what they render: the URL
 * goes into the text (terminals show text and nothing else) *and* as a
 * `resource_link`, which Claude Code and other structured clients turn into an
 * actual link. The honest tail is swapped for its click-the-link variant at the
 * same time, so the result never simultaneously offers a player and says
 * nothing has played.
 *
 * A no-op when there is no URL (nothing fit, or the transport has no host) or
 * when the result is an error — a link to a page that renders broken notation
 * helps nobody.
 *
 * `keepOnError` is the one exception, and it exists for play-live-pattern:
 * broken ABC renders as a broken score, but broken Strudel lands in an EDITABLE
 * REPL, so the link is where the user goes to fix it.
 *
 * A result without the tail (a pattern that fails) gets the link line as a text
 * block of its own, so that the `resource_link` always has something introducing it.
 */
export function attachPlayLink(
  result: CallToolResult,
  // `null` is what buildShareQueryUrl returns for a payload too long to fit in
  // a URL; `undefined` is "this transport had nowhere to host it".
  url: string | null | undefined,
  { keepOnError = false }: { keepOnError?: boolean } = {},
): CallToolResult {
  if (!url || (result.isError && !keepOnError)) return result;

  let linked = false;
  const content = result.content.map((block) => {
    // The tail is not always final, so swap it in place and put the link at the very end.
    if (linked || block.type !== "text" || !block.text.includes(NO_INLINE_PLAYER_TAIL)) {
      return block;
    }
    linked = true;
    const swapped = block.text.replace(
      NO_INLINE_PLAYER_TAIL,
      NO_INLINE_PLAYER_TAIL_WITH_LINK,
    );
    return { ...block, text: `${swapped}\n\n${PLAY_LINK_PREFIX}${url}` };
  });

  return {
    ...result,
    content: [
      ...content,
      // No tail to swap → the link has not been named anywhere yet. Say it in
      // text before handing over a link block on its own.
      ...(linked
        ? []
        : [{ type: "text" as const, text: `${result.isError ? "The code as it is, to mend by hand: " : PLAY_LINK_PREFIX}${url}` }]),
      {
        type: "resource_link" as const,
        uri: url,
        name: PLAY_LINK_NAME,
        mimeType: "text/html",
      },
    ],
  };
}

// -----------------------------------------------------------------------------
// Input bounds
//
// Every free-form field below is bounded. Unbounded strings/arrays are the
// cheapest way to make a server do unbounded work: a multi-megabyte `code` or
// `abcNotation` is parsed, hashed, URL-encoded for the share link, and (on the
// explicit share path) written to KV. These caps bound work per request.
// -----------------------------------------------------------------------------

/** Max entries in a note/chord list for analyze-harmony. */
export const MAX_HARMONY_ITEMS = 64;


// -----------------------------------------------------------------------------
// play-live-pattern
// -----------------------------------------------------------------------------

export const PLAY_LIVE_BASE_DESCRIPTION =
  "Live-code music in Strudel (TidalCycles mini-notation in JavaScript) and play it in a player the user can edit. " +
  "Layer parts with stack(): synths, 71 drum machines, recorded players (violin, horn, upright bass), 128 GM instruments, effects. " +
  "Add .pianoroll() for a live piano roll (or .punchcard()/.scope()/.spectrum(), one per pattern), " +
  "pass `visuals` for a ready-made animation and `theme` for the editor colours. " +
  "Each call creates a NEW player. " +
  "Optional, when you want more (get-strudel-guide topic in brackets): shader backgrounds that follow the music — " +
  "start with `await initHydra()`, lock to the beat with H(pattern), react to the sound with () => a.fft[0] ('hydra'); " +
  "canvases, scenes and spoken lines for music videos and films ('stage', 'film'); " +
  "taps, faders, pads and controls you draw, played by the user; tilt and mic, which follow the phone on the browser " +
  "player (a chat's frame usually blocks them) ('interactive'); complete pieces ('gallery'). To jam back and forth, " +
  "or to change a piece while it plays, pass session: true, then use update-session and get-session.";

export const PLAY_LIVE_EXT_APPS_SUFFIX =
  "\n\nThe Strudel REPL renders inline with an editable code editor, " +
  "visualizations, and playback controls.";

export const PLAY_LIVE_FALLBACK_SUFFIX =
  "\n\nThe Strudel REPL is delivered as HTML or opened in the browser.";


/** The hosted server answers everybody from one place, and runs nobody's pattern there. */
export const PLAY_LIVE_UNVALIDATED_REMOTE =
  "Syntax checked (the JavaScript and every mini-notation string parse); not run on this server, so unknown functions and " +
  "sounds, and what it plays, are unverified here. " +
  "After it plays, the widget reports runtime errors, missing sounds and silence back to you.";

/** Where the pattern actually plays — the one sentence every branch ends on. */
const PLAY_LIVE_PLAYBACK_TAIL =
  "It plays in the chat's editable player (Claude Desktop, claude.ai and other MCP-app hosts), which reports into the " +
  "model context whether it plays, failed or stays silent; read that (claude.ai: read_widget_context) before saying " +
  `it played. ${NO_INLINE_PLAYER_TAIL}`;

/** An answer without what only holds where the player is in the chat: --render-mode browser and html hand it over themselves. */
export const outOfChat = (result: CallToolResult): CallToolResult => ({
  ...result,
  content: result.content.map((block) => (block.type === "text" ? { ...block, text: [PLAY_LIVE_PLAYBACK_TAIL, PLAY_SHEET_TAIL].reduce((left, says) => left.replace(says, ""), block.text).trim() } : block)),
});

/** What a model calls something that has another name here. The two play tools differ in the tempo. */
const MEANT: Record<string, string> = { bpm: "tempo", tempo: "bpm", instruments: "instrument" };
/** A play tool that says what it has no place for. Dropped in silence, a tempo under another name plays at the wrong one. */
export const answering = <S extends z.ZodObject>(schema: S, handler: (args: z.infer<S>) => Promise<CallToolResult>) => async (given: Record<string, unknown>): Promise<CallToolResult> => {
  const has = (name: string) => Object.hasOwn(schema.shape, name), strays = Object.keys(given).filter((name) => !has(name)).slice(0, 4);
  const result = await handler(Object.fromEntries(Object.entries(given).filter(([name]) => has(name))) as z.infer<S>);
  if (!strays.length) return result;
  const says = strays.map((name) => { const meant = Object.hasOwn(MEANT, name) ? MEANT[name]! : ""; return `${quoted(name, 40)}${has(meant) ? ` (here it is ${meant})` : ""}`; });
  return { ...result, content: [...result.content, { type: "text", text: `Left out, because this tool has no such argument: ${says.join(", ")}.` }] };
};

/**
 * What the `visuals` / `theme` parameters will do. The preset is folded into
 * the code by the WIDGET (applyVisualPreset), after validation, so nothing in
 * the reading can vouch for it — say so, or a terminal client that passed
 * visuals: "hydra-kaleid" cannot tell whether the parameter did anything.
 */
function presetNotes(args: { visuals?: string; theme?: string }): string[] {
  const notes: string[] = [];
  if (args.visuals && args.visuals !== "none") {
    notes.push(
      `Visual preset ${args.visuals}: applied in the widget on top of the code above` +
        (args.visuals.startsWith("hydra-") ? " (skipped for viewers who prefer reduced motion)." : "."),
    );
  }
  if (args.theme) notes.push(`Theme: ${args.theme}.`);
  return notes;
}

/** Characters. Whatever a pattern contains, an answer about it ends here. */
const MOST_ANSWER = 7000;

/** What is known to be silent, or not to run, in a pattern that evaluates. */
export function validationWarnings(v: StrudelValidation): string[] {
  const warnings: string[] = [];
  // With a reading it only begins later, and the form says when.
  if (!v.unread && v.eventsPerCycle === 0 && !v.reading?.startsWith("Read from")) {
    warnings.push(
      "Silent: nothing begins in the first 4 cycles. The LAST expression is what plays, so the pattern goes after setcps(), all() and declarations.",
    );
  }
  if (v.unregistered?.length) {
    const says = v.unregistered.map((name) => (v.instead?.[name] ? `${theirs(name, 40)} (use ${v.instead[name]})` : theirs(name, 40)));
    warnings.push(`Silent, because the player has no such sound: ${several(says)}. Only samples() can add one.`);
  }
  if (v.unknownChords?.length) {
    const says = v.unknownChords.map((name) => { const known = irealChordSymbol(name); return known && known !== name ? `${theirs(name, 24)} (write ${theirs(known, 24)})` : theirs(name, 24); });
    warnings.push(`Silent, because Strudel does not know the chord: ${several(says)}.`);
  }
  if (v.idleSum) {
    warnings.push('No effect: a bare number added to, or multiplied with, a pattern of notes or sounds, as in note("c3").add(12). Name what it is for: .add(note(12)), .add(n(2)), .mul(gain(.5)).');
  }
  for (const warning of (v.warnings ?? []).slice(0, 8).map((w) => oneLine(w, 300))) {
    // What a score has wrong is said in full where it was read (src/score/check.ts).
    warnings.push(warning.startsWith("score(") ? warning : `${warning} — the music still plays, but that visual or reaction won't.`);
  }
  if (v.sampleUrls?.length) warnings.push("samples() loads sounds of its own: their names are not checked here.");
  if (v.missed && !v.unread) warnings.push(`It asked for ${quoted(v.missed, 60)}, which a browser has and this reader has not: in the player it may play something else than what is said here.`);
  if (v.usesHydra) warnings.push("The Hydra shader is not run here, so a mistake in it only shows in the player.");
  return warnings;
}

/** For a pattern that nothing is known to be wrong with, and that could not be read. */
const unreadNote = (why: string): string =>
  `It could not be read here: ${why}. So nothing is known yet of whether it runs and what it plays. After it plays, the widget reports errors, missing sounds and silence back to you.`;

/**
 * Build the play-live-pattern tool result.
 *
 * With no `validation` the wording is deliberately non-asserting: the REPL
 * evaluates the code client-side, so a server that has not run it cannot claim
 * it works. Pass a `validation` (see src/shared/strudel-validate.ts) and the
 * result can say what the pattern actually does — which for a text-only client
 * is the only feedback there is.
 */
export function buildPlayLiveResult(
  args: { code: string; title?: string; visuals?: string; theme?: string },
  validation?: StrudelValidation,
  /**
   * Why no validation ran, when a transport cannot run one at all. A complete
   * sentence or two; rendered on its own line, like a validation warning.
   */
  unvalidatedNote?: string,
): CallToolResult {
  const label = args.title ? `${quoted(args.title, 120)} — ` : "";

  if (!validation) {
    const text = unvalidatedNote
      ? [`${label}Strudel pattern ready.`, unvalidatedNote, PLAY_LIVE_PLAYBACK_TAIL].join(
          "\n",
        )
      : `${label}Strudel pattern ready. ${PLAY_LIVE_PLAYBACK_TAIL}`;
    return { content: [{ type: "text", text }] };
  }

  if (!validation.ok) {
    const { message = "unknown error", line, column, ours } = validation.error ?? {};
    // Acorn puts the position on the error object; V8 puts it in the message.
    // Append it only when it isn't already there.
    const at =
      line !== undefined && !/\(\d+:\d+\)\s*$/.test(message)
        ? ` (${line}:${column ?? 0})`
        : "";
    return {
      isError: true,
      content: [
        {
          type: "text",
          text:
            `${label}Strudel pattern failed to evaluate: ${thrown({ message, ours })}${at}. ` +
            "Nothing will play until it is fixed: mend it and send it again.",
        },
      ],
    };
  }

  // What nobody will hear comes first: after "the code runs" it would be read past.
  const warnings = validationWarnings(validation), silent = warnings.filter((w) => w.startsWith("Silent")), others = warnings.filter((w) => !w.startsWith("Silent"));
  const runs = `${label}Strudel pattern ready; the code runs${silent.length ? `, but ${silent.some((w) => w.startsWith("Silent:")) ? "nothing" : "not all"} of it is heard.\n${silent.join("\n")}\n` : ". "}${validation.reading ?? ""}`.trim();
  const text = [
    held([validation.unread ? [`${label}Strudel pattern ready.`, unreadNote(validation.unread), ...silent].join("\n") : runs, ...others, ...presetNotes(args)].join("\n"), MOST_ANSWER),
    PLAY_LIVE_PLAYBACK_TAIL,
  ].join("\n");
  return { content: [{ type: "text", text }] };
}

// -----------------------------------------------------------------------------
// get-music-guide / get-strudel-guide descriptions
// -----------------------------------------------------------------------------

export const GET_MUSIC_GUIDE_DESCRIPTION =
  "Reference for ABC sheet music. Topics: genres (complete templates: jazz, blues, folk, rock, bossa, " +
  "a 3/4 minuet, a lullaby), styles (what each accompaniment preset does), instruments (GM list + combos), " +
  "drums (patterns + percussion notes), abc-syntax (notation reference), arrangements (multi-voice patterns), " +
  "midi-directives (%%MIDI reference).";

export const GET_MUSIC_GUIDE_TOPIC_DESCRIPTION =
  "Reference topic. Start with 'genres' for complete examples, 'styles' to understand presets, or 'instruments' for the full instrument list.";

export const GET_STRUDEL_GUIDE_DESCRIPTION =
  "How to make good music with Strudel. " +
  "Music: genres (20 styles, 12 with a whole piece), craft (groove, tune, build-up, form, mix), " +
  "patterns (what to reach for), sounds (synth recipes, recorded players, drum machines), effects, mini-notation, " +
  "tips (what fails silently, tempo), advanced (samples, wavetables, voicings). " +
  "Visuals: visuals (draw methods, presets, themes), hydra (shader backgrounds, H(pattern), the audio-reactive a.fft). " +
  "Optional modules — the code is real browser JavaScript: stage (your own canvases, onFrame/onEvent/onTap, say), " +
  "film (scenes on bars, text, narration), interactive (taps into notes, faders/pads/xy, tilt/mic, " +
  "remember() for controls you draw, live sessions), " +
  "debugging (what the player reports back), gallery (complete pieces, mostly to watch or play with).";

export const GET_STRUDEL_GUIDE_TOPIC_DESCRIPTION =
  "Start with 'genres', then its `piece` nearest to what was asked; 'craft' before anything longer than a loop. " +
  "'visuals' for draw methods and presets, 'hydra' for shader backgrounds. For a music video or film: 'craft', 'stage', 'film', then gallery piece " +
  "'first-light'. For taps, controls, a drawn grid or a jam: 'interactive' alone (take only the sections you need), " +
  "then gallery piece 'weather-machine' or 'trade-a-beat'.";

export const getStrudelGuideInputSchema = z.object({
  topic: z.enum(STRUDEL_GUIDE_TOPICS).describe(GET_STRUDEL_GUIDE_TOPIC_DESCRIPTION),
  piece: z
    .enum([...STYLE_IDS, ...GALLERY_IDS] as [string, ...string[]])
    .optional()
    .describe("The complete code of one piece: a style from topic 'genres', or one that topic 'gallery' lists."),
});

/** get-strudel-guide, both transports. */
export function buildStrudelGuideResult({
  topic,
  piece,
}: z.infer<typeof getStrudelGuideInputSchema>): CallToolResult {
  const style = STRUDEL_STYLES.find((s) => s.id === piece);
  if (style) return { content: [{ type: "text", text: `# ${style.title}: a whole piece\n\nIt runs as it is. Take over how it is built, and write your own notes.\n\n${style.code}` }] };
  if (piece) {
    const found = STRUDEL_GALLERY.find((p) => p.id === piece)!;
    const text =
      `# ${found.title} (gallery: ${found.id})\n\n${found.summary}\nTeaches: ${found.teaches.join("; ")}\n\n` +
      `Pass this to play-live-pattern as-is, or take it apart. It runs as written.\n\n${found.code}`;
    return { content: [{ type: "text", text }] };
  }
  return { content: [{ type: "text", text: STRUDEL_GUIDES[topic] }] };
}

// -----------------------------------------------------------------------------
// search-music-docs
// -----------------------------------------------------------------------------

export const SEARCH_DOCS_DESCRIPTION =
  "Search Strudel's whole function reference, in the version this player has, and our how-tos. Ask by name " +
  "(duckorbit) or by what should happen (the kick pushes the bass down): what it takes, code that runs, and " +
  "whether it does anything here. For ABC notation use get-music-guide, which says exactly what this player plays.";

/** Max query length accepted (code points). */
export const SEARCH_DOCS_MAX_QUERY = 500;

export const searchDocsInputSchema = z.object({
  query: z
    .string()
    .max(SEARCH_DOCS_MAX_QUERY)
    .describe("What you want to know, in English. Good: 'arpeggiate a chord', 'swingBy arguments'. Bad: 'effects', 'help'."),
});

export const searchMusicDocs = (query: string): CallToolResult => ({ content: [{ type: "text", text: searchStrudel(query) }] });

// -----------------------------------------------------------------------------
// analyze-harmony — music theory helper (no UI, pure computation)
// -----------------------------------------------------------------------------

export const ANALYZE_HARMONY_ANNOTATIONS = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
} as const;

export const ANALYZE_HARMONY_DESCRIPTION =
  "Music theory helper: name a chord from notes, guess the key, get a progression, " +
  "or list what fits a key. Returns both the ABC chord-symbol spelling (for play-sheet-music) " +
  "and the Strudel form (for play-live-pattern). " +
  "Tasks: detect-chord (notes -> chord name + what to play next), " +
  "detect-key (notes or chords -> best key + diatonic chords), " +
  "suggest-progression (key [+ romanNumerals] -> chord symbols), " +
  "scale-for-chord (chords -> the scale to improvise over each), " +
  "key-chords (key -> every diatonic triad, seventh, and chord scale). " +
  "Use it before writing chord symbols for a style preset, or to check a harmonization.";

export const analyzeHarmonyInputSchema = z.object({
  task: z
    .enum(HARMONY_TASKS)
    .describe(
      "What to work out. detect-chord needs notes; detect-key needs notes or chords; scale-for-chord needs chords; " +
        "suggest-progression/key-chords need a key.",
    ),
  notes: z
    .array(z.string())
    .max(MAX_HARMONY_ITEMS)
    .optional()
    .describe('Note names, e.g. ["c4","e4","g4","b4"] or ["C","Eb","G"]. For detect-chord/detect-key.'),
  chords: z
    .array(z.string())
    .max(MAX_HARMONY_ITEMS)
    .optional()
    .describe('Chord symbols, e.g. ["Dm7","G7","Cmaj7"]. For detect-key/scale-for-chord.'),
  key: z
    .string()
    .optional()
    .describe('Key, e.g. "C", "A minor", "F# major". For suggest-progression/key-chords.'),
  romanNumerals: z
    .array(z.string())
    .max(MAX_HARMONY_ITEMS)
    .optional()
    .describe(
      'Roman numerals to render in the key, e.g. ["ii7","V7","Imaj7"] or ["I","V","vi","IV"]. ' +
        "Optional for suggest-progression — omit it to get common progressions instead.",
    ),
});

/** Shared handler: identical text on both transports, never throws. */
export function buildAnalyzeHarmonyResult(
  args: z.infer<typeof analyzeHarmonyInputSchema>,
): CallToolResult {
  const result = analyzeHarmonyResult(args);
  return {
    ...(result.ok ? {} : { isError: true }),
    content: [{ type: "text", text: result.text }],
  };
}

// -----------------------------------------------------------------------------
// convert-abc-to-strudel — bridge scored composition into live performance
// -----------------------------------------------------------------------------

export const CONVERT_ABC_ANNOTATIONS = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
} as const;

export const CONVERT_ABC_DESCRIPTION =
  "Turn an ABC tune into Strudel so a scored piece can be remixed live: every voice on a line of its own, with the " +
  "instrument it has in the score, and the chord symbols as a layer below. Returns code that runs, for play-live-pattern: " +
  "one [...] per bar inside note(\"<...>\"), setcps() from Q:, @ weights for lengths, ~ for rests. Lists what was lost " +
  "(grace notes, dynamics, repeats, lyrics, tempo changes, a short last bar, ABC's own accompaniment).";

export const convertAbcInputSchema = z.object({
  abcNotation: z
    .string()
    .max(MAX_SOURCE_CHARS)
    .describe("ABC notation to convert (the same string you'd pass to play-sheet-music)."),
  voice: z
    .number()
    .int()
    .min(1)
    .optional()
    .describe(
      "Only this voice, counted from 1 across all staves. Leave it out for the whole tune.",
    ),
  sound: z
    .string()
    .optional()
    .describe(
      `Strudel sound for the first line (defaults to the tune's %%MIDI program, else "${DEFAULT_STRUDEL_SOUND}"). ` +
        "Use a GM soundfont name like gm_flute or gm_epiano1 — see get-strudel-guide topic 'sounds'.",
    ),
});

export async function buildConvertAbcResult(args: AbcToStrudelArgs, readAbc: SharedCapabilityHooks["readAbc"]): Promise<CallToolResult> {
  const result = await Promise.resolve(readAbc(args.abcNotation ?? "")).then(
    (score) => convertAbcToStrudel(args, score),
    (error: Error) => ({ ok: false as const, error: error.message }),
  );
  if (!result.ok) {
    return {
      isError: true,
      content: [
        {
          type: "text",
          text: `${result.error}\n\nTip: use get-music-guide("abc-syntax") for notation reference.`,
        },
      ],
    };
  }
  return { content: [{ type: "text", text: result.text }] };
}

// -----------------------------------------------------------------------------
// Prompts — slash-command / menu entry points (user-controlled primitive)
//
// Shared by both transports. Handlers are pure message builders (no side
// effects), templated to scaffold the right tool-call flow for the model while
// giving humans a discoverable starting point.
// -----------------------------------------------------------------------------

type PromptResult = {
  messages: { role: "user"; content: { type: "text"; text: string } }[];
};

function userText(text: string): PromptResult {
  return { messages: [{ role: "user", content: { type: "text", text } }] };
}

interface PromptDef {
  name: string;
  config: {
    title: string;
    description: string;
    argsSchema: Record<string, z.ZodTypeAny>;
  };
  build: (args: Record<string, string | undefined>) => PromptResult;
}

export const MUSIC_PROMPTS: PromptDef[] = [
  {
    name: "compose-beat",
    config: {
      title: "Compose a beat",
      description:
        "Generate and play a Strudel live-coding pattern in a given genre.",
      argsSchema: {
        genre: z
          .string()
          .describe(
            "Genre, e.g. techno, house, dnb, lofi, ambient, synthwave, jazz",
          ),
        mood: z
          .string()
          .optional()
          .describe("Optional vibe, e.g. dark, dreamy, energetic, chill"),
      },
    },
    build: (args) =>
      userText(
        `Compose a ${args.mood ? `${args.mood} ` : ""}${args.genre ?? "lofi"} pattern and play it with the play-live-pattern tool. ` +
          `First call get-strudel-guide with topic "genres" for a working ${args.genre ?? "lofi"} template, then adapt it — ` +
          `use stack() to layer drums, bass, and melody, and set a fitting tempo with setcps(). ` +
          `Give it something to look at: the quickest reliable route is visuals: "hydra-wash" (or hydra-pulse for beats) plus a matching theme — ` +
          `for a hand-written or audio-reactive shader, fetch get-strudel-guide topic "hydra" instead.`,
      ),
  },
  {
    name: "harmonize-melody",
    config: {
      title: "Harmonize a melody",
      description:
        "Add chords/accompaniment to an ABC melody and play it as sheet music.",
      argsSchema: {
        melody: z.string().describe("ABC notation of the melody to harmonize"),
        style: z
          .string()
          .optional()
          .describe(
            "Optional accompaniment style: rock, jazz, bossa, waltz, march, reggae, folk, classical",
          ),
      },
    },
    build: (args) =>
      userText(
        `Harmonize this melody by adding chord symbols (e.g. "C", "Am7") above the notes` +
          `${args.style ? ` and applying the "${args.style}" accompaniment style` : ""}, ` +
          `then play it with the play-sheet-music tool. If unsure which chords fit, call get-music-guide with topic "genres" for examples.\n\n` +
          `Melody (ABC):\n\`\`\`\n${args.melody ?? "X:1\nK:C\nCDEF GABc|"}\n\`\`\``,
      ),
  },
  {
    name: "arrange-tune",
    config: {
      title: "Arrange a tune",
      description:
        "Turn a melody or musical idea into a fuller multi-voice arrangement and play it.",
      argsSchema: {
        tune: z
          .string()
          .describe(
            "ABC notation, or a text description of the tune/idea to arrange",
          ),
        instrumentation: z
          .string()
          .optional()
          .describe(
            "Optional desired instruments/voices, e.g. 'flute + cello + piano'",
          ),
      },
    },
    build: (args) =>
      userText(
        `Arrange this into a fuller multi-voice piece${args.instrumentation ? ` for ${args.instrumentation}` : ""} ` +
          `and play it with the play-sheet-music tool. Add complementary voices (bass line, inner harmony), include chord symbols, ` +
          `and consider an accompaniment style. Call get-music-guide with topic "arrangements" for multi-voice ABC patterns if needed.\n\n` +
          `Starting point:\n\`\`\`\n${args.tune ?? "(describe or paste a melody)"}\n\`\`\``,
      ),
  },
];

/**
 * Register the music prompts on a server. Method syntax (not an arrow property)
 * keeps the param bivariant so it accepts both transports' separately-bundled
 * McpServer types.
 */
export function registerMusicPrompts(server: {
  registerPrompt(name: string, config: unknown, cb: unknown): unknown;
}): void {
  for (const p of MUSIC_PROMPTS) {
    server.registerPrompt(
      p.name,
      p.config,
      (args: Record<string, string | undefined>) => p.build(args),
    );
  }
}

// -----------------------------------------------------------------------------
// Shared transport registration — prompts, tools, guides, and UI resources
// -----------------------------------------------------------------------------

export const EXT_APPS_MIME = "text/html;profile=mcp-app" as const;

export interface SharedCapabilityServer {
  server: { registerCapabilities(capabilities: unknown): void };
  registerPrompt(name: string, config: unknown, cb: unknown): unknown;
  registerTool(name: string, config: unknown, cb: unknown): unknown;
  registerResource(name: string, uriOrTemplate: unknown, metadata: unknown, readCallback: unknown): unknown;
}

export interface SharedCapabilityHooks {
  createShare: (payload: SharePayload) => Promise<string>;
  /** The one reading of ABC. Where a hang would cost more than a request, it comes with a time limit. */
  readAbc: (abc: string) => Score | Promise<Score>;
  readSheetHtml: () => Promise<string> | string;
  readStrudelHtml: () => Promise<string> | string;
  strudelCsp?: { resourceDomains: string[]; connectDomains: string[] };
}

/**
 * Register the capabilities shared identically by both transports (local stdio/HTTP
 * and the Cloudflare Worker): UI extension advertisement, prompts, the 6 non-play
 * tools, all 22 guide resources, and all 6 UI resources/templates.
 */
export function registerSharedCapabilities(
  server: SharedCapabilityServer,
  hooks: SharedCapabilityHooks,
): void {
  advertiseUiExtension(server.server);
  registerMusicPrompts(server);

  server.registerTool(
    "create-share-link",
    {
      title: "Create Music Share Link",
      description: CREATE_SHARE_DESCRIPTION,
      inputSchema: createShareInputSchema,
      annotations: CREATE_SHARE_ANNOTATIONS,
    },
    (args: z.infer<typeof createShareInputSchema>) =>
      createShareResult(args, hooks.createShare),
  );

  server.registerTool(
    "get-music-guide",
    {
      title: "Music Reference Guide",
      description: GET_MUSIC_GUIDE_DESCRIPTION,
      inputSchema: z.object({
        topic: z
          .enum(ABC_GUIDE_TOPICS)
          .describe(GET_MUSIC_GUIDE_TOPIC_DESCRIPTION),
      }),
      annotations: GUIDE_TOOL_ANNOTATIONS,
    },
    async ({ topic }: { topic: (typeof ABC_GUIDE_TOPICS)[number] }): Promise<CallToolResult> => ({
      content: [{ type: "text", text: ABC_GUIDES[topic] }],
    }),
  );

  server.registerTool(
    "get-strudel-guide",
    {
      title: "Strudel Reference Guide",
      description: GET_STRUDEL_GUIDE_DESCRIPTION,
      inputSchema: getStrudelGuideInputSchema,
      annotations: GUIDE_TOOL_ANNOTATIONS,
    },
    async (args: z.infer<typeof getStrudelGuideInputSchema>) =>
      buildStrudelGuideResult(args),
  );

  server.registerTool(
    "search-music-docs",
    {
      title: "Search Music Documentation",
      description: SEARCH_DOCS_DESCRIPTION,
      inputSchema: searchDocsInputSchema,
      annotations: SEARCH_TOOL_ANNOTATIONS,
    },
    async ({ query }: z.infer<typeof searchDocsInputSchema>) =>
      searchMusicDocs(query),
  );

  server.registerTool(
    "analyze-harmony",
    {
      title: "Analyze Harmony",
      description: ANALYZE_HARMONY_DESCRIPTION,
      inputSchema: analyzeHarmonyInputSchema,
      annotations: ANALYZE_HARMONY_ANNOTATIONS,
    },
    async (args: z.infer<typeof analyzeHarmonyInputSchema>) =>
      buildAnalyzeHarmonyResult(args),
  );

  server.registerTool(
    "convert-abc-to-strudel",
    {
      title: "Convert ABC to Strudel",
      description: CONVERT_ABC_DESCRIPTION,
      inputSchema: convertAbcInputSchema,
      annotations: CONVERT_ABC_ANNOTATIONS,
    },
    async (args: AbcToStrudelArgs) =>
      buildConvertAbcResult(args, hooks.readAbc),
  );

  for (const topic of ABC_GUIDE_TOPICS) {
    const uri = `music://guide/${topic}`;
    server.registerResource(
      `Music Guide: ${topic}`,
      uri,
      { mimeType: "text/plain", description: `Music reference: ${topic}` },
      async () => ({
        contents: [{ uri, mimeType: "text/plain" as const, text: ABC_GUIDES[topic] }],
      }),
    );
  }

  for (const topic of STRUDEL_GUIDE_TOPICS) {
    const uri = `music://strudel-guide/${topic}`;
    server.registerResource(
      `Strudel Guide: ${topic}`,
      uri,
      { mimeType: "text/plain", description: `Strudel reference: ${topic}` },
      async () => ({
        contents: [{ uri, mimeType: "text/plain" as const, text: STRUDEL_GUIDES[topic] }],
      }),
    );
  }

  // The players stand on the conversation itself: no box around them.
  const sheetMeta = () => ({ ui: { csp: { ...SHEET_CSP }, prefersBorder: false } });
  const strudelCsp = hooks.strudelCsp ?? STRUDEL_CSP;
  const strudelMeta = () => ({ ui: { csp: { ...strudelCsp }, prefersBorder: false } });

  server.registerResource(
    "sheet-music-any-version",
    new ResourceTemplate(SHEET_RESOURCE_TEMPLATE, { list: undefined }),
    { mimeType: EXT_APPS_MIME, description: "Sheet Music Viewer UI (any release's URI)" },
    async (uri: URL, { version }: { version?: string | string[] }) => {
      if (!isReleaseVersion(version)) throw new Error(`Resource ${uri.href} not found`);
      return {
        contents: [{
          uri: uri.href,
          mimeType: EXT_APPS_MIME,
          text: await hooks.readSheetHtml(),
          _meta: sheetMeta(),
        }],
      };
    },
  );
  for (const uri of [SHEET_RESOURCE_URI, LEGACY_SHEET_RESOURCE_URI]) {
    server.registerResource(
      uri,
      uri,
      { mimeType: EXT_APPS_MIME, description: "Sheet Music Viewer UI" },
      async () => ({
        contents: [{
          uri,
          mimeType: EXT_APPS_MIME,
          text: await hooks.readSheetHtml(),
          _meta: sheetMeta(),
        }],
      }),
    );
  }

  server.registerResource(
    "strudel-any-version",
    new ResourceTemplate(STRUDEL_RESOURCE_TEMPLATE, { list: undefined }),
    { mimeType: EXT_APPS_MIME, description: "Strudel Live Pattern REPL (any release's URI)" },
    async (uri: URL, { version }: { version?: string | string[] }) => {
      if (!isReleaseVersion(version)) throw new Error(`Resource ${uri.href} not found`);
      return {
        contents: [{
          uri: uri.href,
          mimeType: EXT_APPS_MIME,
          text: await hooks.readStrudelHtml(),
          _meta: strudelMeta(),
        }],
      };
    },
  );
  for (const uri of [STRUDEL_RESOURCE_URI, LEGACY_STRUDEL_RESOURCE_URI]) {
    server.registerResource(
      uri,
      uri,
      { mimeType: EXT_APPS_MIME, description: "Strudel Live Pattern REPL" },
      async () => ({
        contents: [{
          uri,
          mimeType: EXT_APPS_MIME,
          text: await hooks.readStrudelHtml(),
          _meta: strudelMeta(),
        }],
      }),
    );
  }
}
