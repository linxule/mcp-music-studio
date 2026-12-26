// =============================================================================
// MCP Music Studio — Cloudflare Worker Router & Public Re-exports
//
// Remote MCP server for one-paste setup. Stateless handler (new server per
// request) on the SDK's WebStandardStreamableHTTPServerTransport with JSON
// responses — matches the official ext-apps example pattern for reliable UI
// rendering in Claude Desktop.
// =============================================================================

import homeHtml from "../../dist/home.html";
import listenHtml from "../../dist/listen.html";
import privacyHtml from "../../dist/privacy.html";
import { SESSION_ID_RE } from "../../src/shared/session.js";
import {
  SHARE_PARAM_MAX_BYTES,
  ShareParamError,
  isValidShareId,
  parsePlaySearchParams,
  parseScoreSearchParams,
  shareKvKey,
} from "../../src/shared/share-url.js";
import { WORKER_SERVER_ICONS } from "../../src/mcp/tool-defs.js";
import { SOURCE_URL } from "../../src/source-info.js";
import { VERSION } from "../../src/version.js";
import {
  PAPER_CSP,
  coerceSharePayload,
  enforceShareRateLimit,
  readBodyWithinLimit,
  shareError,
  storeShare,
  trackRequest,
  type Env,
} from "./env.js";
import { filmFile, filmPage } from "./film.js";
import {
  WIDGET_BUILD,
  damagedLink,
  noPiece,
  renderSessionPage,
  renderSharePayload,
  sheetMusicHtml,
  sheetWidgetPageCsp,
  strudelHtml,
  widgetPageCsp,
  widgetResponse,
} from "./player-html.js";
import { createMusicServer, handleMcpRequest } from "./server-factory.js";
import { handleSessionRoute } from "./session-routes.js";
import { handleTts, handleVoiceBudgetStatus } from "./tts-routes.js";

// Public re-exports for tests, tooling, and package consumers
export {
  COUNTED_BODY_BYTES,
  clientBucket,
  readBodyWithinLimit,
  withOrigin,
  type Env,
  type RateLimiterBinding,
} from "./env.js";
export { WIDGET_BUILD, fullPlayerHtml, type FullPlayerInit } from "./player-html.js";
export { createMusicServer, handleMcpRequest } from "./server-factory.js";
export { JamSession, type SessionState, type SessionStorage } from "./session-do.js";
export { handleSessionRoute } from "./session-routes.js";
export {
  TTS_TTL_SECONDS,
  handleTts,
  handleVoiceBudgetStatus,
  prerenderSayLines,
  ttsCacheKey,
} from "./tts-routes.js";
export { VoiceBudget, type BudgetState } from "./voice-budget-do.js";

// =============================================================================
// Share & Discovery Route Handlers
// =============================================================================

/** GET /p/<id> — a share too long for a query string, read back from KV. */
async function handleStoredShareGet(env: Env, url: URL, id: string): Promise<Response> {
  if (!isValidShareId(id)) {
    return damagedLink(new ShareParamError("Not a share id.", 400));
  }
  if (!env.DOCS_CACHE) {
    return new Response("Share storage unavailable.", { status: 503 });
  }
  const stored = await env.DOCS_CACHE.get(shareKvKey(id));
  if (stored === null) {
    // Either never stored, or the 30-day TTL expired.
    return noPiece("This link has expired: please ask whoever sent it for a new one.", 404);
  }
  try {
    // Re-validated on the way out: KV holds what we wrote, but a payload
    // that reaches a page generator should never be trusted on provenance.
    return renderSharePayload(coerceSharePayload(JSON.parse(stored)), url);
  } catch (err) {
    return damagedLink(err);
  }
}

/**
 * POST /share — explicitly store a piece and return a 30-day link.
 * The local create-share-link tool uses this route. It is unauthenticated, so
 * it is capped hard: 64 KiB of body, and only the handful of fields the
 * generators read survive `coerceSharePayload`. Ids are content digests, so
 * repeated posts of the same pattern rewrite one key rather than growing KV.
 */
async function handleSharePost(request: Request, env: Env, url: URL): Promise<Response> {
  if (request.method !== "POST") {
    return new Response("Method not allowed", {
      status: 405,
      headers: { allow: "POST" },
    });
  }
  // Cheapest rejection available: an honest sender declares its size.
  // A missing or bogus header is not a pass — readBodyWithinLimit() below
  // enforces the same cap against the bytes that actually arrive.
  const declared = Number(request.headers.get("content-length") ?? "0");
  if (Number.isFinite(declared) && declared > SHARE_PARAM_MAX_BYTES) {
    return shareError(new ShareParamError("Share body is too large.", 413));
  }
  if (!env.DOCS_CACHE) {
    return new Response("Share storage unavailable.", { status: 503 });
  }
  // Before the body is read: the cheapest place to shed a flood.
  const limited = await enforceShareRateLimit(env, request);
  if (limited) return limited;
  try {
    const body = await readBodyWithinLimit(request, SHARE_PARAM_MAX_BYTES);
    const payload = coerceSharePayload(JSON.parse(body));
    const shareUrl = await storeShare(env, payload, url.origin);
    return new Response(JSON.stringify({ url: shareUrl }), {
      headers: { "content-type": "application/json" },
    });
  } catch (err) {
    if (err instanceof SyntaxError) {
      return shareError(new ShareParamError("Body is not JSON.", 400));
    }
    return shareError(err);
  }
}

function handleServerCard(request: Request, origin: string): Response {
  const headers = {
    "content-type": "application/mcp-server-card+json; charset=utf-8",
    "cache-control": "public, max-age=3600",
    "access-control-allow-origin": "*",
    "access-control-allow-methods": "GET, HEAD, OPTIONS",
  };
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });
  if (request.method !== "GET" && request.method !== "HEAD") {
    return new Response("Method not allowed", {
      status: 405,
      headers: { ...headers, Allow: "GET, HEAD, OPTIONS" },
    });
  }
  const card = {
    $schema: "https://static.modelcontextprotocol.io/schemas/2025-12-11/server.schema.json",
    name: "io.github.linxule/mcp-music-studio",
    title: "MCP Music Studio",
    description:
      "Two-mode creative music studio for AI: scored composition (ABC notation) and live performance (Strudel live coding), with interactive widgets, harmony analysis, and explicit 30-day share links.",
    version: VERSION,
    websiteUrl: origin,
    icons: WORKER_SERVER_ICONS,
    remotes: [
      {
        type: "streamable-http",
        url: `${origin}/mcp`,
        supportedProtocolVersions: ["2025-11-25", "2025-06-18", "2025-03-26"],
      },
    ],
    authentication: { required: false },
    capabilities: {
      tools: {},
      prompts: {},
      resources: {},
      extensions: { "io.modelcontextprotocol/ui": {} },
    },
    serverInfo: {
      name: "Music Studio",
      title: "MCP Music Studio",
      version: VERSION,
      websiteUrl: origin,
      icons: WORKER_SERVER_ICONS,
    },
    tools: [
      "play-sheet-music",
      "play-live-pattern",
      "get-session",
      "update-session",
      "create-share-link",
      "get-music-guide",
      "get-strudel-guide",
      "search-music-docs",
      "analyze-harmony",
      "convert-abc-to-strudel",
    ],
    prompts: ["compose-beat", "harmonize-melody", "arrange-tune"],
  };
  return new Response(request.method === "HEAD" ? null : JSON.stringify(card, null, 2) + "\n", {
    status: 200,
    headers,
  });
}

function handleLlmsTxt(request: Request, origin: string): Response {
  const headers = {
    "content-type": "text/plain; charset=utf-8",
    "cache-control": "public, max-age=3600",
    "access-control-allow-origin": "*",
    "access-control-allow-methods": "GET, HEAD, OPTIONS",
  };
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });
  if (request.method !== "GET" && request.method !== "HEAD") {
    return new Response("Method not allowed", {
      status: 405,
      headers: { ...headers, Allow: "GET, HEAD, OPTIONS" },
    });
  }
  const llmsBody = `# MCP Music Studio

> Open-source MCP music studio (AGPL-3.0-or-later): ABC sheet-music composition and Strudel live coding in interactive ext-apps widgets, with harmony analysis, live jam sessions, and explicit 30-day share links.

- Endpoint (Streamable HTTP, no sign-in): ${origin}/mcp
- To add it to yourself, as \`music-studio\`, for all of the user's projects: ask them whether they want the hosted server (the endpoint above; nothing to install) or one on their own computer (\`npx -y mcp-music-studio --stdio\`; Node 20.11 or newer)
- Server Card (SEP-2127): ${origin}/.well-known/mcp/server-card.json
- Privacy policy: ${origin}/privacy
- Source & licenses: ${SOURCE_URL}

## Tools (10)
- \`play-sheet-music\`, \`play-live-pattern\`, \`get-session\`, \`update-session\`, \`create-share-link\`, \`get-music-guide\`, \`get-strudel-guide\`, \`search-music-docs\`, \`analyze-harmony\`, \`convert-abc-to-strudel\`

## Prompts (3)
- \`compose-beat\`, \`harmonize-melody\`, \`arrange-tune\`
`;
  return new Response(request.method === "HEAD" ? null : llmsBody, { status: 200, headers });
}

function handleRobotsTxt(request: Request): Response {
  const headers = {
    "content-type": "text/plain; charset=utf-8",
    "cache-control": "public, max-age=3600",
  };
  if (request.method !== "GET" && request.method !== "HEAD") {
    return new Response("Method not allowed", {
      status: 405,
      headers: { ...headers, Allow: "GET, HEAD" },
    });
  }
  const robotsBody = `# MCP Music Studio
User-agent: *
Allow: /
Disallow: /p/
Disallow: /session/
Content-Signal: search=yes, ai-input=yes, ai-train=yes
`;
  return new Response(request.method === "HEAD" ? null : robotsBody, { status: 200, headers });
}

// =============================================================================
// Worker fetch router
// =============================================================================

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === "/privacy") {
      return new Response(privacyHtml, {
        headers: {
          "content-type": "text/html; charset=utf-8",
          "x-content-type-options": "nosniff",
          "content-security-policy": PAPER_CSP,
        },
      });
    }

    // Lightweight liveness probe — keeps uptime checks off the MCP transport.
    if (url.pathname === "/health" || url.pathname === "/healthz") {
      return new Response(
        JSON.stringify({ status: "ok", version: VERSION, widgets: WIDGET_BUILD }),
        { headers: { "content-type": "application/json" } },
      );
    }

    // Hosted player widgets (same-origin frames for full player pages)
    if (url.pathname === "/widget/strudel") {
      return widgetResponse(strudelHtml, widgetPageCsp(url.origin));
    }
    if (url.pathname === "/widget/sheet") {
      return widgetResponse(sheetMusicHtml, sheetWidgetPageCsp(url.origin));
    }

    // GET /s/<id> — a live session's second screen: the full player, joined.
    if (url.pathname.startsWith("/s/")) {
      const id = url.pathname.slice(3);
      if (!SESSION_ID_RE.test(id)) {
        return damagedLink(new ShareParamError("Not a session id.", 400));
      }
      return renderSessionPage(env, url, id);
    }

    // GET /play?c=<base64url>&bpm=&title=&autoplay= — Strudel live pattern
    if (url.pathname === "/play") {
      try {
        return renderSharePayload(
          { kind: "play", args: parsePlaySearchParams(url.searchParams) },
          url,
        );
      } catch (err) {
        return damagedLink(err);
      }
    }

    // GET /score?a=<base64url>&instrument=&style=&… — ABC sheet music
    if (url.pathname === "/score") {
      try {
        return renderSharePayload(
          { kind: "score", args: parseScoreSearchParams(url.searchParams) },
          url,
        );
      } catch (err) {
        return damagedLink(err);
      }
    }

    if (url.pathname.startsWith("/p/")) {
      return handleStoredShareGet(env, url, url.pathname.slice(3));
    }
    if (url.pathname === "/share") {
      return handleSharePost(request, env, url);
    }

    if (url.pathname === "/tts") {
      return handleTts(request, env, ctx);
    }
    if (url.pathname === "/tts/budget") {
      return handleVoiceBudgetStatus(env);
    }

    if (url.pathname.startsWith("/session/")) {
      return handleSessionRoute(request, env);
    }

    if (url.pathname === "/mcp" || url.pathname === "/mcp/") {
      trackRequest(env, ctx, request);
      // New McpServer per request — stateless, like the official ext-apps examples.
      // enableJsonResponse is required for Claude Desktop Connectors to render
      // ext-apps UI — the default SSE response format isn't parsed correctly
      // by the Connector client for resources/read calls.
      return handleMcpRequest(createMusicServer(env, url.origin, request, ctx), request);
    }

    // What a browser asks for by itself on a page that names no icon.
    if (url.pathname === "/favicon.ico" || url.pathname === "/favicon.png") {
      return new Response(null, {
        status: 301,
        headers: {
          Location: "/icon.png",
          "cache-control": "public, max-age=86400",
        },
      });
    }

    if (
      url.pathname === "/.well-known/mcp/server-card.json" ||
      url.pathname === "/mcp/server-card"
    ) {
      return handleServerCard(request, url.origin);
    }
    if (url.pathname === "/llms.txt") {
      return handleLlmsTxt(request, url.origin);
    }
    if (url.pathname === "/robots.txt") {
      return handleRobotsTxt(request);
    }

    // The twelve sounds alone, and who made them: what the README points to.
    if (url.pathname === "/listen") {
      return new Response(listenHtml.replace("__VERSION__", VERSION), {
        headers: { "content-type": "text/html; charset=utf-8" },
      });
    }

    // The film, in English and in Chinese: what the README's picture leads to.
    const file = await filmFile(request, url.pathname);
    if (file) return file;
    const film = filmPage(url.pathname);
    if (film) {
      return new Response(film, {
        headers: {
          "content-type": "text/html; charset=utf-8",
          "x-content-type-options": "nosniff",
          "content-security-policy": `${PAPER_CSP}; script-src 'unsafe-inline'; img-src 'self'; media-src 'self'`,
        },
      });
    }

    // Landing page (HTML so Google's favicon crawler finds the <link rel="icon">)
    if (url.pathname === "/" || url.pathname === "") {
      return new Response(homeHtml.replace("__VERSION__", VERSION), {
        headers: {
          "content-type": "text/html; charset=utf-8",
          Link: '</llms.txt>; rel="llms-txt", </.well-known/mcp/server-card.json>; rel="service-desc"',
        },
      });
    }

    return new Response("Not found", { status: 404 });
  },
};
