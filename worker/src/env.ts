// =============================================================================
// Worker Environment Bindings, Analytics, Security Headers & Shared Helpers
// =============================================================================

import { parseClient } from "../../src/shared/parse-client.js";
import {
  SHARE_PARAM_MAX_BYTES,
  SHARE_TTL_SECONDS,
  ShareParamError,
  buildStoredShareUrl,
  clampShareNumber,
  shareId,
  shareKvKey,
  type ShareNumberKey,
  type SharePayload,
} from "../../src/shared/share-url.js";

export type RateLimiterBinding = {
  limit(options: { key: string }): Promise<{ success: boolean }>;
};

export type Env = {
  ANALYTICS: AnalyticsEngineDataset;
  /** Shares, spoken lines and rate limits. Named after what it was made for. */
  DOCS_CACHE: KVNamespace;
  /** Workers AI — renders say() lines (GET /tts). */
  AI?: { run(model: string, input: Record<string, unknown>): Promise<unknown> };
  /** Cloudflare rate-limit bindings for /tts misses (see cloudflare.config.ts). */
  TTS_IP_LIMITER?: RateLimiterBinding;
  TTS_GLOBAL_LIMITER?: RateLimiterBinding;
  /** Per-address limit on lines a tool call warms (say() prerender). */
  TTS_PRERENDER_LIMITER?: RateLimiterBinding;
  /** The month's voice spend — one VoiceBudget Durable Object (worker/src/voice-budget-do.ts). */
  VOICE_BUDGET?: DurableObjectNamespace;
  /** Dollars per month new spoken lines may cost (src/shared/voice-budget.ts). */
  VOICE_BUDGET_USD_PER_MONTH?: string;
  /** Live sessions — one JamSession Durable Object per id (worker/src/session-do.ts). */
  JAM?: DurableObjectNamespace;
  SESSION_NEW_LIMITER?: RateLimiterBinding;
  SESSION_EVENTS_LIMITER?: RateLimiterBinding;
};

// =============================================================================
// Shared CORS & Security Headers
// =============================================================================

export const MCP_CORS_PREFLIGHT_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "Content-Type, Accept, Authorization, mcp-session-id, MCP-Protocol-Version",
  "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
  "Access-Control-Max-Age": "86400",
};

/** The page about privacy is our paper and our letters without a script. */
export const PAPER_CSP =
  "default-src 'none'; style-src 'unsafe-inline'; font-src data:; base-uri 'none'; frame-ancestors 'none'; form-action 'none'";

/** connect-src plus this deployment's own origin (a lab or preview Worker). */
export function withOrigin(domains: string[], origin: string): string[] {
  return domains.includes(origin) ? [...domains] : [...domains, origin];
}

/**
 * The address a budget belongs to. IPv6 is bucketed by /64 — one subscriber
 * line usually gets a whole /64, so keying on the full address would hand a
 * single client 2^64 budgets (Opus, 0.7.0 gauntlet).
 */
export function clientBucket(ip: string): string {
  if (!ip.includes(":")) return ip;
  const [head] = ip.split("%");
  const parts = head.split("::");
  const left = parts[0] ? parts[0].split(":") : [];
  const right = parts.length > 1 && parts[1] ? parts[1].split(":") : [];
  const groups = [
    ...left,
    ...Array(Math.max(0, 8 - left.length - right.length)).fill("0"),
    ...right,
  ];
  return `${groups
    .slice(0, 4)
    .map((g) => g.toLowerCase().replace(/^0+(?=.)/, ""))
    .join(":")}::/64`;
}

// =============================================================================
// Analytics & Bounded Request-Body Reading
// =============================================================================

export function track(
  env: Env,
  data: { blobs: string[]; doubles?: number[]; indexes: string[] },
): void {
  try {
    env.ANALYTICS?.writeDataPoint(data);
  } catch {}
}

/** As much of a request as is read to count it: more than the longest piece takes, with every sign of it escaped (6 x 64 Ki). */
export const COUNTED_BODY_BYTES = 512 * 1024;

export function trackRequest(env: Env, ctx: ExecutionContext, request: Request): void {
  const rawUA = request.headers.get("user-agent") ?? "";
  const client = parseClient(rawUA);
  // Only retain the raw UA for clients we don't recognize (to discover new ones);
  // the coarse `client` label already covers known clients. Data minimization.
  const uaForLog = client === "unknown" ? rawUA.substring(0, 200) : "";

  if (request.method === "GET") {
    // A bare GET /mcp is not a real session in stateless mode (it 406s) — label
    // it "probe" so it isn't conflated with POST-initiated sessions.
    track(env, {
      blobs: ["probe", "", "", uaForLog],
      indexes: [client],
    });
    return;
  }

  if (request.method !== "POST") return;

  ctx.waitUntil(
    readBodyWithinLimit(request.clone(), COUNTED_BODY_BYTES)
      .then((text) => {
        const body: unknown = JSON.parse(text);
        const rpc = body as {
          method?: string;
          params?: { name?: string; arguments?: { topic?: string }; uri?: string };
        } | null;
        const method = rpc?.method ?? "unknown";

        if (method === "tools/call") {
          const tool = rpc?.params?.name ?? "";
          const args = rpc?.params?.arguments ?? {};
          let detail = "";
          if (tool === "get-music-guide" || tool === "get-strudel-guide") {
            detail = args.topic ?? "";
          }
          track(env, {
            blobs: ["tool_call", tool, detail, uaForLog],
            indexes: [client],
          });
        } else if (method === "resources/read") {
          const uri = rpc?.params?.uri ?? "";
          track(env, {
            blobs: ["resource_read", uri, "", uaForLog],
            indexes: [client],
          });
        } else {
          // initialize, tools/list, resources/list, etc.
          track(env, {
            blobs: ["mcp_method", method, "", uaForLog],
            indexes: [client],
          });
        }
      })
      .catch(() => {}),
  );
}

/**
 * Read a request body, refusing it the moment it passes `maxBytes`.
 *
 * `await request.text()` buffered the WHOLE body before the size check, so the
 * 64 KiB cap on POST /share only described what was accepted, not what was
 * read: a chunked 2 MiB upload with no `Content-Length` was pulled into the
 * isolate in full and only then answered with a 413. A `Content-Length` header
 * over the cap is still rejected earlier and more cheaply — this is the floor
 * for the case where the sender simply doesn't declare one.
 *
 * The stream is cancelled on the same iteration that crosses the cap, so the
 * sender stops rather than being drained politely.
 *
 * Exported for tests/worker-share-hardening.test.ts, which drives it with a
 * stream that records whether it was cancelled and how much it handed over.
 */
export async function readBodyWithinLimit(
  request: Request,
  maxBytes: number,
): Promise<string> {
  const body = request.body;
  if (!body) return "";

  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      total += value.byteLength;
      if (total > maxBytes) {
        // Don't await forever on a peer that won't acknowledge the cancel.
        void reader.cancel().catch(() => {});
        throw new ShareParamError("Share body is too large.", 413);
      }
      chunks.push(value as Uint8Array);
    }
  } finally {
    try {
      reader.releaseLock();
    } catch {
      /* already released by cancel() — nothing to undo */
    }
  }

  const joined = new Uint8Array(total);
  let at = 0;
  for (const chunk of chunks) {
    joined.set(chunk, at);
    at += chunk.byteLength;
  }
  // Non-fatal: mangled bytes become U+FFFD and JSON.parse then answers 400,
  // which is the same outcome request.text() produced.
  return new TextDecoder().decode(joined);
}

// =============================================================================
// KV Share Payload Validation, Rate Limiting & Storage
// =============================================================================

/** For whoever posts a piece: plain words. */
export function shareError(err: unknown): Response {
  const status = err instanceof ShareParamError ? err.status : 400;
  const message =
    err instanceof ShareParamError ? err.message : "Malformed share link.";
  return new Response(message, {
    status,
    headers: {
      "content-type": "text/plain; charset=utf-8",
      "x-robots-tag": "noindex",
    },
  });
}

function byteLength(value: string): number {
  return new TextEncoder().encode(value).length;
}

/**
 * Validate an untrusted share payload down to the exact fields the generators
 * read. Anything else is dropped rather than stored — a share must never become
 * a way to smuggle extra keys into a page generator.
 */
export function coerceSharePayload(raw: unknown): SharePayload {
  const body = raw as { kind?: unknown; args?: unknown } | null;
  const args = (body?.args ?? {}) as Record<string, unknown>;

  const str = (
    v: unknown,
    field: string,
    required = false,
  ): string | undefined => {
    if (v === undefined || v === null) {
      if (required) throw new ShareParamError(`Missing "${field}".`, 400);
      return undefined;
    }
    if (typeof v !== "string") {
      throw new ShareParamError(`"${field}" must be a string.`, 400);
    }
    if (byteLength(v) > SHARE_PARAM_MAX_BYTES) {
      throw new ShareParamError(`"${field}" exceeds the size limit.`, 413);
    }
    return v;
  };
  // Finiteness was the only check here, so a stored share could carry
  // `bpm: 1e9` (baked as setcps(4166666)) or `tempo: -1e9`. Clamp to the same
  // ranges the tool schemas declare — see SHARE_NUMBER_BOUNDS.
  const num = (v: unknown, field: ShareNumberKey): number | undefined => {
    if (v === undefined || v === null) return undefined;
    if (typeof v !== "number" || !Number.isFinite(v)) {
      throw new ShareParamError(`"${field}" must be a number.`, 400);
    }
    return clampShareNumber(field, v);
  };

  if (body?.kind === "play") {
    return {
      kind: "play",
      args: {
        code: str(args.code, "code", true)!,
        bpm: num(args.bpm, "bpm"),
        title: str(args.title, "title"),
        autoplay: typeof args.autoplay === "boolean" ? args.autoplay : undefined,
      },
    };
  }
  if (body?.kind === "score") {
    return {
      kind: "score",
      args: {
        abcNotation: str(args.abcNotation, "abcNotation", true)!,
        title: str(args.title, "title"),
        instrument: str(args.instrument, "instrument"),
        style: str(args.style, "style"),
        tempo: num(args.tempo, "tempo"),
        swing: num(args.swing, "swing"),
        drumIntro: num(args.drumIntro, "drumIntro"),
        transpose: num(args.transpose, "transpose"),
      },
    };
  }
  throw new ShareParamError('"kind" must be "play" or "score".', 400);
}

// -----------------------------------------------------------------------------
// Rate limiting the public POST /share route
// -----------------------------------------------------------------------------
//
// /share is unauthenticated and each accepted request can write a 30-day KV
// entry. The per-request caps (64 KiB body, coerced fields) bound the SIZE of
// one share but not the NUMBER of them, so one address could fill the namespace
// at whatever rate it liked.
//
// A fixed window per address is enough here: this is anti-flood, not a quota
// system, and the ids are content digests, so the same pattern posted repeatedly
// rewrites one key rather than consuming the budget's worth of storage. An
// address has an object of its own that counts (VoiceBudget, /share): KV counted
// forty at once as one. If it cannot answer, the request goes through rather
// than the route going down.
//
// The explicit share tool uses this same limiter before storing anything.

/** Counts this request for its address: a 429 when its hour is full, `null` when it may go on. */
export async function enforceShareRateLimit(
  env: Env,
  request: Request,
): Promise<Response | null> {
  if (!env.VOICE_BUDGET) return null;
  // Cloudflare sets CF-Connecting-IP on every edge request; "unknown" is only for `wrangler dev` and tests.
  const address = clientBucket(request.headers.get("CF-Connecting-IP") ?? "unknown");
  let wait: number;
  try {
    const counter = env.VOICE_BUDGET.get(env.VOICE_BUDGET.idFromName(`shares:${address}`));
    ({ wait } = (await (
      await counter.fetch("https://voice-budget/share", { method: "POST" })
    ).json()) as { wait: number });
  } catch {
    return null;
  }
  if (!wait) return null;
  return new Response("Too many share links from this address. Try again later.", {
    status: 429,
    headers: {
      "content-type": "text/plain; charset=utf-8",
      "retry-after": String(wait),
      "x-robots-tag": "noindex",
    },
  });
}

/**
 * Store a payload under its content digest. Returns its /p/<id> URL.
 *
 * The payload is put through `coerceSharePayload` FIRST — the very check
 * `/p/<id>` applies on the way out. Without it, writer and reader disagreed:
 * the tool schemas cap `code`/`abcNotation` in CHARACTERS, so a multibyte
 * pattern of 23 011 chars is 69 011 bytes, sailed past the schema, wrote fine to
 * KV, and then made `/p/<id>` answer 413 — the tool handed back a link that was
 * dead the moment it was minted. Reject before writing; the explicit share
 * operation reports the error instead of returning a broken URL.
 */
export async function storeShare(
  env: Env,
  payload: SharePayload,
  origin: string,
): Promise<string> {
  const storable = coerceSharePayload(payload);
  const id = await shareId(storable);
  await env.DOCS_CACHE.put(shareKvKey(id), JSON.stringify(storable), {
    expirationTtl: SHARE_TTL_SECONDS,
  });
  return buildStoredShareUrl(id, origin);
}
