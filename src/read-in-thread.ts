/**
 * @file Reading ABC on the local server, with a time limit.
 *
 * The server answers one conversation from one process. A score that sends the
 * parser round in circles must cost a few seconds, not the session, so it is read in
 * a thread that can be stopped. (The hosted Worker is limited by its platform.)
 */
import { Worker } from "node:worker_threads";
import { READER_JS } from "./generated/reader-js.js";
import type { Score } from "./score/read.js";

const LIMIT_MS = 5000;
/** The reader is written for a browser's Worker; this gives it the same two names here. */
const AS_IN_A_BROWSER =
  // What the engine has to say goes beside the line that the client reads.
  'console.log = console.info = console.debug = console.error; const { parentPort } = require("node:worker_threads"); globalThis.postMessage = (m) => parentPort.postMessage(m); parentPort.on("message", (data) => globalThis.onmessage({ data }));\n';

let thread: Worker | undefined;
let last: Promise<unknown> = Promise.resolve();

export function readInThread(abc: string, limit = LIMIT_MS): Promise<Score> {
  const mine = last.then(() => read(abc, limit));
  last = mine.catch(() => {});
  return mine;
}

async function read(abc: string, limit: number): Promise<Score> {
  const started = !thread;
  const worker = (thread ??= new Worker(AS_IN_A_BROWSER + READER_JS, { eval: true }));
  worker.unref();
  const answer = () => new Promise<unknown>((done, failed) => {
    const settle = (act: () => void) => { clearTimeout(timer); worker.off("message", heard).off("error", broke); act(); };
    const stop = (error: Error) => settle(() => { thread = undefined; void worker.terminate(); failed(error); });
    const heard = (message: unknown) => settle(() => done(message));
    const broke = (error: Error) => stop(error);
    const timer = setTimeout(() => stop(new Error(`This notation could not be read within ${limit / 1000} seconds.`)), limit);
    worker.once("message", heard).once("error", broke);
  });
  if (started) await answer(); // it says when it is ready
  const reply = answer();
  worker.postMessage({ abc, width: 600 });
  const result = (await reply) as { score: Score } | { error: string };
  if ("error" in result) throw new Error(result.error);
  return result.score;
}
