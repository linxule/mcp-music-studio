/** Reading a score away from the page: src/page/reader.ts, with Workers we can jam. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Reader, TIME_LIMIT_MS, TookTooLong } from "../src/page/reader";

/** What the next workers do with a score: answer, say it is broken, or never come back. */
let does: (abc: string) => unknown;
let started: FakeWorker[];
class FakeWorker {
  onmessage?: (event: { data: unknown }) => void;
  onerror?: () => void;
  ended = false;
  constructor() {
    started.push(this);
    queueMicrotask(() => this.onmessage?.({ data: "ready" }));
  }
  postMessage({ abc }: { abc: string }): void {
    const answer = does(abc);
    if (answer !== undefined) queueMicrotask(() => { if (!this.ended) this.onmessage?.({ data: answer }); });
  }
  terminate(): void { this.ended = true; }
}

describe("the reader", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    started = [];
    does = (abc) => ({ score: { abc }, page: [abc] });
    vi.stubGlobal("Worker", FakeWorker);
    vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: () => "blob:x", revokeObjectURL: () => {} }));
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("answers each score with its own page, one worker for all", async () => {
    const reader = new Reader();
    const answers = await Promise.all(["a", "b", "c"].map((abc) => reader.read(abc, 400)));
    expect(answers.map((a) => a.page[0])).toEqual(["a", "b", "c"]);
    expect(started).toHaveLength(1);
  });

  it("gives up on a score that never comes back, says so, and reads the next one", async () => {
    does = (abc) => (abc === "endless" ? undefined : { score: { abc }, page: [abc] });
    const reader = new Reader();
    const endless = reader.read("endless", 400);
    const next = reader.read("fine", 400);
    const said = expect(endless).rejects.toBeInstanceOf(TookTooLong);
    await vi.advanceTimersByTimeAsync(TIME_LIMIT_MS + 10);
    await said;
    expect((await next).page).toEqual(["fine"]);
    expect(started.map((w) => w.ended)).toEqual([true, false]);
  });

  it("passes on what went wrong, and does not hold the next score up", async () => {
    does = (abc) => (abc === "bad" ? { error: "no such thing" } : { score: { abc }, page: [abc] });
    const reader = new Reader();
    await expect(reader.read("bad", 400)).rejects.toThrow("no such thing");
    expect((await reader.read("fine", 400)).page).toEqual(["fine"]);
  });
});
