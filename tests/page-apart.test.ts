import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Apart, START_LIMIT_MS } from "../src/page/apart";

/** What happened, in its order. */
let said: string[];
/** A Worker that says `first`, or nothing, and answers each question twice as large. */
function workers(first: "ready" | "error" | "nothing"): void {
  vi.stubGlobal("Worker", class {
    onmessage: (event: { data: unknown }) => void = () => {};
    onerror: () => void = () => {};
    constructor() { said.push("begun"); if (first !== "nothing") queueMicrotask(() => (first === "ready" ? this.onmessage({ data: "ready" }) : this.onerror())); }
    postMessage(question: number) { said.push("asked"); queueMicrotask(() => this.onmessage({ data: { twice: 2 * question } })); }
    terminate() { said.push("ended"); }
  });
}
const twice = () => new Apart<number, { twice: number }>(() => "the script", "inThisPage");

beforeEach(() => {
  said = [];
  vi.useFakeTimers();
  vi.stubGlobal("URL", { createObjectURL: () => "its text", revokeObjectURL: () => said.push("text gone") });
  // A page in which the script leaves its function behind.
  vi.stubGlobal("document", { createElement: () => ({ remove() {} }), head: { append: () => { said.push("in the page"); vi.stubGlobal("inThisPage", (question: number) => ({ twice: 2 * question })); } } });
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe("what runs away from the page answers, whatever the Worker does", () => {
  it("one that is ready is asked", async () => {
    workers("ready");
    await expect(twice().ask(4)).resolves.toEqual({ twice: 8 });
    expect(said).toEqual(["begun", "text gone", "asked"]);
  });
  it("one that fails is ended, and the page does it", async () => {
    workers("error");
    await expect(twice().ask(4)).resolves.toEqual({ twice: 8 });
    expect(said).toEqual(["begun", "text gone", "ended", "in the page"]);
  });
  it("one that never says anything is ended after a while, and the page does it", async () => {
    workers("nothing");
    const apart = twice(), answer = apart.ask(4), next = apart.ask(5);
    await vi.advanceTimersByTimeAsync(START_LIMIT_MS - 1);
    expect(said).toEqual(["begun"]);
    await vi.advanceTimersByTimeAsync(1);
    expect(said).toEqual(["begun", "text gone", "ended", "in the page"]);
    await expect(Promise.all([answer, next])).resolves.toEqual([{ twice: 8 }, { twice: 10 }]);
  });
  it("where there are none the page does it at once", async () => {
    vi.stubGlobal("Worker", class { constructor() { throw new Error("blocked"); } });
    await expect(twice().ask(4)).resolves.toEqual({ twice: 8 });
    expect(said).toEqual(["in the page"]);
  });
});
