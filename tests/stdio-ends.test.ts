/** The local server ends when its client has gone, whatever it was asked before. */
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";

const server = fileURLToPath(new URL("../dist/index.js", import.meta.url));

// It checks a pattern in a process of its own, which it keeps warm: with that, it once stayed for ever.
const pattern = ["play-live-pattern", { code: 's("bd")' }] as const;
it.skipIf(!existsSync(server)).each([
  ["node", ...pattern],
  ["bun", ...pattern],
  ["node", "play-sheet-music", { abcNotation: "X:1\nK:C\nCDEF|" }],
])("run by %s, ends after %s", { timeout: 30_000 }, async (runtime, name, args) => {
  const child = spawn(runtime === "node" ? process.execPath : runtime, [server, "--stdio"], { stdio: ["pipe", "pipe", "ignore"] });
  const ended = new Promise<string>((done) => child.on("exit", (code, signal) => done(signal ?? `code ${code}`)));
  const say = (message: object) => child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", ...message })}\n`);
  say({ id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test", version: "0" } } });
  say({ method: "notifications/initialized" });
  say({ id: 2, method: "tools/call", params: { name, arguments: args } });
  let heard = "";
  await new Promise<void>((answered) => child.stdout.on("data", (chunk) => { if (/"id":2\b/.test((heard += chunk))) answered(); }));
  expect(heard).not.toMatch(/"isError":true|failed to evaluate/i);
  child.stdin.end();
  const patience = setTimeout(() => child.kill("SIGKILL"), 8_000);
  expect(await ended).toBe("code 0");
  clearTimeout(patience);
});
