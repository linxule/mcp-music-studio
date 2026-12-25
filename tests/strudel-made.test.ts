import { fileURLToPath } from "node:url";
// @ts-ignore -- no types published
import * as core from "@strudel/core";
import { expect, it, vi } from "vitest";
import { strudel } from "../scripts/lib/strudel.mjs";

it("a superdough that is made for a rendering leaves nothing on the page: a listener there would hold it, and all its sound, for as long as the page is open", async () => {
  const source: string = (await strudel(fileURLToPath(new URL("..", import.meta.url))).load("\0virtual:superdough"))!, add = vi.fn();
  const make = new Function("core", "window", "document", `${source.replace(/^import .*$/m, "").replace("export function", "return function")}`)(core, { addEventListener: add }, { addEventListener: add });
  const map = () => { let all = {}; return { get: () => all, set: (value: object) => (all = value), setKey() {} }; };
  expect(Object.keys(make({ map, decoded: {}, instead: new Map() }))).toContain("superdough");
  expect(add).not.toHaveBeenCalled();
});
