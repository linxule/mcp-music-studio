// Where the live player gets Strudel from, and what it does when nobody answers. The page is a stand-in that says what each address gives.
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { STRUDEL_FILE, STRUDEL_INTEGRITY } from "../src/generated/strudel-file";
import { HERE } from "../src/strudel/here";
import { VERSION } from "../src/version";

type Fetched = typeof import("../src/strudel/fetched");
const engine = async () => ({}) as never, page = globalThis as Record<symbol, unknown>;
const [ours, npm] = ["music-studio.linxule.com", "unpkg.com"] as const, none = `Strudel could not be fetched, neither from ${ours} nor from ${npm}`;
let player: Fetched, asked: { src: string; integrity: string; crossOrigin: string }[], loaded: (() => void) | null;
/** What each address gives, one answer for each time it is asked; it says nothing when there is none. */
let answers: Record<string, { after: number; ok: boolean; empty?: boolean }[]>;

beforeEach(async () => {
  vi.useFakeTimers();
  asked = []; answers = {}; loaded = null;
  vi.stubGlobal("location", { href: "https://x.test/widgets/a.html", pathname: "/widgets/a.html", origin: "https://x.test" });
  vi.stubGlobal("addEventListener", (_: string, f: () => void) => void (loaded = f));
  vi.stubGlobal("document", {
    readyState: "complete",
    createElement: () => {
      const told: Record<string, () => void> = {};
      return { told, remove: vi.fn(), addEventListener: (what: string, f: () => void) => void (told[what] = f) };
    },
    head: { append({ told, src, integrity, crossOrigin }: (typeof asked)[0] & { told: Record<string, () => void> }) {
      asked.push({ src, integrity, crossOrigin });
      const answer = answers[new URL(src).hostname]?.shift();
      if (answer) setTimeout(() => { if (answer.ok && !answer.empty) page[HERE] = engine; told[answer.ok ? "load" : "error"]!(); }, answer.after);
    } },
  });
  // It remembers what it has, as a page does.
  vi.resetModules();
  player = await import("../src/strudel/fetched");
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); delete page[HERE]; });
const hosts = () => asked.map(({ src }) => new URL(src).hostname);
/** What became of it, once so much time has passed. */
async function after(ms: number) {
  let end = "waits";
  player.strudel().then((create) => { end = create === engine ? "here" : "another"; }, (error: Error) => { end = error.message; });
  await vi.advanceTimersByTimeAsync(ms);
  return end;
}

it("asks our Worker first and then npm, for the same file, and accepts no other", async () => {
  answers = { [ours]: [{ after: 10, ok: false }], [npm]: [{ after: 10, ok: true }] };
  expect(await after(100)).toBe("here");
  expect(asked).toEqual([`https://${ours}/engine/${STRUDEL_FILE}`, `https://${npm}/mcp-music-studio@${VERSION}/dist/engine/${STRUDEL_FILE}`]
    .map((src) => ({ src, integrity: STRUDEL_INTEGRITY, crossOrigin: "anonymous" })));
});

it("asks the host it is on when that is a Worker of ours", async () => {
  vi.stubGlobal("location", { href: "https://lab.test/widget/strudel", pathname: "/widget/strudel", origin: "https://lab.test" });
  vi.resetModules();
  player = await import("../src/strudel/fetched");
  answers = { "lab.test": [{ after: 10, ok: true }] };
  expect(await after(100)).toBe("here");
  expect(asked[0]!.src).toBe(`https://lab.test/engine/${STRUDEL_FILE}`);
});

it("is content with the first, however many ask", async () => {
  answers = { [ours]: [{ after: 3000, ok: true }] };
  player.prepare();
  expect(await after(10_000)).toBe("here");
  expect(hosts()).toEqual([ours]);
});

it("asks nobody when the page has it inside", async () => {
  page[HERE] = engine;
  player.prepare();
  expect(await after(10)).toBe("here");
  expect(asked).toEqual([]);
});

it("does not hold back the page's own load", async () => {
  Object.assign(document, { readyState: "interactive" });
  answers = { [ours]: [{ after: 10, ok: true }] };
  expect(await after(1000)).toBe("waits");
  expect(asked).toEqual([]);
  loaded!();
  expect(await after(20)).toBe("here");
});

it("does not wait long for one that does not answer, and takes whichever comes", async () => {
  answers = { [npm]: [{ after: 500, ok: true }] };
  expect(await after(6000)).toBe("here");
  expect(hosts()).toEqual([ours, npm]);
  delete page[HERE];
});

it("takes the slow first one when the second has failed", async () => {
  answers = { [ours]: [{ after: 8000, ok: true }], [npm]: [{ after: 100, ok: false }] };
  expect(await after(7000)).toBe("waits");
  expect(await after(1500)).toBe("here");
  expect(hosts()).toEqual([ours, npm]);
});

it("says so when neither answers, and tries both again when asked again", async () => {
  answers = { [ours]: [{ after: 10, ok: false }, { after: 10, ok: true }], [npm]: [{ after: 10, ok: false }] };
  expect(await after(100)).toBe(none);
  expect(await after(100)).toBe("here");
  expect(hosts()).toEqual([ours, npm, ours]);
});

it("a script that ran and brought nothing is no answer", async () => {
  answers = { [ours]: [{ after: 10, ok: true, empty: true }], [npm]: [{ after: 10, ok: true, empty: true }] };
  expect(await after(100)).toBe(none);
});

it("gives up after a minute", async () => {
  expect(await after(61_000)).toBe("Strudel did not come within a minute");
});
