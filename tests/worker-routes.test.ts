import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Client, InMemoryTransport, type CallToolResult } from "@modelcontextprotocol/client";
import { WIDGET_BUILD, createMusicServer } from "../worker/src/index";
import { createServer } from "../server";
import { VERSION } from "../src/version";
import { STAGE_FIGURES_FILE } from "../src/generated/stage-figures-file";
import { STRUDEL_FILE } from "../src/generated/strudel-file";
import { encodeShareParam } from "../src/shared/share-url";
import { readScore } from "../src/score/read";
import { playSheetMusicResult } from "../src/server-logic";
import {
  LOGO_URL,
  NO_INLINE_PLAYER_TAIL,
  NO_INLINE_PLAYER_TAIL_WITH_LINK,
  PLAY_LINK_NAME,
  PLAY_LINK_PREFIX,
  SERVER_ICONS,
  SHEET_RESOURCE_URI,
  STRUDEL_RESOURCE_URI,
  WEBSITE_URL,
  attachPlayLink,
  uiToolMeta,
} from "../src/mcp/tool-defs";
import {
  WORKER_ORIGIN as ORIGIN,
  callWorker as get,
  fakeKv,
  strudelInit,
} from "./helpers/worker-harness";
import { resourceText } from "./helpers/mcp-result";

const shares = (kv: ReturnType<typeof fakeKv>) =>
  kv.puts.filter((p): p is typeof p & { value: string } => p.key.startsWith("share:") && typeof p.value === "string");

function playQuery(code: string, extra: Record<string, string> = {}): string {
  return new URLSearchParams({ c: encodeShareParam(code), ...extra }).toString();
}

afterEach(() => vi.restoreAllMocks());

describe("/health and /healthz", () => {
  it.each(["/health", "/healthz"])("%s reports ok + version as JSON", async (p) => {
    const res = await get(p);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("application/json");
    const body = await res.json();
    expect(body.status).toBe("ok");
    expect(body.version).toBe(VERSION);
  });

  it("exposes the bundled widget build identity so a stale deploy is detectable", async () => {
    const body = await (await get("/health")).json();
    // The Worker inlines dist/*.html at build time; VERSION alone can't tell a
    // fresh deploy from one that skipped `bun run build`.
    expect(body.widgets).toEqual({
      abc: WIDGET_BUILD.abc,
      strudel: WIDGET_BUILD.strudel,
      engine: STRUDEL_FILE,
      stageFigures: STAGE_FIGURES_FILE,
    });
    for (const fp of [body.widgets.abc, body.widgets.strudel]) {
      expect(fp).toMatch(/^[0-9a-f]{8}-\d+$/);
    }
    // Two different widgets must not share a fingerprint.
    expect(body.widgets.abc).not.toBe(body.widgets.strudel);
  });

  it("fingerprints the actual built widget files when dist/ is present", async () => {
    // Belt and braces: the html-as-text plugin falls back to a stub when dist/
    // hasn't been built, and a stub would make the assertions above pass
    // vacuously. When the real files exist, the length half of each fingerprint
    // must match them byte for byte.
    const dist = new URL("../dist/", import.meta.url);
    const files = {
      abc: fileURLToPath(new URL("mcp-app.html", dist)),
      strudel: fileURLToPath(new URL("strudel-app.html", dist)),
    };
    if (!existsSync(files.abc) || !existsSync(files.strudel)) return;

    const body = await (await get("/health")).json();
    for (const key of ["abc", "strudel"] as const) {
      const length = readFileSync(files[key], "utf-8").length;
      expect(body.widgets[key].endsWith(`-${length}`)).toBe(true);
    }
  });

  it("fingerprints exactly what the share pages frame: /widget/sheet (abc) and /widget/strudel", async () => {
    // The worker's FNV-1a, recomputed over the served bytes.
    const fnv = (html: string) => {
      let hash = 0x811c9dc5;
      for (let i = 0; i < html.length; i++) hash = Math.imul(hash ^ html.charCodeAt(i), 0x01000193) >>> 0;
      return `${hash.toString(16).padStart(8, "0")}-${html.length}`;
    };
    const body = await (await get("/health")).json();
    expect(fnv(await (await get("/widget/sheet")).text())).toBe(body.widgets.abc);
    expect(fnv(await (await get("/widget/strudel")).text())).toBe(body.widgets.strudel);
  });
});

describe("/icon.png", () => {
  // Cloudflare serves it before the Worker is asked, whatever stands behind a "?": worker/tests/mcp.test.mjs has it from there.
  it("is the picture itself, among the files", () => {
    const read = (path: string) => readFileSync(new URL(path, import.meta.url));
    expect(read("../worker/static/icon.png").equals(read("../assets/icons/logo-256.png"))).toBe(true);
    expect(read("../worker/static/icon.svg").equals(read("../assets/icons/logo-small.svg"))).toBe(true);
    expect(read("../worker/static/_headers").toString()).toMatch(/^\/icon\.png\n  Access-Control-Allow-Origin: \*\n  Cache-Control: public, max-age=86400$/m);
  });

  it("has a picture for a phone's home screen: 180 by 180 and without transparency, which would turn black there", () => {
    const png = readFileSync(new URL("../worker/static/apple-touch-icon.png", import.meta.url));
    expect([png.readUInt32BE(16), png.readUInt32BE(20), png[25]]).toEqual([180, 180, 2]);
    for (const page of ["home", "listen", "film"]) expect(readFileSync(new URL(`../${page}.html`, import.meta.url), "utf8")).toContain('<link rel="apple-touch-icon" href="/apple-touch-icon.png">');
  });

  it("is fetched from nowhere", async () => {
    const fetched = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("elsewhere"));
    for (const path of ["/icon.png", "/icon.png?a=1", "/icon.png?a=2"]) await get(path);
    expect(fetched).not.toHaveBeenCalled();
  });
});

describe("/favicon.*", () => {
  it.each(["/favicon.ico", "/favicon.png"])(
    "%s leads to our own icon, and asks nobody else",
    async (p) => {
      const res = await get(p);
      expect(res.status).toBe(301);
      expect(res.headers.get("location")).toBe("/icon.png");
      expect(res.headers.get("cache-control")).toContain("max-age=86400");
    },
  );
});

describe("landing page", () => {
  it.each(["/", "/?ref=agentbuffs.com"])("gives %s the public landing-page canonical", async (path) => {
    const res = await get(path);
    expect(await res.text()).toContain('<link rel="canonical" href="https://music-studio.linxule.com/">');
  });

  it("serves HTML carrying the version, connect instructions and favicon link", async () => {
    const res = await get("/");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("text/html; charset=utf-8");
    const html = await res.text();
    expect(html).toContain(`M. S. ${VERSION}`);
    expect(html).not.toContain("__VERSION__");
    // The <link rel="icon"> is the whole reason this route is HTML.
    expect(html).toContain('<link rel="icon" type="image/png" sizes="256x256" href="/icon.png">');
    expect(html).toContain('<link rel="icon" type="image/svg+xml" sizes="any" href="/icon.svg">');
    expect(html).toContain(
      "https://music-studio.linxule.com/mcp",
    );
  });
});

// =============================================================================
// Hosted player pages — the "Tier 3" click-to-play routes
// =============================================================================

describe("GET /play", () => {
  const CODE = 'stack(\n  s("bd*2 sd"),\n  note("c e g").s("gm_flute")\n) // & <hi>';

  it("renders the full player — the real widget, hosted — with the code round-tripped", async () => {
    const res = await get(`/play?${playQuery(CODE)}`);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("text/html; charset=utf-8");

    const html = await res.text();
    const init = strudelInit(html) as { code: string; widget?: string };
    // The whole point: the pattern arrives byte for byte, quotes/newlines/& and all.
    expect(init.code).toBe(CODE);
    expect(init.widget).toBe("/widget/strudel");
    expect(html).not.toContain("__SHARE_INIT__");
  });

  it("opens the same player from an old ?classic=1 link", async () => {
    expect(await (await get(`/play?${playQuery(CODE)}&classic=1`)).text()).toBe(await (await get(`/play?${playQuery(CODE)}`)).text());
  });

  it("serves the widget for the full player, framable only by this origin", async () => {
    const res = await get("/widget/strudel");
    expect(res.status).toBe(200);
    const csp = res.headers.get("content-security-policy")!;
    expect(csp).toContain("frame-ancestors 'self'");
    expect(csp).toContain("https://unpkg.com");
    expect(csp).toMatch(/script-src[^;]*data:/);
    expect(await res.text()).toContain("strudel");
  });

  it("hands out a player that fetches Strudel from the Worker it came from: a lab has the file of its own build", async () => {
    const built = (await (await get("/widget/strudel")).text()).includes(`${WEBSITE_URL}/engine/`);
    const lab = "https://lab.example.workers.dev", server = createMusicServer({} as never, lab), client = new Client({ name: "t", version: "0" });
    const [a, b] = InMemoryTransport.createLinkedPair();
    await Promise.all([client.connect(a), server.connect(b)]);
    const { contents: [player] } = await client.readResource({ uri: STRUDEL_RESOURCE_URI });
    if (built) expect(resourceText(player)).toContain(`${lab}/engine/`);
    expect(resourceText(player)).not.toContain(`${WEBSITE_URL}/engine/`);
    expect((player!._meta as { ui: { csp: { resourceDomains: string[] } } }).ui.csp.resourceDomains).toContain(lab);
    await client.close();
  });

  it("applies bpm through the shared tempo policy", async () => {
    const res = await get(`/play?${playQuery('s("bd")', { bpm: "120" })}`);
    // 120 bpm = 0.5 cps. The generator prepends a setter when the pattern has none.
    expect(strudelInit(await res.text()).code).toContain("setcps(0.5)");
  });

  it("requires intentional Play with or without legacy autoplay parameters", async () => {
    // The full player never carries autoplay; its host sends the widget
    // autoplay: false (src/share-host.ts, pinned below).
    for (const q of [playQuery('s("bd")'), playQuery('s("bd")', { autoplay: "1" })]) {
      expect((strudelInit(await (await get(`/play?${q}`)).text()) as Record<string, unknown>).autoplay).toBeUndefined();
    }
  });

  it("the full player page frames only our widget and loads nothing else", async () => {
    const csp = (await get(`/play?${playQuery('s("bd")')}`)).headers.get("content-security-policy")!;
    expect(csp).toContain("default-src 'none'");
    expect(csp).toContain("frame-src 'self'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).not.toContain("unpkg");
  });

  it("gives the player it frames a CSP that names the same origins the widget declares", async () => {
    const csp = (await get("/widget/strudel")).headers.get("content-security-policy")!;
    expect(csp).toBeTruthy();
    expect(csp).toContain("default-src 'none'");
    // Script CDN and soundfont host — without both the page is silent.
    expect(csp).toContain("https://unpkg.com");
    expect(csp).toContain("https://felixroos.github.io");
    // superdough's AudioWorklets load from a data: URL; without this the
    // worklet synths (supersaw, pulse, crush…) are silent on this page.
    expect(csp).toMatch(/script-src[^;]*data:/);
  });

  it("asks not to be indexed", async () => {
    const res = await get(`/play?${playQuery('s("bd")')}`);
    expect(res.headers.get("x-robots-tag")).toContain("noindex");
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
  });

  it.each(["/play?c=%%%", "/play?c=", "/play?c=not%20base64%21", "/play?bpm=120", "/score?a=", "/score?a=%2F%2Fbad", "/p/NOT-AN-ID"])("a damaged link says so on a page of ours, and leads home: %s", async (link) => {
    const res = await get(link), page = await res.text();
    expect(res.status).toBe(400);
    expect(res.headers.get("content-type")).toContain("text/html");
    expect(res.headers.get("x-robots-tag")).toContain("noindex");
    expect(page).toContain("data-paper");
    expect(page).toContain("This link is damaged: please ask whoever sent it to send it again.");
    expect(page).toMatch(/<a [^>]*href="\/"/);
    expect(page).not.toMatch(/<script|Privacy|__SHARE_INIT__/);
    expect(res.headers.get("content-security-policy")).toContain("default-src 'none'");
  });

  it("whoever posts a piece still gets plain words, and not a page", async () => {
    const res = await get("/share", { method: "POST", body: "nope" }, { DOCS_CACHE: fakeKv().binding });
    expect(res.status).toBe(400);
    expect(res.headers.get("content-type")).toContain("text/plain");
  });

  it("400s when the code param is missing entirely", async () => {
    expect((await get("/play?bpm=120")).status).toBe(400);
  });

  it("400s on a non-numeric bpm", async () => {
    const res = await get(`/play?${playQuery('s("bd")', { bpm: "fast" })}`);
    expect(res.status).toBe(400);
  });

  it("413s on an oversized payload without decoding it", async () => {
    // 128 KiB of base64url — double the 64 KiB decode cap.
    const res = await get(`/play?c=${"A".repeat(128 * 1024)}`);
    expect(res.status).toBe(413);
  });
});

describe("GET /score", () => {
  const ABC = "X:1\nT:Tune & Co\nM:4/4\nK:C\n|:C D E F|G A B c:|";

  it("renders the full player — the real sheet widget, hosted — with the score round-tripped", async () => {
    const q = new URLSearchParams({ a: encodeShareParam(ABC), style: "jazz", tempo: "132", transpose: "-2", title: "Shared tune" });
    const res = await get(`/score?${q}`);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("text/html; charset=utf-8");
    const html = await res.text();
    const init = strudelInit(html) as unknown as {
      kind?: string; code?: string; title?: string; widget?: string; score?: Record<string, unknown>;
    };
    expect(init.kind).toBe("score");
    expect(init.widget).toBe("/widget/sheet");
    // play-sheet-music's own arguments, byte for byte: the widget normalises them as for a tool call.
    expect(init.score).toEqual({ abcNotation: ABC, style: "jazz", tempo: 132, transpose: -2 });
    expect(init.title).toBe("Shared tune");
    expect(init.code).toBeUndefined();
    expect(html).not.toContain("__SHARE_INIT__");
    // Never autoplay: the host sends the widget autoplay: false (tests/share-player.test.ts).
    expect((init as Record<string, unknown>).autoplay).toBeUndefined();
  });

  it("the full score page frames only our widget and loads nothing else", async () => {
    const res = await get(`/score?${new URLSearchParams({ a: encodeShareParam(ABC) })}`);
    const csp = res.headers.get("content-security-policy")!;
    expect(csp).toContain("default-src 'none'");
    expect(csp).toContain("frame-src 'self'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).not.toContain("jsdelivr");
    expect(res.headers.get("x-robots-tag")).toContain("noindex");
  });

  it("serves the sheet widget for the full player: SHEET_CSP, framable only by this origin", async () => {
    const res = await get("/widget/sheet");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("text/html; charset=utf-8");
    const csp = res.headers.get("content-security-policy")!;
    expect(csp).toContain("frame-ancestors 'self'");
    expect(csp).toContain("default-src 'none'");
    // Where its sounds come from, as SHEET_CSP declares.
    expect(csp).toMatch(/script-src[^;]*https:\/\/music-studio\.linxule\.com/);
    expect(csp).toMatch(/script-src[^;]*https:\/\/unpkg\.com/);
    expect(csp).toMatch(/connect-src[^;]*https:\/\/paulrosen\.github\.io/);
    expect(csp).toMatch(/connect-src[^;]*https:\/\/music-studio\.linxule\.com/);
    expect(csp).not.toContain("jsdelivr");
    expect(csp).not.toMatch(/script-src[^;]*data:/);
    expect(res.headers.get("x-robots-tag")).toContain("noindex");
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
  });

  it("hands out a sheet player that fetches Stage figures from the Worker it came from: a lab has the file of its own build", async () => {
    const built = (await (await get("/widget/sheet")).text()).includes(`${WEBSITE_URL}/engine/`);
    const lab = "https://lab.example.workers.dev", server = createMusicServer({} as never, lab), client = new Client({ name: "t", version: "0" });
    const [a, b] = InMemoryTransport.createLinkedPair();
    await Promise.all([client.connect(a), server.connect(b)]);
    const { contents: [player] } = await client.readResource({ uri: SHEET_RESOURCE_URI });
    if (built) expect(resourceText(player)).toContain(`${lab}/engine/`);
    expect(resourceText(player)).not.toContain(`${WEBSITE_URL}/engine/`);
    expect((player!._meta as { ui: { csp: { resourceDomains: string[]; connectDomains: string[] } } }).ui.csp.resourceDomains).toContain(lab);
    expect((player!._meta as { ui: { csp: { resourceDomains: string[]; connectDomains: string[] } } }).ui.csp.connectDomains).toContain(lab);
    await client.close();
  });

  it("400s on a malformed payload and 413s on an oversized one", async () => {
    expect((await get("/score?a=%2F%2Fbad")).status).toBe(400);
    expect((await get(`/score?a=${"A".repeat(128 * 1024)}`)).status).toBe(413);
  });
});

describe("GET /p/<id>", () => {
  const PAYLOAD = { kind: "play", args: { code: 's("bd sd*2")' } };

  it("renders a share read back from KV", async () => {
    const kv = fakeKv({ [`share:${"a".repeat(32)}`]: JSON.stringify(PAYLOAD) });
    const res = await get(`/p/${"a".repeat(32)}`, undefined, {
      DOCS_CACHE: kv.binding,
    });
    expect(res.status).toBe(200);
    expect(strudelInit(await res.text()).code).toBe(PAYLOAD.args.code);
  });

  it("renders a stored score in the full player, also from an old ?classic=1 link", async () => {
    const abc = "X:1\nT:Stored\nM:3/4\nK:G\nG A B|";
    const kv = fakeKv({ [`share:${"d".repeat(32)}`]: JSON.stringify({ kind: "score", args: { abcNotation: abc, style: "waltz" } }) });
    const env = { DOCS_CACHE: kv.binding };
    for (const query of ["", "?classic=1"])
      expect(strudelInit(await (await get(`/p/${"d".repeat(32)}${query}`, undefined, env)).text()))
        .toMatchObject({ kind: "score", widget: "/widget/sheet", score: { abcNotation: abc, style: "waltz" } });
  });

  it("404s a share that expired or never existed", async () => {
    const res = await get(`/p/${"b".repeat(32)}`, undefined, {
      DOCS_CACHE: fakeKv().binding,
    });
    expect(res.status).toBe(404);
    const page = await res.text();
    expect(page).toContain("This link has expired: please ask whoever sent it for a new one.");
    expect(page).toMatch(/<a [^>]*href="\/"/);
  });

  it.each([
    "/p/",
    // Percent-encoded, because a literal `/p/../secret` is normalised to
    // `/secret` by URL parsing before it ever reaches the router.
    "/p/..%2Fsecret",
    "/p/NOTHEX",
    `/p/${"a".repeat(31)}`,
    `/p/${"a".repeat(33)}`,
  ])(
    "400s %s without touching KV",
    async (path) => {
      const kv = fakeKv();
      let reads = 0;
      const res = await get(path, undefined, {
        DOCS_CACHE: {
          ...kv.binding,
          get: async (k: string) => {
            reads++;
            return kv.binding.get(k);
          },
        },
      });
      expect(res.status).toBe(400);
      expect(reads).toBe(0);
    },
  );

  it("re-validates what comes out of KV rather than trusting it", async () => {
    // A row that somehow holds an unknown kind must not reach a generator.
    const kv = fakeKv({
      [`share:${"c".repeat(32)}`]: JSON.stringify({ kind: "evil", args: {} }),
    });
    const res = await get(`/p/${"c".repeat(32)}`, undefined, {
      DOCS_CACHE: kv.binding,
    });
    expect(res.status).toBe(400);
  });
});

describe("POST /share", () => {
  it("stores an oversized pattern and returns its /p/<id> URL", async () => {
    const kv = fakeKv();
    const code = `s("bd") // ${"x".repeat(4000)}`;
    const res = await get(
      "/share",
      {
        method: "POST",
        body: JSON.stringify({ kind: "play", args: { code } }),
      },
      { DOCS_CACHE: kv.binding },
    );

    expect(res.status).toBe(200);
    const { url } = (await res.json()) as { url: string };
    expect(url).toMatch(new RegExp(`^${ORIGIN}/p/[0-9a-f]{32}$`));

    // Stored under the share: prefix with a 30-day TTL, in the existing
    // namespace. (`shares()` filters out the rate-limiter's own bucket, which
    // lives under ratelimit:share: in the same namespace.)
    expect(shares(kv)).toHaveLength(1);
    expect(shares(kv)[0]!.key).toBe(`share:${url.split("/p/")[1]}`);
    expect(shares(kv)[0]!.options?.expirationTtl).toBe(30 * 24 * 60 * 60);

    // ...and it renders.
    const page = await get(new URL(url).pathname, undefined, {
      DOCS_CACHE: kv.binding,
    });
    expect(strudelInit(await page.text()).code).toBe(code);
  });

  it("stores even a short pattern when sharing is explicitly requested", async () => {
    const kv = fakeKv();
    const res = await get(
      "/share",
      { method: "POST", body: JSON.stringify({ kind: "play", args: { code: 's("bd")' } }) },
      { DOCS_CACHE: kv.binding },
    );
    const { url } = (await res.json()) as { url: string };
    expect(url).toContain("/p/");
    expect(shares(kv)).toHaveLength(1);
    expect(JSON.parse(shares(kv)[0]!.value)).toEqual({ kind: "play", args: { code: 's("bd")' } });
    expect(shares(kv)[0]!.options?.expirationTtl).toBe(30 * 24 * 60 * 60);
  });

  it("is content-addressed: posting twice rewrites one key", async () => {
    const kv = fakeKv();
    const body = JSON.stringify({
      kind: "score",
      args: { abcNotation: `X:1\nK:C\n${"CDEF|".repeat(600)}` },
    });
    const first = await get("/share", { method: "POST", body }, { DOCS_CACHE: kv.binding });
    const second = await get("/share", { method: "POST", body }, { DOCS_CACHE: kv.binding });
    expect((await first.json()).url).toBe((await second.json()).url);
    expect([...kv.store.keys()].filter((k) => k.startsWith("share:"))).toHaveLength(1);
  });

  it("drops fields the generators don't read instead of storing them", async () => {
    const kv = fakeKv();
    await get(
      "/share",
      {
        method: "POST",
        body: JSON.stringify({
          kind: "play",
          args: { code: `s("bd") // ${"x".repeat(4000)}`, sneaky: "<script>" },
        }),
      },
      { DOCS_CACHE: kv.binding },
    );
    expect(shares(kv)).toHaveLength(1);
    expect(shares(kv)[0]!.value).not.toContain("sneaky");
  });

  it.each([
    ["a non-POST verb", { method: "GET" }, 405],
    ["a body that isn't JSON", { method: "POST", body: "nope" }, 400],
    ["an unknown kind", { method: "POST", body: '{"kind":"evil","args":{}}' }, 400],
    ["a missing code field", { method: "POST", body: '{"kind":"play","args":{}}' }, 400],
    [
      "a non-string code",
      { method: "POST", body: '{"kind":"play","args":{"code":42}}' },
      400,
    ],
  ])("rejects %s", async (_name, init, status) => {
    const res = await get("/share", init as RequestInit, {
      DOCS_CACHE: fakeKv().binding,
    });
    expect(res.status).toBe(status);
  });

  it("413s a body past the size cap", async () => {
    const res = await get(
      "/share",
      {
        method: "POST",
        body: JSON.stringify({
          kind: "play",
          args: { code: "x".repeat(70 * 1024) },
        }),
      },
      { DOCS_CACHE: fakeKv().binding },
    );
    expect(res.status).toBe(413);
  });

  it("503s rather than 500s when the KV binding is missing", async () => {
    const res = await get("/share", {
      method: "POST",
      body: JSON.stringify({ kind: "play", args: { code: "x".repeat(4000) } }),
    });
    expect(res.status).toBe(503);
  });
});

async function callMusicTool(name: string, args: Record<string, unknown>, env: unknown) {
  const client = new Client({ name: "share-test", version: "0.0.0" });
  const server = createMusicServer(env as never, ORIGIN);
  const [c, s] = InMemoryTransport.createLinkedPair();
  try {
    await Promise.all([client.connect(c), server.connect(s)]);
    const result = await client.callTool({ name, arguments: args });
    return { ...result, content: result.content as { type: string; text?: string; uri?: string }[] };
  } finally {
    await client.close();
    await server.close();
  }
}

const PIECES = [
  { kind: "play", tool: "play-live-pattern", field: "pattern", args: { code: 's("bd sd")', title: "Beat" }, path: "/play?c=" },
  { kind: "score", tool: "play-sheet-music", field: "score", args: { abcNotation: "X:1\nM:4/4\nK:C\nC D E F|", title: "Tune" }, path: "/score?a=" },
] as const;

describe("playback never stores compositions", () => {
  it.each(PIECES)("returns a stateless link for a short $kind without touching KV", async (piece) => {
    const kv = fakeKv();
    const result = await callMusicTool(piece.tool, piece.args, { DOCS_CACHE: kv.binding });
    expect(result.isError).not.toBe(true);
    expect(result.content.find((c) => c.type === "resource_link")?.uri).toContain(`${ORIGIN}${piece.path}`);
    expect(kv.puts).toHaveLength(0);
  });

  it.each(PIECES)("keeps a long $kind playable without storing it or returning a hosted link", async (piece) => {
    const kv = fakeKv();
    const args = piece.kind === "play"
      ? { code: `${piece.args.code} // ${"x".repeat(4000)}` }
      : { abcNotation: `${piece.args.abcNotation}\n% ${"x".repeat(4000)}` };
    const result = await callMusicTool(piece.tool, args, { DOCS_CACHE: kv.binding });
    expect(result.isError).not.toBe(true);
    expect(result.content.some((c) => c.type === "resource_link")).toBe(false);
    expect(kv.puts).toHaveLength(0);
  });

  it("keeps playback independent of an unavailable KV binding", async () => {
    const result = await callMusicTool("play-live-pattern", { code: `s("bd") // ${"x".repeat(4000)}` }, {});
    expect(result.isError).not.toBe(true);
    expect(result.content.some((c) => c.type === "resource_link")).toBe(false);
    expect(result.content[0]!.text).toContain("nothing has played yet");
  });
});

describe("create-share-link explicitly stores compositions", () => {
  it.each(PIECES)("stores the requested $kind for 30 days and returns a working page", async (piece) => {
    const kv = fakeKv();
    const result = await callMusicTool("create-share-link", {
      kind: piece.kind, [piece.field]: piece.args,
    }, { DOCS_CACHE: kv.binding });
    expect(result.isError).not.toBe(true);
    const uri = result.content.find((c) => c.type === "resource_link")?.uri;
    expect(uri).toMatch(new RegExp(`^${ORIGIN}/p/[0-9a-f]{32}$`));
    expect(shares(kv)).toHaveLength(1);
    expect(JSON.parse(shares(kv)[0]!.value)).toEqual({ kind: piece.kind, args: piece.args });
    expect(shares(kv)[0]!.options?.expirationTtl).toBe(30 * 24 * 60 * 60);
    const page = await get(new URL(uri!).pathname, undefined, { DOCS_CACHE: kv.binding });
    expect(page.status).toBe(200);
    const html = await page.text();
    if (piece.kind === "play") expect(strudelInit(html).code).toBe(piece.args.code);
    else {
      const init = strudelInit(html) as unknown as { score?: Record<string, unknown>; title?: string };
      expect(init.score?.abcNotation).toBe(piece.args.abcNotation);
      expect(init.title).toBe(piece.args.title);
    }
  });

  it.each([
    ["missing storage", {}, /unavailable/i],
    ["failed write", { DOCS_CACHE: { get: async () => null, put: async () => { throw new Error("KV failed"); } } }, /KV failed/],
  ])("surfaces %s as a tool error without returning a link", async (_name, env, message) => {
    const result = await callMusicTool("create-share-link", { kind: "play", pattern: { code: 's("bd")' } }, env);
    expect(result.isError).toBe(true);
    expect(result.content.some((c) => c.type === "resource_link")).toBe(false);
    expect(result.content[0]!.text).toMatch(message as RegExp);
  });
});

describe("discovery routes", () => {
  it.each(["/.well-known/mcp/server-card.json", "/mcp/server-card"])("serves SEP-2127 server card on GET and HEAD %s", async (p) => {
    const res = await get(p);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("application/mcp-server-card+json");
    const card = await res.json();
    expect(card.name).toBe("io.github.linxule/mcp-music-studio");
    expect(card.version).toBe(VERSION);
    expect(card.tools).toHaveLength(10);
    expect(card.prompts).toEqual(["compose-beat", "harmonize-melody", "arrange-tune"]);
    const head = await get(p, { method: "HEAD" });
    expect(head.status).toBe(200);
    expect(await head.text()).toBe("");
  });

  it("serves /llms.txt and /robots.txt", async () => {
    const llms = await get("/llms.txt");
    expect(llms.status).toBe(200);
    expect(await llms.text()).toContain("play-live-pattern");
    const robots = await get("/robots.txt");
    expect(robots.status).toBe(200);
    expect(await robots.text()).toContain("Disallow: /p/");
  });
});

describe("unknown routes", () => {
  it.each(["/nope", "/mcp2", "/health/extra"])("%s 404s", async (p) => {
    const res = await get(p);
    expect(res.status).toBe(404);
    expect(await res.text()).toBe("Not found");
  });
});

describe("/film", () => {
  const repo = (path: string) => new URL(`../${path}`, import.meta.url);
  const LANGUAGES = [["/film", "en", "1920", "1080"], ["/film/zh", "zh-Hans", "1080", "1440"]] as const;

  it.each(LANGUAGES)("%s shows the film where one is, and begins only when one presses", async (path, lang, wide, high) => {
    const response = await get(path), html = await response.text();
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("text/html; charset=utf-8");
    expect(response.headers.get("content-security-policy")).toMatch(/^default-src 'none'.*script-src 'unsafe-inline'; img-src 'self'; media-src 'self'$/);
    expect(html).toContain(`<html lang="${lang}"`);
    expect(html).not.toMatch(/__[A-Z_]+__|undefined/);
    // For when it does not come.
    expect(html).toMatch(/<p id="trouble"[^>]* hidden>[^<]+<a [^>]*href="https:\/\/github\.com\/linxule\/mcp-music-studio\/releases\//);
    const [video] = /<video[^>]*>/.exec(html)!;
    for (const word of [" controls", " playsinline", `width="${wide}"`, `height="${high}"`]) expect(video).toContain(word);
    expect(video).not.toMatch(/autoplay|muted|loop/);
    // What a chat shows when the link is pasted there.
    const says = (name: string) => new RegExp(`<meta property="${name}" content="([^"]+)"`).exec(html)?.[1];
    const [film, picture] = [/ src="([^"]+)"/, / poster="([^"]+)"/].map((what) => what.exec(video)![1]!);
    expect([says("og:video"), says("og:image"), says("og:url")]).toEqual([film, picture, path].map((there) => `https://music-studio.linxule.com${there}`));
    expect(existsSync(repo(`worker/static${picture}`))).toBe(true);
    // Whoever wants all of it gets the large one, and whoever reads the other language finds it.
    expect(html).toMatch(/href="https:\/\/github\.com\/linxule\/mcp-music-studio\/releases\/download\/v[\d.]+\/music-studio-[\w.-]+\.mp4"/);
    for (const [other] of LANGUAGES) expect(html).toContain(`href="${other === path ? `https://music-studio.linxule.com${other}` : other}"`);
  });

  it("shows the picture that was pressed in the README", () => {
    expect(readFileSync(repo("worker/static/films/1/music-studio.jpg")).equals(readFileSync(repo("assets/everybody-loud.jpg")))).toBe(true);
  });

  it.each([["README.md", "/film"], ["README.fr.md", "/film"], ["README.ja.md", "/film"], ["README.zh-CN.md", "/film/zh"]])("is where %s leads, from its picture and from the words below it", async (file, path) => {
    const text = readFileSync(repo(file), "utf8"), there = `https://music-studio.linxule.com${path}`;
    expect(text).toContain(`<a href="${there}"><img `);
    expect(text).toContain(`](${there})`);
    expect(text).not.toMatch(/releases\/download\/[^)"]*\.mp4/);
  });

  describe("the film itself, from GitHub", () => {
    const FILM = "/films/1/music-studio.mp4";
    /** GitHub, as it answers: what was asked of it is written down. */
    const github = (status: number, headers: Record<string, string> = {}, body: BodyInit | null = "film") => {
      const asked: { url: string; init: RequestInit }[] = [];
      vi.spyOn(globalThis, "fetch").mockImplementation(async (url, init) => {
        asked.push({ url: String(url), init: init! });
        return new Response(body, { status, headers: { "content-type": "application/octet-stream", "content-disposition": "attachment; filename=x.mp4", "set-cookie": "a=1", ...headers } });
      });
      return asked;
    };

    it.each([[FILM, "music-studio.mp4"], ["/films/1/music-studio-zh.mp4", "music-studio-zh.mp4"]])("%s passes on the part that is asked for, as a film", async (path, name) => {
      const asked = github(206, { "content-range": "bytes 0-3/100", "content-length": "4", etag: '"e"' });
      const response = await get(path, { headers: { range: "bytes=0-3", cookie: "secret=1", "user-agent": "somebody", referer: "https://example.com", authorization: "Bearer x" } });
      expect(asked.map(({ url }) => url)).toEqual([`https://github.com/linxule/mcp-music-studio/releases/download/films-1/${name}`]);
      // Of the visitor nothing but the part that is wanted.
      expect(asked[0]!.init).toMatchObject({ method: "GET", headers: { range: "bytes=0-3" }, redirect: "follow", cache: "no-store" });
      expect(Object.keys(asked[0]!.init.headers!)).toEqual(["range"]);
      expect(response.status).toBe(206);
      expect(Object.fromEntries(response.headers)).toEqual({ "accept-ranges": "bytes", "cache-control": "public, max-age=31536000, immutable", "content-length": "4", "content-range": "bytes 0-3/100", "content-type": "video/mp4", etag: '"e"', "x-content-type-options": "nosniff" });
      expect(await response.text()).toBe("film");
    });

    // GitHub says 501 to the first four.
    it.each(["bytes=-500", "bytes=0-1,5-6", "bytes=5-1", "bytes=", "carrots=1-2", "bytes=1-x", "bytes=0-1\u00a0"])("a range like %s is not passed on, and the whole film comes", async (range) => {
      const asked = github(200, { "content-length": "4" }), response = await get(FILM, { headers: { range } });
      expect(asked[0]!.init.headers).toBeUndefined();
      expect([response.status, await response.text()]).toEqual([200, "film"]);
    });

    it("says so when somebody asks for what is beyond the end", async () => {
      github(416, { "content-range": "bytes */100" }, "<Error/>");
      const response = await get(FILM, { headers: { range: "bytes=999-" } });
      expect([response.status, response.headers.get("content-range"), response.headers.get("cache-control"), await response.text()]).toEqual([416, "bytes */100", "no-store", ""]);
    });

    it.each([404, 403, 429, 500, 501, 503])("GitHub's %i is a film that did not come, and nobody keeps that", async (status) => {
      github(status, {}, "a page about it");
      const response = await get(FILM);
      expect([response.status, response.headers.get("cache-control"), await response.text()]).toEqual([502, "no-store", "The film did not come"]);
    });

    it.each([
      ["a page about some trouble", 200, { "content-type": "text/html; charset=utf-8" }, undefined],
      ["another part than the one that was asked for", 206, { "content-range": "bytes 0-3/100" }, "bytes=50-53"],
      ["a part that says nothing of where it belongs", 206, {}, "bytes=50-53"],
      ["a part when all of it was asked for", 206, { "content-range": "bytes 0-3/100" }, undefined],
    ])("%s does not pass for the film", async (_, status, headers, range) => {
      github(status, headers as Record<string, string>);
      const response = await get(FILM, range ? { headers: { range } } : {});
      expect([response.status, response.headers.get("cache-control"), await response.text()]).toEqual([502, "no-store", "The film did not come"]);
    });

    it("does not wait for ever, and does not fall over when nobody answers", async () => {
      vi.useFakeTimers();
      try {
        vi.spyOn(globalThis, "fetch").mockImplementation((_, init) => new Promise((_, no) => init!.signal!.addEventListener("abort", () => no(new Error("aborted")))));
        const waiting = get(FILM);
        await vi.advanceTimersByTimeAsync(10_000);
        expect((await waiting).status).toBe(502);
      } finally { vi.useRealTimers(); }
    });

    it("fetches two files and nothing else, and only to be looked at", async () => {
      const asked = github(200);
      for (const path of ["/films/1/other.mp4", "/films/1/music-studio.mp4/", "/films/1/music-studio.mp4%00", "/films/2/music-studio.mp4", "/films/1/", "/films/1/..%2f..%2fv0.16.0/x", "/films/1/https://example.com/x.mp4", "/__proto__", "/constructor"]) expect((await get(path)).status, path).toBe(404);
      for (const method of ["POST", "PUT", "DELETE", "OPTIONS", "PATCH"]) {
        const response = await get(FILM, { method });
        expect([method, response.status, response.headers.get("allow")]).toEqual([method, 405, "GET, HEAD"]);
      }
      expect(asked).toEqual([]);
      await get(`${FILM}?url=https://example.com/other.mp4`);
      expect(asked.map(({ url }) => url)).toEqual(["https://github.com/linxule/mcp-music-studio/releases/download/films-1/music-studio.mp4"]);
      await get(FILM, { method: "HEAD" });
      expect(asked[1]!.init.method).toBe("HEAD");
    });
  });
});

describe("/privacy, serverInfo icons & attachPlayLink", () => {
  it("serves the privacy policy without touching bindings", async () => {
    const response = await get("/privacy");
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("text/html");
    const html = await response.text();
    expect(html).toContain("Privacy policy");
    expect(html).toContain("create-share-link");
    expect(html).toContain("not passed on to anyone");
    expect(html).not.toContain("Context7");
  });

  it("advertises logo icon + website in serverInfo and committed 256px SERVER_ICONS", async () => {
    const server = createServer({ defaultRenderMode: "auto" });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: "test-client", version: "1.0.0" });
    await Promise.all([client.connect(clientTransport), server.server.connect(serverTransport)]);
    try {
      const info = client.getServerVersion() as
        | { icons?: { src: string; mimeType?: string; sizes?: string[] }[]; websiteUrl?: string }
        | undefined;
      expect(info?.websiteUrl).toBe(WEBSITE_URL);
      expect(info?.icons?.length).toBeGreaterThan(0);
      expect(info?.icons?.[0]?.src).toBe(LOGO_URL);
      expect(info?.icons?.[0]?.mimeType).toBe("image/png");
      expect(SERVER_ICONS[0]?.src).toContain("assets/icons/logo-256.png");
      expect(SERVER_ICONS[0]?.sizes).toContain("256x256");
    } finally {
      await client.close();
      await server.close();
    }
  });

  it("uiToolMeta returns fresh objects", () => {
    const a = uiToolMeta("ui://x/y.html");
    const b = uiToolMeta("ui://x/y.html");
    expect(a).toEqual({ ui: { resourceUri: "ui://x/y.html" }, "ui/resourceUri": "ui://x/y.html" });
    expect(a).not.toBe(b);
    expect(a.ui).not.toBe(b.ui);
  });

  it("attachPlayLink swaps honest tail once, introduces bare links, skips errors/empty URLs, and handles warned ABC results", () => {
    const URL_LINK = "https://music-studio.linxule.com/play?c=abc";
    const textBlocks = (r: CallToolResult) => r.content.filter((b) => b.type === "text") as { text: string }[];
    const linkBlocks = (r: CallToolResult) => r.content.filter((b) => b.type === "resource_link") as { uri: string; name: string; mimeType?: string }[];
    const withTail = (): CallToolResult => ({ content: [{ type: "text", text: `Ready. ${NO_INLINE_PLAYER_TAIL}` }] });
    const withoutTail = (): CallToolResult => ({ content: [{ type: "text", text: "Parsed with warnings:\nsomething odd" }] });

    const swapped = attachPlayLink(withTail(), URL_LINK);
    expect(textBlocks(swapped)).toHaveLength(1);
    expect(textBlocks(swapped)[0]!.text).toContain(NO_INLINE_PLAYER_TAIL_WITH_LINK);
    expect(textBlocks(swapped)[0]!.text).not.toContain(NO_INLINE_PLAYER_TAIL);
    expect(textBlocks(swapped)[0]!.text).toContain(`${PLAY_LINK_PREFIX}${URL_LINK}`);
    expect(linkBlocks(swapped)).toEqual([{ type: "resource_link", uri: URL_LINK, name: PLAY_LINK_NAME, mimeType: "text/html" }]);

    const two = attachPlayLink({
      content: [
        { type: "text", text: `A. ${NO_INLINE_PLAYER_TAIL}` },
        { type: "text", text: `B. ${NO_INLINE_PLAYER_TAIL}` },
      ],
    }, URL_LINK);
    const joined = textBlocks(two).map((b) => b.text).join("\n");
    expect(joined.match(new RegExp(PLAY_LINK_PREFIX, "g"))).toHaveLength(1);
    expect(joined).toContain(`B. ${NO_INLINE_PLAYER_TAIL}`);

    const bare = attachPlayLink(withoutTail(), URL_LINK);
    expect(textBlocks(bare).map((b) => b.text)).toEqual(["Parsed with warnings:\nsomething odd", `${PLAY_LINK_PREFIX}${URL_LINK}`]);
    expect(linkBlocks(bare)).toHaveLength(1);

    const orig = withTail();
    expect(attachPlayLink(orig, null)).toBe(orig);
    expect(attachPlayLink(orig, undefined)).toBe(orig);
    expect(attachPlayLink(orig, "")).toBe(orig);
    const failed: CallToolResult = { isError: true, content: [{ type: "text", text: `Broken. ${NO_INLINE_PLAYER_TAIL}` }] };
    expect(attachPlayLink(failed, URL_LINK)).toBe(failed);
    expect(linkBlocks(attachPlayLink(failed, URL_LINK, { keepOnError: true }))).toHaveLength(1);

    const sheet = (abcNotation: string) => playSheetMusicResult({ abcNotation }, readScore(abcNotation));
    const warned = sheet("X:1\nM:4/4\nL:1/4\nK:C\nCDEF|CDE|c4|\n");
    const linkedWarned = attachPlayLink(warned, URL_LINK);
    expect(textBlocks(linkedWarned).map((b) => b.text).join("\n")).toContain(`${PLAY_LINK_PREFIX}${URL_LINK}`);
    expect(linkBlocks(linkedWarned)).toHaveLength(1);

    const clean = sheet("X:1\nT:Clean\nM:4/4\nK:C\nCDEF|\n");
    expect(textBlocks(attachPlayLink(clean, URL_LINK))[0]!.text).toContain(NO_INLINE_PLAYER_TAIL_WITH_LINK);
  });
});
