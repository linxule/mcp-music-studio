import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { safeJsonForScript } from "../src/shared/safe-json";
import { smallPage, wholePage } from "../src/shared/standalone";
import { generateStrudelPlayerHtml } from "../src/strudel-browser-fallback";

// safeJsonForScript is shared, not copied: two implementations of one escape drift apart.

const SRC = join(import.meta.dirname, "..", "src");
const read = (name: string) => readFileSync(join(SRC, name), "utf8");

describe("every page with a payload in it", () => {
  it.each(["strudel-browser-fallback.ts", "shared/standalone.ts"])("%s uses the shared helper", (file) => {
    expect(read(file)).toMatch(/import \{ safeJsonForScript \} from "\.\/(shared\/)?safe-json\.js"/);
    expect(read(file)).not.toMatch(/function safeJsonForScript/);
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

  it("keeps a breakout payload inert in the Strudel page", () => {
    const benign = generateStrudelPlayerHtml({ code: 's("bd")' });
    const hostile = generateStrudelPlayerHtml({ code: BREAKOUT });

    expect(scriptTags(hostile)).toBe(scriptTags(benign));
    const match = hostile.match(
      /<script type="application\/json" id="init-data">([\s\S]*?)<\/script>/,
    );
    // Still the exact pattern the user wrote, after the round trip.
    expect(JSON.parse(match![1]!).code).toBe(BREAKOUT);
  });

  it.each([["whole", (args: object) => wholePage("<html><head></head><body></body></html>", args)], ["small", smallPage]])("keeps a breakout payload inert in the %s sheet page", (_which, page) => {
    const hostile = page({ abcNotation: `X:1\nT:${BREAKOUT}\nK:C\nCDEF|` });
    expect(scriptTags(hostile)).toBe(scriptTags(page({ abcNotation: "X:1\nT:Fine\nK:C\nCDEF|" })));
    expect(JSON.parse(hostile.match(/<script id="piece" type="application\/json">([\s\S]*?)<\/script>/)![1]!).abcNotation).toContain(BREAKOUT);
  });

  it("puts a piece into the page as it is, dollar signs and all", () => {
    expect(wholePage("<head></head>", { title: "$& $1 $$" })).toContain('"$\\u0026 $1 $$"');
  });
});
