// =============================================================================
// MCP Server Factory & Stateless JSON Transport
//
// Tool names, schemas, descriptions, annotations, _meta, instructions, and the
// search-music-docs behavior are imported from ../../src/shared/tool-defs so
// they never drift from the local stdio/HTTP server (server.ts).
// =============================================================================

import { McpServer, WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/server";

import { injectTempoHeader } from "../../src/music-logic.js";
import { readScore } from "../../src/score/read.js";
import { playSheetMusicResult } from "../../src/server-logic.js";
import { inNotation } from "../../src/shared/notation-slips.js";
import { opensWith } from "../../src/shared/session.js";
import {
  attachSession,
  checkedBy,
  httpSessionBackend,
  registerSessionTools,
  type SessionBackend,
} from "../../src/mcp/session-tools.js";
import { DEFAULT_SHARE_ORIGIN, buildShareQueryUrl } from "../../src/shared/share-url.js";
import { answering } from "../../src/shared/strays.js";
import { staticCheckStrudel } from "../../src/sealed/strudel-static-check.js";
import type { StrudelValidation } from "../../src/shared/strudel-validation-types.js";
import {
  PLAY_LIVE_BASE_DESCRIPTION,
  PLAY_LIVE_EXT_APPS_SUFFIX,
  PLAY_LIVE_UNVALIDATED_REMOTE,
  PLAY_SHEET_BASE_DESCRIPTION,
  PLAY_SHEET_EXT_APPS_SUFFIX,
  PLAY_TOOL_ANNOTATIONS,
  SERVER_INSTRUCTIONS,
  SHEET_CSP,
  SHEET_RESOURCE_URI,
  STRUDEL_CSP,
  STRUDEL_RESOURCE_URI,
  WEBSITE_URL,
  WORKER_SERVER_ICONS,
  attachPlayLink,
  buildPlayLiveResult,
  playLiveInputSchema,
  playSheetInputSchema,
  registerSharedCapabilities,
  uiToolMeta,
  withViewId,
} from "../../src/mcp/tool-defs.js";
import { toPlayShareArgs } from "../../src/shared/visual-presets.js";
import { VERSION } from "../../src/version.js";
import {
  MCP_CORS_PREFLIGHT_HEADERS,
  enforceShareRateLimit,
  storeShare,
  withOrigin,
  type Env,
} from "./env.js";
import { sheetFrom, strudelFrom } from "./player-html.js";
import { handleSessionRoute } from "./session-routes.js";
import { warmSayLines } from "./tts-routes.js";

// =============================================================================
// /mcp transport — stateless JSON, CORS-open
// =============================================================================
//
// Until the SDK v2 port this route ran on `agents/mcp`'s createLegacyMcpHandler
// (an SDK v1 WorkerTransport). Its SDK v2 replacement, `agents/mcp/server`'s
// createMcpHandler, answers 2025-era clients over SSE only, and Claude Desktop
// Connectors need JSON (see the /mcp route). So the same wiring is kept here on
// the v2 transport: a fresh transport per request, `enableJsonResponse`, and
// the wrapper's CORS headers (preflight answered here, `*` origin, OPTIONS
// added to a 405's `Allow`).

export async function handleMcpRequest(server: McpServer, request: Request): Promise<Response> {
  if (request.method === "OPTIONS") {
    return new Response(null, { headers: MCP_CORS_PREFLIGHT_HEADERS });
  }
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });
  await server.connect(transport);
  try {
    const response = await transport.handleRequest(request);
    const headers = new Headers(response.headers);
    const allow = headers.get("Allow");
    if (response.status === 405 && allow && !allow.includes("OPTIONS")) {
      headers.set("Allow", `${allow}, OPTIONS`);
    }
    headers.set("Access-Control-Allow-Origin", "*");
    headers.set("Access-Control-Expose-Headers", "mcp-session-id");
    return new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers,
    });
  } catch (error) {
    console.error("MCP handler error:", error);
    return Response.json(
      {
        jsonrpc: "2.0",
        error: {
          code: -32603,
          message: error instanceof Error ? error.message : "Internal server error",
        },
        id: null,
      },
      { status: 500 },
    );
  }
}

/** Whether it parses. Patterns run in the player, and nobody's runs on this server. */
function checkPattern(code: string): StrudelValidation | undefined {
  const error = staticCheckStrudel(code);
  const slip = error && inNotation(error.message, code);
  return error
    ? {
        ok: false,
        error: slip
          ? {
              message: slip.message,
              line: slip.line ?? undefined,
              column: slip.column ?? undefined,
            }
          : error,
      }
    : undefined;
}

// =============================================================================
// Server factory — creates a fresh McpServer per request (stateless)
// =============================================================================

/**
 * Exported so tests/transport-parity.test.ts can build it over InMemoryTransport.
 *
 * `origin` is the incoming request's own origin, so a share link points at the
 * host the caller actually reached (a custom domain, a preview deployment, or
 * localhost during `wrangler dev`) instead of a hard-coded one. It only affects
 * tool RESULTS — every listing is origin-independent, which is what keeps the
 * two transports comparable in the parity test.
 */
export function createMusicServer(
  env: Env,
  origin: string = DEFAULT_SHARE_ORIGIN,
  request?: Request,
  /** Lets play-live-pattern / update-session warm say() lines after replying. */
  ctx?: ExecutionContext,
): McpServer {
  const server = new McpServer(
    {
      name: "Music Studio",
      version: VERSION,
      icons: WORKER_SERVER_ICONS,
      websiteUrl: WEBSITE_URL,
    },
    { instructions: SERVER_INSTRUCTIONS },
  );

  // The tools reach sessions through the same routes the widget uses, with the
  // caller's address passed on for the creation limit.
  const sessions: SessionBackend = httpSessionBackend((path, init) => {
    const headers = new Headers(init?.headers);
    const ip = request?.headers.get("CF-Connecting-IP");
    if (ip) headers.set("CF-Connecting-IP", ip);
    return handleSessionRoute(new Request(new URL(path, origin), { ...init, headers }), env);
  });

  // Shared capabilities: UI extension, prompts, 6 non-play tools, 22 guide
  // resources, and 6 UI resources/templates.
  registerSharedCapabilities(server, {
    createShare: async (payload) => {
      if (!env.DOCS_CACHE) throw new Error("Share storage is unavailable. Try again later.");
      if (request) {
        const limited = await enforceShareRateLimit(env, request);
        if (limited) throw new Error("Too many share requests. Try again later.");
      }
      return storeShare(env, payload, origin);
    },
    tryOut: (piece) =>
      piece.kind === "score"
        ? playSheetMusicResult(piece.args, readScore(piece.args.abcNotation))
        : buildPlayLiveResult(piece.args, checkPattern(piece.args.code)),
    readAbc: readScore,
    readSheetHtml: () => sheetFrom(origin),
    readStrudelHtml: () => strudelFrom(origin),
    // A preview/lab deployment's widgets fetch packs and join sessions on ITS origin.
    sheetCsp: {
      resourceDomains: withOrigin(SHEET_CSP.resourceDomains, origin),
      connectDomains: withOrigin(SHEET_CSP.connectDomains, origin),
    },
    strudelCsp: {
      resourceDomains: withOrigin(STRUDEL_CSP.resourceDomains, origin),
      connectDomains: withOrigin(STRUDEL_CSP.connectDomains, origin),
    },
  });

  // ===========================================================================
  // Tool: play-sheet-music
  // ===========================================================================
  // The same reading and the same words as the local server; only the hint differs,
  // since `--render-mode` is a local flag.
  server.registerTool(
    "play-sheet-music",
    {
      title: "Play Sheet Music",
      description: PLAY_SHEET_BASE_DESCRIPTION + PLAY_SHEET_EXT_APPS_SUFFIX,
      inputSchema: playSheetInputSchema.loose(),
      annotations: PLAY_TOOL_ANNOTATIONS,
      _meta: uiToolMeta(SHEET_RESOURCE_URI),
    },
    answering(playSheetInputSchema, async (args) => {
      const result = playSheetMusicResult(
        args,
        readScore(injectTempoHeader(args.abcNotation, args)),
      );
      // attachPlayLink is already a no-op on errors — don't mint a share URL
      // for notation that won't render.
      if (result.isError) return result;
      return withViewId(
        attachPlayLink(result, buildShareQueryUrl({ kind: "score", args }, origin)),
      );
    }),
  );

  // ===========================================================================
  // Tool: play-live-pattern
  // ===========================================================================
  server.registerTool(
    "play-live-pattern",
    {
      title: "Play Live Pattern",
      description: PLAY_LIVE_BASE_DESCRIPTION + PLAY_LIVE_EXT_APPS_SUFFIX,
      inputSchema: playLiveInputSchema.loose(),
      annotations: PLAY_TOOL_ANNOTATIONS,
      _meta: uiToolMeta(STRUDEL_RESOURCE_URI),
    },
    answering(playLiveInputSchema, async (args) => {
      const validation = checkPattern(args.code);
      if (validation?.ok !== false) warmSayLines(env, ctx, request, args.code);
      const played = withViewId(
        attachPlayLink(
          buildPlayLiveResult(args, validation, PLAY_LIVE_UNVALIDATED_REMOTE),
          // toPlayShareArgs folds the `visuals` preset into the code (and drops
          // `theme`, which only colours the editor), so
          // the linked page shows the animation the tool call asked for.
          buildShareQueryUrl(
            {
              kind: "play",
              args: toPlayShareArgs(args),
            },
            origin,
          ),
          { keepOnError: true },
        ),
      );
      return args.session
        ? attachSession(played, sessions, origin, opensWith(args))
        : played;
    }),
  );

  // Live sessions: get-session / update-session (src/shared/session-tools.ts).
  // Code that runs is about to be sent to the player: warm its say() lines.
  registerSessionTools(
    server,
    sessions,
    checkedBy(async (code) => {
      const validation = checkPattern(code) ?? { ok: true };
      if (validation.ok) warmSayLines(env, ctx, request, code);
      return validation;
    }),
  );

  return server;
}
