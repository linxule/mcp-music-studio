// =============================================================================
// The widgets must not carry the server's content or the studio's tooling.
//
// 0.10 grew the Strudel widget from 316,840 to 823,162 chars and the sheet
// widget from 801,272 to 936,739 (measured in dist/): studio-session imported
// the play schemas from tool-defs.ts, whose top-level zod calls defeat
// tree-shaking, so every guide, the gallery and the ABC defaults shipped in
// BOTH widgets; and the studio companion bundled @strudel/transpiler (acorn,
// escodegen, @strudel/core/mini) into every Strudel widget for a check only
// the local studio runs. This holds the line: markers absent, size in budget.
// Needs `bun run build` (CI builds first); skipped on a clean checkout.
// =============================================================================

import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const file = (path: string) => fileURLToPath(new URL(`../${path}`, import.meta.url));
const read = (path: string) => readFileSync(file(path), "utf8");
const built = existsSync(file("dist/strudel-app.html")) && existsSync(file("dist/mcp-app.html"));

/** Measured after the fix (2026-10-02) + ~10%. Raise deliberately, with a reason. */
// 0.12: 396k → 420k for two real features in the widget (sing()'s word analysis
// and YIN in stage-runtime, and video recording) — 400.7k after both. The
// markers below, not this number, are what catch tool-defs leaking in.
// Unreleased: 915k → 1,000k for the sheet widget's Stage (src/stage/), an
// opt-in band of playable instruments built from real dimensions — ~129k, most
// of it instrument geometry (violin family 19k, guitars 17k, piano 13k, drums
// 13k minified) — 977k after it. Decided with the user rather than trimming
// the instruments.
// Unreleased: 420k → 440k for the live pattern's lanes (src/lanes/) — 425k with them.
// 0.16: 1,000k → 1,100k for the sheet widget's own faces (src/marks/faces, 75 KB of
// fonts with every accent from Portuguese to Polish, 100k as text): a host may
// forbid fetching any, and the look is mostly type.
// 0.16: 1,100k → 1,150k for the listener (src/hearing, 33k of it the thread it hears in, and
// src/ears/heard.ts): the model is told what a score really sounds like.
// 0.16: 440k → 750k for the live player in the same look: 684k with the faces (100k, as
// above), the band (src/stage/, ~129k) and the lanes. The fonts and the band are the
// price of the look the owner chose, and both players now share them.
// 0.16: 750k → 880k for the live player: acorn, the parser that Strudel itself is made
// with, reads the code for the bpm and the visuals (src/shared/js.ts), 118k.
// 0.16: 880k → 910k for it: the Stage on a canvas is about 45k more than the drawn one, and
// what one can keep of a pattern (src/strudel/files.ts: MIDI, sheet music, sound) is 24k.
// 0.16: 910k → 1,000k for it: what makes files of a pattern, the credits, and the page's side of our own
// engine. Strudel itself (1.8 MB) is a file of its own that the player fetches, src/strudel/fetched.ts: a host
// asks for this page again for every player in a chat.
// 0.16: 1,180k → 1,200k for the sheet: saxophones, oboe, English horn, bassoon and harp, with the fingering of every
// note, are 13k, and the seats of mixed bands are still to come.
// 0.16: 1,200k → 1,332k for the sheet and 1,000k → 1,093k for the live player, set once when all was in (1,321,676 and
// 1,082,864 measured). About 100,000 of it are the figures of the Stage: every instrument is drawn as itself, 72 where there were fourteen,
// each with its keys, holes, strings or pipes and which of them a player would use. The rest is the picture without a chip
// (a Worker of its own), a player that rests when nobody looks, and a counter in each loop of the reader. The owner wants
// all of them, on every computer. What would make both pages smaller next: fetch the figures that a piece has.
// 0.17: 1,093k → 1,115k for the live player (1,108,980 measured, about 16k more): the shelf for the listener's own
// sounds (src/strudel-app/own-sounds.ts), drag-and-drop and microphone controls, carry-in-code editing, and the
// session's `sounds` event. Everything on the engine side (mine/carry/prepare/recording, IndexedDB, WAV, mu-law)
// stays in the fetched strudel-<ver>-<hash>.js — 0 bytes in this page.
// 0.17: 1,332k → 965k for the sheet (946,989 measured) and 1,115k → 745k for the live player (727,673 measured) —
// ~764k cut across the pair (~17-18k headroom each): Stage 3D figures moved to a shared SRI-verified script pack
// (stage-figures-<ver>-<hash>.js via src/shared/verified-script.ts), studio Zod schemas project to static JSON Schema
// at build time (scripts/build-studio-schemas.mjs), and both widgets speak MCP Apps via zero-dep src/shared/mcp-ui-app.ts.
const BUDGET = { "dist/strudel-app.html": 745_000, "dist/mcp-app.html": 965_000 } as const;

/** Each marker must really be in its source, or its absence from a widget proves nothing. */
const MARKERS: Array<{ marker: string; source: string; what: string; widgets: Array<keyof typeof BUDGET> }> = [
  { marker: "Weather Machine", source: "src/strudel-gallery.ts", what: "the gallery", widgets: ["dist/strudel-app.html", "dist/mcp-app.html"] },
  { marker: "# Mini-notation: rhythm as a string", source: "src/strudel-guide-music.ts", what: "the Strudel guide", widgets: ["dist/strudel-app.html", "dist/mcp-app.html"] },
  { marker: "Modulate the amplitude of an orbit", source: "src/shared/data/strudel-reference.json", what: "Strudel's reference", widgets: ["dist/strudel-app.html", "dist/mcp-app.html"] },
  { marker: "Deep house, 122 BPM", source: "src/strudel-styles.ts", what: "the styles", widgets: ["dist/strudel-app.html", "dist/mcp-app.html"] },
  { marker: "# General MIDI Instruments", source: "src/abc-guide.ts", what: "the ABC guide", widgets: ["dist/strudel-app.html", "dist/mcp-app.html"] },
  { marker: "Bad character in grace note sequence", source: "src/generated/abc2svg.js", what: "the reader of notation, unpacked", widgets: ["dist/strudel-app.html"] },
  { marker: "duck target orbit", source: "node_modules/superdough/superdoughoutput.mjs", what: "Strudel", widgets: ["dist/strudel-app.html", "dist/mcp-app.html"] },
  { marker: "ecmaVersion", source: "node_modules/acorn/dist/acorn.mjs", what: "acorn", widgets: ["dist/mcp-app.html"] },
  { marker: "analyze-harmony", source: "src/mcp/tool-defs.ts", what: "the server's tool definitions", widgets: ["dist/strudel-app.html", "dist/mcp-app.html"] },
  { marker: "music-studio-sounds", source: "src/strudel/sounds/mine.ts", what: "own-sound storage", widgets: ["dist/strudel-app.html"] },
  { marker: "data:audio/wav;base64,", source: "src/strudel/sounds/carry.ts", what: "own-sound carry encoder", widgets: ["dist/strudel-app.html"] },
  { marker: "wire w0 gp-wire", source: "src/stage/figures/piano.ts", what: "Stage grand piano mesh builder", widgets: ["dist/strudel-app.html", "dist/mcp-app.html"] },
  { marker: "d:cowbell", source: "src/stage/figures/drums.ts", what: "Stage drum kit mesh builder", widgets: ["dist/strudel-app.html", "dist/mcp-app.html"] },
  { marker: "unrecognized_keys", source: "node_modules/zod/v4/core/schemas.js", what: "zod runtime", widgets: ["dist/strudel-app.html", "dist/mcp-app.html"] },
  { marker: "UnsupportedProtocolVersionError", source: "node_modules/@modelcontextprotocol/client/dist/index.mjs", what: "@modelcontextprotocol/client runtime", widgets: ["dist/strudel-app.html", "dist/mcp-app.html"] },
  { marker: "Ignoring message from unknown source", source: "node_modules/@modelcontextprotocol/ext-apps/dist/src/app.js", what: "@modelcontextprotocol/ext-apps runtime", widgets: ["dist/strudel-app.html", "dist/mcp-app.html"] },
];

describe.skipIf(!built)("widget bundles (after bun run build)", () => {
  it.each(["home", "listen", "privacy", "share-host"])("dist/%s.html draws lanes and scores without the parser of code", (page) => {
    expect(read("node_modules/acorn/dist/acorn.mjs")).toContain("ecmaVersion");
    expect(read(`dist/${page}.html`).includes("ecmaVersion")).toBe(false);
  });

  it.each(MARKERS)("$what stays out of the widgets ($marker)", ({ marker, source, widgets }) => {
    expect(read(source), `${marker} is no longer in ${source}: pick a new marker`).toContain(marker);
    for (const widget of widgets) expect(read(widget).includes(marker), `${widget} carries ${marker}`).toBe(false);
  });

  it.each(Object.entries(BUDGET))("%s stays within its size budget", (widget, budget) => {
    expect(read(widget).length).toBeLessThanOrEqual(budget);
  });

});
