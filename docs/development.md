# Development

Use Bun 1.5.0 and Node 24 for development and CI. Dependency updates use the Bun
ecosystem so both package manifests and lockfiles stay consistent. The server
and the worker both use version 2 of the MCP SDK; widgets use ext-apps v2. CI
checks both locks for vulnerabilities and exercises the real worker HTTP
transport as well as the local/worker parity suite. The worker's entry module,
`worker/src/entry.ts`, exports only the fetch handler and the two Durable Object
classes, `JamSession` and `VoiceBudget`; test helpers stay in `worker/src/index.ts`
because workerd rejects constants as runtime entry points.

```bash
bun install
bun run dev      # rebuilds the sheet player and restarts the server as you save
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
network access to the sound banks. CI and
tag publishing both run it; failed runs retain traces and screenshots. The harness
sends the players the policy that the MCP Apps example host makes of our CSP lists. It does not
reproduce every client's sandbox and audio policy.

## Release from one build

Push the version bump to main and let CI finish. From a clean checkout of that
commit with both frozen installs, authenticated GitHub CLI and Cloudflare CLI,
run `bun run deploy` **only for an approved production release**. This restores
the verified widgets, server and engine packs from the successful main run
instead of recompiling them. It also retains the pinned 0.17.0 engine URLs for
cached players. Keep the previous players' immutable files and digests in
`scripts/worker-engines.mjs` when changing packs. For development use
`bun run build` and the local Worker instead.

Check `bun scripts/worker-engines.mjs verify` before tagging that same commit.
The tag job restores the same artifact and compares the live widget fingerprints
and engine bytes again before publishing. The artifact lasts 30 days: if it
expired, rerun main CI for that commit and deploy the renewed build before
tagging. CI never deploys the Worker.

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

## How a player hears itself

The AI that writes the music cannot hear it. So the player renders the piece once more, faster than it plays, whole and part by part, listens to that in a thread of its own, and puts what it heard into facts. Nothing is recorded and nothing leaves the browser but those facts.

| Question | Where |
|----------|-------|
| How loud, bar by bar (BS.1770, EBU R 128) | `src/hearing/loudness.ts`, `peaks.ts` |
| Who covers whom, and what a phone leaves of a part (after Moore and Glasberg) | `src/hearing/cover.ts`, `sones.ts`, `sensation.ts` |
| Clicks, holes, clipping, a sound cut off, a limiter at work | `src/hearing/faults.ts`, `breaks.ts`, `flats.ts` |
| Was each written note played, in time and in tune | `src/hearing/notes.ts`, `pitch.ts` |
| Rendering, the thread, the limits of time and memory | `src/hearing/score.ts`, `listener.ts`, `worker.ts` |

`scripts/hear.mjs` does the same from the command line for ABC files, and `src/hearing/heard.ts` says what each fact means.

It would rather miss a fault than invent one. In five real scores one note at a time was spoiled, 72 times in each way:

| What was done to one note | Named rightly | Named, but as something else |
|---------------------------|---------------|------------------------------|
| Left out | 44 | 0 |
| 150 ms late | 37 | 8 |
| 100 ms late | 29 | 2 |
| 60 ms late | 0 | 0 |
| A semitone too high | 3 | 24, mostly as missing |
| Struck twice | 0 | 0 |
| 12 dB softer | 0 | 0 |

In those 504 tries another note was blamed once. Of 32 notes held four seconds too long, 9 were found. So "no fault found" does not mean that every note is right, and nobody should say so. A part that plays an octave too low is not noticed at all.

It stops after 20 seconds of work, or when a very large score would take too much memory. Then `of` says how long the piece is, and `seconds` how much of it was heard.

## What the players load from other servers

The widgets are single HTML files. The one for sheet music has its engine in it; the one for patterns fetches Strudel and its editor as one script, so that a chat does not send them again with every player. What else they fetch is sound, and Hydra where a pattern asks for it. If one of the servers is down, here is what breaks and where to change it. The recorded instruments, our own sounds to write with and spoken lines come from our own Worker, as Strudel does; nothing else is mirrored there.

| What | Where from | If it is down | Where it is set |
|------|------------|---------------|-----------------|
| Strudel and its editor (`strudel-<version>-<hash>.js`) | our Worker's `/engine/` (a static file, kept by browsers for ever); after five seconds, or at once if that fails, unpkg.com (the same file in this release's npm package) | The live player says so and offers "Try again" | Built by `scripts/build-strudel.mjs`, fetched by `src/strudel/fetched.ts`, which accepts only the file it was built with |
| Hydra (`hydra-synth@1.4.0`) | unpkg.com | Shader backgrounds fail; music still plays | `src/shared/visual-presets.ts`, `src/strudel/hydra.ts` |
| Strudel's sample banks and soundfonts | raw.githubusercontent.com, felixroos.github.io | Drum machines and GM instruments are silent; synths still play. The widget reports missing sounds | `src/strudel/maps.json`, written by `scripts/sync-strudel.mjs`; CSP in `STRUDEL_CSP` (`src/shared/tool-defs.ts`) |
| VCSL samples | raw.githubusercontent.com; cdn.jsdelivr.net for those with a comma in their path, which Chromium refuses from GitHub | Orchestral and percussion samples are silent | `src/shared/sample-url-fix.ts` |
| Both players, for `--render-mode html` only | cdn.jsdelivr.net (our own npm package) | That page says it could not load. Everywhere else the player is one file with everything in it | `src/shared/standalone.ts` |
| General MIDI instruments for sheet music (Paul Rosen's copies) | paulrosen.github.io | Sheet music draws but plays silent, except for the instruments below | `src/music-logic.ts`, `SHEET_CSP` |
| Real instruments, in scores and in patterns | our Worker's `/recordings/` (static files) | Their General MIDI twins play instead | `src/sound/recorded.ts`, `src/strudel/instruments.ts`; the files are in the `recordings-1` release, and `worker`'s deploy fetches them |
| Our sounds to write with | our Worker's `/sounds/` (static files) | They are silent, and the player reports them | `src/strudel/sounds/shelf.ts`; the files are in the `sounds-1` release, and `worker`'s deploy fetches them |
| `samples('shabda:…')` | shabda.ndre.gr → cdn.freesound.org | That one layer is silent | `STRUDEL_CSP` |
| Spoken lines (`say()`) | our Worker's `/tts` (Workers AI) | Voiced pieces play without their lines and report it | `worker/src/index.ts` |

To move Hydra to jsDelivr in an outage, change the URL in `src/shared/visual-presets.ts`. jsDelivr is already in the live player's CSP list, so nothing else changes. Then rebuild and deploy the Worker and publish a patch release; versioned `ui://` addresses mean chats pick up the new player on their next tool call.

## The voice budget

New spoken lines (`say()` and `sing()`, a `GET /tts` cache miss) are the only thing the hosted service pays for per request. Each one is charged its exact price (Aura-2: $0.030 per 1,000 characters; a line for `sing()` is also transcribed once, at $0.0005 a minute) against one monthly budget, held by the `VoiceBudget` Durable Object (`worker/src/voice-budget-do.ts`, logic in `src/shared/voice-budget.ts`). No UTC day may spend more than a tenth of the month. A render the model refused is refunded; one it answered is kept, because it may be billed. Without the binding, or when the budget can't be reached, nothing is rendered.

- **The knob:** `VOICE_BUDGET_USD_PER_MONTH` in `worker/cloudflare.config.ts` (`"10"` since 0.11.3, about ten times the busiest day measured). `"0"` turns new lines off. Change it and redeploy the Worker.
- **Status:** `GET /tts/budget` → `{month, spentUsd, budgetUsd, today, spentTodayUsd, todayCapUsd}`.
- **Fairness, not cost:** the `TTS_IP_LIMITER` (12 new lines a minute per address, IPv6 by /64), `TTS_PRERENDER_LIMITER` (60, for the lines of a piece that the server prepares) and `TTS_GLOBAL_LIMITER` (240 a minute per location) bindings stop one client from using up everyone's month.
- Workers AI's free allowance (10,000 neurons a day, about 3,600 characters of speech) is shared by every Worker on the Cloudflare account; the budget counts list price whether or not the free allowance covered it.

## Usage report

`bun run usage` (or `node scripts/usage.mjs --days 14`, `--json` for machine output) prints a read-only week of the hosted service, per UTC day. Run it at each release.

- **Workers AI:** calls, characters, list price and neurons for the voice model, plus every model on the account. The 10,000-neuron daily allowance is account-wide, so the "of 10k free" column counts every Worker.
- **Worker invocations** for `mcp-music-studio`: requests, errors, CPU p50/p99, GB-s.
- **Durable Objects:** active hours and GB-s per class (`JamSession`, `VoiceBudget`), found through the account's namespace list.
- **Voice budget:** `GET /tts/budget`, this month and today.
- **Analytics Engine** (`music_studio_usage`, from `track()` in `worker/src/index.ts`): sessions opened and rate-limited, `/tts` hits, misses, new characters and budget refusals, and tool calls by tool. Counts are sampled estimates.

Auth is wrangler's own login, read from its config file and never printed; if it has expired the script says so and exits 2 (`cd worker && bunx wrangler whoami` refreshes it). `CLOUDFLARE_API_TOKEN` (Account Analytics read + Workers read) overrides it, and `CLOUDFLARE_ACCOUNT_ID` picks the account when the login sees more than one. A section whose source fails prints "unavailable" and the rest still print.

---

[← Back to the README](https://github.com/linxule/mcp-music-studio/blob/main/README.md)
