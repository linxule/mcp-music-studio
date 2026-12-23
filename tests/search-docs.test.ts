import { afterEach, describe, expect, it, vi } from "vitest";
import { createServer } from "../server";
import { Client, InMemoryTransport } from "@modelcontextprotocol/client";
import {
  buildSearchCacheKey,
  searchMusicDocs,
  SEARCH_DOCS_MAX_CHARS,
  SEARCH_DOCS_MAX_QUERY,
} from "../src/shared/tool-defs";

afterEach(() => vi.restoreAllMocks());

const textOf = (result: { content: Array<{ type: string; text?: string }> }) =>
  result.content[0]?.text ?? "";

describe("search-music-docs MCP tool", () => {
  async function withClient<T>(fn: (client: Client) => Promise<T>): Promise<T> {
    const server = createServer();
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: "test-client", version: "1.0.0" });
    await Promise.all([client.connect(clientTransport), server.server.connect(serverTransport)]);
    try {
      return await fn(client);
    } finally {
      await client.close();
      await server.close();
    }
  }

  it.each([
    {
      label: "returns search results on 200",
      args: { query: "how to use note function" },
      mock: () => new Response("# Strudel Docs\n\nHow to use `note()` function...", { status: 200 }),
      isError: false,
      contains: ["note()"],
      urlPart: "strudel_cc",
    },
    {
      label: "returns friendly message when empty",
      args: { query: "xyznonexistent" },
      mock: () => new Response("", { status: 200 }),
      isError: false,
      contains: ["No results", "xyznonexistent"],
    },
    {
      label: "returns error on HTTP 500",
      args: { query: "test query" },
      mock: () => new Response("Internal Server Error", { status: 500 }),
      isError: true,
      contains: ["failed", "500"],
    },
    {
      label: "searches the Strudel site",
      args: { query: "mini notation" },
      mock: () => new Response("docs content", { status: 200 }),
      isError: false,
      contains: ["docs content"],
      urlPart: "strudel_cc",
    },
  ])("$label", async ({ args, mock, isError, contains, urlPart }) => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(mock());
    const result = await withClient((c) => c.callTool({ name: "search-music-docs", arguments: args }));
    expect(Boolean(result.isError)).toBe(isError);
    const text = textOf(result as { content: Array<{ type: string; text?: string }> });
    for (const part of contains) expect(text).toContain(part);
    if (urlPart) expect(fetchSpy.mock.calls[0]?.[0]).toContain(urlPart);
  });

  it("returns error on network failure", async () => {
    vi.spyOn(globalThis, "fetch").mockRejectedValueOnce(new Error("Network timeout"));
    const result = await withClient((c) =>
      c.callTool({ name: "search-music-docs", arguments: { query: "test query" } }),
    );
    expect(result.isError).toBe(true);
    expect(textOf(result as { content: Array<{ type: string; text?: string }> })).toContain("Network timeout");
  });
});

describe("searchMusicDocs (shared core)", () => {
  it("serves cache hits without fetching and writes fresh fetches to cachePut", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const hit = await searchMusicDocs("anything", { cacheGet: async () => "CACHED DOCS" });
    expect(textOf(hit)).toBe("CACHED DOCS");
    expect(fetchSpy).not.toHaveBeenCalled();

    const cachePut = vi.fn(async () => {});
    fetchSpy.mockResolvedValueOnce(new Response("fresh docs", { status: 200 }));
    await searchMusicDocs("note function", { cachePut });
    expect(cachePut).toHaveBeenCalledTimes(1);
    expect(cachePut.mock.calls[0]?.[1]).toContain("fresh docs");
  });

  it("retries 429 once with Bearer auth only when a ctx7sk key is present", async () => {
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response("rate limited", { status: 429 }))
      .mockResolvedValueOnce(new Response("AUTHED DOCS", { status: 200 }));

    const authed = await searchMusicDocs("fm synthesis", { apiKey: "ctx7sk-secret" });
    expect(textOf(authed)).toContain("AUTHED DOCS");
    expect(fetchSpy).toHaveBeenCalledTimes(2);
    expect((fetchSpy.mock.calls[1]?.[1]?.headers as Record<string, string>)?.Authorization).toBe("Bearer ctx7sk-secret");

    fetchSpy.mockReset();
    fetchSpy.mockResolvedValueOnce(new Response("rate limited", { status: 429 }));
    const unauthed = await searchMusicDocs("x", {});
    expect(unauthed.isError).toBe(true);
    expect(textOf(unauthed)).toContain("429");
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it("truncates oversized payloads and caps/hashes queries within KV's 512-byte key limit", async () => {
    const big = "a".repeat(SEARCH_DOCS_MAX_CHARS + 5000);
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(new Response(big, { status: 200 }));
    const truncated = textOf(await searchMusicDocs("big", {}));
    expect(truncated.length).toBeLessThan(big.length);
    expect(truncated).toContain("results truncated");

    const cacheGet = vi.fn(async () => null);
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("docs", { status: 200 }));
    await searchMusicDocs("q".repeat(SEARCH_DOCS_MAX_QUERY + 100), { cacheGet });
    expect(cacheGet.mock.calls[0]?.[0]).toBe(await buildSearchCacheKey("q".repeat(SEARCH_DOCS_MAX_QUERY)));

    cacheGet.mockClear();
    await searchMusicDocs("🎹".repeat(SEARCH_DOCS_MAX_QUERY), { cacheGet });
    expect(new TextEncoder().encode(String(cacheGet.mock.calls[0]?.[0])).byteLength).toBeLessThanOrEqual(512);
  });
});
