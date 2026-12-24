// =============================================================================
// Host-driven theme — both widgets must honour it, not just the OS preference.
//
// Both widgets call the SDK's applyDocumentTheme(ctx.theme) on
// ui/notifications/host-context-changed. That helper only does
//
//     html.setAttribute("data-theme", theme); html.style.colorScheme = theme;
//
// and `color-scheme` does NOT move the `prefers-color-scheme` media query. So a
// stylesheet whose palette lives only under `@media (prefers-color-scheme: dark)`
// ignores the host entirely and follows the desktop instead — which is what
// strudel-app.css did until v0.5: measured in the dev harness, a host reporting
// theme "light" on a dark desktop left the Strudel chrome fully dark, and a host
// reporting "dark" on a light desktop left it fully light.
//
// The inks of both players (src/marks) come in pairs now, light-dark(), so the
// attribute only has to move `color-scheme`.
// =============================================================================

import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const read = (name: string) =>
  readFileSync(fileURLToPath(new URL(`../src/${name}`, import.meta.url)), "utf8");

describe("host-driven theme (data-theme)", () => {
  it("the marks: each scheme by its attribute, and every ink for both", () => {
    const css = read("marks/marks.css");
    for (const theme of ["light", "dark"]) expect(css).toContain(`:root[data-theme="${theme}"] { color-scheme: ${theme}; }`);
    const root = css.slice(css.indexOf(":root, .inks {"), css.indexOf("}", css.indexOf(":root, .inks {")));
    const inks = [...root.matchAll(/--([\w-]+):([^;]*(?:#|rgba)[^;]*);/g)];
    expect(inks.length).toBeGreaterThan(8);
    for (const [, name, value] of inks) expect(value, `--${name}`).toContain("light-dark(");
  });

  it.each(["mcp-app.css", "strudel-app.css"])("%s adds no colour that would follow only the desktop", (file) => {
    const css = read(file).replace(/\/\*[\s\S]*?\*\//g, "");
    expect(css).not.toContain("prefers-color-scheme");
    // Words and lines are in the inks of the marks. (A plain colour may lie under a picture, or in a mask.)
    expect(css.match(/(?<![-\w])(?:color|border[-\w]*|fill|stroke|text-decoration-color):[^;]*(?:#[\da-f]{3}|rgba?\(|hsla?\()[^;]*/gi)).toBeNull();
  });
});
