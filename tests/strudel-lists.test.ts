import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import { strudelLists } from "../scripts/lib/strudel-says.mjs";

const root = fileURLToPath(new URL("..", import.meta.url)), read = (path: string) => readFileSync(root + path, "utf8");

it("the lists of sounds and scales are those of the Strudel we build with", async () => {
  const lists = await strudelLists(root);
  const how = "run `node scripts/sync-strudel.mjs`, and look at what has gone: old links may name it";
  expect(read("src/shared/data/strudel-sounds.json"), how).toBe(lists.sounds);
  expect(read("tests/fixtures/strudel-scale-names.json"), how).toBe(lists.scales);
});
