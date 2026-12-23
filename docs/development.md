# Development

Use Bun 1.4.2 and Node 24 for development and CI. Dependency updates use the Bun
ecosystem so both package manifests and lockfiles stay consistent. The server
retains SDK v1 and the worker uses Agents' legacy MCP handler; widgets use
ext-apps v2. CI checks both locks for vulnerabilities and exercises the real
worker HTTP transport as well as the local/worker parity suite. The worker entry
module exports only its fetch handler and the `JamSession` Durable Object class; test helpers stay in the implementation
module because workerd rejects constants as runtime entry points.

```bash
bun install
bun run dev      # watch + serve (hot reload)
bun run build    # production build (widgets must be built before the tests)
bun run test     # run tests
bunx playwright install chromium  # one-time browser install
bun run test:audio   # real browser audio, visuals, WAV and MIDI exports
bun run test:package # check source and license contents of the npm package
```

`dev/` is a local ext-apps host harness for driving the widgets outside a real client, and `bun run studio` opens the local studio: both widgets side by side with shared review and WebMCP tools — see [`dev/README.md`](../dev/README.md).

The browser audio gate starts that harness automatically and tests the built widgets
using Chromium and the real MCP Apps bridge. It measures rendered audio samples,
checks silence after stopping, and inspects exported WAV/MIDI bytes. It needs
network access to the pinned Strudel runtime and the sound banks. CI and
tag publishing both run it; failed runs retain traces and screenshots. The harness
does not enforce a client's CSP or reproduce every client's sandbox and audio policy.

---

[← Back to the README](https://github.com/linxule/mcp-music-studio/blob/main/README.md)

## How a score becomes a page and a sound

ABC is read once, by abc2svg (vendored in `vendor/abc2svg`; `src/score/engine.ts` is the only file that touches it). The reading is a `Score`: notes, bars, voices and marks, with exact times. Everything else follows from it.

| Step | Where |
|------|-------|
| Read and draw, in a worker with a time limit | `src/score/read.ts`, `src/page/reader.ts`, `src/read-in-thread.ts` (local server) |
| Tell the author what does not add up | `src/score/check.ts`, `src/server-logic.ts` |
| Add the band, the swing and the count-in | `src/score/arrange.ts`, `band.ts`, `swing.ts` |
| Repeats, ornaments, dynamics, fermatas: a list of sounds | `src/score/perform.ts`, `sounds.ts` |
| Play it, write it as WAV or MIDI | `src/sound/` |
| The page: the engine's drawing, rebuilt from an allow-list | `src/page/page.ts` |
| The player in the chat | `src/mcp-app.ts`, `src/sheet/` |

Each drawing comes with a receipt: every note on the page is a note in the `Score`, in the same order. `scripts/verify-page.mjs` and `scripts/verify-sheet.mjs` check the page and the player in a real browser.

## What the players load from other servers

The widgets are single HTML files, but the music engines and sounds come from public servers when a player opens. If one of them is down, here is what breaks and where to change it. None of these is mirrored on our own Worker.

| What | Where from | If it is down | Where it is set |
|------|------------|---------------|-----------------|
| Strudel REPL (`@strudel/repl@1.3.0`) | unpkg.com | Live-coding players don't load at all: chat widget, share pages and the browser fallback | `src/strudel-app.ts`, `src/strudel-browser-fallback.ts` |
| Hydra (`hydra-synth@1.4.0`) | unpkg.com | Shader backgrounds fail; music still plays | `src/shared/visual-presets.ts`, `src/strudel-app.ts` |
| Strudel's sample banks and soundfonts | raw.githubusercontent.com, felixroos.github.io, tidalcycles.github.io | Drum machines and GM instruments are silent; synths still play. The widget reports missing sounds | Strudel's own defaults; CSP in `STRUDEL_CSP` (`src/shared/tool-defs.ts`) |
| VCSL samples | cdn.jsdelivr.net (rewritten from GitHub raw, see `src/shared/sample-url-fix.ts`) | Orchestral and percussion samples are silent | `src/shared/sample-url-fix.ts` |
| Strudel transpiler for the studio editor | cdn.jsdelivr.net | Only the local studio's editor companion; players are unaffected | `src/studio-strudel-companion.ts` |
| The sheet player, for `--render-mode html` only | cdn.jsdelivr.net (our own npm package) | That page says it could not load. Everywhere else the player is one file with everything in it | `src/shared/standalone.ts` |
| Recorded instruments for sheet music (Paul Rosen's copies) | paulrosen.github.io | Sheet music draws but plays silent | `src/music-logic.ts`, `SHEET_CSP` |
| `samples('shabda:…')` | shabda.ndre.gr → cdn.freesound.org | That one layer is silent | `STRUDEL_CSP` |
| Spoken lines (`say()`) | our Worker's `/tts` (Workers AI) | Voiced pieces play without their lines and report it | `worker/src/index.ts` |

To move the REPL or Hydra to jsDelivr in an outage, change the URL in the files above. jsDelivr is already in both CSP lists, so nothing else changes. Then rebuild and deploy the Worker and publish a patch release; versioned `ui://` addresses mean chats pick up the new player on their next tool call.

## The voice budget

New spoken lines (`say()`, a `GET /tts` cache miss) are the only thing the hosted service pays for per request. Each one is charged its exact price (Aura-2: $0.030 per 1,000 characters) against one monthly budget, held by the `VoiceBudget` Durable Object (`worker/src/voice-budget-do.ts`, logic in `src/shared/voice-budget.ts`). No UTC day may spend more than a tenth of the month. A render the model refused is refunded; one it answered is kept, because it may be billed. Without the binding, or when the budget can't be reached, nothing is rendered.

- **The knob:** `VOICE_BUDGET_USD_PER_MONTH` in `worker/cloudflare.config.ts` (`"10"` since 0.11.3, about ten times the busiest day measured). `"0"` turns new lines off. Change it and redeploy the Worker.
- **Status:** `GET /tts/budget` → `{month, spentUsd, budgetUsd, today, spentTodayUsd, todayCapUsd}`.
- **Fairness, not cost:** the `TTS_IP_LIMITER` (12 new lines a minute per address, IPv6 by /64) and `TTS_GLOBAL_LIMITER` (240 a minute per location) bindings stop one client from using up everyone's month.
- Workers AI's free allowance (10,000 neurons a day, about 3,600 characters of speech) is shared by every Worker on the Cloudflare account; the budget counts list price whether or not the free allowance covered it.


## Usage report

`bun run usage` (or `node scripts/usage.mjs --days 14`, `--json` for machine output) prints a read-only week of the hosted service, per UTC day. Run it at each release.

- **Workers AI:** calls, characters, list price and neurons for the voice model, plus every model on the account. The 10,000-neuron daily allowance is account-wide, so the "of 10k free" column counts every Worker.
- **Worker invocations** for `mcp-music-studio`: requests, errors, CPU p50/p99, GB-s.
- **Durable Objects:** active hours and GB-s per class (`JamSession`, `VoiceBudget`), found through the account's namespace list.
- **Voice budget:** `GET /tts/budget`, this month and today.
- **Analytics Engine** (`music_studio_usage`, from `track()` in `worker/src/index.ts`): sessions opened and rate-limited, `/tts` hits, misses, new characters and budget refusals, and tool calls by tool. Counts are sampled estimates.

Auth is wrangler's own login, read from its config file and never printed; if it has expired the script says so and exits 2 (`cd worker && bunx wrangler whoami` refreshes it). `CLOUDFLARE_API_TOKEN` (Account Analytics read + Workers read) overrides it, and `CLOUDFLARE_ACCOUNT_ID` picks the account when the login sees more than one. A section whose source fails prints "unavailable" and the rest still print.
