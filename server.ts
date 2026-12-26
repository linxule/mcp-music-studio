import type { GALLERY_IDS } from "./src/strudel-gallery.js";
import { McpServer } from "@modelcontextprotocol/server";
import type { CallToolResult } from "@modelcontextprotocol/server";
import fs from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { injectTempoHeader } from "./src/music-logic.js";
import { readInThread } from "./src/read-in-thread.js";
import { answering } from "./src/shared/strays.js";
import { playSheetMusicResult } from "./src/server-logic.js";
import { PLAYERS, smallPage, wholePage } from "./src/mcp/standalone.js";
import { type StrudelGuideTopic } from "./src/strudel-guide.js";
import { ABC_GUIDE_TOPICS, ABC_GUIDES } from "./src/abc-guide.js";
import { openPageInBrowser } from "./src/open-in-browser.js";
import { STAGE_FIGURES_FILE } from "./src/generated/stage-figures-file.js";
import { STRUDEL_FILE } from "./src/generated/strudel-file.js";
import { VERSION } from "./src/version.js";
import {
  SHEET_RESOURCE_URI,
  STRUDEL_RESOURCE_URI,
  SERVER_INSTRUCTIONS,
  playToolAnnotations,
  PLAY_SHEET_BASE_DESCRIPTION,
  PLAY_SHEET_EXT_APPS_SUFFIX,
  PLAY_SHEET_FALLBACK_SUFFIX,
  outOfChat,
  playSheetInputSchema,
  PLAY_LIVE_BASE_DESCRIPTION,
  PLAY_LIVE_EXT_APPS_SUFFIX,
  PLAY_LIVE_FALLBACK_SUFFIX,
  playLiveInputSchema,
  buildPlayLiveResult,
  buildStrudelGuideResult,
  analyzeHarmonyInputSchema,
  buildAnalyzeHarmonyResult,
  convertAbcInputSchema,
  buildConvertAbcResult,
  registerSharedCapabilities,
  SERVER_ICONS,
  WEBSITE_URL,
  uiToolMeta,
  attachPlayLink,
  withViewId,
} from "./src/mcp/tool-defs.js";
import { buildShareQueryUrl } from "./src/shared/share-url.js";
import { toPlayShareArgs } from "./src/shared/visual-presets.js";
import { bpmToCps } from "./src/shared/tempo.js";
import { validateStrudelCode } from "./src/sealed/strudel-validate.js";
import { opensWith } from "./src/shared/session.js";
import { attachSession, checkedBy, httpSessionBackend, registerSessionTools, type SessionBackend } from "./src/mcp/session-tools.js";
import { DEFAULT_SHARE_ORIGIN } from "./src/shared/share-url.js";
import { uploadShare } from "./src/mcp/share-tool.js";

const DIST_DIR = import.meta.filename.endsWith(".ts")
  ? path.join(import.meta.dirname, "dist")
  : import.meta.dirname;

// =============================================================================
// Exported handlers (also used by the test suite)
// =============================================================================

export async function handlePlaySheetMusic(args: { abcNotation: string; instrument?: string; style?: string; tempo?: number }): Promise<CallToolResult> {
  try {
    return playSheetMusicResult(args, await readInThread(injectTempoHeader(args.abcNotation, args)));
  } catch (error) {
    return { isError: true, content: [{ type: "text", text: (error as Error).message }] };
  }
}

export async function handleGetMusicGuide({
  topic,
}: {
  topic: (typeof ABC_GUIDE_TOPICS)[number];
}): Promise<CallToolResult> {
  return { content: [{ type: "text", text: ABC_GUIDES[topic] }] };
}

/**
 * Evaluate the pattern before answering.
 *
 * The REPL widget is the feedback in an MCP-app host, but a terminal client
 * gets only this text — so run the code headlessly and say what it does.
 *
 * "Run the code" means running what somebody else wrote, so it does not run
 * here: src/sealed/seal.ts says where, and what that keeps out. It never throws
 * and always answers. `validate: false` opts out for callers that only want the
 * neutral receipt.
 */
export async function handlePlayLivePattern(
  args: { code: string; title?: string; bpm?: number; visuals?: string; theme?: string },
  validate = true,
): Promise<CallToolResult> {
  const validation = validate ? await validateStrudelCode(args.code, args.bpm ? { tempo: { fixed: bpmToCps(args.bpm) } } : {}) : undefined;
  return buildPlayLiveResult(args, validation);
}

export async function handleAnalyzeHarmony(
  args: z.infer<typeof analyzeHarmonyInputSchema>,
): Promise<CallToolResult> {
  return buildAnalyzeHarmonyResult(args);
}

export async function handleConvertAbcToStrudel(
  args: z.infer<typeof convertAbcInputSchema>,
): Promise<CallToolResult> {
  return buildConvertAbcResult(args, readInThread);
}

export async function handleGetStrudelGuide(
  args: { topic: StrudelGuideTopic; piece?: (typeof GALLERY_IDS)[number] },
): Promise<CallToolResult> {
  return buildStrudelGuideResult(args);
}

export type RenderMode = "auto" | "html" | "browser";

export interface ServerOptions {
  defaultRenderMode?: RenderMode;
  outputDir?: string;
  /** Live sessions; defaults to the hosted Worker's routes (tests inject one). */
  sessionBackend?: SessionBackend;
}

// =============================================================================
// Server
// =============================================================================

export function createServer(options?: ServerOptions): McpServer {
  const defaultRenderMode = options?.defaultRenderMode ?? "auto";
  const outputDir = options?.outputDir;

  const server = new McpServer(
    {
      name: "Music Studio",
      version: VERSION,
      icons: SERVER_ICONS,
      websiteUrl: WEBSITE_URL,
    },
    { instructions: SERVER_INSTRUCTIONS },
  );

  // Shared capabilities: UI extension, slash-command prompts, 6 transport-shared
  // tools, all 22 guide resources, and all 6 UI resources/templates.
  registerSharedCapabilities(server, {
    createShare: uploadShare,
    tryOut: (piece) => (piece.kind === "score" ? handlePlaySheetMusic(piece.args) : handlePlayLivePattern(piece.args)),
    readAbc: readInThread,
    readSheetHtml: () => fs.readFile(path.join(DIST_DIR, "mcp-app.html"), "utf-8"),
    readStrudelHtml: () => fs.readFile(path.join(DIST_DIR, "strudel-app.html"), "utf-8"),
  });

  // Live sessions live on the hosted Worker: the widget can only reach origins
  // in its CSP, so the local server's widget joins the hosted session too.
  const sessions =
    options?.sessionBackend ??
    httpSessionBackend((path, init) => fetch(`${DEFAULT_SHARE_ORIGIN}${path}`, init));
  registerSessionTools(server, sessions, checkedBy(validateStrudelCode));

  // Description is chosen once, deterministically, by the configured render mode.
  // In "auto" (default) the player renders inline for ext-apps clients; "html"/
  // "browser" are set explicitly for non-ext-apps clients. This replaces the old
  // oninitialized re-registration, which threw "already registered" (swallowed)
  // and could never fire before tools/list in stateless HTTP anyway.
  const inlineMode = defaultRenderMode === "auto";

  // Hints follow the mode: only --render-mode browser writes a file and opens
  // an app, and only then is the tool not read-only. See playToolAnnotations.
  const playAnnotations = playToolAnnotations(defaultRenderMode);

  /**
   * Register a play tool, with its ext-apps widget only in "auto" mode.
   *
   * `--render-mode html|browser` exists precisely because the operator knows the
   * client can't render a widget. Advertising `_meta.ui.resourceUri` anyway let
   * a *capable* host render the inline widget **as well as** receiving the HTML
   * blob / opening a browser window — two players for one call. In the explicit
   * modes the tool is registered plainly, with no UI metadata at all, so there
   * is exactly one rendering path.
   */
  const registerPlayTool = (
    name: string,
    config: {
      title: string;
      description: string;
      inputSchema: z.ZodTypeAny;
      resourceUri: string;
    },
    handler: (args: never) => Promise<CallToolResult>,
  ) => {
    const base = {
      title: config.title,
      description: config.description,
      inputSchema: config.inputSchema,
      annotations: playAnnotations,
    };
    // uiToolMeta supplies both current and legacy metadata spellings, so the
    // tool is registered directly rather than through ext-apps' registerAppTool.
    if (inlineMode) {
      server.registerTool(
        name,
        { ...base, _meta: uiToolMeta(config.resourceUri) },
        handler as never,
      );
    } else {
      server.registerTool(name, base as never, handler as never);
    }
  };

  /** An explicit --render-mode: the player in the answer, or saved and opened. If that fails, the answer says so. */
  const asPage = async (result: CallToolResult, kind: keyof typeof PLAYERS, args: object): Promise<CallToolResult> => {
    const text = result.content[0]?.type === "text" ? result.content[0].text : "";
    try {
      if (defaultRenderMode === "html") {
        const uri = `music://player/${randomUUID()}.html`;
        result.content = [{ type: "text", text }, { type: "resource", resource: { uri, mimeType: "text/html", text: smallPage(kind, args) } }];
      } else {
        const widget = await fs.readFile(path.join(DIST_DIR, PLAYERS[kind]), "utf-8");
        const stageFigures = await fs.readFile(path.join(DIST_DIR, "engine", STAGE_FIGURES_FILE), "utf-8");
        const strudel = kind === "pattern" ? await fs.readFile(path.join(DIST_DIR, "engine", STRUDEL_FILE), "utf-8") : "";
        const file = await openPageInBrowser(
          wholePage(widget, args, [stageFigures, ...(kind === "pattern" ? [strudel] : [])]),
          kind,
          outputDir,
        );
        result.content = [{ type: "text", text: `${text}\n\nMusic player saved to: file://${file}\n(Attempting to open it in your browser.)` }];
      }
    } catch (error) {
      result.content.push({ type: "text", text: `\nThe player could not be made: ${(error as Error).message}` });
    }
    return result;
  };

  // ---------------------------------------------------------------------------
  // Tool: play-sheet-music
  // ---------------------------------------------------------------------------
  const playHandler = async (
    args: z.infer<typeof playSheetInputSchema>,
  ): Promise<CallToolResult> => {
    const result = await handlePlaySheetMusic(args);

    if (result.isError) return result;

    // Explicit --render-mode flag delivers HTML / opens a browser file.
    if (defaultRenderMode === "auto") {
      // No KV here, so only the stateless query-string form is available; a
      // score too long for a URL simply gets no link (and the honest tail
      // stays honest). The page is served by the hosted worker, which is the
      // only origin a stdio server can offer.
      return withViewId(
        attachPlayLink(result, buildShareQueryUrl({ kind: "score", args })),
      );
    }

    return asPage(outOfChat(result), "score", args);
  };

  registerPlayTool(
    "play-sheet-music",
    {
      title: "Play Sheet Music",
      description:
        PLAY_SHEET_BASE_DESCRIPTION +
        (inlineMode ? PLAY_SHEET_EXT_APPS_SUFFIX : PLAY_SHEET_FALLBACK_SUFFIX),
      inputSchema: playSheetInputSchema.loose(),
      resourceUri: SHEET_RESOURCE_URI,
    },
    answering(playSheetInputSchema, playHandler) as never,
  );

  // ===========================================================================
  // STRUDEL — Live Pattern Tool
  // ===========================================================================
  const strudelPlayHandler = async (
    args: z.infer<typeof playLiveInputSchema>,
  ): Promise<CallToolResult> => {
    const result = await handlePlayLivePattern(args);

    if (defaultRenderMode === "auto") {
      // Broken Strudel still gets the link: it opens the same code in an
      // editable REPL, which is where a fix happens.
      // toPlayShareArgs folds the `visuals` preset into the code, so the linked
      // page shows the same animation the widget would.
      const played = withViewId(
        attachPlayLink(
          result,
          buildShareQueryUrl({ kind: "play", args: toPlayShareArgs(args) }),
          { keepOnError: true },
        ),
      );
      return args.session
        ? attachSession(played, sessions, DEFAULT_SHARE_ORIGIN, opensWith(args))
        : played;
    }

    // Each try would open another page that cannot play.
    if (result.isError) return result;

    // The page is the whole player: it takes what the tool was given.
    const played = args.session ? await attachSession(outOfChat(result), sessions, DEFAULT_SHARE_ORIGIN, opensWith(args)) : outOfChat(result);
    return asPage(played, "pattern", { ...args, session: played._meta?.session });
  };

  registerPlayTool(
    "play-live-pattern",
    {
      title: "Play Live Pattern",
      description:
        PLAY_LIVE_BASE_DESCRIPTION +
        (inlineMode ? PLAY_LIVE_EXT_APPS_SUFFIX : PLAY_LIVE_FALLBACK_SUFFIX),
      inputSchema: playLiveInputSchema.loose(),
      resourceUri: STRUDEL_RESOURCE_URI,
    },
    answering(playLiveInputSchema, strudelPlayHandler) as never,
  );

  return server;
}
