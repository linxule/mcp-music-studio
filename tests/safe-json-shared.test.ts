import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { safeJsonForScript } from "../src/shared/safe-json";
import { smallPage, wholePage } from "../src/mcp/standalone";

// safeJsonForScript is shared, not copied: two implementations of one escape drift apart.

const SRC = join(import.meta.dirname, "..", "src");
const read = (name: string) => readFileSync(join(SRC, name), "utf8");

describe("every page with a payload in it", () => {
  it("uses the shared helper", () => {
    expect(read("mcp/standalone.ts")).toMatch(/import \{ safeJsonForScript \} from "\.\.\/shared\/safe-json\.js"/);
    expect(read("mcp/standalone.ts")).not.toMatch(/function safeJsonForScript/);
  });
});

describe("the escaping the pages actually rely on", () => {
  // A payload carrying `</script>` must not be able to close the block it is
  // inlined into. Both generators embed their payload with this helper.
  const BREAKOUT = '</script><script>globalThis.pwned = 1</script>';

  it("neutralises <, > and & in the literal itself", () => {
    const encoded = safeJsonForScript({ code: BREAKOUT });
    expect(encoded).not.toContain("<");
    expect(encoded).not.toContain(">");
    expect(encoded).not.toContain("&");
    expect(JSON.parse(encoded)).toEqual({ code: BREAKOUT });
  });

  // The payload's own text may appear (it is data); what must NOT appear is an
  // unescaped tag that ends the block early or opens a new one. Counting script
  // tags is the check that catches a breakout regardless of what it says.
  const scriptTags = (html: string) => (html.match(/<\/?script/gi) ?? []).length;

  it.each([["whole", (args: object) => wholePage("<html><head></head><body></body></html>", args)], ["small", (args: object) => smallPage("score", args)]])("keeps a breakout payload inert in the %s page", (_which, page) => {
    const hostile = page({ abcNotation: `X:1\nT:${BREAKOUT}\nK:C\nCDEF|` });
    expect(scriptTags(hostile)).toBe(scriptTags(page({ abcNotation: "X:1\nT:Fine\nK:C\nCDEF|" })));
    expect(JSON.parse(hostile.match(/<script id="piece" type="application\/json">([\s\S]*?)<\/script>/)![1]!).abcNotation).toContain(BREAKOUT);
  });

  it("puts a piece into the page as it is, dollar signs and all", () => {
    expect(wholePage("<head></head>", { title: "$& $1 $$" })).toContain('"$\\u0026 $1 $$"');
  });

  it("carries Strudel as one script, whatever is written in it", () => {
    const page = wholePage("<head></head>", { title: "x" }, 'const s = "</script><b>$&", t = "</SCRIPT>";');
    expect(page.match(/<\/script>/gi)).toHaveLength(2);
    expect(page).toContain('const s = "<\\/script><b>$&", t = "<\\/SCRIPT>";');
    expect(wholePage("<head></head>", { title: "x" }).match(/<\/script>/gi)).toHaveLength(1);
  });

  it("carries multiple preloaded scripts in order, skipping empty entries and escaping breakout tags", () => {
    const page = wholePage("<head></head>", { title: "x" }, ['const a = "</script>$&";', "", "const b = 2;"]);
    expect(page.match(/<\/script>/gi)).toHaveLength(3);
    expect(page).toContain('<script>const a = "<\\/script>$&";</script><script>const b = 2;</script><script id="piece"');
  });
});
