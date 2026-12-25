// =============================================================================
// GET /tts & /tts/budget — say() and sing() lines, rendered once and cached
//
// The widget's say(text) registers `/tts?voice=&text=` as a sample, so speech
// is a sound in the mix: on the beat, recordable, the same on every host
// (browser speechSynthesis never played in the Claude mobile app). This route
// is unauthenticated and each MISS costs a Workers AI call, so: lines are
// capped (TTS_MAX_CHARS), voices are an allowlist of the model's synthetic
// voices, clips are cached in KV by a digest of voice + text (a repeat is a KV
// read), and only misses cost anything: each is charged against the month's
// voice budget (VoiceBudget DO) after the per-address rate limits.
// =============================================================================

import { bytesToBase64 } from "../../src/bytes-to-base64.js";
import { extractSayLines } from "../../src/shared/say-lines.js";
import { ASR_MODEL, mp3Info, parseWhisperWords } from "../../src/shared/sing.js";
import {
  TTS_MAX_BYTES,
  TTS_MODEL,
  normalizeTts,
  ttsUrl,
  type TtsRequest,
} from "../../src/shared/tts.js";
import {
  asrChars,
  budgetMicro,
  dayCapMicro,
  lineChars,
  usd,
  type VoiceLedger,
} from "../../src/shared/voice-budget.js";
import { clientBucket, track, type Env } from "./env.js";

/** How long a rendered clip stays cached. */
export const TTS_TTL_SECONDS = 30 * 24 * 60 * 60;

export async function ttsCacheKey(request: TtsRequest): Promise<string> {
  const bytes = new TextEncoder().encode(`${request.voice}\u0000${request.text}`);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  const hex = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
  return `tts:v1:${hex}`;
}

/** Workers AI hands audio back as a stream, raw bytes, or base64 JSON, by model. */
async function audioBytes(output: unknown): Promise<Uint8Array> {
  if (output instanceof ReadableStream) return new Uint8Array(await new Response(output).arrayBuffer());
  if (output instanceof ArrayBuffer) return new Uint8Array(output);
  if (output instanceof Uint8Array) return output;
  const audio = (output as { audio?: unknown } | null)?.audio;
  if (typeof audio === "string") return Uint8Array.from(atob(audio), (c) => c.charCodeAt(0));
  throw new Error("text-to-speech returned no audio");
}

const TTS_HEADERS = {
  "content-type": "audio/mpeg",
  // The URL names the content (voice + text), so the clip never changes.
  "cache-control": "public, max-age=31536000, immutable",
  // superdough fetch()es samples from the widget's sandboxed origin.
  "access-control-allow-origin": "*",
  "x-content-type-options": "nosniff",
  "x-robots-tag": "noindex",
};

const budgetStub = (ns: DurableObjectNamespace) => ns.get(ns.idFromName("global"));

/** GET /tts/budget — how much of the month's voice budget is spent (public, numbers only). */
export async function handleVoiceBudgetStatus(env: Env): Promise<Response> {
  const headers = {
    "content-type": "application/json",
    "access-control-allow-origin": "*",
    "cache-control": "no-store",
  };
  const monthBudget = budgetMicro(env.VOICE_BUDGET_USD_PER_MONTH);
  if (!env.VOICE_BUDGET) {
    return new Response(JSON.stringify({ error: "no voice budget bound" }), {
      status: 503,
      headers,
    });
  }
  const res = await budgetStub(env.VOICE_BUDGET).fetch(
    `https://voice-budget/status?budgetMicro=${monthBudget}`,
  );
  const { ledger } = (await res.json()) as { ledger: VoiceLedger };
  return new Response(
    JSON.stringify({
      month: ledger.month,
      spentUsd: usd(ledger.monthMicro),
      budgetUsd: usd(monthBudget),
      today: ledger.day,
      spentTodayUsd: usd(ledger.dayMicro),
      todayCapUsd: usd(dayCapMicro(monthBudget)),
    }),
    { headers },
  );
}

/**
 * The clip another caller is rendering: one KV read (free when it rendered in
 * this colo), then the VoiceBudget DO, which holds us until that render posts
 * its bytes (≤ 3 s). KV alone can't do it across colos — this colo may keep
 * reading a cached miss. Null when the render failed or ran long.
 */
async function waitForClip(
  env: Env,
  budget: DurableObjectStub,
  key: string,
): Promise<ArrayBuffer | Uint8Array | null> {
  try {
    const cached = await env.DOCS_CACHE?.get(key, "arrayBuffer");
    if (cached) return cached;
  } catch {
    /* ask the DO */
  }
  try {
    const res = await budget.fetch("https://voice-budget/wait", {
      method: "POST",
      body: JSON.stringify({ key }),
    });
    if (res.status !== 200) return null;
    const clip = new Uint8Array(await res.arrayBuffer());
    return clip.byteLength > 0 ? clip : null;
  } catch {
    return null;
  }
}

/** What became of one line: the clip, or the status and reason the player is told. */
type LineOutcome =
  | { ok: true; bytes: ArrayBuffer | Uint8Array; cached: boolean; stored?: Promise<void> }
  | { ok: false; status: number; message: string; retryAfter?: string; reason?: "ip-limit" };

/**
 * Who is asking for a line, and which per-address limiter counts it. The
 * player (GET /tts) is held to TTS_IP_LIMITER. A tool call warming its own
 * lines (say() prerender) has the MCP client's address — for claude.ai,
 * servers every user shares — so it gets the looser TTS_PRERENDER_LIMITER
 * instead: enough for a busy shared host, not a scripted client warming 8
 * lines a call up to the global limit. The global limiter and the voice budget
 * apply to both.
 * `gated`: the limiters already counted this request (a words request counts
 * once, though it may pay for a clip AND a transcription).
 */
type LineCaller = {
  ip: string;
  limiter: "TTS_IP_LIMITER" | "TTS_PRERENDER_LIMITER";
  renderOnMiss: boolean;
  label: "" | "prerender-";
  gated?: boolean;
};

const tooMany = (message: string, retryAfter = "60"): LineOutcome => ({
  ok: false,
  status: 429,
  message,
  retryAfter,
});

/**
 * The fairness gates: Cloudflare's rate-limit bindings, per address, then
 * everyone. One client can't take the whole budget in a minute. Cost is the
 * voice budget, in paidRender. Null = pass.
 */
async function fairnessGate(env: Env, caller: LineCaller): Promise<LineOutcome | null> {
  if (caller.gated) return null;
  try {
    const perAddress = env[caller.limiter];
    if (perAddress && !(await perAddress.limit({ key: caller.ip })).success) {
      return {
        ok: false,
        status: 429,
        message: "Too many new spoken lines from this address. Try again in a minute.",
        retryAfter: "60",
        reason: "ip-limit",
      };
    }
    if (env.TTS_GLOBAL_LIMITER && !(await env.TTS_GLOBAL_LIMITER.limit({ key: "all" })).success) {
      return tooMany("Speech rendering is busy. Try again in a minute.");
    }
  } catch {
    return tooMany("Speech rendering is busy. Try again in a minute.");
  }
  return null;
}

/** One paid model call whose output is cached under `key`. */
interface PaidJob {
  /** KV key of the output; also the in-flight key in the VoiceBudget DO. */
  key: string;
  /** What it costs, in Aura-2 characters (the budget's one unit). */
  chars: number;
  /** Analytics: blob2 prefix after the caller's label ("" = a clip, "words-"). */
  kind: "" | "words-";
  voice: string;
  /** For the analytics `doubles` (the line's length). */
  length: number;
  /** The model call. A throw is a refusal: the reservation is given back. */
  call(ai: NonNullable<Env["AI"]>): Promise<unknown>;
  /** The call's output → the bytes to cache. A throw keeps the charge (it may be billed). */
  bytes(output: unknown): Promise<Uint8Array>;
  /** Shown as "<failed> failed: <reason>". */
  failed: string;
}

/**
 * Cache → fairness limits → voice budget (with the in-flight hand-over) →
 * model → cache. Every paid call /tts makes comes through here — a say()
 * clip and a sing() transcription alike — so the gates cannot drift apart.
 * `stored` settles once fresh output is in KV.
 */
async function paidRender(
  env: Env,
  ctx: ExecutionContext,
  job: PaidJob,
  caller: LineCaller,
): Promise<LineOutcome> {
  const { key, chars } = job;
  const tag = (what: string) => `${caller.label}${job.kind}${what}`;
  try {
    const cached = await env.DOCS_CACHE?.get(key, "arrayBuffer");
    if (cached) {
      track(env, {
        blobs: ["tts", tag("hit"), job.voice],
        doubles: [job.length],
        indexes: ["tts"],
      });
      return { ok: true, bytes: cached, cached: true };
    }
  } catch {
    /* KV unwell — render instead */
  }
  // A miss on HEAD renders nothing: HEAD only answers "is it cached?".
  if (!caller.renderOnMiss) return { ok: false, status: 404, message: "" };
  const refused = await fairnessGate(env, caller);
  if (refused) return refused;
  // Cost: reserve this call's exact price against the month (and the day's
  // share of it). Fails CLOSED — no budget bound, or a budget that can't be
  // checked, renders nothing; the piece plays without the line and says so.
  if (!env.VOICE_BUDGET) {
    return tooMany("Speech rendering is not available here (no voice budget).", "3600");
  }
  const budget = budgetStub(env.VOICE_BUDGET);
  const monthBudget = budgetMicro(env.VOICE_BUDGET_USD_PER_MONTH);
  type Verdict = {
    ok?: boolean;
    reason?: "month" | "day" | "inflight";
    ledger?: VoiceLedger;
  };
  // With the key, the DO also marks the line in flight — or answers "inflight"
  // without charging when another caller is rendering it right now.
  const reserveLine = async (withKey: boolean): Promise<Verdict> => {
    const res = await budget.fetch("https://voice-budget/reserve", {
      method: "POST",
      body: JSON.stringify({
        chars,
        budgetMicro: monthBudget,
        ...(withKey ? { key } : {}),
      }),
    });
    return (await res.json()) as Verdict;
  };
  let chargedIn: { month: string; day: string };
  let marked = true;
  try {
    let verdict = await reserveLine(true);
    if (verdict.reason === "inflight") {
      // The tool-time prerender and the player ask for the same line at once:
      // wait for the other render's output instead of paying for it twice.
      const clip = await waitForClip(env, budget, key);
      if (clip) {
        track(env, {
          blobs: ["tts", tag("hit"), job.voice],
          doubles: [job.length],
          indexes: ["tts"],
        });
        return { ok: true, bytes: clip, cached: true };
      }
      track(env, {
        blobs: ["tts", `${job.kind}inflight-timeout`, job.voice],
        doubles: [chars],
        indexes: ["tts"],
      });
      // No clip: render it ourselves (the first render may have failed and
      // freed the key; if it is still going, this pays twice).
      verdict = await reserveLine(true);
      if (verdict.reason === "inflight") {
        marked = false;
        verdict = await reserveLine(false);
      }
    }
    if (!verdict.ok || !verdict.ledger) {
      track(env, {
        blobs: ["tts", "budget", verdict.reason ?? "unknown"],
        doubles: [chars],
        indexes: ["tts"],
      });
      return verdict.reason === "day"
        ? tooMany(
            "Today's share of the voice budget is used up. New spoken lines return tomorrow; lines already heard still play.",
            "3600",
          )
        : tooMany(
            "This month's voice budget is used up. New spoken lines return next month; lines already heard still play.",
            "86400",
          );
    }
    chargedIn = { month: verdict.ledger.month, day: verdict.ledger.day };
  } catch {
    return tooMany("Speech rendering is busy. Try again in a minute.");
  }
  // However the render ends, the line is no longer in flight: /done hands the
  // clip (empty on failure) to anyone waiting on it. A lost /done only means
  // the DO forgets the key at its TTL and its waiters render the line too.
  const done = (clip?: Uint8Array) =>
    marked
      ? budget
          .fetch("https://voice-budget/done", {
            method: "POST",
            headers: { "x-line-key": key },
            body: clip ?? new Uint8Array(0),
          })
          .then(
            () => undefined,
            () => undefined,
          )
      : Promise.resolve();
  // Refund ONLY when the model refused the call. Once it has returned output
  // the render may be billed, so a failure on our side keeps the charge.
  // The refund also clears the in-flight key.
  const giveBack = () =>
    ctx.waitUntil(
      budget
        .fetch("https://voice-budget/refund", {
          method: "POST",
          body: JSON.stringify({ chars, ...chargedIn, ...(marked ? { key } : {}) }),
        })
        .then(
          () => undefined,
          () => undefined,
        ),
    );
  if (!env.AI) {
    giveBack(); // nothing was called
    return { ok: false, status: 503, message: "Speech rendering is unavailable." };
  }
  let output: unknown;
  try {
    output = await job.call(env.AI);
  } catch (err) {
    giveBack();
    return {
      ok: false,
      status: 502,
      message: `${job.failed} failed: ${(err as Error)?.message ?? "unknown error"}`,
    };
  }
  let bytes: Uint8Array;
  try {
    bytes = await job.bytes(output);
  } catch (err) {
    ctx.waitUntil(done());
    return {
      ok: false,
      status: 502,
      message: `${job.failed} failed: ${(err as Error)?.message ?? "unknown error"}`,
    };
  }
  if (bytes.byteLength === 0 || bytes.byteLength > TTS_MAX_BYTES) {
    ctx.waitUntil(done());
    return {
      ok: false,
      status: 502,
      message: `${job.failed} returned an unusable ${job.kind ? "result" : "clip"}.`,
    };
  }
  // Waiters get the bytes from the DO straight away, in whatever colo they are.
  const stored = Promise.all([
    (async () => {
      try {
        await env.DOCS_CACHE?.put(key, bytes, { expirationTtl: TTS_TTL_SECONDS });
      } catch {
        /* the next request renders again */
      }
    })(),
    done(bytes),
  ]).then(() => undefined);
  track(env, {
    blobs: ["tts", tag("miss"), job.voice],
    doubles: [job.length],
    indexes: ["tts"],
  });
  return { ok: true, bytes, cached: false, stored };
}

/** One say() line's clip: Aura-2, MP3, cached by voice + text. */
async function renderLine(
  env: Env,
  ctx: ExecutionContext,
  line: TtsRequest,
  caller: LineCaller,
): Promise<LineOutcome> {
  return paidRender(
    env,
    ctx,
    {
      key: await ttsCacheKey(line),
      chars: lineChars(line.text),
      kind: "",
      voice: line.voice,
      length: line.text.length,
      call: (ai) => ai.run(TTS_MODEL, { text: line.text, speaker: line.voice, encoding: "mp3" }),
      bytes: audioBytes,
      failed: "Speech rendering",
    },
    caller,
  );
}

/** Longest a clip is assumed to be when its MP3 frames can't be read (240 chars of speech). */
const ASSUMED_CLIP_SECONDS = 30;

/**
 * A sing() line: the say() clip plus where each word is in it (Whisper),
 * cached as JSON under the clip's key + ":words". Counts once against the
 * fairness limits; pays for the clip (when it isn't cached) and the
 * transcription (≈ 2% of the clip), each reserved and handed over in flight
 * like any line. The JSON names no origin — the route adds the clip URL.
 */
async function renderWords(
  env: Env,
  ctx: ExecutionContext,
  line: TtsRequest,
  caller: LineCaller,
): Promise<LineOutcome> {
  const key = `${await ttsCacheKey(line)}:words`;
  try {
    const cached = await env.DOCS_CACHE?.get(key, "arrayBuffer");
    if (cached) {
      track(env, {
        blobs: ["tts", `${caller.label}words-hit`, line.voice],
        doubles: [line.text.length],
        indexes: ["tts"],
      });
      return { ok: true, bytes: cached, cached: true };
    }
  } catch {
    /* render */
  }
  if (!caller.renderOnMiss) return { ok: false, status: 404, message: "" };
  const refused = await fairnessGate(env, caller);
  if (refused) return refused;
  const gated = { ...caller, gated: true };
  const clip = await renderLine(env, ctx, line, gated);
  if (!clip.ok) return clip;
  const audio = new Uint8Array(clip.bytes);
  const info = mp3Info(audio);
  const duration = info?.duration ?? ASSUMED_CLIP_SECONDS;
  const words = await paidRender(
    env,
    ctx,
    {
      key,
      chars: asrChars(duration),
      kind: "words-",
      voice: line.voice,
      length: line.text.length,
      call: (ai) => ai.run(ASR_MODEL, { audio: bytesToBase64(audio) }),
      async bytes(output) {
        const list = parseWhisperWords(output, duration);
        if (!list.length) throw new Error("no words were recognised");
        const body = {
          sampleRate: info?.sampleRate ?? 0,
          duration: Math.round(duration * 1000) / 1000,
          words: list,
        };
        return new TextEncoder().encode(JSON.stringify(body));
      },
      failed: "Word timing",
    },
    gated,
  );
  // A fresh clip's KV write is part of this request's work too.
  if (words.ok && clip.stored) {
    const both = words.stored
      ? Promise.all([words.stored, clip.stored]).then(() => undefined)
      : clip.stored;
    return { ...words, stored: both };
  }
  if (!words.ok && clip.stored) ctx.waitUntil(clip.stored);
  return words;
}

export async function handleTts(
  request: Request,
  env: Env,
  ctx: ExecutionContext,
): Promise<Response> {
  if (request.method !== "GET" && request.method !== "HEAD") {
    return new Response("Method not allowed", { status: 405, headers: { allow: "GET, HEAD" } });
  }
  const params = new URL(request.url).searchParams;
  const parsed = normalizeTts(params.get("text"), params.get("voice") ?? undefined);
  if ("error" in parsed) {
    return new Response(parsed.error, {
      status: 400,
      headers: {
        "content-type": "text/plain; charset=utf-8",
        "access-control-allow-origin": "*",
      },
    });
  }
  const caller: LineCaller = {
    ip: clientBucket(request.headers.get("CF-Connecting-IP") ?? "unknown"),
    limiter: "TTS_IP_LIMITER",
    renderOnMiss: request.method === "GET",
    label: "",
  };
  // words=1: sing() — the clip's URL and where each word is in it.
  const words = params.get("words") === "1";
  const outcome = words
    ? await renderWords(env, ctx, parsed, caller)
    : await renderLine(env, ctx, parsed, caller);
  if (outcome.ok) {
    if (outcome.stored) ctx.waitUntil(outcome.stored);
    if (words) {
      let body: string | null = null;
      if (request.method !== "HEAD") {
        const timings = JSON.parse(new TextDecoder().decode(outcome.bytes));
        body = JSON.stringify({ clip: ttsUrl(new URL(request.url).origin, parsed), ...timings });
      }
      return new Response(body, {
        headers: { ...TTS_HEADERS, "content-type": "application/json" },
      });
    }
    return new Response(request.method === "HEAD" ? null : outcome.bytes, {
      headers: TTS_HEADERS,
    });
  }
  if (outcome.status === 404) {
    return new Response(null, { status: 404, headers: { "access-control-allow-origin": "*" } });
  }
  return new Response(outcome.message, {
    status: outcome.status,
    headers: {
      "content-type": "text/plain; charset=utf-8",
      ...(outcome.retryAfter ? { "retry-after": outcome.retryAfter } : {}),
      "access-control-allow-origin": "*",
    },
  });
}

// =============================================================================
// say() prerender — warm /tts at tool time
// =============================================================================
//
// A voiced piece used to start late: the player loads (~1–3 s), evaluates, and
// only then asks /tts for each line, and a miss is ~1.5 s of model time. The
// Worker already parses the code at tool time, so it renders the say() lines
// it can read (src/shared/say-lines.ts) while the reply travels and the widget
// loads; the player's fetch is then a cache hit.
//
// Run under ctx.waitUntil, never awaited: the tool reply is the model's turn,
// and 8 lines at ~1.5 s each, 3 at a time, is ~4.5 s it would otherwise wait.
// Starting before the reply is what matters; the first lines finish while the
// widget is still loading. A line the player asks for mid-render waits for
// this render's clip, handed over by the VoiceBudget DO, instead of paying for
// it twice. Never fails the tool call.

/** Lines rendered at once per tool call. */
const PRERENDER_PARALLEL = 3;

/** `ip` is the tool call's address, already bucketed (clientBucket). */
export async function prerenderSayLines(
  env: Env,
  ctx: ExecutionContext,
  code: string,
  ip: string,
): Promise<void> {
  const { lines, overCap } = extractSayLines(code);
  if (overCap) {
    track(env, {
      blobs: ["tts", "prerender-skipped", "cap"],
      doubles: [overCap],
      indexes: ["tts"],
    });
  }
  let next = 0;
  const worker = async () => {
    while (next < lines.length) {
      const line = lines[next++];
      try {
        const caller: LineCaller = {
          ip,
          limiter: "TTS_PRERENDER_LIMITER",
          renderOnMiss: true,
          label: "prerender-",
        };
        const outcome = line.words
          ? await renderWords(env, ctx, line, caller)
          : await renderLine(env, ctx, line, caller);
        if (!outcome.ok) {
          const why = outcome.reason ?? String(outcome.status);
          track(env, {
            blobs: ["tts", "prerender-skipped", why],
            doubles: [1],
            indexes: ["tts"],
          });
          // Refused by a limit or the budget: the rest would be too.
          if (outcome.status === 429) next = lines.length;
        } else if (outcome.stored) {
          await outcome.stored;
        }
      } catch {
        /* warming is best effort */
      }
    }
  };
  await Promise.all(
    Array.from({ length: Math.min(PRERENDER_PARALLEL, lines.length) }, worker),
  );
}

/** Start warming without holding the reply; no-op without a context (tests, local). */
export function warmSayLines(
  env: Env,
  ctx: ExecutionContext | undefined,
  request: Request | undefined,
  code: string,
): void {
  if (!ctx) return;
  try {
    const ip = clientBucket(request?.headers.get("CF-Connecting-IP") ?? "unknown");
    ctx.waitUntil(prerenderSayLines(env, ctx, code, ip).catch(() => undefined));
  } catch {
    /* never fail the tool call */
  }
}
