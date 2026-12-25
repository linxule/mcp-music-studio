/** @file What a session is opened with, and what the AI hears about an argument that update-session does not have: the same on both servers. */
import { afterEach, expect, it, vi, describe } from "vitest";
import { Client, InMemoryTransport } from "@modelcontextprotocol/client";
import { createServer } from "../server";
import { createMusicServer } from "../worker/src/index";

afterEach(() => vi.unstubAllGlobals());
const ID = "abcdefghijklmnop", code = 's("bd*4")';

/** Each server's own way to the sessions, with nobody behind it but a list of what it was sent. */
async function ask(where: "local" | "hosted", tool: string, args: Record<string, unknown>) {
  const sent: { op: string; body: unknown }[] = [];
  const answer = async (url: string, init?: RequestInit) => {
    const op = new URL(url).pathname.split("/").pop()!;
    sent.push({ op: op === "init" ? "new" : op, body: init?.body ? JSON.parse(String(init.body)) : null });
    return Response.json(op === "update" ? { pattern: { rev: 1, code: "", quantize: 1, at: 0 }, applied: null, widgetSeenMsAgo: null, estCycle: null, boundary: null, cps: null } : { id: ID });
  };
  if (where === "local") vi.stubGlobal("fetch", answer);
  const JAM = { idFromName: (name: string) => name, get: () => ({ fetch: (request: Request | string, init?: RequestInit) => (typeof request === "string" ? answer(request, init) : request.text().then((body) => answer(request.url, { body }))) }) };
  const [here, there] = InMemoryTransport.createLinkedPair(), client = new Client({ name: "test", version: "1.0.0" });
  await Promise.all([client.connect(here), (where === "local" ? createServer() : createMusicServer({ JAM } as never)).connect(there)]);
  const { content } = await client.callTool({ name: tool, arguments: args });
  await client.close();
  return { sent, says: (content as { text?: string }[]).map((c) => c.text ?? "").join("\n") };
}

describe.each(["local", "hosted"] as const)("%s", (where) => {
  it("a session opens with the tempo and the picture that were asked for", async () => {
    const { sent } = await ask(where, "play-live-pattern", { code, bpm: 138, visuals: "hydra-kaleid", session: true });
    expect(sent.find(({ op }) => op === "new")?.body).toEqual({ seed: code, bpm: 138, visuals: "hydra-kaleid" });
  });
  it("update-session says what it has no place for, and how it is done", async () => {
    const { sent, says } = await ask(where, "update-session", { session: ID, code, bpm: 90, visuals: "scope" });
    expect(sent.find(({ op }) => op === "update")?.body).toEqual({ code, quantize: 1 });
    expect(says).toMatch(/Left out, because this tool has no such argument: "bpm" \(the tempo goes on; .*setcps\(bpm\/240\)\), "visuals" \(the picture goes on; .*\)\.$/);
    expect((await ask(where, "update-session", { session: ID, code })).says).not.toContain("Left out");
  });
});
