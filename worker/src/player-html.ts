// =============================================================================
// Hosted Player & Share HTML Page Builders ("Tier 3" — a URL that actually plays)
//
// Hosts without ext-apps (Claude Code, CLIs, mobile web, anything hitting this
// Worker from a terminal) never render the widget, so a play tool used to end
// at "nothing has played yet". These builders serve the players themselves,
// hosted by a page of ours (src/share-host.ts), and the tool results link to them.
//
// Playback only returns stateless links for short pieces. Persistent links are
// created explicitly by create-share-link or POST /share, never by playback.
// =============================================================================

// Bundled ext-apps HTML (wrangler imports as text via rules config)
import sheetMusicHtml from "../../dist/mcp-app.html";
import privacyHtml from "../../dist/privacy.html";
import shareHostHtml from "../../dist/share-host.html";
import strudelHtml from "../../dist/strudel-app.html";
import { STAGE_FIGURES_FILE } from "../../src/generated/stage-figures-file.js";
import { STRUDEL_FILE } from "../../src/generated/strudel-file.js";
import { fnv1a32, safeJsonForScript } from "../../src/shared/safe-json.js";
import {
  ShareParamError,
  buildPlayerCsp,
  type ScoreShareArgs,
  type SharePayload,
} from "../../src/shared/share-url.js";
import { injectTempo } from "../../src/shared/tempo.js";
import { SHEET_CSP, STRUDEL_CSP, WEBSITE_URL } from "../../src/mcp/tool-defs.js";
import { PAPER_CSP, withOrigin, type Env } from "./env.js";

export { sheetMusicHtml, strudelHtml };

// =============================================================================
// Widget build identity
// =============================================================================
//
// The worker inlines dist/mcp-app.html and dist/strudel-app.html at BUILD time,
// so a deploy that skipped `bun run build` serves stale widgets while VERSION
// still reads current. /health therefore reports a fingerprint of the HTML that
// is actually bundled, letting a stale deploy be spotted from outside.
//
// FNV-1a: a few lines, synchronous (crypto.subtle is async and can't run at
// module scope), and identity is all that's wanted here — not collision
// resistance against an adversary.

function widgetFingerprint(html: string): string {
  return `${fnv1a32(html)}-${html.length}`;
}

/** The sheet player for a chat, which fetches Stage figures from the Worker that hands it out: a lab has a file of its own. */
export const sheetFrom = (origin: string): string =>
  sheetMusicHtml.replaceAll(`${WEBSITE_URL}/engine/`, () => `${origin}/engine/`);

/** The live player for a chat, which fetches Strudel from the Worker that hands it out: a lab has a file of its own. */
export const strudelFrom = (origin: string): string =>
  strudelHtml.replaceAll(`${WEBSITE_URL}/engine/`, () => `${origin}/engine/`);

export const WIDGET_BUILD = {
  abc: widgetFingerprint(sheetMusicHtml),
  strudel: widgetFingerprint(strudelHtml),
  /** The file that the live player asks for: /engine/<this> must answer after a deploy. */
  engine: STRUDEL_FILE,
  /** The Stage figures pack that both widgets ask for: /engine/<this> must answer after a deploy. */
  stageFigures: STAGE_FIGURES_FILE,
} as const;

// =============================================================================
// Hosted Player & Widget Frame Responses
// =============================================================================

/** Response headers shared by every hosted player page. */
function playerResponse(html: string, csp: string): Response {
  return new Response(html, {
    status: 200,
    headers: {
      "content-type": "text/html; charset=utf-8",
      "content-security-policy": csp,
      // A share link is somebody's scratch pattern, not a page to index.
      "x-robots-tag": "noindex, nofollow",
      "referrer-policy": "no-referrer",
      "x-content-type-options": "nosniff",
      // Content-addressed, or fully self-describing — safe to cache.
      "cache-control": "public, max-age=3600",
    },
  });
}

export const renderSharePayload = (payload: SharePayload, url: URL): Response =>
  payload.kind === "score"
    ? renderFullScorePlayer(payload.args)
    : renderFullPlayer(payload.args, url);

/** The share page only frames our widget and talks to nothing itself. */
const SHARE_HOST_CSP = [
  "default-src 'none'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "font-src data:",
  "connect-src 'self'",
  "frame-src 'self'",
  "frame-ancestors 'none'",
  "base-uri 'none'",
  "form-action 'none'",
].join("; ");

/** The widget's own CSP, as a host derives it from _meta.ui.csp — framed only by our page. */
export function widgetPageCsp(origin: string): string {
  return buildPlayerCsp(
    {
      resourceDomains: STRUDEL_CSP.resourceDomains,
      connectDomains: withOrigin(STRUDEL_CSP.connectDomains, origin),
    },
    { dataScripts: true, frameAncestors: "'self'" },
  );
}

/** The sheet widget's CSP, from SHEET_CSP: its Stage figures pack and its recorded sounds. */
export function sheetWidgetPageCsp(origin: string): string {
  return buildPlayerCsp(
    {
      resourceDomains: SHEET_CSP.resourceDomains,
      connectDomains: withOrigin(SHEET_CSP.connectDomains, origin),
    },
    { frameAncestors: "'self'" },
  );
}

export const SHEET_WIDGET_CSP = sheetWidgetPageCsp(WEBSITE_URL);

/** A widget page for the full player to frame (same origin). */
export function widgetResponse(html: string, csp: string): Response {
  return new Response(html, {
    headers: {
      "content-type": "text/html; charset=utf-8",
      "content-security-policy": csp,
      "x-robots-tag": "noindex, nofollow",
      "referrer-policy": "no-referrer",
      "x-content-type-options": "nosniff",
      "cache-control": "public, max-age=300",
    },
  });
}

export interface FullPlayerInit {
  /** Absent = "play". */
  kind?: "play" | "score";
  code?: string;
  score?: ScoreShareArgs;
  title?: string;
  bpm?: number;
  session?: { id: string; origin: string; rev?: number };
  widget: string;
  /** `?watch`: the stage alone — code hidden, one tap to start (Strudel only). */
  watch?: boolean;
}

export function fullPlayerHtml(init: FullPlayerInit): string {
  return shareHostHtml.replace("__SHARE_INIT__", () => safeJsonForScript(init));
}

function renderFullPlayer(
  args: { code: string; title?: string; bpm?: number; visuals?: string },
  url: URL,
  session?: { id: string; origin: string; rev?: number },
): Response {
  // The widget's own tempo policy (src/shared/tempo.ts), applied once here so the code the page shows is
  // the code that plays. A pattern that owns its setcps leaves the bpm for the
  // widget to apply at runtime.
  const tempo = typeof args.bpm === "number" ? injectTempo(args.code, args.bpm) : null;
  const runtimeBpm = tempo?.left ? args.bpm : undefined;
  const html = fullPlayerHtml({
    code: tempo ? tempo.code : args.code,
    ...(args.title ? { title: args.title } : {}),
    ...(runtimeBpm !== undefined ? { bpm: runtimeBpm } : {}),
    ...(args.visuals ? { visuals: args.visuals } : {}),
    ...(session ? { session } : {}),
    widget: "/widget/strudel",
    ...(url.searchParams.has("watch") ? { watch: true } : {}),
  });
  const res = playerResponse(html, SHARE_HOST_CSP);
  // A session page shows whatever the session plays now: never cache it.
  if (session) res.headers.set("cache-control", "no-store");
  return res;
}

/**
 * A score's full player: the sheet widget framed from /widget/sheet. Its
 * arguments go to the widget as play-sheet-music's, so it applies tempo,
 * style, swing and transpose exactly as it does for a tool call.
 */
function renderFullScorePlayer(args: ScoreShareArgs): Response {
  const { title, ...score } = args;
  const html = fullPlayerHtml({
    kind: "score",
    // JSON drops the absent options; the title travels on its own, as for a pattern.
    score,
    ...(title ? { title } : {}),
    widget: "/widget/sheet",
  });
  return playerResponse(html, SHARE_HOST_CSP);
}

/** Placeholder for a session page that has nothing to show yet. */
const SESSION_WAITING_CODE =
  "// This live session has no pattern yet.\n// It loads the next one Claude sends, or the code the performer runs.\nsilence";

export async function renderSessionPage(env: Env, url: URL, id: string): Promise<Response> {
  if (!env.JAM) return new Response("Live sessions are not available here.", { status: 503 });
  const res = await env.JAM.get(env.JAM.idFromName(id)).fetch("https://session/current");
  if (res.status === 404 || res.status === 410) {
    return new Response(
      res.status === 410
        ? "The listener ended this live session."
        : "This live session has ended (sessions close after 2 hours idle).",
      {
        status: res.status,
        headers: { "content-type": "text/plain; charset=utf-8", "x-robots-tag": "noindex" },
      },
    );
  }
  const current =
    res.status === 200
      ? ((await res.json()) as { code?: string; rev?: number; bpm?: number; visuals?: string })
      : {};
  return renderFullPlayer(
    typeof current.code === "string" && current.code.trim()
      ? { code: current.code, bpm: current.bpm, visuals: current.visuals }
      : { code: SESSION_WAITING_CODE },
    url,
    // The page already shows rev N (or a newer edit): the player must not
    // re-apply an older update over it (Codex review).
    { id, origin: url.origin, rev: typeof current.rev === "number" ? current.rev : 0 },
  );
}

/** What somebody sees whose link has no piece behind it: why, and the way to the front page. */
export function noPiece(why: string, status: number): Response {
  const page = privacyHtml
    .replace(/<title>[^<]*/, "<title>Music Studio")
    .replace(
      /<main[^]*<\/main>/,
      `<main class="prose">
<h1>Music Studio</h1>
<p>${why}</p>
<p><a href="/">Go to the front page</a></p>
</main>`,
    );
  return new Response(page, {
    status,
    headers: {
      "content-type": "text/html; charset=utf-8",
      "x-robots-tag": "noindex",
      "x-content-type-options": "nosniff",
      "content-security-policy": PAPER_CSP,
    },
  });
}

export const damagedLink = (err: unknown): Response =>
  noPiece(
    "This link is damaged: please ask whoever sent it to send it again.",
    err instanceof ShareParamError ? err.status : 400,
  );
