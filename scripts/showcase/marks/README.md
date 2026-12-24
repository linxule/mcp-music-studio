# The film for 0.16.0, and the README's pictures

The film is the player's own Stage in a dark room. The instruments and their sounds are the player's own; we chose the seats and moved the camera.
The scripts that drew it were a change to an earlier state of the Stage and would not run on this one, so they are not here.

## The README's pictures of the player

Put the recorded instruments in `worker/static/recordings/` first (`scripts/recordings/files.mjs`), build, and then:

```bash
export SHOW_WORK=/somewhere/outside/git
node scripts/showcase/marks/takes.mjs               # all three, in about two minutes
node scripts/showcase/marks/takes.mjs under live    # or some of them
```

| | |
|---|---|
| `under`, `under-dark` | somebody writes under the bars while the music plays: `under-the-bars.gif` and `under-the-bars-dark.gif`, 6 s |
| `live` | the pattern player: `washing-up.png` |

They land in `SHOW_WORK/cuts` and go into `assets/` by hand. `PLAYER=/path/to/another/built/tree` films another build. `HARNESS_PORT` is 5251 unless you say otherwise.
When the player changes, change the selectors in `takes.mjs`. `set.mjs` is the stage: the dev harness without its furniture, a hand, and the pictures.

The player is not recorded while it runs. It is made to wait for the camera (`clock.js`): its timers, animation frames, transitions and
audio clock go on by 1/60 s for each picture. So a take does not depend on how busy the machine is, and no picture can be missing.

Measured, keep:

- `Page.captureScreenshot` without a `clip` gives CSS pixels, whatever the device scale. Contact sheets hide it. Pass `clip.scale`.
- What has just changed can be missing in a screenshot: a bar's letters were gone in one picture of six, and never on a screen in real time.
  `set.mjs` takes each picture until two are the same.
- A GIF is the smallest format for these pages (few colors, small changes).
