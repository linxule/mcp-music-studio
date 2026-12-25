# `mcp-music-studio` Architecture & Invariants Charter

## Purpose & Real Work

`mcp-music-studio` serves musicians, learners, and AI agents composing scored sheet music (ABC) and live-coded audiovisual performances (Strudel) across local (`stdio` / HTTP) and remote (Cloudflare Worker) MCP transports. Their real work is hearing, seeing, and iterating on music together in real time—where silent audio failures, `stdio` JSON-RPC corruption, sandbox escapes, or laggy feedback loops break the musical act.

## Five Domain Standards

Every change holds itself to all five domains this codebase touches:

1. **Sandbox & Protocol Security**: Untrusted Strudel evaluation runs inside the QuickJS linear-memory snapshot sandbox (`src/sealed/` → `dist/sealed.txt` + `dist/quickjs.wasm`, isolated in a forked child process locally; static parse-only on the hosted Worker). `stdio` stdout must remain pure JSON-RPC 2.0 (`main.ts`). Voice synthesis spend is hard-capped by the fail-closed `VoiceBudget` Durable Object (`VOICE_BUDGET_USD_PER_MONTH`).
2. **Musicology, Organology & Audio DSP**: ABC is read once by vendored `abc2svg` (`src/score/`) feeding synthesis (`src/sound/`), vector notation (`src/page/`), and 42 physically modeled 3D instrument figures (`src/stage/figures/`). General MIDI 0–127 (+ 128 drum kit) mappings share one canonical catalog (`src/core/gm-catalog.ts`) preserving Strudel's 24 custom `gm_*` spellings. Singing DSP scratch buffers (`src/shared/sing-dsp.ts`) remain zero-allocation.
3. **MCP Protocol & Agent Ergonomics**: Tool, prompt, and resource definitions are single-source across `server.ts` and `worker/src/index.ts` (`tests/transport-parity.test.ts`), stay within the first-contact token budget (`tests/first-contact.test.ts`), and preserve versioned `ui://` `ResourceTemplates` so cached host listings continue resolving after deploys.
4. **Interactive Widget & UI State**: Lifecycle, `viewUUID` autoplay claims, cancel/swap races, and display-mode sizing belong in pure, DOM-free state machines tested directly by state-transition and exhaustive tests—never by regex-grepping `.ts` source files.
5. **Build, Packaging & AGPL Reproducibility**: `bun run build` and `bun run test:package` (`scripts/check-package.mjs`) must stay green at every wave gate. Any file relocation in `src/` or `worker/src/` updates `scripts/check-package.mjs`, `package.json` (`files`), `scripts/build*.mjs`, and `vite.config.ts` in lockstep.

## Target Layer DAG

Imports flow strictly downward (enforced by `tests/architecture.test.ts`):

1. **`src/core/` (and pure leaf modules migrating out of `src/shared/`)**: Zero `node:*` builtins, zero DOM globals, zero Worker bindings, and zero upward imports into domain engines, `mcp/`, widgets, or `worker/`.
2. **Domain Engines (`src/score/`, `src/sound/`, `src/page/`, `src/strudel/`, `src/stage/`, `src/hearing/`, `src/ears/`, `src/lanes/`, `src/sealed/`)**: Acyclic module graph (`0` file-level runtime cycles; leaf `types.ts` modules eliminate `import type` cycles).
3. **MCP Surface (`src/mcp/`, migrating from `src/shared/tool-defs.ts` & companions)**: Schemas, descriptions, prompts, guides, tool result builders, and single-source registration. Widgets never import `tool-defs` (`tests/widget-bundle-size.test.ts`).
4. **Entrypoints & Shells (`server.ts`, `main.ts`, `worker/src/*`, widget entrypoints, `dev/`)**: Thin adapters wiring transports, DOM/WebGL/WebAudio hosts, and pure controllers.

## Standing Invariants & Protected Seams

- **Zero file-level runtime circular dependencies** across `src/`, `worker/src/`, `server.ts`, and `main.ts`.
- **Strict TypeScript across `src/`, `worker/`, `dev/`, AND `tests/`** (`tsconfig.test.json`).
- **Vitest module-isolation integrity**: Any test file using `vi.mock()`, `vi.doMock()`, `vi.resetModules()`, or first-import side-effect assertions must reside in `ISOLATED_TESTS` in `vitest.config.ts` (`isolate: true`).
- **Protected micro-seams (never merge by line count)**:
  - `src/page/glyphs.ts` (52 KB generated music font outlines on 3 lines).
  - `src/shared/hush.ts` + `src/shared/heard.ts` (mandatory ESM static-import log-suppression bracket around `@strudel/transpiler`).
  - `src/strudel/sounds/twelve.ts` (live build dependency of `scripts/build-home.ts` and `scripts/check-package.mjs`).
  - `between.ts`, `here.ts`, `input-bounds.ts`, `span-ceiling.ts` (intentional bundle tree-shaking boundaries).
- **Voice & Naming**: Preserve the codebase's plain-spoken literary leaf names (`theirs.ts`, `strays.ts`, `alone.ts`, `give-back.ts`, `ears/` vs `hearing/`) and clear human error prose while keeping top-level structural boundaries explicit.

## Intentionally Out of Scope for This Revamp

- Splitting cohesive single-purpose modules (`src/strudel-gallery.ts`, `src/shared/harmony.ts`, `src/shared/session.ts`, `src/shared/sing-dsp.ts`).
- Upgrading mixed `@strudel/*` `1.3.0` / `1.4.0` upstream packages (tracked separately against the 4 upstream workarounds).
- Editing `README*.md` (requires synchronized 4-language translation commits) or deleting `scripts/showcase/film/` archival release-film scripts.
- Deleting `src/strudel/sounds/{carry,mine}.ts` (parked cleanly in `dev/sounds/` during Wave 3 rather than discarded).
