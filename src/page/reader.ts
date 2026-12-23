/**
 * @file Reads scores away from the page, with a time limit.
 *
 * A few scores send the engine round in circles, and one can arrive in a link. In a
 * Worker it can be stopped, and the page stays usable. Where a host allows no
 * Workers the same code runs in the page.
 */
import { READER_JS } from "../generated/reader-js.js";
import type { Score } from "../score/read.js";

export interface Drawing {
  score: Score;
  page: string[];
}

export const TIME_LIMIT_MS = 4000;
export class TookTooLong extends Error {
  constructor() { super(`This notation could not be read within ${TIME_LIMIT_MS / 1000} seconds. Try a shorter piece, or take out what you added last.`); }
}

type Local = (abc: string, width: number) => Drawing;

export class Reader {
  private worker: Promise<Worker | Local> | undefined;
  private last: Promise<unknown> = Promise.resolve();

  /** Reads one at a time, in the order asked. */
  read(abc: string, width: number): Promise<Drawing> {
    const mine = this.last.then(() => this.readNow(abc, width));
    this.last = mine.catch(() => {});
    return mine;
  }

  /** Have the engine ready before it is needed. */
  warm(): void { void (this.worker ??= start()); }

  private async readNow(abc: string, width: number): Promise<Drawing> {
    const worker = await (this.worker ??= start());
    if (typeof worker === "function") return worker(abc, width);
    return new Promise((done, failed) => {
      const limit = setTimeout(() => {
        worker.terminate();
        this.worker = undefined;
        failed(new TookTooLong());
      }, TIME_LIMIT_MS);
      worker.onmessage = ({ data }: MessageEvent<Drawing | { error: string }>) => {
        clearTimeout(limit);
        if ("error" in data) failed(new Error(data.error));
        else done(data);
      };
      worker.postMessage({ abc, width });
    });
  }
}

/** A Worker that has said it is ready, or, where the host blocks them, the reader in this page. */
function start(): Promise<Worker | Local> {
  return new Promise((done) => {
    const here = () => {
      const script = document.createElement("script");
      script.textContent = READER_JS;
      document.head.append(script);
      script.remove();
      done((globalThis as unknown as { readAndDraw: Local }).readAndDraw);
    };
    let url = "";
    try {
      url = URL.createObjectURL(new Blob([READER_JS], { type: "text/javascript" }));
      const worker = new Worker(url);
      worker.onmessage = () => { URL.revokeObjectURL(url); done(worker); };
      worker.onerror = () => { worker.terminate(); here(); };
    } catch {
      here();
    }
  });
}
