import { afterEach, describe, expect, it, vi } from "vitest";
import { Client, InMemoryTransport } from "@modelcontextprotocol/client";
import { createServer } from "../server";
import { createMusicServer } from "../worker/src/index";
import { createShareInputSchema, createShareResult, patternShareSchema, scoreShareSchema, uploadShare } from "../src/shared/share-tool";
import { playLiveInputSchema, playSheetInputSchema } from "../src/shared/tool-defs";
import { DEFAULT_SHARE_ORIGIN, SHARE_PARAM_MAX_BYTES } from "../src/shared/share-url";

afterEach(() => vi.unstubAllGlobals());

const plays = async () => ({ content: [] });

describe("the share schema lists what a share carries", () => {
  // 0.11.1 stopped reusing the play tools' full schemas here (5.3k characters
  // of every first contact). A field added to a play tool must be added here
  // too, or deliberately left out with a reason.
  const NOT_CARRIED = ["theme", "session"];
  it("score: every play-sheet-music field", () => {
    expect(Object.keys(scoreShareSchema.shape).sort()).toEqual(Object.keys(playSheetInputSchema.shape).sort());
  });
  it("pattern: every play-live-pattern field except theme and session", () => {
    expect(Object.keys(patternShareSchema.shape).sort()).toEqual(
      Object.keys(playLiveInputSchema.shape).filter((k) => !NOT_CARRIED.includes(k)).sort(),
    );
  });
  it("theme and session are not carried, and nothing is said of it: the description does", async () => {
    const store = vi.fn(async () => "https://example.test/p/1");
    const result = await createShareResult(createShareInputSchema.parse({ kind: "play", pattern: { code: 's("bd")', theme: "nord", session: true } }), store, plays);
    expect(store).toHaveBeenCalledExactlyOnceWith({ kind: "play", args: { code: 's("bd")' } });
    expect(JSON.stringify(result.content)).not.toContain("Left out");
  });
});

describe("explicit sharing", () => {
  it("uploads exactly the selected piece and explains access and expiry", async () => {
    const store = vi.fn(async () => `${DEFAULT_SHARE_ORIGIN}/p/${"a".repeat(32)}`);
    const args = createShareInputSchema.parse({
      kind: "score", score: { abcNotation: "X:1\nK:C\nCDEF|", title: "Sketch" },
    });
    const result = await createShareResult(args, store, plays);
    expect(store).toHaveBeenCalledExactlyOnceWith({ kind: "score", args: args.score });
    expect(result.isError).toBeUndefined();
    expect(JSON.stringify(result.content)).toContain("Anyone with this link");
    expect(JSON.stringify(result.content)).toContain("30 days");
    expect(JSON.stringify(result.content)).toContain("refreshes");
  });

  it("folds the live visual preset into the shared pattern", async () => {
    const store = vi.fn<Parameters<typeof createShareResult>[1]>(async () => `${DEFAULT_SHARE_ORIGIN}/p/${"b".repeat(32)}`);
    await createShareResult(createShareInputSchema.parse({
      kind: "play", pattern: { code: 's("bd")', visuals: "pianoroll" },
    }), store, plays);
    expect(store.mock.calls[0]![0]).toMatchObject({ kind: "play", args: {
      code: expect.stringContaining("pianoroll"),
    } });
  });

  it.each([
    { kind: "play" as const },
    { kind: "score" as const, pattern: { code: 's("bd")' } },
    { kind: "play" as const, pattern: { code: 's("bd")' }, score: { abcNotation: "X:1\nK:C\nC|" } },
  ])("does not store missing, mismatched or ambiguous inputs", async (args) => {
    const store = vi.fn();
    const result = await createShareResult(args, store, plays);
    expect(result.isError).toBe(true);
    expect(store).not.toHaveBeenCalled();
  });

  it("rejects an oversized UTF-8 upload before storage", async () => {
    const store = vi.fn();
    const result = await createShareResult({
      kind: "play", pattern: { code: "音".repeat(SHARE_PARAM_MAX_BYTES / 2) },
    }, store, plays);
    expect(result.isError).toBe(true);
    expect(store).not.toHaveBeenCalled();
  });

  it("reports storage failure instead of returning a dead link", async () => {
    const result = await createShareResult({ kind: "play", pattern: { code: 's("bd")' } },
      async () => { throw new Error("Storage unavailable."); }, plays);
    expect(result.isError).toBe(true);
    expect(result.content.some(c => c.type === "resource_link")).toBe(false);
  });

  it("local sharing sends only the selected payload to the fixed service", async () => {
    const url = `${DEFAULT_SHARE_ORIGIN}/p/${"a".repeat(32)}`;
    const fetcher = vi.fn(async () => Response.json({ url }));
    vi.stubGlobal("fetch", fetcher);
    const payload = { kind: "play" as const, args: { code: 's("bd")' } };
    expect(await uploadShare(payload)).toBe(url);
    expect(fetcher).toHaveBeenCalledWith(`${DEFAULT_SHARE_ORIGIN}/share`, expect.objectContaining({
      method: "POST", redirect: "error", body: JSON.stringify(payload),
    }));
  });

  it("reports a rate limit and rejects an unexpected returned origin", async () => {
    const fetcher = vi.fn()
      .mockResolvedValueOnce(new Response("limited", { status: 429 }))
      .mockResolvedValueOnce(Response.json({ url: "https://unexpected.example/p/abc" }));
    vi.stubGlobal("fetch", fetcher);
    const payload = { kind: "play" as const, args: { code: 's("bd")' } };
    await expect(uploadShare(payload)).rejects.toThrow("Too many share requests");
    await expect(uploadShare(payload)).rejects.toThrow("invalid link");
  });
});

describe("both servers try a piece before they store it, and say what they left out", () => {
  const PAGE = "a".repeat(32);
  /** What each stores and says. The local one stores by a request, the hosted one in its own store. */
  const ask = async (where: "local" | "hosted", args: Record<string, unknown>) => {
    const stored: unknown[] = [], env = { DOCS_CACHE: { get: async () => null, put: async (key: string, value: string) => { if (key.startsWith("share:")) stored.push(JSON.parse(value)); } } };
    if (where === "local") vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => { stored.push(JSON.parse(String(init.body))); return Response.json({ url: `${DEFAULT_SHARE_ORIGIN}/p/${PAGE}` }); });
    const [here, there] = InMemoryTransport.createLinkedPair(), client = new Client({ name: "test", version: "1.0.0" });
    await Promise.all([client.connect(here), (where === "local" ? createServer() : createMusicServer(env as never)).connect(there)]);
    const { content, isError = false } = await client.callTool({ name: "create-share-link", arguments: args });
    await client.close();
    return { stored, isError, says: (content as { text?: string }[]).map((c) => c.text ?? "").join("\n") };
  };
  const tune = "X:1\nM:4/4\nL:1/4\nK:C\nC D E F|";

  describe.each(["local", "hosted"] as const)("%s", (where) => {
    it.each([
      ["a tempo by the other tool's name", { kind: "play", pattern: { code: 's("bd*4")', tempo: 138 } }, { kind: "play", args: { code: 's("bd*4")' } }, '"tempo" (here it is bpm)'],
      ["a bpm for a score", { kind: "score", score: { abcNotation: tune, bpm: 70 } }, { kind: "score", args: { abcNotation: tune } }, '"bpm" (here it is tempo)'],
      ["something beside the piece", { kind: "play", pattern: { code: 's("bd*4")' }, colour: "red" }, { kind: "play", args: { code: 's("bd*4")' } }, '"colour"'],
    ])("%s", async (_what, args, stored, left) => {
      expect(await ask(where, args)).toEqual({ stored: [stored], isError: false, says: expect.stringMatching(/^Share link created/) });
      expect((await ask(where, args)).says).toContain(`Left out, because this tool has no such argument: ${left}.`);
    });
    it.each([
      ["code that does not parse", { kind: "play", pattern: { code: "s('bd*4'" } }, "failed to evaluate"],
      ["a mini-notation that does not", { kind: "play", pattern: { code: 's("bd*4 [sd")' } }, "failed to evaluate"],
      ["words that are no tune", { kind: "score", score: { abcNotation: "hello there" } }, "That is not ABC notation"],
      ["a tune without notes", { kind: "score", score: { abcNotation: "X:1\nK:C\n" } }, "no notes"],
    ])("%s is not stored", async (_what, args, why) => {
      const { stored, isError, says } = await ask(where, args);
      expect({ stored, isError }).toEqual({ stored: [], isError: true });
      expect(says).toContain(why);
      expect(says).toMatch(/Nothing was stored\.$/);
    });
  });
  it("a name that nobody defined stops the local server, which runs the code", async () => {
    expect(await ask("local", { kind: "play", pattern: { code: "wobble(4)" } })).toMatchObject({ stored: [], isError: true });
  });
});
