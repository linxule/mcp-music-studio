import { describe, expect, it } from "vitest";
import { Client, InMemoryTransport } from "@modelcontextprotocol/client";
import worker, { COUNTED_BODY_BYTES, createMusicServer, readBodyWithinLimit } from "../worker/src/index";
import { SHARE_RATE_LIMIT_MAX, SHARE_RATE_LIMIT_WINDOW_SECONDS } from "../worker/src/voice-budget-do";
import { MAX_SOURCE_CHARS } from "../src/shared/input-bounds";
import {
  SHARE_PARAM_MAX_BYTES,
  decodeShareParam,
} from "../src/shared/share-url";

// =============================================================================
// Hardening of the public share surface — F5 (rate limit) and F6/F7 on the
// worker's own paths.
// =============================================================================

import {
  WORKER_ORIGIN as ORIGIN,
  NOOP_CTX as CTX,
  callWorker as call,
  createWaitCtx,
  fakeBudgetNs,
  fakeKv,
  strudelInit,
} from "./helpers/worker-harness";

const postShare = (body: unknown, env: unknown, ip = "203.0.113.7") =>
  call(
    "/share",
    { method: "POST", body: JSON.stringify(body), headers: { "CF-Connecting-IP": ip } },
    env,
  );

/** A pattern too long for a stateless playback link. */
const longCode = (tag: string) => `s("bd") // ${tag} ${"x".repeat(4000)}`;

// -----------------------------------------------------------------------------
// F5 — POST /share was unauthenticated with no rate limit
// -----------------------------------------------------------------------------

describe("POST /share rate limit", () => {
  const share = (env: unknown, tag: string, ip?: string) => postShare({ kind: "play", args: { code: longCode(tag) } }, env, ip);
  const full = async (env: unknown, ip?: string, links = SHARE_RATE_LIMIT_MAX) => {
    for (let i = 0; i < links; i++) expect((await share(env, `a${i}`, ip)).status).toBe(200);
  };
  const place = (now?: () => Date) => {
    const kv = fakeKv(), counters = fakeBudgetNs(now);
    return { kv, counters, env: { DOCS_CACHE: kv.binding, VOICE_BUDGET: counters.ns } };
  };

  it("accepts exactly the budget, then 429s with a Retry-After", async () => {
    const { env } = place();
    await full(env);
    const blocked = await share(env, "over");
    expect(blocked.status).toBe(429);
    const retryAfter = Number(blocked.headers.get("retry-after"));
    expect(retryAfter).toBeGreaterThan(0);
    expect(retryAfter).toBeLessThanOrEqual(SHARE_RATE_LIMIT_WINDOW_SECONDS);
  });

  it("counts those that come at once, each of them", async () => {
    const { env, kv } = place();
    const answers = await Promise.all(Array.from({ length: SHARE_RATE_LIMIT_MAX + 10 }, (_, i) => share(env, `at once ${i}`)));
    expect(answers.map(({ status }) => status).filter((status) => status === 200)).toHaveLength(SHARE_RATE_LIMIT_MAX);
    expect(answers.filter(({ status }) => status === 429)).toHaveLength(10);
    expect(kv.puts).toHaveLength(SHARE_RATE_LIMIT_MAX);
  });

  it("counts per address, and a line with all of its /64 is one", async () => {
    const { env } = place();
    await full(env, "198.51.100.1");
    expect((await share(env, "more", "198.51.100.1")).status).toBe(429);
    expect((await share(env, "other", "198.51.100.2")).status).toBe(200);
    await full(env, "2001:db8:1:2::1");
    expect((await share(env, "the next address", "2001:db8:1:2:ffff::9")).status).toBe(429);
    expect((await share(env, "the next house", "2001:db8:1:3::1")).status).toBe(200);
  });

  it("ends the hour when it said, however often one asks, and then keeps nothing of it", async () => {
    let now = Date.parse("2026-12-24T12:00:00Z");
    const { env, kv, counters } = place(() => new Date(now));
    await full(env);
    const until = now + SHARE_RATE_LIMIT_WINDOW_SECONDS * 1000, puts = kv.puts.length;
    now = until - 60_000;
    for (const tag of ["x", "y"]) expect((await share(env, tag)).headers.get("retry-after")).toBe("60");
    expect(kv.puts.length).toBe(puts);
    const counter = counters.at("shares:203.0.113.7");
    expect(counter.state.alarm).toBe(until);
    expect(JSON.stringify([...counter.state.store])).not.toContain("203.0.113.7");
    now = until;
    await counter.instance.alarm();
    expect(counter.state.store.size).toBe(0);
    await full(env);
    expect((await share(env, "over again")).status).toBe(429);
  });

  it("keeps its count when the object is put away and comes back", async () => {
    const { env, counters } = place();
    await full(env);
    counters.forget();
    expect((await share(env, "over")).status).toBe(429);
  });

  it("lets a link through when nobody can count, rather than taking the route down", async () => {
    const down = { idFromName: (name: string) => name, get: () => ({ fetch: async () => { throw new Error("having a day"); } }) };
    for (const VOICE_BUDGET of [down, undefined]) expect((await share({ DOCS_CACHE: fakeKv().binding, VOICE_BUDGET }, "down")).status).toBe(200);
  });

  it.each([
    { kind: "play", pattern: { code: 's("bd")' } },
    { kind: "score", score: { abcNotation: "X:1\nK:C\nCDEF|" } },
  ])("prevents capped MCP $kind share requests from storing anything", async (args) => {
    const ip = "198.51.100.8", { env, kv } = place();
    await full(env, ip);
    const before = kv.puts.length;
    const result = await callMusicTool("create-share-link", args, env, new Request(`${ORIGIN}/mcp`, { headers: { "CF-Connecting-IP": ip } }));
    expect(result.isError).toBe(true);
    expect(result.content[0]!.text).toMatch(/too many share requests/i);
    expect(result.content.some((c) => c.type === "resource_link")).toBe(false);
    expect(kv.puts).toHaveLength(before);
  });

  it("shares one budget between POST /share and the MCP share tool", async () => {
    const ip = "198.51.100.9", { env, kv } = place();
    await full(env, ip, SHARE_RATE_LIMIT_MAX - 1);
    const before = kv.puts.length;
    const request = new Request(`${ORIGIN}/mcp`, { headers: { "CF-Connecting-IP": ip } });
    const created = await callMusicTool("create-share-link", { kind: "play", pattern: { code: 's("bd")' } }, env, request);
    expect(created.isError).not.toBe(true);
    expect(kv.puts).toHaveLength(before + 1);
    expect((await share(env, "blocked", ip)).status).toBe(429);
    const blocked = await callMusicTool("create-share-link", { kind: "score", score: { abcNotation: "X:1\nK:C\nCDEF|" } }, env, request);
    expect(blocked.isError).toBe(true);
    expect(kv.puts).toHaveLength(before + 1);
  });

  it("does not store or consume the share budget when playing a long pattern", async () => {
    const { env, kv, counters } = place();
    const result = await callMusicTool("play-live-pattern", { code: longCode("playback") }, env, new Request(`${ORIGIN}/mcp`));
    expect(result.isError).not.toBe(true);
    expect(result.content.some((c) => c.type === "resource_link")).toBe(false);
    expect(counters.calls).toEqual([]);
    expect(kv.puts).toHaveLength(0);
  });
});

// -----------------------------------------------------------------------------
// F6 — numbers reaching the page generators, on the KV path
// -----------------------------------------------------------------------------

async function callMusicTool(
  name: string,
  args: Record<string, unknown>,
  env: unknown,
  request?: Request,
) {
  const client = new Client({ name: "share-hardening", version: "0.0.0" });
  const server = createMusicServer(env as never, ORIGIN, request);
  const [c, s] = InMemoryTransport.createLinkedPair();
  try {
    await Promise.all([client.connect(c), server.connect(s)]);
    const res = await client.callTool({ name, arguments: args });
    return { ...res, content: res.content as { type: string; text?: string; uri?: string }[] };
  } finally {
    await client.close();
    await server.close();
  }
}

async function callPlayLive(args: Record<string, unknown>, env: unknown) {
  return (await callMusicTool("play-live-pattern", args, env)).content;
}

describe("share numbers are clamped on every path", () => {
  it("clamps an absurd bpm posted to /share before it reaches the page", async () => {
    const kv = fakeKv();
    const code = longCode("bpm");
    const res = await postShare(
      { kind: "play", args: { code, bpm: 1e9 } },
      { DOCS_CACHE: kv.binding },
    );
    const { url } = (await res.json()) as { url: string };
    expect(JSON.parse(String(kv.puts.find((p) => p.key.startsWith("share:"))!.value)).args.bpm).toBe(300);

    const page = await call(new URL(url).pathname, undefined, { DOCS_CACHE: kv.binding });
    // 300 bpm → setcps(1.25), not setcps(4166666).
    expect(strudelInit(await page.text()).code).toContain("setcps(1.25)");
  });

  it("clamps a negative bpm rather than baking a negative cps", async () => {
    const kv = fakeKv();
    const res = await postShare(
      { kind: "play", args: { code: longCode("neg"), bpm: -120 } },
      { DOCS_CACHE: kv.binding },
    );
    const { url } = (await res.json()) as { url: string };
    const page = await call(new URL(url).pathname, undefined, { DOCS_CACHE: kv.binding });
    const code = strudelInit(await page.text()).code;
    expect(code).not.toMatch(/setcps\(-/);
    // 40 bpm is the floor → 40/60/4.
    expect(code).toContain("setcps(0.1667)");
  });

  it("clamps the score numbers read back out of KV", async () => {
    const kv = fakeKv();
    await postShare(
      {
        kind: "score",
        args: {
          abcNotation: `X:1\nK:C\n% ${"z".repeat(4000)}\nCDEF|`,
          tempo: 1e9,
          swing: 9999,
          drumIntro: -4,
          transpose: 99,
        },
      },
      { DOCS_CACHE: kv.binding },
    );
    const stored = JSON.parse(
      String(kv.puts.find((p) => p.key.startsWith("share:"))!.value),
    ).args;
    expect(stored).toMatchObject({ tempo: 240, swing: 75, drumIntro: 0, transpose: 12 });
  });

  it("clamps a hostile value already sitting in KV on the way out", async () => {
    // KV holds what we wrote, but a payload reaching a page generator is never
    // trusted on provenance — coerceSharePayload re-clamps on read.
    const id = "0".repeat(32);
    const kv = fakeKv({
      [`share:${id}`]: JSON.stringify({
        kind: "play",
        args: { code: 's("bd")', bpm: 1e9 },
      }),
    });
    const page = await call(`/p/${id}`, undefined, { DOCS_CACHE: kv.binding });
    expect(strudelInit(await page.text()).code).toContain("setcps(1.25)");
  });
});

// -----------------------------------------------------------------------------
// F7 — the `visuals` preset used to be dropped from the link
// -----------------------------------------------------------------------------

describe("the share link carries the visuals preset", () => {
  it("folds a hydra preset into the /play link the tool returns", async () => {
    const content = await callPlayLive(
      { code: 's("bd sd")', visuals: "hydra-kaleid" },
      { DOCS_CACHE: fakeKv().binding },
    );
    const link = content.find((c) => c.type === "resource_link");
    const code = decodeShareParam(new URL(link!.uri!).searchParams.get("c")!);
    expect(code).toContain("initHydra(");
    expect(code).toContain("kaleid(");
  });

  it("folds a draw preset, and the linked page actually renders it", async () => {
    const content = await callPlayLive(
      { code: 's("bd sd")', visuals: "pianoroll" },
      { DOCS_CACHE: fakeKv().binding },
    );
    const link = content.find((c) => c.type === "resource_link");
    const page = await call(
      new URL(link!.uri!).pathname + new URL(link!.uri!).search,
      undefined,
      { DOCS_CACHE: fakeKv().binding },
    );
    expect(strudelInit(await page.text()).code).toContain("pianoroll(");
  });

  it("drops `theme` — it never reaches the standalone page", async () => {
    const content = await callPlayLive(
      { code: 's("bd sd")', theme: "sonicPink" },
      { DOCS_CACHE: fakeKv().binding },
    );
    const link = content.find((c) => c.type === "resource_link");
    expect(link!.uri).not.toContain("theme");
    expect(link!.uri).not.toContain("sonicPink");
  });
});

// -----------------------------------------------------------------------------
// F1 — POST /share buffered the whole body before checking its size
// -----------------------------------------------------------------------------
//
// `await request.text()` ran BEFORE the 64 KiB check, so a chunked upload with
// no Content-Length was read in full and only then answered 413.

/** A body that never ends, reporting how much was pulled and whether it stopped. */
function endlessBody(chunkBytes: number) {
  const chunk = new Uint8Array(chunkBytes).fill(0x61); // "a"
  const log = { chunks: 0, bytes: 0, cancelled: false };
  const stream = new ReadableStream<Uint8Array>({
    pull(controller) {
      log.chunks++;
      log.bytes += chunkBytes;
      controller.enqueue(chunk.slice());
    },
    cancel() {
      log.cancelled = true;
    },
  });
  return { log, stream };
}

/** Minimal Request stand-in: the helper reads only `.body`. */
const streamingRequest = (stream: ReadableStream<Uint8Array>) =>
  ({ body: stream }) as unknown as Request;

describe("a request to /mcp is counted without being read to its end", () => {
  const counted = async (body: BodyInit) => {
    const points: { blobs: string[] }[] = [], { ctx, flush } = createWaitCtx();
    const headers = { "content-type": "application/json", accept: "application/json, text/event-stream" };
    const answer = await worker.fetch(new Request(`${ORIGIN}/mcp`, { method: "POST", body, headers, duplex: "half" } as RequestInit), { ANALYTICS: { writeDataPoint: (p: { blobs: string[] }) => void points.push(p) } } as never, ctx);
    await flush();
    return { answer, points };
  };

  it("stops where the transport stops, or before", async () => {
    const CHUNK = 64 * 1024, SENT = 16 * 1024 * 1024;
    let read = 0;
    const { answer, points } = await counted(new ReadableStream<Uint8Array>({
      pull(controller) { if ((read += CHUNK) > SENT) controller.close(); else controller.enqueue(new Uint8Array(CHUNK).fill(0x61)); },
    }));
    expect(answer.status).toBe(413);
    // The transport reads 4 MiB. What is read for counting must not go on after that.
    expect(read).toBeGreaterThan(4 * 1024 * 1024);
    expect(read).toBeLessThanOrEqual(4 * 1024 * 1024 + 4 * CHUNK);
    expect(points).toEqual([]);
  });

  it("counts the longest piece there can be, with every sign of it escaped", async () => {
    const code = `s('bd') // ${"\u97f3".repeat(MAX_SOURCE_CHARS - 11)}`;
    const body = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "convert-abc-to-strudel", arguments: { abcNotation: code } } })
      .replace(/[^\x20-\x7e]/g, (sign) => `\\u${sign.charCodeAt(0).toString(16).padStart(4, "0")}`);
    expect(body.length).toBeGreaterThan(6 * (MAX_SOURCE_CHARS - 20));
    expect(body.length).toBeLessThan(COUNTED_BODY_BYTES);
    expect((await counted(body)).points.map(({ blobs }) => blobs.slice(0, 2))).toEqual([["tool_call", "convert-abc-to-strudel"]]);
  });
});

describe("POST /share does not buffer an oversized body", () => {
  it("cancels the stream as soon as the cap is passed", async () => {
    // 16 KiB chunks: 4 fill the 64 KiB cap, the 5th trips it.
    const CHUNK = 16 * 1024;
    const { log, stream } = endlessBody(CHUNK);

    await expect(
      readBodyWithinLimit(streamingRequest(stream), SHARE_PARAM_MAX_BYTES),
    ).rejects.toMatchObject({ name: "ShareParamError", status: 413 });

    expect(log.cancelled).toBe(true);
    // Anything past that means the body was still being drained after the
    // decision had already been made.
    const chunksToCap = SHARE_PARAM_MAX_BYTES / CHUNK;
    expect(log.chunks).toBeLessThanOrEqual(chunksToCap + 2);
    expect(log.bytes).toBeLessThanOrEqual(SHARE_PARAM_MAX_BYTES + 2 * CHUNK);
  });

  it("returns a body that fits, unchanged", async () => {
    const text = JSON.stringify({ kind: "play", args: { code: 's("bd")' } });
    const bytes = new TextEncoder().encode(text);
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(bytes.slice(0, 5));
        controller.enqueue(bytes.slice(5));
        controller.close();
      },
    });
    await expect(
      readBodyWithinLimit(streamingRequest(stream), SHARE_PARAM_MAX_BYTES),
    ).resolves.toBe(text);
  });

  it("accepts a body sitting exactly on the cap", async () => {
    const bytes = new Uint8Array(SHARE_PARAM_MAX_BYTES).fill(0x61);
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(bytes);
        controller.close();
      },
    });
    const out = await readBodyWithinLimit(
      streamingRequest(stream),
      SHARE_PARAM_MAX_BYTES,
    );
    expect(out.length).toBe(SHARE_PARAM_MAX_BYTES);
  });

  it("still 413s a declared oversize before the body is read at all", async () => {
    const res = await worker.fetch(
      new Request(`${ORIGIN}/share`, {
        method: "POST",
        headers: { "content-length": String(SHARE_PARAM_MAX_BYTES + 1) },
      }),
      { DOCS_CACHE: fakeKv().binding } as never,
      CTX,
    );
    expect(res.status).toBe(413);
  });

  it("413s an oversized body through the route and stores nothing", async () => {
    const kv = fakeKv();
    const res = await call(
      "/share",
      {
        method: "POST",
        body: "x".repeat(SHARE_PARAM_MAX_BYTES + 100),
        headers: { "CF-Connecting-IP": "203.0.113.55" },
      },
      { DOCS_CACHE: kv.binding },
    );
    expect(res.status).toBe(413);
    expect(kv.puts.some((p) => p.key.startsWith("share:"))).toBe(false);
  });
});

// -----------------------------------------------------------------------------
// F10 — a payload that stored fine but 413'd on read
// -----------------------------------------------------------------------------
//
// The tool schemas cap code in CHARACTERS; /p/<id> validates BYTES. A multibyte
// pattern could pass the schema, write to KV, and hand back a link that 413s.

/** `n` characters of a 3-byte code point. */
const multibyte = (chars: number) => "音".repeat(chars);

describe("a stored share is always readable", () => {
  it("rejects an explicit share that /p/<id> would reject", async () => {
    const kv = fakeKv();
    // 23011 chars is inside the tool's character limit; x3 bytes is over the
    // 64 KiB byte cap the reader applies.
    const code = multibyte(23011);
    expect(new TextEncoder().encode(code).length).toBeGreaterThan(
      SHARE_PARAM_MAX_BYTES,
    );

    const result = await callMusicTool("create-share-link", { kind: "play", pattern: { code } }, { DOCS_CACHE: kv.binding });
    const content = result.content;

    expect(result.isError).toBe(true);
    expect(content[0]!.text).toMatch(/64 KiB/);
    expect(content.some((c) => c.type === "resource_link")).toBe(false);
    expect(content.some((c) => c.type === "text")).toBe(true);
    // And nothing unreadable was written.
    expect(kv.puts.some((p) => p.key.startsWith("share:"))).toBe(false);
  });

  it("round-trips a multibyte payload that sits just under the cap", async () => {
    const kv = fakeKv();
    // Sharing is explicit; this multibyte payload must survive the byte cap.
    const code = `s("bd") // ${multibyte(2000)}`;
    expect(new TextEncoder().encode(code).length).toBeLessThan(
      SHARE_PARAM_MAX_BYTES,
    );

    const result = await callMusicTool("create-share-link", { kind: "play", pattern: { code } }, { DOCS_CACHE: kv.binding });
    expect(result.isError).not.toBe(true);
    const content = result.content;
    const link = content.find((c) => c.type === "resource_link");
    expect(link?.uri).toContain("/p/");

    const page = await call(new URL(link!.uri!).pathname, undefined, {
      DOCS_CACHE: kv.binding,
    });
    expect(page.status).toBe(200);
    expect(strudelInit(await page.text()).code).toContain("音");
  });

  it("rejects an oversized score payload before writing it", async () => {
    const kv = fakeKv();
    const abcNotation = `X:1\nK:C\n% ${multibyte(23000)}\nCDEF|`;
    const res = await callMusicTool("create-share-link", {
      kind: "score", score: { abcNotation },
    }, { DOCS_CACHE: kv.binding });
    expect(res.isError).toBe(true);
    const content = res.content;
    expect(content.some((b) => b.type === "resource_link")).toBe(false);
    expect(kv.puts.some((p) => p.key.startsWith("share:"))).toBe(false);
  });
});
