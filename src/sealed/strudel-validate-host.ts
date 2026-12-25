/**
 * @file Starts the process that reads patterns, and ends it when it does not answer.
 *
 * A pattern is a program that somebody else wrote. It runs in QuickJS (src/sealed/seal.ts), where
 * nothing of this machine is within reach, and it is stopped in there when it takes too long. This
 * is the wall around that one, for whatever goes wrong with QuickJS itself:
 *
 *   env: {}                    no keys, no tokens, no PATH
 *   cwd: os.tmpdir()           relative paths lead nowhere
 *   --permission               where Node has it, no files but its own, no processes, no workers
 *   --max-old-space-size=512   it runs out of memory before this machine does
 *   stdio ignore/ignore/pipe   its stdout cannot reach ours, which on a stdio transport is the protocol
 *   detached, SIGKILL          in a group of its own, and the whole group ends when there is no answer in time
 *
 * It is started when it is first needed and kept, for loading Strudel takes longer than reading most
 * patterns. One pattern at a time, so that it is clear whose fault it is when it ends.
 */
import { fork, type ChildProcess } from "node:child_process";
import type { Socket } from "node:net";
import { existsSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { quoted } from "../shared/theirs.js";
import { NOT_IN_TIME, type StrudelValidation, type ValidateOptions, type ValidateRequest } from "../shared/strudel-validation-types.js";

/** The reader in there stops by itself, after twice the time it is given at the latest, and as long again for the notes. After this it is stuck. */
const patience = (timeoutMs: number) => 2 * timeoutMs + 6000;

/** For starting it and loading Strudel: half a second, on a busy machine a few. */
const SPAWN_TIMEOUT_MS = 20_000;

/** Tail of child stderr kept for crash diagnostics. */
const STDERR_KEEP = 4000;

interface ChildEntry {
  /** File to fork. */
  path?: string;
  /** Why there is no path, phrased for a tool result. */
  problem?: string;
}

/**
 * Beside this module in the npm package, where scripts/build.mjs puts it with Strudel and QuickJS;
 * or in dist/ of a source tree that has been built. Without it patterns are not run at all.
 */
function resolveChildEntry(): ChildEntry {
  const here = (rel: string) => fileURLToPath(new URL(rel, import.meta.url));
  for (const candidate of [here("./strudel-validate-child.js"), here("../../dist/strudel-validate-child.js")]) {
    if (existsSync(candidate)) return { path: candidate };
  }
  return { problem: `the process for it was not found next to ${here("./")} (bun run build makes it)` };
}

let entry: ChildEntry | undefined;

interface Pending {
  resolve: (value: StrudelValidation) => void;
  timer: ReturnType<typeof setTimeout>;
}

let child: ChildProcess | undefined;
/** Resolves when the current child has warmed up; rejects if it died first. */
let ready: Promise<ChildProcess> | undefined;
let stderr = "";
let nextId = 1;
const pending = new Map<number, Pending>();
let exitHookInstalled = false;

/** It was not the pattern's fault, as far as anybody can tell. */
const unread = (why: string): StrudelValidation => ({ ok: true, unread: why });

function failAllPending(why: string): void {
  for (const [, p] of pending) {
    clearTimeout(p.timer);
    p.resolve(unread(why));
  }
  pending.clear();
}

/** With all that it may have started. */
function end(it: ChildProcess): void {
  try {
    if (process.platform !== "win32" && it.pid) return void process.kill(-it.pid, "SIGKILL");
  } catch { /* no group of that number: it has not got that far */ }
  it.kill("SIGKILL");
}

/** Node's own fence: from 24 on it is no longer an experiment. Bun has none. */
const fence = (childPath: string): string[] =>
  !process.versions.bun && Number.parseInt(process.versions.node, 10) >= 24 ? ["--permission", `--allow-fs-read=${join(dirname(realpathSync(childPath)), "*")}`] : [];

/** Kill the current child (if any) and forget it; the next request respawns. */
function discardChild(reason?: string): void {
  const dying = child;
  child = undefined;
  ready = undefined;
  if (reason) failAllPending(reason);
  if (dying && dying.exitCode === null && dying.signalCode === null) {
    dying.removeAllListeners("exit");
    end(dying);
  }
}

export function shutdownStrudelValidator(): void {
  discardChild();
}

function spawnChild({ path }: ChildEntry): Promise<ChildProcess> {
  const childPath = path as string, cp = fork(childPath, [], {
    // Never inherit the parent environment. An MCP server's env is exactly the
    // interesting thing on the box — API keys, session tokens, PATH.
    env: {},
    // The heap cap has to be an interpreter flag, not something the child can
    // set for itself: an OOM must kill the child before it exhausts the host.
    execArgv: ["--max-old-space-size=512", ...fence(childPath)],
    detached: true,
    windowsHide: true,
    // stdin ignored, STDOUT IGNORED (see the file header), stderr piped for
    // diagnostics, ipc for the protocol.
    stdio: ["ignore", "ignore", "pipe", "ipc"],
    cwd: tmpdir(),
    // Plain JSON both ways: no structured-clone graph from untrusted code.
    serialization: "json",
  });
  child = cp;
  // Kept warm, it must not keep the server from ending when its client has gone.
  // While it owes an answer, a timer of ours does that.
  cp.unref();
  (cp.channel as { unref?(): void } | null | undefined)?.unref?.(); // Bun's has none
  (cp.stderr as Socket | null)?.unref();
  stderr = "";
  cp.stderr?.on("data", (chunk: Buffer) => {
    stderr = (stderr + chunk.toString()).slice(-STDERR_KEEP);
  });
  cp.on("message", (msg: unknown) => {
    const m = msg as { id?: number; result?: StrudelValidation } | undefined;
    if (typeof m?.id !== "number") return;
    const p = pending.get(m.id);
    if (!p) return;
    pending.delete(m.id);
    clearTimeout(p.timer);
    p.resolve(m.result ?? unread("the reader gave no answer"));
  });
  cp.on("exit", () => {
    if (child === cp) {
      child = undefined;
      ready = undefined;
    }
    failAllPending(crashMessage());
  });
  cp.on("error", () => {
    if (child === cp) discardChild(crashMessage());
  });

  if (!exitHookInstalled) {
    exitHookInstalled = true;
    process.on("exit", shutdownStrudelValidator);
  }

  return new Promise<ChildProcess>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error("the process that reads did not start in time"));
    }, SPAWN_TIMEOUT_MS);
    const onReady = (msg: unknown) => {
      if ((msg as { type?: string } | undefined)?.type !== "ready") return;
      clearTimeout(timer);
      cp.off("message", onReady);
      resolve(cp);
    };
    cp.on("message", onReady);
    cp.once("exit", () => {
      clearTimeout(timer);
      reject(new Error(crashMessage()));
    });
    cp.once("error", (err) => {
      clearTimeout(timer);
      reject(err);
    });
  });
}

function crashMessage(): string {
  const detail = stderr.trim().split("\n").filter(Boolean).slice(-2).join(" ");
  return `the process that reads has ended${detail ? `: ${quoted(detail, 300)}` : ""}`;
}

/** Serialises requests: one pattern in flight, so one kill is unambiguous. */
let queue: Promise<unknown> = Promise.resolve();

function enqueue<T>(fn: () => Promise<T>): Promise<T> {
  const run = queue.then(fn, fn);
  queue = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

/**
 * Validate `code` in the child. Always resolves: a dead or missing child is a pattern that
 * was not read, never a failed tool call.
 */
export function validateStrudelIsolated(
  code: string,
  options: ValidateOptions = {},
): Promise<StrudelValidation> {
  return enqueue(async () => {
    entry ??= resolveChildEntry();
    if (!entry.path) {
      return unread(entry.problem!);
    }

    let cp: ChildProcess;
    try {
      ready ??= spawnChild(entry);
      cp = await ready;
    } catch (err) {
      discardChild();
      return unread((err as Error)?.message ?? String(err));
    }

    const id = nextId++, { timeoutMs = 3000 } = options;
    return new Promise<StrudelValidation>((resolve) => {
      const timer = setTimeout(() => {
        pending.delete(id);
        // Nothing short of a signal gets it back. The next pattern gets a new one.
        discardChild();
        // From out here only the time is known, and not what it was spent on.
        resolve(unread(NOT_IN_TIME));
      }, patience(timeoutMs));
      pending.set(id, { resolve, timer });
      try {
        cp.send({ id, code, options } satisfies ValidateRequest);
      } catch (err) {
        pending.delete(id);
        clearTimeout(timer);
        discardChild();
        resolve(unread(`the process that reads could not be asked: ${quoted(String(err))}`));
      }
    });
  });
}
