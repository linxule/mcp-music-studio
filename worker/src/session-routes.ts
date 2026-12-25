// =============================================================================
// Live Sessions — routes in front of the JamSession Durable Object
// =============================================================================

import { SESSION_ID_RE, mintSessionId } from "../../src/shared/session.js";
import {
  clientBucket,
  readBodyWithinLimit,
  track,
  type Env,
  type RateLimiterBinding,
} from "./env.js";

/** The widget's frame has an opaque origin; the id is the capability. */
const SESSION_CORS: Record<string, string> = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET, POST, OPTIONS",
  "access-control-allow-headers": "content-type",
  "access-control-max-age": "86400",
  "access-control-expose-headers": "x-session-listening",
};
const SESSION_OPS = new Set(["events", "next", "state", "update", "current", "end"]);
const SESSION_EVENTS_MAX_BYTES = 256 * 1024;
const SESSION_UPDATE_MAX_BYTES = 64 * 1024 * 4 + 1024;

function sessionJson(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      ...SESSION_CORS,
    },
  });
}

/**
 * POST /session/new                → { id }
 * POST /session/<id>/events        widget → log
 * GET  /session/<id>/next          widget long-poll (also its heartbeat)
 * GET  /session/<id>/state         model read
 * POST /session/<id>/update        model write (waits for the widget's answer)
 */
export async function handleSessionRoute(request: Request, env: Env): Promise<Response> {
  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: SESSION_CORS });
  }
  if (!env.JAM) {
    return sessionJson({ error: "live sessions are not available on this deployment" }, 503);
  }
  const url = new URL(request.url);
  const parts = url.pathname.split("/").filter(Boolean);
  const ip = clientBucket(request.headers.get("CF-Connecting-IP") ?? "unknown");
  const limit = async (binding: RateLimiterBinding | undefined): Promise<boolean> => {
    if (!binding) return true;
    try {
      return (await binding.limit({ key: ip })).success;
    } catch {
      return true;
    }
  };

  if (parts.length === 2 && parts[1] === "new") {
    if (request.method !== "POST") return sessionJson({ error: "method not allowed" }, 405);
    if (!(await limit(env.SESSION_NEW_LIMITER))) {
      track(env, { blobs: ["session", "limited", "new"], indexes: ["session"] });
      return sessionJson({ error: "too many new sessions" }, 429);
    }
    const id = mintSessionId();
    const stub = env.JAM.get(env.JAM.idFromName(id));
    // newSession() takes what it knows of this.
    let opens: { seed?: unknown } | null = null;
    try {
      const raw = await readBodyWithinLimit(request, SESSION_UPDATE_MAX_BYTES);
      opens = raw ? (JSON.parse(raw) as { seed?: unknown }) : null;
    } catch {
      /* a session without a seed */
    }
    const res = await stub.fetch(`https://session/init?id=${id}`, {
      method: "POST",
      body: opens ? JSON.stringify(opens) : undefined,
    });
    if (!res.ok) return sessionJson({ error: "could not open a session" }, 502);
    // Counts only, never the id (it works like a password). Cost watch: each
    // open session is a Durable Object awake while its player polls.
    track(env, {
      blobs: ["session", "new", opens?.seed ? "seeded" : "empty"],
      indexes: ["session"],
    });
    return sessionJson({ id });
  }

  const [, id, op] = parts;
  if (parts.length !== 3 || !SESSION_ID_RE.test(id ?? "") || !SESSION_OPS.has(op ?? "")) {
    return sessionJson({ error: "not found" }, 404);
  }
  // Every op is metered (Codex review): a widget polls ~3×/min and posts
  // events every ~1.5 s at most, far under the limit.
  if (!(await limit(env.SESSION_EVENTS_LIMITER))) {
    track(env, { blobs: ["session", "limited", "ops"], indexes: ["session"] });
    return sessionJson({ error: "too many requests" }, 429);
  }
  // Read the body under its cap HERE, before the Durable Object (and before a
  // chunked multi-MB body is buffered whole) — the /share rule (Kimi review).
  let body: string | undefined;
  if (request.method === "POST") {
    try {
      body = await readBodyWithinLimit(
        request,
        op === "update" ? SESSION_UPDATE_MAX_BYTES : SESSION_EVENTS_MAX_BYTES,
      );
    } catch {
      return sessionJson({ error: "body too large" }, 413);
    }
  }
  const stub = env.JAM.get(env.JAM.idFromName(id));
  const forwarded = await stub.fetch(`https://session/${op}${url.search}`, {
    method: request.method,
    body,
    signal: request.signal,
  });
  const headers = new Headers(forwarded.headers);
  for (const [k, v] of Object.entries(SESSION_CORS)) headers.set(k, v);
  return new Response(forwarded.body, { status: forwarded.status, headers });
}
