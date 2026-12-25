import { z } from "zod";
import { isOwnName } from "./core/own-name";
import type { SessionSound } from "./shared/session";
import { oneLine } from "./shared/theirs";
import { checkPassage, passageSchema, proposedArgs, samePassage, type Passage, type SharedReview } from "./studio-review";
import type { StudioMode, StudioSnapshot } from "./studio-types";

export type { SessionSound } from "./shared/session";
export type { StudioMode, StudioSnapshot } from "./studio-types";

const STUDIO_SOUND_SOURCES = new Set(["file", "microphone", "score"]);
const finiteNum = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

function coerceStudioSounds(raw: unknown): SessionSound[] {
  if (!Array.isArray(raw)) return [];
  const byName = new Map<string, SessionSound>();
  for (const entry of raw.slice(0, 64)) {
    if (!entry || typeof entry !== "object") continue;
    const item = entry as Record<string, unknown>;
    const name = oneLine(item.name, 40).toLowerCase();
    if (!name || !isOwnName(name)) continue;
    const sec = finiteNum(item.seconds), pitch = finiteNum(item.pitch), cuts = finiteNum(item.cuts);
    byName.delete(name);
    byName.set(name, {
      name,
      title: oneLine(item.title, 80),
      seconds: sec === null ? 0 : Math.round(Math.min(60, Math.max(0, sec)) * 100) / 100,
      pitch: pitch === null ? null : Math.round(Math.min(127, Math.max(0, pitch)) * 10) / 10,
      cuts: cuts === null ? 1 : Math.min(64, Math.max(0, Math.floor(cuts))),
      from: typeof item.from === "string" && STUDIO_SOUND_SOURCES.has(item.from) ? (item.from as SessionSound["from"]) : "file",
      line: oneLine(item.line, 160),
    });
  }
  return [...byName.values()].slice(0, 16);
}

/**
 * A mode's source arguments and settings. Injected (src/studio-live-schemas.ts,
 * src/studio-score-schemas.ts) rather than imported here, so each widget
 * bundles only its own mode's schema — the sheet widget never carries the
 * Strudel one, nor the Strudel widget the ABC defaults.
 */
export interface StudioSchemas {
  args: z.ZodObject<z.ZodRawShape>;
  settings: z.ZodObject<z.ZodRawShape>;
}
const commandSchema = z.object({
  action: z.enum(["get", "set", "swap", "play", "stop", "undo", "review-start", "review-stage", "review-clear", "review-apply"]),
  instanceId: z.string().min(1).optional(),
  mode: z.enum(["live", "score"]).optional(),
  expectedRevision: z.number().int().nonnegative().optional(),
  args: z.record(z.string(), z.unknown()).optional(),
  settings: z.record(z.string(), z.unknown()).optional(),
  replace: z.boolean().optional(),
  quantize: z.number().int().min(0).max(32).optional(),
  requestId: z.string().min(1).optional(),
  question: z.string().max(6000).optional(),
  passage: passageSchema.optional(),
  explanation: z.string().min(1).max(6000).optional(),
  replacement: z.string().max(65536).optional(),
}).strict();

/** What a quantized swap did: the cycle the new code took over at, or why it didn't. */
export interface StudioSwapOutcome {
  ok: boolean;
  cycle: number | null;
  error?: string;
  report?: string;
}

/** Default phrase for swap-pattern: one 4-cycle phrase (quantize = phrase length). */
export const STUDIO_SWAP_DEFAULT_QUANTIZE = 4;
/**
 * A swap still waiting for its bar after this long answers "queued" and keeps
 * going (q=32 at 120 bpm is ~64 s — past any caller's timeout). Its progress
 * stays readable in get-studio-state (pendingSwap, then lastSwap).
 */
export const STUDIO_SWAP_ANSWER_MS = 12_000;

/** Hooks a swap calls so the controller can keep undo and progress honest. */
export interface StudioSwapHooks {
  /** Right before the swap's code replaces the editor's (once, never after a supersede). */
  beforeLoad?(): void;
  /** Once the boundary is known. */
  onQueued?(boundary: number, etaSeconds: number): void;
}

/** A swap the widget is still waiting to land. */
export interface StudioPendingSwap {
  quantize: number;
  boundary: number | null;
  etaSeconds: number | null;
  chars: number;
}

export interface StudioAdapter {
  read(): StudioSnapshot & { ownSounds?: SessionSound[] };
  /** Live widgets: the listener's own sounds currently held on this device (bounded). */
  ownSounds?(): SessionSound[];
  /**
   * Live widgets: replace a PLAYING pattern on the next `quantize`-cycle
   * boundary (old until the bar, new from it). Rejects, changing nothing, when
   * the player is stopped. Resolves when the new code took over or failed.
   */
  swap?(code: string, quantize: number, isCancelled: () => boolean, hooks?: StudioSwapHooks): Promise<StudioSwapOutcome>;
  apply(args: Record<string, unknown>, settings?: Record<string, unknown>, isCancelled?: () => boolean, onCommit?: () => void): Promise<void>;
  play(isCancelled: () => boolean): Promise<void>;
  stop(): void;
}

export type StudioCommand = {
  action: "get" | "set" | "swap" | "play" | "stop" | "undo" | "review-start" | "review-stage" | "review-clear" | "review-apply";
  instanceId?: string;
  mode?: StudioMode;
  expectedRevision?: number;
  args?: Record<string, unknown>;
  settings?: Record<string, unknown>;
  replace?: boolean;
  quantize?: number;
  requestId?: string;
  question?: string;
  passage?: Passage;
  explanation?: string;
  replacement?: string;
};

export interface StudioState extends StudioSnapshot {
  instanceId: string;
  mode: StudioMode;
  revision: number;
  busy: boolean;
  canUndo: boolean;
  sharedReview: SharedReview | null;
  /** Present on a swap's answer: its outcome, or `queued` while it still waits for its bar. */
  swap?: (StudioSwapOutcome & { quantize: number }) | { queued: true; quantize: number; boundary: number | null; etaSeconds: number | null };
  /** Live widgets: a swap still waiting for its bar, else null. */
  pendingSwap?: StudioPendingSwap | null;
  /** Live widgets: how the most recent swap ended. */
  lastSwap?: (StudioSwapOutcome & { quantize: number }) | null;
  /** Live widgets: the listener's own sounds held on this device (bounded). */
  ownSounds?: SessionSound[];
}
export interface StudioSession {
  (command: StudioCommand): Promise<StudioState>;
  readonly instanceId: string;
  readonly mode: StudioMode;
  readonly schemas: StudioSchemas;
  onDispose(cleanup: () => void): void;
  onReviewChange(listener: (review: SharedReview | null) => void): () => void;
  dispose(): void;
}

export function createStudioSession(
  adapter: StudioAdapter,
  options: { mode: StudioMode; schemas: StudioSchemas; swapAnswerMs?: number },
): StudioSession {
  const { mode, schemas } = options;
  const swapAnswerMs = options.swapAnswerMs ?? STUDIO_SWAP_ANSWER_MS;
  const instanceId = crypto.randomUUID();
  let disposed = false;
  const cleanups = new Set<() => void>();
  const reviewListeners = new Set<(review: SharedReview | null) => void>();
  let sharedReview: SharedReview | null = null;
  let reviewNotifications = 0;
  const cloneReview = () => sharedReview ? structuredClone(sharedReview) : null;
  const notifyReview = () => {
    reviewNotifications++;
    for (const listener of reviewListeners) {
      try { listener(cloneReview()); } catch { /* One UI subscriber must not prevent other listeners. */ }
    }
  };
  let revision = 0;
  const fingerprint = (s: StudioSnapshot) => JSON.stringify([s.args, s.settings]);
  let signature = fingerprint(adapter.read());
  let busy = false;
  // Every action that changes or plays the music bumps this; a waiting swap
  // that sees it move stands down ("replaced"). Get never bumps it.
  let playbackIntent = 0;
  let pendingSwap: StudioPendingSwap | null = null;
  let lastSwap: (StudioSwapOutcome & { quantize: number }) | null = null;
  /** Swaps are numbered; lastSwap only ever moves forward (an older swap's late "replaced" can't overwrite a newer result). */
  let swapCount = 0;
  let lastSwapId = 0;
  const recordSwap = (id: number, outcome: StudioSwapOutcome & { quantize: number }) => {
    if (id < lastSwapId) return;
    lastSwapId = id;
    lastSwap = outcome;
  };
  const history: StudioSnapshot[] = [];
  /**
   * An undo target. A live snapshot's `bpm` is the MEASURED runtime tempo
   * (feedback), not the author's: replaying it would pin it as an explicit
   * setcps (Kimi review), so it never goes into history.
   */
  const remember = (snapshot: StudioSnapshot) => {
    const copy = structuredClone(snapshot);
    if (mode === "live") delete copy.args.bpm;
    history.push(copy);
    if (history.length > 10) history.shift();
  };
  function read() {
    const snapshot = adapter.read();
    const next = fingerprint(snapshot);
    if (next !== signature) {
      signature = next; revision++;
      if (sharedReview && !sharedReview.stale) { sharedReview.stale = true; notifyReview(); }
    }
    return {
      ...snapshot, instanceId, mode, revision, busy, canUndo: history.length > 0, sharedReview: cloneReview(),
      ...(mode === "live" ? {
        pendingSwap: pendingSwap ? { ...pendingSwap } : null,
        lastSwap: lastSwap ? { ...lastSwap } : null,
        ownSounds: coerceStudioSounds(adapter.ownSounds?.() ?? snapshot.ownSounds),
      } : {}),
    };
  }
  const requireReview = (requestId: string | undefined, current: StudioState, allowStale = false) => {
    if (!requestId || !sharedReview || sharedReview.requestId !== requestId) throw new Error("Review request superseded or cleared. Request a fresh review of the passage.");
    if (!allowStale) {
      if (sharedReview.stale) throw new Error("The review is stale. Request a fresh review of the current draft.");
      checkPassage(sharedReview.passage, current);
    }
    return sharedReview;
  };
  const dispatch = async (raw: StudioCommand): Promise<StudioState> => {
    if (disposed) throw new Error("Studio session has been disposed. Read the mounted widget's current session.");
    const command = commandSchema.parse(raw);
    if ((command.instanceId !== undefined && command.instanceId !== instanceId)
      || (command.action !== "get" && command.instanceId !== instanceId)) {
      throw new Error("Studio instance conflict. Read the target widget's current session before sending a command.");
    }
    if (command.mode !== undefined && command.mode !== mode) throw new Error("Studio mode conflict. Use this widget's current mode.");
    if (command.action !== "set" && command.action !== "swap" && command.args !== undefined) throw new Error("Only set and swap accept music arguments.");
    if (command.action !== "set" && (command.settings !== undefined || command.replace !== undefined)) throw new Error("Only set accepts settings or replace.");
    if (command.action !== "swap" && command.quantize !== undefined) throw new Error("Only swap accepts quantize.");
    const reviewKeys = [command.requestId, command.question, command.passage, command.explanation, command.replacement];
    if (!command.action.startsWith("review-") && reviewKeys.some(value => value !== undefined)) throw new Error("Review fields require a review action.");
    const before = read();
    if (command.action === "get") return before;
    // Stop must always work, even while another request is loading sounds.
    if (command.action === "stop") {
      playbackIntent++; adapter.stop();
      const notifications = reviewNotifications;
      const stopped = read();
      if (notifications === reviewNotifications) notifyReview();
      return stopped;
    }
    if (command.action === "review-clear") {
      requireReview(command.requestId, before, true);
      sharedReview = null; notifyReview(); return read();
    }
    if (busy) throw new Error("Studio is busy. Read its state before retrying.");
    if (command.action === "review-stage") {
      const review = requireReview(command.requestId, before);
      if (!command.passage || !samePassage(command.passage, review.passage)) throw new Error("Review passage does not match the frozen request.");
      checkPassage(command.passage, before);
      if (!command.explanation) throw new Error("Missing review explanation.");
      sharedReview = { ...review, explanation: command.explanation,
        ...(command.replacement !== undefined ? { replacement: command.replacement } : { replacement: undefined }) };
      notifyReview(); return read();
    }
    if (command.expectedRevision !== before.revision) {
      throw new Error(`Revision conflict: expected ${command.expectedRevision}, current ${before.revision}. Read the current session before editing.`);
    }
    if (command.action === "swap") {
      // A swap waits for its bar without holding `busy`: a newer swap, edit,
      // undo, play or stop must be able to supersede it, and it answers then.
      if (mode !== "live" || !adapter.swap) throw new Error("swap-pattern is only available in a live (Strudel) widget.");
      const code = command.args?.code;
      if (typeof code !== "string" || !code.trim()) throw new Error("swap needs non-empty code.");
      (schemas.args.shape.code as z.ZodType | undefined)?.parse(code);
      const quantize = command.quantize ?? STUDIO_SWAP_DEFAULT_QUANTIZE;
      const intent = ++playbackIntent;
      const swapId = ++swapCount;
      const pending: StudioPendingSwap = { quantize, boundary: null, etaSeconds: null, chars: code.length };
      pendingSwap = pending;
      const running = adapter.swap(code, quantize, () => disposed || intent !== playbackIntent, {
        // Undo goes back to the draft this swap replaced, recorded once, in
        // order, when the swap actually replaces it — a swap superseded before
        // it touched the editor records nothing (Codex review).
        beforeLoad: () => { if (!disposed) remember(adapter.read()); },
        onQueued: (boundary, etaSeconds) => { pending.boundary = boundary; pending.etaSeconds = etaSeconds; },
      }).then((outcome) => {
        if (pendingSwap === pending) pendingSwap = null;
        recordSwap(swapId, { ...outcome, quantize });
        if (!disposed) { read(); notifyReview(); }
        return outcome;
      }, (error) => {
        if (pendingSwap === pending) pendingSwap = null;
        // A queued swap's caller has already been answered: its failure must still be readable.
        recordSwap(swapId, { ok: false, cycle: null, error: String((error as Error)?.message ?? error), quantize });
        throw error;
      });
      running.catch(() => { /* answered below, or after a "queued" answer nobody awaits */ });
      let timer: ReturnType<typeof setTimeout> | undefined;
      const answer = await Promise.race([
        running.then((outcome) => ({ outcome })),
        new Promise<{ outcome?: undefined }>((resolve) => { timer = setTimeout(() => resolve({}), swapAnswerMs); }),
      ]).finally(() => clearTimeout(timer));
      if (disposed) throw new Error("Studio session has been disposed.");
      const notifications = reviewNotifications;
      const after = read();
      if (notifications === reviewNotifications) notifyReview();
      if (!answer.outcome) {
        return { ...after, swap: { queued: true, quantize, boundary: pending.boundary, etaSeconds: pending.etaSeconds } };
      }
      const outcome = answer.outcome;
      return { ...after, ...(outcome.ok ? {} : { error: outcome.error ?? "The swap did not play." }), swap: { ...outcome, quantize } };
    }
    if (command.action === "review-start") {
      if (!command.passage || command.question === undefined) throw new Error("A review needs the exact passage and a question.");
      checkPassage(command.passage, read());
      sharedReview = { requestId: crypto.randomUUID(), question: command.question, passage: structuredClone(command.passage), explanation: "", stale: false };
      notifyReview(); return read();
    }
    busy = true;
    try {
      if (command.action === "review-apply") {
        const current = read();
        const review = requireReview(command.requestId, current);
        const args: Record<string, unknown> = schemas.args.parse(proposedArgs(review, current));
        const draftSignature = signature;
        let committed = false;
        const isCancelled = () => disposed || sharedReview?.requestId !== review.requestId
          || sharedReview.stale || fingerprint(adapter.read()) !== draftSignature;
        const recordRecovery = () => remember(current);
        playbackIntent++;
        try {
          await adapter.apply(args, current.settings, isCancelled, () => { committed = true; });
        } catch (error) {
          if (!disposed) {
            const outcome = adapter.read();
            if (committed && fingerprint(outcome) !== draftSignature) recordRecovery();
          }
          throw error;
        }
        if (disposed) throw new Error("Studio session has been disposed.");
        const outcome = adapter.read();
        if (committed && fingerprint(outcome) !== draftSignature) recordRecovery();
        const rendered = read();
        if (!committed) throw new Error(`The proposed edit was not applied. ${rendered.error ?? "It was cancelled or the draft changed while rendering."} Read the current session before trying again.`);
        if (!rendered.error && sharedReview?.requestId === review.requestId && committed) {
          sharedReview = null; notifyReview();
        }
      } else if (command.action === "set") {
        if (!command.args) throw new Error("Missing music arguments.");
        const args = schemas.args.parse(command.args);
        const parsedSettings = command.settings === undefined ? undefined
          : schemas.settings.parse(command.settings);
        const settings = parsedSettings === undefined ? before.settings
          : command.replace ? mode === "score" ? {
            soundFont: "default", room: true, instrumentOverride: false, warp: 100, loop: false,
            ...parsedSettings,
          } : parsedSettings : { ...before.settings, ...parsedSettings };
        // A measured runtime tempo is feedback, not an override for new source.
        const retained: Record<string, unknown> = command.replace ? {} : { ...before.args };
        if (mode === "live") delete retained.bpm;
        playbackIntent++;
        if (before.revision > 0 || before.args.code || before.args.abcNotation) remember(before);
        await adapter.apply({ ...retained, ...args }, settings);
      } else if (command.action === "undo") {
        const previous = history.at(-1);
        if (!previous) throw new Error("No agent edit to undo.");
        playbackIntent++;
        await adapter.apply(previous.args, previous.settings);
        // Widget renderers may report failures in their status instead of
        // rejecting. Keep the recovery target until it actually renders.
        const error = adapter.read().error;
        if (error) throw new Error(error);
        history.pop();
      } else if (command.action === "play") {
        const intent = ++playbackIntent;
        await adapter.play(() => disposed || intent !== playbackIntent);
      } else throw new Error("Unknown studio action.");
    } catch (error) {
      busy = false;
      if (!disposed) { read(); notifyReview(); }
      throw error;
    } finally { busy = false; }
    if (disposed) throw new Error("Studio session has been disposed.");
    const notifications = reviewNotifications;
    const after = read();
    // Also refresh controls such as Undo after native source mutations, even
    // when no passage review is open. Reading unchanged state never emits.
    if (notifications === reviewNotifications) notifyReview();
    return after;
  };
  return Object.assign(dispatch, {
    instanceId, mode, schemas,
    onDispose(cleanup: () => void) {
      if (disposed) cleanup();
      else cleanups.add(cleanup);
    },
    onReviewChange(listener: (review: SharedReview | null) => void) {
      if (disposed) throw new Error("Studio session has been disposed.");
      reviewListeners.add(listener);
      listener(cloneReview());
      return () => { reviewListeners.delete(listener); };
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      playbackIntent++;
      history.length = 0;
      sharedReview = null;
      notifyReview(); reviewListeners.clear();
      try { adapter.stop(); }
      finally {
        for (const cleanup of cleanups) {
          try { cleanup(); } catch { /* Continue releasing this widget's listeners. */ }
        }
        cleanups.clear();
      }
    },
  });
}

/** Explicit local opt-in; no extra listener in ordinary MCP app instances.
 * Uses postMessage so the host can retain an opaque sandboxed iframe.
 */
export function installStudioBridge(dispatch: StudioSession): void {
  if (new URLSearchParams(location.search).get("studio") !== "1" || parent === window) return;
  let host: URL;
  try { host = new URL(document.referrer); } catch { return; }
  if (!["localhost", "127.0.0.1", "[::1]"].includes(host.hostname)) return;
  const controller = new AbortController();
  const signal = controller.signal;
  document.documentElement.dataset.studio = "true";
  const audition = new URLSearchParams(location.search).get("audition") === "1";
  if (audition) document.documentElement.dataset.audition = "true";
  else {
    const unsubscribe = dispatch.onReviewChange(() => {
      if (!signal.aborted) parent.postMessage({ channel: "music-studio-review-changed" }, host.origin);
    });
    dispatch.onDispose(unsubscribe);
    // Any interaction with the draft ends the isolated suggestion preview.
    const notify = () => parent.postMessage({ channel: "music-studio-interaction" }, host.origin);
    document.addEventListener("pointerdown", notify, { capture: true, signal });
    document.addEventListener("keydown", notify, { capture: true, signal });
    const changed = () => parent.postMessage({ channel: "music-studio-changed" }, host.origin);
    document.addEventListener("input", changed, { capture: true, signal });
    document.addEventListener("change", changed, { capture: true, signal });
    document.addEventListener("music-studio-draft-changed", changed, { signal });
    // Button-based settings (room/loop) do not dispatch input/change.
    document.addEventListener("click", () => setTimeout(() => { if (!signal.aborted) changed(); }, 0), { capture: true, signal });
  }
  // The score looks the same wherever it is. The pattern player is still dressed for the studio.
  const surface = document.createElement("link");
  surface.rel = "stylesheet";
  surface.href = new URL("/studio-widget.css", host.origin).href;
  if (dispatch.mode === "live") document.head.append(surface);
  dispatch.onDispose(() => { controller.abort(); surface.remove(); });
  window.addEventListener("message", async (event) => {
    if (event.source !== parent || event.origin !== host.origin) return;
    const request = event.data;
    if (request?.channel !== "music-studio-local" || typeof request.id !== "string") return;
    try {
      const state = await dispatch(request.command);
      parent.postMessage({ channel: "music-studio-local-result", id: request.id, state }, host.origin);
    } catch (error) {
      parent.postMessage({ channel: "music-studio-local-result", id: request.id, error: String(error) }, host.origin);
    }
  }, { signal });
}
