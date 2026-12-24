// =============================================================================
// The widget's side of a live session (src/shared/session.ts)
//
// Joins the session the tool result named, then:
//   - long-polls GET /session/<id>/next — each poll carries the player's
//     clock, so it doubles as the heartbeat get-session reports from;
//   - applies a pattern the model queued (the widget does the quantized swap),
//     and answers "applied" with the outcome, which update-session waits for;
//   - posts events (reports, taps, the human's edits, "pass") in small batches,
//     one at a time and in order; a batch the network lost is sent again.
//
// Everything browser-specific comes in through SessionClientEnv, so
// tests/session.test.ts and tests/exhaustive/session-delivery.test.ts drive it with a fake fetch and fake timers.
// =============================================================================

import { isHumanEvent, SESSION_MAX_EVENTS, SESSION_POLL_WAIT_MS, type NewEvent, type QueuedPattern, type RememberedEntry, type WidgetPost } from "./shared/session.js";

export interface PlayerClock {
  cycle: number | null;
  cps: number | null;
  state: string;
}

export interface ApplyOutcome {
  ok: boolean;
  cycle: number | null;
  error?: string;
  report?: string;
}

/** "gone": expired or unknown (404); "ended": the listener closed it (End session, here or on another screen). */
export type SessionStatus = "connecting" | "live" | "retrying" | "parked" | "gone" | "ended";

export interface SessionClientEnv {
  fetch(url: string, init?: RequestInit): Promise<Response>;
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
  /** Wall clock (ms); Date.now when absent. */
  now?(): number;
  clock(): PlayerClock;
  apply(pattern: QueuedPattern): Promise<ApplyOutcome>;
  /** The session is gone (expired or never existed). */
  onGone?(): void;
  /** Connection state, for a status badge. */
  onStatus?(status: SessionStatus): void;
  /** Whether the model is listening (get-session with wait) right now. */
  onListening?(listening: boolean): void;
  /**
   * A Pass a listening model "heard" got no answer on the player (no update,
   * no new listen) within PASS_ANSWER_MS: its read may never have reached the
   * model. The next Pass goes to the chat (the model is not listening).
   */
  onPassUnanswered?(): void;
}

/** A Worker from before 0.16.0 reads no more of a request than this. */
const EVENTS_PER_POST = 64;
/** Batch window for ordinary events (taps); reports and answers go at once. */
export const FLUSH_DELAY_MS = 1500;
const BACKOFF_MS = [1000, 2000, 5000, 10_000, 30_000];
/** How long to wait for an answer to a post. */
const POST_PATIENCE_MS = 20_000;
/** Comfortably under the 64 KiB keepalive body cap (UTF-8 can be 3 bytes/char). */
const KEEPALIVE_MAX_CHARS = 20_000;
/** What a closing frame may still send: the cap is for all such requests together. */
const KEEPALIVE_MAX_BYTES = 63 * 1024;
const bytesIn = (value: unknown) => new TextEncoder().encode(JSON.stringify(value)).length;
/** How often the player's state is compared with what the server last heard. */
export const STATE_WATCH_MS = 1000;
/** How long a heard Pass may go without any answer on the player. */
export const PASS_ANSWER_MS = 90_000;
/**
 * A player that has not played and has not been touched for this long stops
 * polling. Every held poll keeps the session's Durable Object awake (billed
 * wall-clock), and the heartbeat kept a forgotten tab's session alive forever.
 * Play, or any edit/tap/control/Pass, rejoins.
 */
export const IDLE_PARK_MS = 30 * 60_000;
/** Changes to one remembered name by one author within this window go as one event. */
export const REMEMBER_COALESCE_MS = 400;
/** The remembered state is sent at most this often (latest wins). */
export const REMEMBER_STATE_MIN_MS = 2000;

/** A remembered value changed (the stage runtime reports it; see remember() in the guide). */
export interface RememberChange {
  name: string;
  by: "listener" | "ai";
  text: string;
  cycle: number | null;
}

type RememberEvent = Extract<NewEvent, { t: "remember" }>;

export class SessionClient {
  /** What happened and is not on the server yet, oldest first. */
  private queue: WidgetPost[] = [];
  /** Those the request in flight is carrying. */
  private carried: WidgetPost[] = [];
  /** The request in flight, and any waiting their turn behind it. */
  private sending: Promise<void> = Promise.resolve();
  private lostPosts = 0;
  /** Every event is numbered, so one that is sent again because only the answer was lost is logged once. */
  private numbered = 0;
  /** Whether a model was listening when the last Pass reached the server. */
  private passHeard = false;
  /** One open coalescing window for remember events, by author and name. */
  private rememberPending = new Map<string, RememberEvent>();
  private rememberTimer: unknown = null;
  /** The newest remembered state, until it is queued. */
  private statePending: RememberedEntry[] | null = null;
  private stateTimer: unknown = null;
  private stateSentAt = -Infinity;
  /**
   * Every snapshot this player sends counts up under one id, so the server can
   * tell its older one from its newer one.
   */
  private stateSeq = 0;
  private readonly clientId = `${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36)}`;
  private flushTimer: unknown = null;
  private stopped = false;
  private rev = 0;
  private poll: AbortController | null = null;
  private failures = 0;
  /** The play state the current poll told the server. */
  private sentState: string | null = null;
  /** A heard Pass awaiting an answer: the rev it was sent at, and what listening did since. */
  private passWatch: { timer: unknown; rev: number; quiet: boolean; relistened: boolean } | null = null;
  /** Last time the player was playing or the human did something. */
  private lastLively: number;
  private parked = false;
  /** Bumped per poll loop, so a loop left over from before a park exits. */
  private loopGen = 0;

  constructor(
    readonly origin: string,
    readonly id: string,
    private readonly env: SessionClientEnv,
    /** The rev the player already shows (a joined page): don't re-apply it or older. */
    startRev = 0,
  ) {
    this.rev = Math.max(0, Math.floor(startRev) || 0);
    this.lastLively = this.now();
  }

  private now(): number {
    return this.env.now?.() ?? Date.now();
  }

  /** Whether the client stopped polling because the player sat idle. */
  get isParked(): boolean {
    return this.parked;
  }

  private get base(): string {
    return `${this.origin}/session/${this.id}`;
  }

  start(join: Omit<Extract<NewEvent, { t: "joined" }>, "t">): void {
    this.log({ t: "joined", ...join }, true);
    void this.loop(++this.loopGen);
    this.watchState();
  }

  /**
   * The heartbeat rides on the poll, which can hang for 20 s. Whenever the
   * player's state differs from what the current poll reported (a start, a
   * stop, audio unblocked — whichever code path caused it), poll again now.
   */
  private watchState(): void {
    if (this.stopped) return;
    this.env.setTimeout(() => {
      if (this.stopped) return;
      const state = this.env.clock().state;
      if (state === "playing") this.lastLively = this.now();
      if (this.parked) {
        if (state === "playing") this.unpark();
      } else if (this.now() - this.lastLively >= IDLE_PARK_MS) {
        this.park();
      } else if (this.sentState !== null && state !== this.sentState) {
        this.nudge();
      }
      this.watchState();
    }, STATE_WATCH_MS);
  }

  stop(): void {
    this.drainRemembered();
    this.close();
    // A closing frame can't wait its turn behind a request in flight, which may not arrive: so it
    // brings the same events. The log knows by their numbers which of them it has.
    if (!this.queue.length && this.outlives(this.carried)) return;
    const said = this.lastWords();
    this.queue = [];
    void this.post(said, true);
  }

  /** Whether a request with these goes on when the frame that sent it is gone. */
  private outlives(events: WidgetPost[]): boolean {
    return JSON.stringify(events).length < KEEPALIVE_MAX_CHARS;
  }

  /** What there is still room to say, in one request. If it is not everything, the newest. */
  private lastWords(): WidgetPost[] {
    const sharing = this.outlives(this.carried) ? bytesIn(this.carried) : 0;
    let room = KEEPALIVE_MAX_BYTES - sharing - bytesIn({ client: this.clientId, events: [] });
    const said: WidgetPost[] = [];
    for (const event of [...this.carried, ...this.queue].reverse()) {
      const size = bytesIn(event) + 1;
      if (size > room) continue;
      room -= size;
      said.unshift(event);
    }
    return said;
  }

  /** No more polls, timers or retries. */
  private close(): void {
    this.stopped = true;
    this.poll?.abort();
    for (const timer of [this.flushTimer, this.rememberTimer, this.stateTimer]) if (timer !== null) this.env.clearTimeout(timer);
    this.flushTimer = this.rememberTimer = this.stateTimer = null;
    this.statePending = null;
    this.clearPassWatch();
  }

  /**
   * A remembered value changed. A listener's change is human activity (it
   * wakes a model listening for activity, and keeps the player from parking);
   * the model's own merge is logged so it reads its edits too. Changes to one
   * name by one author within REMEMBER_COALESCE_MS go as one event (`count`,
   * last label wins), so a hammered grid doesn't flood the 400-event log.
   */
  remembered(change: RememberChange): void {
    if (this.stopped) return;
    if (change.by === "listener") {
      this.lastLively = this.now();
      if (this.parked) this.unpark();
    }
    const key = `${change.by}\u0000${change.name}`;
    const open = this.rememberPending.get(key);
    if (open) {
      open.count = (open.count ?? 1) + 1;
      open.text = change.text;
      open.cycle = change.cycle;
      return;
    }
    this.rememberPending.set(key, { t: "remember", name: change.name, by: change.by, text: change.text, cycle: change.cycle });
    this.rememberTimer ??= this.env.setTimeout(() => {
      this.drainRemembered();
      this.flushSoon();
    }, REMEMBER_COALESCE_MS);
  }

  /** Close the coalescing window: whatever happens next is logged after these. */
  private drainRemembered(): void {
    if (this.rememberTimer !== null) this.env.clearTimeout(this.rememberTimer);
    this.rememberTimer = null;
    for (const event of this.rememberPending.values()) this.enqueue(event);
    this.rememberPending.clear();
  }

  /**
   * The piece's remembered state as it stands. Sent at most every
   * REMEMBER_STATE_MIN_MS, the latest replacing anything unsent. Held while
   * the player is parked: a piece that animates its state must not keep an
   * idle session's Durable Object awake.
   */
  rememberedState(list: RememberedEntry[]): void {
    if (this.stopped) return;
    this.statePending = list;
    this.scheduleState();
  }

  private scheduleState(): void {
    if (this.stopped || !this.statePending || this.stateTimer !== null) return;
    this.stateTimer = this.env.setTimeout(() => {
      this.stateTimer = null;
      if (this.parked) return;
      this.queueState();
      void this.flush();
    }, Math.max(0, this.stateSentAt + REMEMBER_STATE_MIN_MS - this.now()));
  }

  private queueState(): void {
    if (!this.statePending) return;
    this.queue = this.queue.filter((e) => e.t !== "rememberState");
    this.enqueue({ t: "rememberState", list: this.statePending, seq: ++this.stateSeq, client: this.clientId });
    this.statePending = null;
    this.stateSentAt = this.now();
  }

  /** Re-poll now, so the server hears a state change (stop/play) promptly. */
  nudge(): void {
    this.poll?.abort();
  }

  log(event: NewEvent, now = false): void {
    if (this.stopped && event.t !== "pass") return;
    if (isHumanEvent(event)) {
      this.lastLively = this.now();
      if (this.parked) this.unpark();
    }
    this.drainRemembered();
    this.enqueue(event);
    if (now) void this.flush();
    else this.flushSoon();
  }

  private enqueue(event: WidgetPost): void {
    this.queue.push({ ...event, n: ++this.numbered });
  }

  private flushSoon(ms = FLUSH_DELAY_MS): void {
    this.flushTimer ??= this.env.setTimeout(() => {
      this.flushTimer = null;
      void this.flush();
    }, ms);
  }

  /** Send a Pass now; resolves whether a listening model will read it (no chat message needed). */
  async pass(cycle: number | null): Promise<boolean> {
    // What the listener just did to the piece's state goes ahead of the Pass,
    // so the model's read after it is current.
    this.drainRemembered();
    this.queueState();
    this.passHeard = false;
    this.log({ t: "pass", cycle });
    await this.flush();
    const heard = this.passHeard;
    if (heard) this.watchPassAnswer();
    return heard;
  }

  /**
   * "Heard" only means a get-session(wait) was holding when the Pass landed;
   * its reply can still be lost on the way to the model (a host timeout, a
   * dropped turn). An answer shows up here as a new rev or as the model
   * listening again after the listen ended — watch for one (Kimi review).
   */
  private watchPassAnswer(): void {
    this.clearPassWatch();
    const watch = { timer: null as unknown, rev: this.rev, quiet: false, relistened: false };
    watch.timer = this.env.setTimeout(() => {
      if (this.passWatch !== watch) return;
      this.passWatch = null;
      if (this.stopped || this.rev > watch.rev || watch.relistened) return;
      this.env.onPassUnanswered?.();
    }, PASS_ANSWER_MS);
    this.passWatch = watch;
  }

  private clearPassWatch(): void {
    if (this.passWatch) this.env.clearTimeout(this.passWatch.timer);
    this.passWatch = null;
  }

  private noteListening(value: unknown): void {
    const listening = value === "1" || value === true ? true : value === "0" || value === false ? false : null;
    if (listening === null) return;
    // A "1" from a reply that left before the Pass woke the listener is not
    // a new listen: count one only after a "0".
    if (this.passWatch) {
      if (!listening) this.passWatch.quiet = true;
      else if (this.passWatch.quiet) this.passWatch.relistened = true;
    }
    this.env.onListening?.(listening);
  }

  /** Send what is queued. One request at a time: an event never overtakes an older one. */
  flush(): Promise<void> {
    if (this.flushTimer !== null) this.env.clearTimeout(this.flushTimer);
    this.flushTimer = null;
    return (this.sending = this.sending.then(async () => {
      while (this.queue.length) {
        const batch = (this.carried = this.nextBatch());
        const taken = await this.post(batch);
        this.carried = [];
        if (taken) {
          this.lostPosts = 0;
          continue;
        }
        if (this.stopped) return;
        // Lost on the way: back in line. The log keeps no more than this either.
        this.queue = [...batch, ...this.queue].slice(-SESSION_MAX_EVENTS);
        this.flushSoon(BACKOFF_MS[Math.min(this.lostPosts++, BACKOFF_MS.length - 1)]);
        return;
      }
    }));
  }

  /** The oldest queued events that make one small request. */
  private nextBatch(): WidgetPost[] {
    let count = 0;
    for (let chars = 0; count < Math.min(this.queue.length, EVENTS_PER_POST); count++) {
      chars += JSON.stringify(this.queue[count]).length;
      if (count && chars > KEEPALIVE_MAX_CHARS) break;
    }
    return this.queue.splice(0, count);
  }

  /** POST to the session. Null when no answer came, or none in time: a request that never settles would hold up everything after it. */
  private async ask(path: string, content: object, closing = false): Promise<{ status: number; ok: boolean; reply: { listening?: boolean } } | null> {
    const body = JSON.stringify(content);
    const patience = new AbortController();
    const timer = this.env.setTimeout(() => patience.abort(), POST_PATIENCE_MS);
    try {
      const res = await this.env.fetch(`${this.base}${path}`, {
        method: "POST",
        // text/plain keeps it a "simple" request: no CORS preflight.
        headers: { "content-type": "text/plain;charset=UTF-8" },
        body,
        // keepalive lets a batch outlive the frame, but the Fetch spec caps
        // keepalive bodies at 64 KiB and THROWS above it — a large code edit
        // would be lost (Kimi review). Only small batches ride it.
        keepalive: closing || body.length < KEEPALIVE_MAX_CHARS,
        signal: patience.signal,
      });
      return { status: res.status, ok: res.ok, reply: (res.ok ? await res.json().catch(() => null) : null) ?? {} };
    } catch {
      return null;
    } finally {
      this.env.clearTimeout(timer);
    }
  }

  /** POST a batch. False when the server never took it and should be asked again. */
  private async post(events: WidgetPost[], closing = false): Promise<boolean> {
    const answer = await this.ask("/events", { client: this.clientId, events }, closing);
    if (!answer) return false;
    const { status, ok, reply } = answer;
    if (status === 404 || status === 410) {
      this.gone(status === 410 ? "ended" : "gone");
      return true;
    }
    // A batch the server refuses as malformed will not get better.
    if (!ok) return status < 500 && status !== 429;
    if (!this.stopped && !this.parked) this.env.onStatus?.("live");
    if (events.some((e) => e.t === "pass")) this.passHeard = reply.listening === true;
    this.noteListening(reply.listening);
    return true;
  }

  private park(): void {
    if (this.parked || this.stopped) return;
    this.parked = true;
    this.log(
      {
        t: "report",
        text:
          `Player idle for ${Math.round(IDLE_PARK_MS / 60_000)} min (stopped, untouched): it stopped polling. ` +
          "It rejoins when the human presses Play or edits; an update-session queued now plays then.",
      },
      true,
    );
    this.poll?.abort();
    this.env.onStatus?.("parked");
  }

  private unpark(): void {
    if (!this.parked || this.stopped) return;
    this.parked = false;
    this.lastLively = this.now();
    void this.loop(++this.loopGen);
    this.scheduleState();
  }

  private gone(status: "gone" | "ended" = "gone"): void {
    if (this.stopped) return;
    this.close();
    this.rememberPending.clear();
    this.queue = [];
    this.env.onStatus?.(status);
    this.env.onGone?.();
  }

  /**
   * The listener closes the session (End session). Sends what is still
   * queued, then the end, then stops: no more polls or events. Resolves
   * whether the service confirmed it (an already-closed session counts).
   */
  async end(cycle: number | null): Promise<boolean> {
    if (this.stopped) return false;
    this.drainRemembered();
    await this.flush();
    this.close();
    this.queue = [];
    const answer = await this.ask("/end", { cycle });
    const ok = answer !== null && (answer.ok || answer.status === 404 || answer.status === 410);
    this.env.onStatus?.("ended");
    return ok;
  }

  private sleep(ms: number): Promise<void> {
    return new Promise((resolve) => this.env.setTimeout(resolve, ms));
  }

  private async loop(gen: number): Promise<void> {
    this.env.onStatus?.("connecting");
    while (!this.stopped && !this.parked && gen === this.loopGen) {
      const clock = this.env.clock();
      const q = new URLSearchParams({ after: String(this.rev), state: clock.state });
      if (clock.cycle !== null) q.set("cycle", String(Math.round(clock.cycle * 1000) / 1000));
      if (clock.cps !== null) q.set("cps", String(clock.cps));
      const poll = (this.poll = new AbortController());
      // The server answers within SESSION_POLL_WAIT_MS. Long after that, the line is dead.
      const patience = this.env.setTimeout(() => poll.abort(), SESSION_POLL_WAIT_MS + POST_PATIENCE_MS);
      this.sentState = clock.state;
      let res: Response;
      try {
        res = await this.env.fetch(`${this.base}/next?${q}`, { signal: this.poll.signal, cache: "no-store" });
      } catch {
        if (this.stopped) return;
        if (poll.signal.aborted) continue; // nudged, or given up: poll again at once
        await this.backoff();
        continue;
      } finally {
        this.env.clearTimeout(patience);
      }
      // Parked (or replaced) while the reply was on its way: a queued pattern
      // stays on the server and arrives on rejoin.
      if (this.parked || gen !== this.loopGen) return;
      if (res.status === 404 || res.status === 410) return this.gone(res.status === 410 ? "ended" : "gone");
      this.noteListening(res.headers?.get?.("x-session-listening"));
      if (res.status === 204) {
        this.failures = 0;
        this.env.onStatus?.("live");
        continue;
      }
      if (!res.ok) {
        await this.backoff();
        continue;
      }
      this.failures = 0;
      this.env.onStatus?.("live");
      let pattern: QueuedPattern;
      try {
        pattern = (await res.json()) as QueuedPattern;
      } catch {
        await this.backoff();
        continue;
      }
      if (typeof pattern?.rev !== "number" || pattern.rev <= this.rev) continue;
      this.rev = pattern.rev;
      // Applied OFF the poll loop: a quantized swap can wait many bars for its
      // boundary, and the loop must keep polling meanwhile — it is the
      // heartbeat, and a newer update must reach apply() so the older one
      // can stand down (Kimi review).
      void this.applyAndAnswer(pattern);
    }
  }

  private async applyAndAnswer(pattern: QueuedPattern): Promise<void> {
    let outcome: ApplyOutcome;
    try {
      outcome = await this.env.apply(pattern);
    } catch (err) {
      outcome = { ok: false, cycle: null, error: (err as Error)?.message ?? String(err) };
    }
    this.log({ t: "applied", rev: pattern.rev, ...outcome }, true);
  }

  private async backoff(): Promise<void> {
    this.env.onStatus?.("retrying");
    const ms = BACKOFF_MS[Math.min(this.failures, BACKOFF_MS.length - 1)];
    this.failures++;
    await this.sleep(ms);
  }
}
