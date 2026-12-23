import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const read = (rel: string) =>
  readFileSync(fileURLToPath(new URL(`../${rel}`, import.meta.url)), "utf8");

const ABC_CSS = read("src/mcp-app.css");
const ABC_HTML = read("mcp-app.html");
const STRUDEL = read("src/strudel-app.ts");
const STRUDEL_CSS = read("src/strudel-app.css");

const rules = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, "");

const body = (source: string, signature: string) => {
  const start = source.indexOf(signature);
  expect(start, `${signature} not found`).toBeGreaterThanOrEqual(0);
  return source.slice(start, source.indexOf("\n}\n", start));
};

describe("display mode, container sizing, safe-area & responsive layout (both widgets)", () => {
  it.each([["mcp-app", ABC_CSS], ["strudel-app", STRUDEL_CSS]])("%s keeps clear of notches and clips sideways overflow", (label, css) => {
    const cleanCss = rules(css);
    const main = cleanCss.match(/(^|\n)\.main \{[^}]*\}/)?.[0] ?? "";
    for (const side of ["top", "right", "bottom", "left"]) expect(main, `${label} --safe-${side}`).toContain(`var(--safe-${side}, 0px)`);
    const htmlRule = cleanCss.match(/(^|\n)html \{[^}]*\}/)?.[0] ?? "";
    expect(htmlRule).toContain("overflow-x: clip;");
    expect(htmlRule).toContain("text-size-adjust: 100%;");
  });

  // The sheet player's is checked in a browser: scripts/verify-sheet.mjs.
  it("strudel-app toggles display mode safely and follows host context", () => {
    const source = STRUDEL;
    expect(source).toContain('availableDisplayModes: ["inline", "fullscreen"]');
    expect(source).toContain("void toggleDisplayMode();");
    expect(source).toContain("const result = await app.requestDisplayMode({ mode: wanted });");
    expect(source).toMatch(/displayMode === "fullscreen" \? "inline" : "fullscreen"/);
    expect(source).toContain("if (result?.mode) displayMode = result.mode;");
    expect(source).toMatch(/\} catch \{\s*setStatus\(\s*\n?\s*"Fullscreen isn't available here/);
    expect(source).toContain("if (availableDisplayModes && !availableDisplayModes.includes(wanted))");
    expect(source).toMatch(/if \(ctx\.displayMode\) \{\s*\n\s*displayMode = ctx\.displayMode;/);
    expect(source).toContain("availableDisplayModes = ctx.availableDisplayModes;");
    expect(source).toContain("function syncFullscreenButton()");
    expect(source).toMatch(/setAttribute\("aria-pressed", String\(isFullscreen\)\)/);

    expect(source).toContain("resolveFrameSize(");
    expect(source).toContain("if (ctx.displayMode || ctx.containerDimensions) syncFrameSize();");
    expect(source).toMatch(/if \(result\?\.mode\) displayMode = result\.mode;\s*syncFullscreenButton\(\);\s*syncFrameSize\(\);/);

    expect(source).toContain("applyHostFonts(ctx.styles.css.fonts)");
    expect(source).toContain("applySafeAreaInsets(ctx.safeAreaInsets)");
    expect(source).not.toMatch(/mainEl\.style\.padding/);
  });

  it("falls back to system fonts when host sends none", () => {
    expect(read("src/global.css")).toContain("font-family: var(--font-sans, system-ui, -apple-system, sans-serif);");
    expect(STRUDEL_CSS).toContain("font-family: var(--font-sans, system-ui, -apple-system, sans-serif);");
  });

  it("the sheet player's height never feeds back into itself, and its page scrolls by hand", () => {
    const css = rules(ABC_CSS);
    expect(css).not.toMatch(/max-height:\s*\d+vh/);
    expect(css).toContain("max-height: var(--frame-max-height, none)");
    expect(css).not.toContain("scroll-behavior");
    expect(ABC_HTML).toMatch(/<section class="sheet-section" tabindex="0" aria-label="Sheet music">/);
    expect(read("src/abc-guide.ts")).toContain("Put section labels on the first bar of a line and keep them short");
  });

  it("strudel widget wraps toolbar, sizes stage cleanly, and keeps editor wrapping/theme ephemeral", () => {
    const css = rules(STRUDEL_CSS);
    expect(css).toMatch(/\.toolbar \{[^}]*flex-wrap: wrap;/);
    expect(css).toMatch(/\.control-btn \{[^}]*white-space: nowrap;/);
    expect(css).not.toMatch(/min-height:\s*3\d\dpx/);
    expect(css).toContain("height: var(--frame-max-height, 100%)");
    expect(css).toContain('[data-frame="fill"] .main');
    expect(css).toMatch(/\.cm-editor \{\s*height: 100% !important;/);
    expect(STRUDEL).not.toContain("sibling.style.minHeight");

    expect(STRUDEL.slice(STRUDEL.indexOf("function syncEditorToWidth()"))).toContain(
      'if (first) changeEditorSetting(editor, "isLineWrappingEnabled", true);',
    );
    expect(STRUDEL).toMatch(/currentTheme = null;\s*editorCompact = null;/);
    expect(STRUDEL.slice(STRUDEL.indexOf("function isCompactStage("))).toContain(
      'app.getHostContext()?.platform === "mobile"',
    );
    expect(STRUDEL).toContain("observeVisualSize(syncEditorToWidth);");
    expect(read("src/strudel-app/layers.ts")).toMatch(
      /new ResizeObserver\(\(\) => \{\s*syncVizCanvasSize\(\);\s*onResize\(\);/,
    );
    const themeFn = body(STRUDEL, "function applyEditorTheme(");
    expect(themeFn).toContain('changeEditorSetting(editor, "theme", wanted);');
    expect(STRUDEL).toContain("const wanted = theme || DEFAULT_EDITOR_THEME;");
  });
});

describe("the Strudel widget", () => {
  it("stops on a cancel, and says so", () => {
    const cancel = STRUDEL.slice(STRUDEL.indexOf("app.ontoolcancelled = "));
    const cancelFn = cancel.slice(0, cancel.indexOf("\n};\n"));
    expect(cancelFn).toContain("renderGeneration++;");
    expect(cancelFn).toContain('pendingPartialCode = "";');
    expect(cancelFn).toContain("getEditor()?.stop?.();");
    expect(STRUDEL).toMatch(/if \(!started && !widgetState\.isRecording && !statusEl\.classList\.contains\("error"\)\) \{\s*setStatus\("Ready", "normal"\);/);
  });
});
