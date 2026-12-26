import { SOUNDFONTS } from "../src/music-logic";
import { RECORDINGS_URL } from "../src/sound/recorded";
import { describe, expect, it } from "vitest";
import type { McpServer } from "@modelcontextprotocol/server";
import { Client, InMemoryTransport } from "@modelcontextprotocol/client";
import { createServer } from "../server";
import { createMusicServer } from "../worker/src/index";
import { ABC_GUIDE_TOPICS } from "../src/abc-guide";
import { STRUDEL_GUIDE_TOPICS } from "../src/strudel-guide";
import {
  LEGACY_SHEET_RESOURCE_URI,
  LEGACY_STRUDEL_RESOURCE_URI,
  MUSIC_PROMPTS,
  SHEET_RESOURCE_URI,
  STRUDEL_RESOURCE_URI,
} from "../src/mcp/tool-defs";
import { VERSION } from "../src/version";
import { resourceText } from "./helpers/mcp-result";

// =============================================================================
// Local (stdio/HTTP) vs Cloudflare Worker parity
// =============================================================================
//
// Both transports import their tool definitions from src/shared/tool-defs, but
// they each do their own registration wiring: server.ts goes through
// @modelcontextprotocol/ext-apps' registerAppTool/registerAppResource and reads
// widget HTML from disk, while the Worker calls registerTool/resource directly
// with the HTML inlined at build time. Nothing structural forced those two call
// sites to agree — the `_meta` resourceUri pair was hand-written in both places
// and had already drifted (the Worker emitted the legacy flat spelling, the
// local server didn't). This test drives real clients over InMemoryTransport and
// diffs the wire-level listings, so drift fails here instead of in a host.
//
// The Worker's `env` is only read inside tool handlers (KV cache, analytics,
// API key). Listing never touches it, so an empty object is enough.
const WORKER_ENV = {} as never;

async function connect(server: McpServer) {
  const client = new Client({ name: "parity-test", version: "0.0.0" });
  const [clientTransport, serverTransport] =
    InMemoryTransport.createLinkedPair();
  await Promise.all([
    client.connect(clientTransport),
    server.connect(serverTransport),
  ]);
  return client;
}

// The local server's play-tool descriptions vary with --render-mode; "auto" is
// the default and the mode whose wording matches the (always ext-apps) Worker.
const local = await connect(createServer({ defaultRenderMode: "auto" }));
const worker = await connect(createMusicServer(WORKER_ENV));

const byName = <T extends { name: string }>(xs: T[]) =>
  [...xs].sort((a, b) => a.name.localeCompare(b.name));
const byUri = <T extends { uri: string }>(xs: T[]) =>
  [...xs].sort((a, b) => a.uri.localeCompare(b.uri));

describe("tools/list parity", () => {
  it("exposes the same tool names on both transports", async () => {
    const l = byName((await local.listTools()).tools).map((t) => t.name);
    const w = byName((await worker.listTools()).tools).map((t) => t.name);
    expect(l).toEqual(w);
    // Guard against a listing that is empty on both sides passing vacuously.
    // Counts stay open-ended on purpose — adding a tool should not fail parity.
    expect(l).toContain("play-sheet-music");
    expect(l).toContain("play-live-pattern");
    expect(l.length).toBeGreaterThanOrEqual(5);
  });

  it("exposes identical tool definitions (title, description, schema, annotations, _meta)", async () => {
    const l = byName((await local.listTools()).tools);
    const w = byName((await worker.listTools()).tools);
    expect(l).toEqual(w);
  });

  it("links both play tools to their UI resource in both _meta spellings", async () => {
    for (const client of [local, worker]) {
      const tools = (await client.listTools()).tools;
      const sheet = tools.find((t) => t.name === "play-sheet-music");
      const strudel = tools.find((t) => t.name === "play-live-pattern");
      // Versioned per release: a host caching widgets by URI gets a new entry.
      expect(SHEET_RESOURCE_URI).toBe(`ui://sheet-music/${VERSION}/mcp-app.html`);
      expect(STRUDEL_RESOURCE_URI).toBe(`ui://strudel/${VERSION}/strudel-app.html`);
      expect(sheet?._meta).toEqual({
        ui: { resourceUri: SHEET_RESOURCE_URI },
        "ui/resourceUri": SHEET_RESOURCE_URI,
      });
      expect(strudel?._meta).toEqual({
        ui: { resourceUri: STRUDEL_RESOURCE_URI },
        "ui/resourceUri": STRUDEL_RESOURCE_URI,
      });
    }
  });

  it("marks the play tools non-idempotent (each call starts audio)", async () => {
    for (const client of [local, worker]) {
      const tools = (await client.listTools()).tools;
      for (const name of ["play-sheet-music", "play-live-pattern"]) {
        expect(tools.find((t) => t.name === name)?.annotations).toMatchObject({
          readOnlyHint: true,
          destructiveHint: false,
          idempotentHint: false,
          openWorldHint: false,
        });
      }
    }
  });
});

describe("resources/list parity", () => {
  it("exposes identical resource listings", async () => {
    const l = byUri((await local.listResources()).resources);
    const w = byUri((await worker.listResources()).resources);
    expect(l).toEqual(w);
    for (const uri of [SHEET_RESOURCE_URI, STRUDEL_RESOURCE_URI, LEGACY_SHEET_RESOURCE_URI, LEGACY_STRUDEL_RESOURCE_URI]) {
      expect(l.find((r) => r.uri === uri)?._meta).toMatchObject({
        ui: { availableDisplayModes: ["inline", "fullscreen"] },
      });
    }
    // Both guide families are mirrored as resources, one per topic — derived
    // from the topic lists so adding a topic doesn't need a test edit, but a
    // transport that forgets to mirror one still fails.
    expect(l.filter((r) => r.uri.startsWith("music://guide/")).length).toBe(
      ABC_GUIDE_TOPICS.length,
    );
    expect(
      l.filter((r) => r.uri.startsWith("music://strudel-guide/")).length,
    ).toBe(STRUDEL_GUIDE_TOPICS.length);
  });

  it("advertises the same display modes for cached version URIs", async () => {
    for (const client of [local, worker]) {
      const { resourceTemplates } = await client.listResourceTemplates();
      for (const current of [SHEET_RESOURCE_URI, STRUDEL_RESOURCE_URI]) {
        const pattern = current.replace(VERSION, "{version}");
        const entry = resourceTemplates.find((r) => r.uriTemplate === pattern);
        expect(entry?._meta).toMatchObject({ ui: { availableDisplayModes: ["inline", "fullscreen"] } });
        const old = await client.readResource({ uri: current.replace(VERSION, "0.1.0") });
        expect(old.contents[0]?._meta).toEqual(entry?._meta);
      }
    }
  });

  it("serves both UI resources with the ext-apps mime type and CSP _meta", async () => {
    for (const client of [local, worker]) {
      const sheet = await client.readResource({ uri: SHEET_RESOURCE_URI });
      // The unversioned alias serves the same, current widget.
      const legacy = await client.readResource({ uri: LEGACY_SHEET_RESOURCE_URI });
      expect(resourceText(legacy.contents[0])).toBe(resourceText(sheet.contents[0]));
      expect(legacy.contents[0]?.uri).toBe(LEGACY_SHEET_RESOURCE_URI);
      expect(sheet.contents[0]?.mimeType).toBe("text/html;profile=mcp-app");
      expect(sheet.contents[0]?._meta).toEqual({
        ui: {
          csp: {
            resourceDomains: ["https://music-studio.linxule.com", "https://unpkg.com"],
            connectDomains: ["https://paulrosen.github.io", "https://music-studio.linxule.com"],
          },
          prefersBorder: false,
          availableDisplayModes: ["inline", "fullscreen"],
        },
      });

      const strudel = await client.readResource({ uri: STRUDEL_RESOURCE_URI });
      const legacyStrudel = await client.readResource({ uri: LEGACY_STRUDEL_RESOURCE_URI });
      expect(resourceText(legacyStrudel.contents[0])).toBe(resourceText(strudel.contents[0]));
      expect(strudel.contents[0]?.mimeType).toBe("text/html;profile=mcp-app");
      expect(strudel.contents[0]?._meta).toMatchObject({
        ui: { prefersBorder: false, availableDisplayModes: ["inline", "fullscreen"] },
      });
      expect(legacy.contents[0]?._meta).toEqual(sheet.contents[0]?._meta);
      expect(legacyStrudel.contents[0]?._meta).toEqual(strudel.contents[0]?._meta);
      const csp = (
        strudel.contents[0]?._meta as {
          ui: { csp: { resourceDomains: string[]; connectDomains: string[] } };
        }
      ).ui.csp;
      // Strudel, from us or from npm.
      expect(csp.resourceDomains).toEqual(expect.arrayContaining(["https://music-studio.linxule.com", "https://unpkg.com"]));
      expect(csp.connectDomains).toContain("https://felixroos.github.io");
      // Whatever instrument a score asks for, in either player: from an address that a host lets through.
      const sounds = [SOUNDFONTS.default.url, RECORDINGS_URL].map((url) => new URL(url).origin);
      expect(csp.connectDomains).toEqual(expect.arrayContaining(sounds));
      expect(csp.connectDomains.concat(csp.resourceDomains).join()).not.toContain("*");
    }
  });
});

describe("prompts/list parity", () => {
  it("exposes identical prompt listings", async () => {
    const l = byName((await local.listPrompts()).prompts);
    const w = byName((await worker.listPrompts()).prompts);
    expect(l).toEqual(w);
    expect(l.map((p) => p.name)).toEqual(
      MUSIC_PROMPTS.map((p) => p.name).sort((a, b) => a.localeCompare(b)),
    );
    expect(l.length).toBeGreaterThan(0);
  });
});

describe("tool results — the click-to-play link", () => {
  // Listings are origin-independent (that is what keeps the two transports
  // diffable above), but RESULTS carry a share URL, and the Worker builds it
  // from the origin the request arrived on. That is one of the two deliberate
  // ways the transports' output differs (the other is Strudel validation, at
  // the bottom of this block) — both pinned here so they stay deliberate.

  const linkOf = (content: unknown) =>
    (content as { type: string; uri?: string }[]).find(
      (c) => c.type === "resource_link",
    );

  it("both transports return a resource_link plus the URL in the text", async () => {
    for (const client of [local, worker]) {
      const res = await client.callTool({
        name: "play-live-pattern",
        arguments: { code: 's("bd sd")' },
      });
      const link = linkOf(res.content);
      expect(link?.uri).toContain("/play?c=");
      const text = (res.content as { type: string; text?: string }[])[0]!.text!;
      expect(text).toContain(link!.uri!);
      // The honest tail is replaced, not merely appended to.
      expect(text).not.toContain("create-share-link");
    }
  });

  const textOf = (r: { content: unknown }) =>
    (r.content as { type: string; text?: string }[])[0]!.text!;

  // Only the local server runs patterns (src/sealed). The hosted one reads that they parse, and says that this is all it did.
  it("the local server says what a pattern plays, the hosted one that it was not run there", async () => {
    const played = async (client: Client, args: Record<string, unknown>) => { const res = await client.callTool({ name: "play-live-pattern", arguments: args }); expect(linkOf(res.content)?.uri).toContain("/play?c="); return res; };
    for (const code of ['setcps(0.5)\nstack(s("bd*4"), s("~ cp ~ cp").bank("RolandTR909"))', 's("bd nosuchsound")', 'notAFunction(s("bd"))', "while (true) {}"]) {
      const w = await played(worker, { code });
      expect(w.isError, code).toBeUndefined();
      expect(textOf(w), code).toContain("Syntax checked (the JavaScript and every mini-notation string parse); not run on this server");
      expect(textOf(w), code).not.toMatch(/the code runs|Read from its notes/);
    }
    const [beat] = (await played(local, { code: 'setcps(0.5)\nstack(s("bd*4"), s("~ cp ~ cp").bank("RolandTR909"))' })).content as { text: string }[];
    expect(beat!.text).toContain("- drums: kick every beat, clap beats 2 and 4; same every bar");
    expect((await played(local, { code: 'notAFunction(s("bd"))' })).isError).toBe(true);
    // What does not parse, both find, with its place.
    for (const client of [local, worker]) {
      const broken = await played(client, { code: 'stack(\n  s("bd*4"),\n  s("hh*8"]\n)' });
      expect(broken.isError).toBe(true);
      expect(textOf(broken)).toContain("(3:10)");
    }
  });

  // T5: the Worker used to return an unconditional "sheet music ready" receipt
  // while the local server ran the same ABC through abcjs. Both now validate.
  it("both transports reject the same broken ABC, identically", async () => {
    const args = { abcNotation: "X:1\nK:C\n{}[|" };
    const results = [];
    for (const client of [local, worker]) {
      const res = await client.callTool({ name: "play-sheet-music", arguments: args });
      expect(res.isError, "broken notation must not be reported as ready").toBe(
        true,
      );
      // No point minting a share link to a page that renders an error.
      expect(linkOf(res.content)).toBeUndefined();
      results.push((res.content as { text?: string }[])[0]?.text);
    }
    expect(results[0]).toContain("ABC notation has errors");
    expect(results[0]).toBe(results[1]);
  });

  it("both transports reject a score with no notes or rests", async () => {
    for (const client of [local, worker]) {
      const res = await client.callTool({
        name: "play-sheet-music",
        arguments: { abcNotation: "X:1\nT:Nothing\nK:C\n" },
      });
      expect(res.isError).toBe(true);
      expect((res.content as { text?: string }[])[0]?.text).toContain(
        "no notes or rests",
      );
    }
  });

  it("says the same of a slip in a rhythm", async () => {
    for (const code of ['s("bd [sd hh")', 's("bd sd] hh")', 'stack(s("bd*4"), note("c3 e3 g3,"))', 's("bd(3 8)")', 's("bd**4")', 's("")']) {
      const first = async (client: Client) => { const r = await client.callTool({ name: "play-live-pattern", arguments: { code } }); expect(r.isError, code).toBe(true); return (r.content as { text: string }[])[0]!.text; };
      const hosted = await first(worker);
      expect(hosted, code).toBe(await first(local));
      expect(hosted, code).not.toContain("Expected");
    }
  });

  it("says what it has no place for, and what that is called here", async () => {
    for (const client of [local, worker]) {
      const said = async (name: string, args: Record<string, unknown>) => ((await client.callTool({ name, arguments: args })).content as { text?: string }[]).map((b) => b.text ?? "").join("\n");
      expect(await said("play-sheet-music", { abcNotation: "X:1\nK:C\nCDEF|", bpm: 120 })).toContain('Left out, because this tool has no such argument: "bpm" (here it is tempo).');
      expect(await said("play-live-pattern", { code: 's("bd")', tempo: 90, mood: "dark" })).toContain('"tempo" (here it is bpm), "mood".');
      expect(await said("play-live-pattern", { code: 's("bd")', bpm: 90 })).not.toContain("Left out");
    }
  });

  it("says the same of a good score", async () => {
    const args = { abcNotation: "X:1\nK:C\nCDEF|" };
    const [l, w] = await Promise.all([
      local.callTool({ name: "play-sheet-music", arguments: args }),
      worker.callTool({ name: "play-sheet-music", arguments: args }),
    ]);
    const textOf = (r: typeof l) =>
      (r.content as { type: string; text?: string }[])[0]!.text!;
    // Each links its own origin.
    const strip = (t: string) => t.replace(/\n\n▶ Play in browser: \S+/, "").trim();
    expect(strip(textOf(l))).toBe(strip(textOf(w)));
  });

  it("the Worker links the origin it was reached on; stdio links the hosted one", async () => {
    const custom = await connect(
      createMusicServer(WORKER_ENV, "https://music.example.com"),
    );
    const res = await custom.callTool({
      name: "play-live-pattern",
      arguments: { code: 's("bd")' },
    });
    expect(linkOf(res.content)?.uri).toContain("https://music.example.com/play?");

    // A stdio server has no request context, so it points at the deployed worker.
    const localRes = await local.callTool({
      name: "play-live-pattern",
      arguments: { code: 's("bd")' },
    });
    expect(linkOf(localRes.content)?.uri).toContain(
      "https://music-studio.linxule.com/play?",
    );
  });
});

describe("serverInfo — documented, deliberate differences", () => {
  it("shares name, version and instructions", () => {
    const l = local.getServerVersion();
    const w = worker.getServerVersion();
    expect(l?.name).toBe(w?.name);
    expect(l?.version).toBe(w?.version);
    expect(local.getInstructions()).toBe(worker.getInstructions());
    expect(local.getInstructions()).toBeTruthy();
  });

  it("differs ONLY in the icon URL — the worker serves its own same-origin /icon.png", () => {
    const l = local.getServerVersion() as { icons?: { src: string }[] };
    const w = worker.getServerVersion() as { icons?: { src: string }[] };

    expect(l.icons?.[0]?.src).toBe(
      "https://raw.githubusercontent.com/linxule/mcp-music-studio/main/assets/icons/logo-256.png",
    );
    expect(w.icons?.[0]?.src).toBe(
      "https://music-studio.linxule.com/icon.png",
    );

    // Everything else about serverInfo is identical — normalise the one
    // whitelisted field and the two records must match exactly.
    const norm = (v: unknown) => ({
      ...(v as Record<string, unknown>),
      icons: undefined,
    });
    expect(norm(l)).toEqual(norm(w));
  });
});

describe("UI resources: any earlier release's URI still resolves", () => {
  // claude.ai keeps a connector's tool listing for a while; right after a
  // deploy it asks for the PREVIOUS version's ui:// URI. Before 0.11.1 that was
  // "not found" → "Unable to reach music studio" where the player should be.
  it.each([
    ["ui://strudel/0.11.0/strudel-app.html", "Strudel"],
    ["ui://strudel/0.9.2/strudel-app.html", "Strudel"],
    ["ui://sheet-music/0.11.0/mcp-app.html", "Sheet"],
  ])("%s", async (uri) => {
    for (const client of [local, worker]) {
      const current = uri.startsWith("ui://strudel/") ? STRUDEL_RESOURCE_URI : SHEET_RESOURCE_URI;
      const old = (await client.readResource({ uri })).contents[0]!;
      const now = (await client.readResource({ uri: current })).contents[0]!;
      expect(old.uri).toBe(uri);
      expect(old.mimeType).toBe(now.mimeType);
      expect(resourceText(old)).toBe(resourceText(now));
      expect(old._meta).toEqual(now._meta);
    }
  });

  it("rejects a path segment that is not a release version", async () => {
    for (const client of [local, worker]) {
      await expect(client.readResource({ uri: "ui://strudel/latest/strudel-app.html" })).rejects.toThrow(/not found/);
    }
  });
});
