/**
 * @file Runs a script of ours away from the page, with a time limit.
 *
 * A few scores send the engine round in circles, and one can arrive in a link. In a
 * Worker it can be stopped, and the page stays usable. Where a host allows no
 * Workers the same code runs in the page.
 *
 * The script answers one message with another, or with `{ error }`, and says something first when it
 * is ready. In a page it leaves a function under `name` instead.
 */
export class TookTooLong extends Error {
  constructor(seconds: number) { super(`This notation could not be read within ${seconds} seconds. Try a shorter piece, or take out what you added last.`); }
}

export const TIME_LIMIT_MS = 4000;

export class Apart<Question, Answer extends object> {
  private worker: Promise<Worker | ((question: Question) => Answer)> | undefined;
  private last: Promise<unknown> = Promise.resolve();

  constructor(private readonly script: () => string | Promise<string>, private readonly name: string) {}

  /** One at a time, in the order asked. */
  ask(question: Question): Promise<Answer> {
    const mine = this.last.then(() => this.askNow(question));
    this.last = mine.catch(() => {});
    return mine;
  }

  /** Have it ready before it is needed. */
  warm(): void { void (this.worker ??= this.start()); }

  private async askNow(question: Question): Promise<Answer> {
    const worker = await (this.worker ??= this.start());
    if (typeof worker === "function") return worker(question);
    return new Promise((done, failed) => {
      const limit = setTimeout(() => {
        worker.terminate();
        this.worker = undefined;
        failed(new TookTooLong(TIME_LIMIT_MS / 1000));
      }, TIME_LIMIT_MS);
      worker.onmessage = ({ data }: MessageEvent<Answer | { error: string }>) => {
        clearTimeout(limit);
        if ("error" in data) failed(new Error(data.error));
        else done(data);
      };
      worker.postMessage(question);
    });
  }

  /** A Worker that has said it is ready, or, where the host blocks them, the function in this page. */
  private async start(): Promise<Worker | ((question: Question) => Answer)> {
    const js = await this.script();
    return new Promise((done) => {
      const here = () => {
        const script = document.createElement("script");
        script.textContent = js;
        document.head.append(script);
        script.remove();
        done((globalThis as unknown as Record<string, (question: Question) => Answer>)[this.name]!);
      };
      let url = "";
      try {
        url = URL.createObjectURL(new Blob([js], { type: "text/javascript" }));
        const worker = new Worker(url);
        worker.onmessage = () => { URL.revokeObjectURL(url); done(worker); };
        worker.onerror = () => { worker.terminate(); here(); };
      } catch {
        here();
      }
    });
  }
}

/** The other side of it: what the script does with a question. */
export function answerApart<Question>(name: string, answer: (question: Question) => object): void {
  const scope = globalThis as unknown as Record<string, unknown> & { postMessage(message: unknown): void };
  if (scope.document) { scope[name] = answer; return; }
  scope.onmessage = ({ data }: { data: Question }) => {
    try {
      scope.postMessage(answer(data));
    } catch (error) {
      scope.postMessage({ error: (error as Error).message });
    }
  };
  scope.postMessage("ready");
}
