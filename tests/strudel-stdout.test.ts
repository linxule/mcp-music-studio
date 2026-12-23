import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { validateStrudelCode } from "../src/shared/strudel-validate";

/**
 * Its own file on purpose: vitest isolates each test file's module graph, so
 * this is the only place the FIRST import of @strudel/core can be observed.
 *
 * `@strudel/core` prints "🌀 @strudel/core loaded 🌀" through console.log the
 * moment it is imported. main.ts's standing invariant is that "a stdio
 * transport's stdout stays pure JSON-RPC" — and that banner landed in front of
 * the first tool response until strudel-validate stopped importing the
 * evaluator statically. A static `import` anywhere in the chain brings it back,
 * silently, and only on a real stdio client.
 */
describe("the @strudel import banner never reaches stdout", () => {
  it("writes nothing to console.log on the first validation", async () => {
    const written: unknown[][] = [];
    const log = console.log;
    const info = console.info;
    console.log = (...args: unknown[]) => void written.push(args);
    console.info = console.log;
    try {
      const v = await validateStrudelCode('s("bd sd")');
      expect(v.ok).toBe(true);
    } finally {
      console.log = log;
      console.info = info;
    }
    expect(written).toEqual([]);
  });
});

/**
 * The other half of the same invariant, against the built server over a real pipe:
 * every byte on its stdout is JSON-RPC, whatever a pattern or a score says, and no pattern holds
 * it up, because none is run and nothing of it is built.
 */
const BIN = fileURLToPath(new URL("../dist/index.js", import.meta.url));

interface RpcResponse {
  id?: number;
  result?: { content?: { type: string; text?: string }[] };
}

/** Minimal newline-delimited JSON-RPC client, so this needs no SDK transport. */
function startServer() {
  const cp = spawn(process.execPath, [BIN, "--stdio"], { stdio: ["pipe", "pipe", "pipe"] });
  const lines: string[] = [];
  const waiting = new Map<number, (r: RpcResponse) => void>();
  let buffer = "";
  cp.stdout.setEncoding("utf8");
  cp.stdout.on("data", (chunk: string) => {
    buffer += chunk;
    const parts = buffer.split("\n");
    buffer = parts.pop() ?? "";
    for (const line of parts) {
      if (!line.trim()) continue;
      lines.push(line);
      let parsed: RpcResponse;
      try {
        parsed = JSON.parse(line) as RpcResponse;
      } catch {
        continue; // still recorded in `lines`; the purity assertion catches it
      }
      if (typeof parsed.id === "number") waiting.get(parsed.id)?.(parsed);
    }
  });

  return {
    lines,
    stop: () => void cp.kill("SIGKILL"),
    call(id: number, method: string, params?: unknown): Promise<RpcResponse> {
      return new Promise((resolve) => {
        waiting.set(id, resolve);
        cp.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`);
      });
    },
    notify(method: string): void {
      cp.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", method })}\n`);
    },
  };
}

const textOf = (r: RpcResponse): string =>
  r.result?.content?.find((c) => c.type === "text")?.text ?? "";

// The built binary is the subject; CI runs `bun run build` before vitest.
describe.skipIf(!existsSync(BIN))("the built server's stdout over real stdio", () => {
  it("stays pure JSON-RPC whatever a pattern says", async () => {
    const server = startServer();
    try {
      await server.call(1, "initialize", {
        protocolVersion: "2025-06-18",
        capabilities: {},
        clientInfo: { name: "stdout-purity", version: "0" },
      });
      server.notify("notifications/initialized");

      const play = (id: number, code: string) =>
        server.call(id, "tools/call", { name: "play-live-pattern", arguments: { code } });

      const patterns = [`console.log("STDOUT-POLLUTION")\ns("bd sd")`, "while(true){}; note('c4')", "process.exit(1); note('c4')", 's("bd(1000000000,1000000001)")', 's("hh*4")'];
      for (const [i, code] of patterns.entries()) expect(textOf(await play(2 + i, code)), code).toContain("not run");

      // Scores over which the notation engine stumbles: what it says about that is not for the client.
      for (const [i, bars] of ["{|", "CDEF{|GABc|", "[CEG]2{|c4|]"].entries())
        await server.call(20 + i, "tools/call", { name: "play-sheet-music", arguments: { abcNotation: `X:1\nM:4/4\nL:1/4\nK:C\n${bars}\n` } });

      // Every byte the server wrote to stdout is a JSON-RPC message.
      expect(server.lines.length).toBeGreaterThanOrEqual(4);
      for (const line of server.lines) {
        const parsed = JSON.parse(line) as { jsonrpc?: string };
        expect(parsed.jsonrpc).toBe("2.0");
      }
    } finally {
      server.stop();
    }
  }, 60_000);

  it("has nothing in it that could run one", () => {
    for (const file of ["index.js", "server.js"]) expect(readFileSync(new URL(`../dist/${file}`, import.meta.url), "utf8")).not.toMatch(/node:vm|evalScope|strudel-validate-child/);
    expect(existsSync(fileURLToPath(new URL("../dist/strudel-validate-child.js", import.meta.url)))).toBe(false);
  });
});
