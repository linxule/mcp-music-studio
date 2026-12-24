/**
 * Entry point for running the MCP server.
 * Run with: npx mcp-music-studio [--stdio] [--render-mode auto|html|browser]
 *                                [--output-dir DIR] [--host ADDR] [--allow-origin ORIGIN]
 *
 * Argument parsing lives in src/cli-args.ts (pure + unit-tested).
 */

import { NodeStreamableHTTPServerTransport } from "@modelcontextprotocol/node";
import type { McpServer } from "@modelcontextprotocol/server";
import { createMcpExpressApp, localhostHostValidation } from "@modelcontextprotocol/express";
import { StdioServerTransport } from "@modelcontextprotocol/server/stdio";
import cors from "cors";
import express, { type Request, type Response } from "express";
import { createServer } from "./server.js";
import {
  displayUrl,
  isLoopbackHost,
  isOriginAllowed,
  parseCliOptions,
  printed,
  sdkOriginHostnames,
  type CliOptions,
} from "./src/cli-args.js";
import { VERSION } from "./src/version.js";

/**
 * Starts an MCP server with Streamable HTTP transport in stateless mode.
 *
 * The endpoint is unauthenticated, so the defaults matter:
 *
 * - **Bind address** is loopback unless `--host` says otherwise. Passing a
 *   loopback host to `createMcpExpressApp` is also what switches on the SDK's
 *   Host-header (DNS-rebinding) validation, so the two must stay in sync — the
 *   old code bound `0.0.0.0`, lost that protection, and still logged
 *   "localhost".
 * - **CORS** is no longer a bare `cors()` wildcard; see `isOriginAllowed`.
 *
 * @param createServer - Factory function that creates a new McpServer instance per request.
 * @param options - Parsed CLI options (bind address, CORS allowlist, port).
 */
export async function startStreamableHTTPServer(
  createServer: () => McpServer,
  options: Pick<CliOptions, "host" | "port" | "allowedOrigins">,
): Promise<void> {
  const { host, port, allowedOrigins } = options;

  // Passing the real bind address is what enables the SDK's Host-header (and,
  // since SDK v2, Origin) validation for loopback hosts, and makes it warn
  // loudly for 0.0.0.0/::. An explicit --allow-origin list is handed to the
  // Origin check too; `*` keeps Host validation only (see sdkOriginHostnames).
  const originHostnames = sdkOriginHostnames(host, allowedOrigins);
  let app: express.Express;
  if (originHostnames === null) {
    app = express();
    app.use(localhostHostValidation());
    app.use(express.json());
  } else {
    app = createMcpExpressApp(originHostnames ? { host, allowedOrigins: originHostnames } : { host });
  }

  app.use(
    cors({
      origin(origin, callback) {
        callback(null, isOriginAllowed(origin, { allowedOrigins }));
      },
      // Streamable HTTP clients need to read the session id back off the response.
      exposedHeaders: ["mcp-session-id", "mcp-protocol-version"],
    }),
  );

  app.all("/mcp", async (req: Request, res: Response) => {
    const server = createServer();
    const transport = new NodeStreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
    });

    res.on("close", () => {
      transport.close().catch(() => {});
      server.close().catch(() => {});
    });

    try {
      await server.connect(transport);
      await transport.handleRequest(req, res, req.body);
    } catch (error) {
      console.error("MCP error:", error);
      if (!res.headersSent) {
        res.status(500).json({
          jsonrpc: "2.0",
          error: { code: -32603, message: "Internal server error" },
          id: null,
        });
      }
    }
  });

  // Express calls this with the error, too, when it could not listen.
  const httpServer = app.listen(port, host, (error?: NodeJS.ErrnoException) => {
    if (error) {
      console.error(error.code === "EADDRINUSE" ? `Port ${port} is taken by another program. Choose one with PORT=${port + 1}.` : `Could not listen on ${host}:${port}: ${error.message}`);
      process.exit(1);
    }
    // Print the address actually bound, not a hopeful "localhost".
    console.log(
      `MCP server listening on ${displayUrl(host, port)} (bound to ${host}:${port})`,
    );
    if (!isLoopbackHost(host)) {
      console.warn(
        `WARNING: bound to ${host} — this MCP endpoint is unauthenticated and ` +
          "reachable beyond this machine.",
      );
    }
  });
  const shutdown = () => {
    console.log("\nShutting down...");
    httpServer.close(() => process.exit(0));
  };

  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

/**
 * Starts an MCP server with stdio transport.
 *
 * @param createServer - Factory function that creates a new McpServer instance.
 */
export async function startStdioServer(
  createServer: () => McpServer,
): Promise<void> {
  await createServer().connect(new StdioServerTransport());
}

async function main() {
  const only = printed(process.argv, VERSION);
  if (only) return console.log(only);
  const options = parseCliOptions(process.argv, process.env);
  // stderr, so a stdio transport's stdout stays pure JSON-RPC.
  for (const warning of options.warnings) console.error(warning);

  const factory = () =>
    createServer({
      defaultRenderMode: options.renderMode,
      outputDir: options.outputDir,
    });

  if (options.stdio) {
    await startStdioServer(factory);
  } else {
    await startStreamableHTTPServer(factory, options);
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
