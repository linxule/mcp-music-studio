# `mcp-music-studio` Architecture & Invariants Charter

## Purpose & Real Work

`mcp-music-studio` serves musicians, learners, and AI agents composing scored sheet music (ABC) and live-coded audiovisual performances (Strudel) across local (`stdio` / HTTP) and remote (Cloudflare Worker) MCP transports. Their real work is hearing, seeing, and iterating on music together in real time—where silent audio failures, `stdio` JSON-RPC corruption, sandbox escapes, or laggy feedback loops break the musical act.

## Five Domain Standards

Every change holds itself to all five domains this codebase touches:

1. **Sandbox & Protocol Security**: Client widgets evaluate Strudel code inside the host's ext-apps iframe under `STRUDEL_CSP` / `SHEET_CSP`; local server validation runs inside the QuickJS WebAssembly linear-memory snapshot sandbox (`src/sealed/` → `dist/sealed.txt` + `dist/quickjs.wasm`, isolated in a forked OS-fenced child `src/sealed/strudel-validate-host.ts` → `src/sealed/strudel-validate-child.ts`), while the hosted Cloudflare Worker runs deterministic static parsing only (`src/sealed/strudel-static-check.ts`) and never executes patterns on the server. `stdio` stdout must remain pure JSON-RPC 2.0 (`main.ts`). Voice synthesis spend is hard-capped by the fail-closed `VoiceBudget` Durable Object (`worker/src/voice-budget-do.ts`, `VOICE_BUDGET_USD_PER_MONTH`).
2. **Musicology, Organology & Audio DSP**: ABC is read once by vendored `abc2svg` (`src/score/`, touched solely by `src/score/engine.ts`) feeding synthesis & real recordings (`src/sound/`), allow-list vector notation (`src/page/`), psychoacoustic checks (`src/hearing/`), and 72 physically modeled 3D instrument figures across 42 modules (`src/stage/figures/`, rendered by `src/stage/ink/`). General MIDI 0–127 (+ 128 drum kit) mappings share one canonical catalog (`src/core/gm-catalog.ts`) preserving Strudel's 24 custom `gm_*` spellings. Singing DSP scratch buffers (`src/shared/sing-dsp.ts`) remain zero-allocation.
3. **MCP Protocol & Agent Ergonomics**: Tool, prompt, and resource definitions are single-source in `src/mcp/tool-defs.ts` (with `src/mcp/share-tool.ts` and `src/mcp/session-tools.ts`) across `server.ts` and `worker/src/index.ts` (`tests/transport-parity.test.ts`), stay within the first-contact token budget (`tests/first-contact.test.ts`), and preserve versioned `ui://` `ResourceTemplates` so cached host listings continue resolving after deploys.
4. **Interactive Widget & UI State**: Lifecycle, `viewUUID` autoplay claims, cancel/swap races, and display-mode sizing belong in pure, DOM-free state machines (`src/strudel-app/lifecycle-controller.ts`, `src/strudel-app/display-controller.ts`, `src/strudel-app/playback-coordinator.ts`, `src/sheet/lifecycle-controller.ts`, `src/sheet/playback-controller.ts`) tested directly by state-transition, property, and exhaustive tests (`tests/strudel-widget-controllers.test.ts`, `tests/sheet-widget-controllers.test.ts`)—never by regex-grepping `.ts` source files. The tactile own-sounds shelf (`src/strudel-app/own-sounds.ts`) imports only types from `src/strudel/types.ts` and publishes held sounds through `{ t: "sounds" }` session events (`src/shared/session.ts`) and `ownSounds` in `src/studio-session.ts`.
5. **Build, Packaging & AGPL Reproducibility**: `bun run build` (`scripts/build.mjs`) and `bun run test:package` (`scripts/check-package.mjs`) must stay green. Any file relocation in `src/` or `worker/src/` updates `scripts/check-package.mjs`, `package.json` (`files`), `scripts/build*.mjs`, and `vite.config.ts` in lockstep.

## Enforced Layer DAG

Imports flow strictly downward (ratcheted to zero and enforced on every test run by `tests/architecture.test.ts`):

1. **Pure Leaf Layer (`src/core/` and `src/shared/`)**:
   - `src/core/` (`src/core/gm-catalog.ts`, `src/core/own-name.ts` shared by ears, validators, session/studio, and engine): `0` external imports, `0` `node:*` builtins, `0` DOM globals (`window`, `document`, `HTMLElement`), and `0` upward imports.
   - `src/shared/` (including `src/shared/stage-runtime/`): `0` runtime or type-only (`import type`, `export type`, `TSImportType`) upward imports outside `src/shared/` and `src/core/`.
2. **Domain Engines (`src/score/`, `src/sound/`, `src/page/`, `src/strudel/`, `src/stage/`, `src/hearing/`, `src/ears/`, `src/lanes/`, `src/pattern/`, `src/sealed/`)**: Acyclic module graph (`0` file-level runtime cycles and `0` type-only cycles, anchored by pure leaf type modules `src/score/types.ts`, `src/strudel/types.ts`, `src/stage/types.ts`, and `src/studio-types.ts`). Own-sound storage, preparation, and inline carry encoding (`src/strudel/sounds/{mine,carry,prepare}.ts`, exposed as `engine.own`) bundle only into the fetched engine (`src/strudel/whole.ts`) and never enter the widgets (`dist/strudel-app.html`, `dist/mcp-app.html`); the shared sample player `src/strudel/sounds/recording.ts` is bundled into the fetched engine and, via `src/strudel/sounds/playing.ts`, into `worker/static/strudel.js` (also excluded from both widgets).
3. **MCP Surface (`src/mcp/`)**: Single-source tool, prompt, resource, search, conversion, share, session, and standalone builders (`src/mcp/tool-defs.ts`, `src/mcp/abc-to-strudel.ts`, `src/mcp/strudel-search.ts`, `src/mcp/share-tool.ts`, `src/mcp/play-sheet-schema.ts`, `src/mcp/session-tools.ts`, `src/mcp/standalone.ts`). Neither widget (`src/mcp-app.ts` + `src/sheet/`, `src/strudel-app.ts` + `src/strudel-app/`) may transitively import `src/mcp/tool-defs.ts` (`tests/architecture.test.ts` & `tests/widget-bundle-size.test.ts`).
4. **Entrypoints & Shells (`server.ts`, `main.ts`, `worker/src/*`, widget entrypoints, `dev/`)**: Thin adapters wiring transports, modular Cloudflare Worker handlers (`worker/src/entry.ts`, `worker/src/index.ts`, `worker/src/env.ts`, `worker/src/player-html.ts`, `worker/src/server-factory.ts`, `worker/src/tts-routes.ts`, `worker/src/session-routes.ts`, `worker/src/film.ts`), DOM/WebGL/WebAudio hosts, and pure controllers. Non-production helpers reside strictly outside `src/` (`tests/helpers/strudel-validate-core.ts`, `tests/helpers/studio-schemas.ts`, `dev/studio-file.ts`).

## Standing Invariants & Protected Seams

- **Zero file-level runtime OR type-only circular dependencies (SCCs)** across `src/`, `worker/src/`, `server.ts`, and `main.ts`.
- **Strict TypeScript across `src/`, `worker/`, `dev/`, AND `tests/`** (`tsconfig.json`, `worker/tsconfig.json`, `dev/tsconfig.studio.json`, `tsconfig.test.json`).
- **Vitest module-isolation integrity**: Any `tests/**/*.test.ts` file using `vi.mock()`, `vi.doMock()`, `vi.resetModules()`, or first-import side-effect assertions must reside in `ISOLATED_TESTS` in `vitest.config.ts` (`isolate: true`).
- **Own-sound bundle & CSP boundary**: The engine's own-sound code stays out of the Strudel widget (`tests/widget-bundle-size.test.ts`), and inline `data:` samples (`src/strudel/loaders.ts`) are decoded in memory, never fetched (`STRUDEL_CSP` `connect-src` has no `data:`).
- **Protected micro-seams (never merge by line count)**:
  - `src/page/glyphs.ts` (52 KB generated music font outlines on 3 lines).
  - `src/sealed/hush.ts` + `src/sealed/heard.ts` (mandatory ESM static-import log-suppression bracket around `@strudel/mini` in `src/sealed/strudel-static-check.ts`).
  - `src/strudel/sounds/twelve.ts` (live build dependency of `scripts/build-home.ts` and `scripts/check-package.mjs`).
  - `src/sealed/between.ts`, `src/strudel/here.ts`, `src/shared/input-bounds.ts`, `src/shared/span-ceiling.ts` (intentional bundle tree-shaking boundaries).
- **Voice & Naming**: Preserve the codebase's plain-spoken literary leaf names (`src/shared/theirs.ts`, `src/shared/strays.ts`, `src/alone.ts`, `src/sound/give-back.ts`, `src/ears/` vs `src/hearing/`) and clear human error prose while keeping top-level structural boundaries explicit.

## Standing Scope Boundaries

- Keep cohesive single-purpose modules intact (`src/strudel-gallery.ts`, `src/shared/harmony.ts`, `src/shared/session.ts`, `src/shared/sing-dsp.ts`).
- Mixed `@strudel/*` `1.3.0` / `1.4.0` upstream packages are tracked separately against the 4 documented upstream workarounds.
- Editing `README*.md` requires synchronized 4-language translation commits; `scripts/showcase/film/` archival release-film scripts stay preserved.
