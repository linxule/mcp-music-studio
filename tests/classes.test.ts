import { globSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/** The style of the score's player went missing once with nobody noticing: its page still worked, only bare. */
const read = (pattern: string) => globSync(pattern, { cwd: new URL("..", import.meta.url).pathname }).map((file) => readFileSync(new URL(`../${file}`, import.meta.url), "utf8")).join("\n");
const styles = read("src/{marks,sheet,stage,page,home,lanes}/*.css") + read("src/mcp-app.css");
const code = read("src/{marks,sheet,stage,page,home}/*.ts") + read("src/mcp-app.ts");

/** For finding something by, in the code or in a check: it looks like what it is made of. */
const NAMES_ONLY = new Set(["how", "passage", "warn", "with", "joined"]);

describe("the look of the score's player and of our pages", () => {
  it("has a rule for every class that the code gives to something", () => {
    const given = [...code.matchAll(/className: "([^"]+)"|classList\.(?:add|toggle)\("([^"]+)"/g)].flatMap(([, made, added]) => (made ?? added)!.split(" "));
    expect(given.length).toBeGreaterThan(60);
    const bare = [...new Set(given)].filter((name) => !NAMES_ONLY.has(name) && !new RegExp(`\\.${name}(?![\\w-])`).test(styles));
    expect(bare).toEqual([]);
  });
});
