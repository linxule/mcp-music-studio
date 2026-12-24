// =============================================================================
// Strudel Guide — comprehensive reference for AI systems
// =============================================================================

import { MUSIC_GUIDES } from "./strudel-guide-music.js";
import { STAGE_GUIDES } from "./strudel-guide-stage.js";
import { galleryIndex } from "./strudel-gallery.js";

export const STRUDEL_GUIDE_TOPICS = [
  "mini-notation",
  "sounds",
  "effects",
  "patterns",
  "genres",
  "tips",
  "visuals",
  "hydra",
  "advanced",
  // The audiovisual topics — src/strudel-guide-stage.ts.
  "stage",
  "film",
  "interactive",
  "craft",
  "debugging",
  // Complete pieces, fetched one at a time — src/strudel-gallery.ts.
  "gallery",
] as const;

export type StrudelGuideTopic = (typeof STRUDEL_GUIDE_TOPICS)[number];

export const STRUDEL_GUIDES: Record<StrudelGuideTopic, string> = {
  ...STAGE_GUIDES,
  // What a piece is made of, and what makes it good — src/strudel-guide-music.ts.
  ...MUSIC_GUIDES,
  gallery: galleryIndex(),
  visuals: `# Strudel Visuals (draw methods, presets, theme)

What a pattern draws stands in a picture of its own above the code. Two
layers, and this topic covers the first plus the two parameters:

  Layer 1 — Strudel draw methods (2D canvas): .pianoroll(), .scope(), ...
            — below.
  Layer 2 — Hydra WebGL shaders (await initHydra(), H(), the audio-reactive
            \`a\` object, the cheat-sheet) — topic "hydra".

The layers appear when your pattern uses them; the person can put the picture
away, or "watch the picture" without the code. Hydra + one draw method is the
strongest look: the roll draws on top of the shader.

A piece that draws nothing gets its band: the instruments it is played on, lit by
what one hears, and under each line of the code a lane with what that line plays.
They carry the names in your code, so write const kick = … or bass: …

No hand-written visual? Set the \`visuals\` parameter to a preset — and
\`theme\` to a colour scheme that fits the mood. Both are documented below.

## Draw methods (Layer 1)
Each draw method paints the shared backdrop canvas and clears it every frame,
so two on the SAME canvas erase each other. For several visuals at once, give
each its own layer, or put them inline under the code — both below.

.pianoroll()              scrolling piano roll (best for melodies/chords)
.pianoroll({ cycles: 4 }) show 4 cycles at once
.punchcard()              grid of note blocks (good for drums/rhythm)
.scope()                  oscilloscope — time-domain waveform (needs audio playing)
.spectrum()               frequency-spectrum analyzer (needs audio playing)
.pitchwheel()             notes arranged around a color wheel
.spiral()                 spiral display

Example:
note("c3 e3 g3 c4").s("sawtooth").lpf(2000).pianoroll()

### pianoroll options
.pianoroll({ cycles: 8, labels: 1, vertical: 1 })   // override what you need
  cycles    how many cycles are visible at once   (default 4)
  playhead  position of the now-line, 0–1         (default 0.5)
  vertical  1 = scroll vertically, not horizontally (default 0)
  labels    1 = draw note-name labels             (default false)
  fold      1 = collapse unused pitch rows        (default 1 — already on;
            pass fold: 0 to show the full pitch range instead)
  minMidi / maxMidi   pitch range when fold is 0  (defaults 10 / 90)
  autorange 1 = fit the range to the notes present (default 0)
  smear     1 = do not clear the canvas — leaves trails (default 0)
  flipTime  1 = reverse the time axis             (default 0)
  hideInactive  1 = only draw the note under the playhead (default 0)
  background  canvas background colour            (default "transparent")

### Colours and shapes
pianoroll / punchcard: active (colour of sounding notes), inactive (the rest),
  playheadColor, background, fillActive: 1 (fill sounding notes), stroke: 1
  (outline notes), colorizeInactive: 0 (grey out the rest) — e.g.
  .pianoroll({ active: '#ff7aa2', inactive: '#3a3450', playheadColor: 'white' })
spiral: size, thickness, stretch, activeColor, inactiveColor, playheadColor,
  fade (default true)
pitchwheel: mode ('flake' or 'polygon'), edo (notes per octave, default 12),
  circle: 1 (draw the wheel), thickness, hapRadius

### Per-pattern colors
.color("cyan") / .color("#ff7aa2") tints that pattern's notes in the pianoroll
and its highlight in the code. Pattern it for movement: .color("<cyan magenta>").

To draw ALL running patterns in one roll: all(pianoroll) on its own line
BEFORE the patterns. The REPL plays the LAST expression, and all() returns
nothing — put it after your code and the whole pattern goes silent.
.scope()/.spectrum() animate only while audio plays; .pianoroll()/.punchcard()
animate from the note schedule, so they update live as the user edits (Ctrl+Enter).

## Layers: several visuals at once
Give each draw method its own canvas with ctx: getDrawContext('name'). Every
name is a layer stacked over the backdrop, in the order the pattern creates
them, so a piano roll and a drum grid can share the stage:

stack(
  note("<c3 eb3 g3 bb3>*2").s("sawtooth").lpf(1400).pianoroll({ ctx: getDrawContext('roll') }),
  s("bd*4, ~ cp, hh*8").bank("RolandTR909").punchcard({ ctx: getDrawContext('beat'), vertical: 1 })
)

- Layer names in SINGLE quotes: getDrawContext("roll") hands it a pattern, not
  a name, and the evaluation fails ("'#[object Object]' is not a valid
  selector").
- ctx works on pianoroll, punchcard, spiral, pitchwheel, scope and spectrum.
- pianoroll, scope and spectrum each run one animation per id (default 1), so
  a second scope or spectrum needs { id: 2 } as well as its own layer. Do NOT
  give a pianoroll an id: it then shows only notes tagged with that id.
- A layer the next evaluation no longer names is removed; Stop clears them.

## Draw it yourself: onPaint
.onPaint((ctx, time, haps) => { … }) hands you the backdrop canvas every frame
with the notes around the playhead — draw anything. Your painter owns the
canvas: clear it, or fade it for trails. a.fft (topic "hydra") works here too,
so shapes can follow the sound as well as the notes.

note("<c3 e3 g3 b3>*4").s("triangle").room(0.4)
  .onPaint((ctx, time, haps) => {
    const { width, height } = ctx.canvas
    // Your painter owns the canvas: fade the last frame instead of clearing it
    ctx.fillStyle = 'rgba(12, 10, 24, 0.18)'
    ctx.fillRect(0, 0, width, height)
    haps.filter((h) => h.isActive(time)).forEach((h) => {
      const x = ((noteToMidi(h.value.note) - 44) / 16) * width
      const r = 12 + a.fft[1] * 60
      ctx.beginPath()
      ctx.arc(x, height / 2, r, 0, Math.PI * 2)
      ctx.fillStyle = 'rgba(255, 122, 162, 0.85)'
      ctx.fill()
    })
  })

- h.isActive(time) keeps the notes sounding now; h.value holds the controls
  (note, s, gain, …). A note is a name like 'c3' — noteToMidi() makes it a
  number. ctx.canvas.width/height are device pixels.
- It runs every frame: keep the work small, and use SINGLE quotes for strings
  (double quotes are mini-notation).
- Draw on a layer instead with .onPaint(…) plus your own
  getDrawContext('name') inside the painter.

## Inline visuals and sliders (in the code itself)
Prefix a draw method with _ and it draws UNDER that line of code, one per
line, each with its own canvas — so every part of a stack can show its own.
slider(value, min, max) puts a knob in the code the user can drag while it
plays: the easiest way to hand them a control.

stack(
  note("c2 [eb2 g2] bb1 [c2 f2]").s("sawtooth").lpf(slider(900, 200, 4000))._pianoroll(),
  s("bd*4, ~ cp").bank("RolandTR808").gain(slider(0.8, 0, 1))._punchcard()
)

._pianoroll() ._punchcard() ._spiral() ._pitchwheel() ._scope() ._spectrum()
take the same options as their plain forms. They live in the code, so whoever puts
the code away puts them away too; they shrink to fit a phone.

## The \`visuals\` parameter (a floor, not a ceiling)
Ready-made visual for code that has none of its own:
  none | pianoroll | punchcard | scope | spectrum — prepends
  all(p => p.<method>()) before your code, drawing every running pattern.
  hydra-kaleid | hydra-pulse | hydra-wash | hydra-feed — prepends a pinned
  await initHydra() shader before it (hydra-feed also adds a piano roll for
  the shader to mirror, when your code has no draw method).
A preset fills the MISSING layer: a hydra preset is skipped only when the code
already calls initHydra(); a 2D preset only when the code already has a draw
method. So hydra-wash under your own .pianoroll() is fine — and recommended.
"none" leaves the code untouched. Hydra presets are dropped entirely under
prefers-reduced-motion (the widget tells the model when that happened). Writing
your own visual, as above, is still the better result.

## The \`theme\` parameter (editor colour scheme)
Sets the CodeMirror theme, and the widget derives the visuals stage and scrim
from it — so the theme also decides whether the animation sits on a dark or a
light ground. One of:

  strudelTheme algoboy archBtw androidstudio atomone aura bbedit blackscreen
  bluescreen bluescreenlight CutiePi darcula dracula duotoneDark eclipse
  fruitDaw githubDark githubLight greenText gruvboxDark gruvboxLight sonicPink
  materialDark materialLight monokai noctisLilac nord redText solarizedDark
  solarizedLight sublime teletext tokyoNight tokyoNightDay tokyoNightStorm
  vscodeDark vscodeLight whitescreen xcodeLight

Mood pairings that work:
  teletext            chiptune / 8-bit / breakcore
  sonicPink           synthwave / vaporwave / italo
  nord, tokyoNight    ambient / downtempo / drone
  gruvboxDark         lofi / jazz-hop / dusty boom-bap
The light themes (githubLight, solarizedLight, xcodeLight, tokyoNightDay) suit
a bright room, but a light ground flattens a shader — the scrim compensates by
going heavier, which mutes the visual further. Prefer a dark theme when the
visual is the point.

## Watched alone
"Watch the picture" puts the code away and "fill the window" gives the picture the
whole window, so make it worth watching by itself.

### Troubleshooting (draw methods)
- Nothing visible: the pattern has no draw method and no visuals preset, or
  .scope()/.spectrum() is waiting for audio (they draw only while sound plays).
- Two draw methods flicker: they share one canvas — give each its own
  getDrawContext('name') layer, use the inline _ forms, or use
  all(p => p.<method>()) BEFORE the patterns to draw everything in one.
- A second scope/spectrum stays blank: give it { id: 2 } (see Layers).
- onPaint shows smeared frames forever: your painter must clear or fade the
  canvas itself.
- Iterating ("now add a shader"): every tool call is a NEW widget, not an
  update — send the whole revised pattern and ask the user to stop the
  previous player.`,
  hydra: `# Strudel Hydra Shaders (Layer 2) and audio-reactive \`a\`

Hydra (hydra.ojack.xyz) is a live-coding video synth bundled with the REPL: a
WebGL shader that fills the picture above the code. This topic is the shader layer;
draw methods (.pianoroll() etc.), the \`visuals\` presets and \`theme\` are in
topic "visuals". Use both together: Hydra paints the background, the piano
roll draws the notes on top of it.

## Writing a shader
Put \`await initHydra()\` on the FIRST line, write hydra code, then your
Strudel patterns. Hydra runs its own render loop, so it keeps animating between
pattern re-evaluations.

Rules:
- \`await initHydra()\` must come first (it loads the engine; keep the await).
- Exactly one output chain ending in .out(o0) is enough. No render() needed.
- Keep it darkish / mid-contrast: the code is drawn over it with a scrim.
- Hydra code is plain JavaScript — no mini-notation quotes around numbers.
- Two ways to move with the music: H() (a pattern's current value, below) and
  \`a\` (the live audio level, "Audio-reactive" below). Do NOT pass
  detectAudio: true — that is hydra's own microphone capture, and it prompts.
- Quote plain strings with ' not " (see "Single quotes" below).
- The hydra-synth version is pinned for you, so a bare await initHydra() is
  reproducible. Do NOT pass \`src\` — it is a remote-code-load switch and the
  pinned version is the tested one.
- Hydra + one Strudel draw method is fine; the roll draws on top of the shader.

### Recipe: minimal moving background
await initHydra()
osc(8, 0.05, 0.9).rotate(0.3).kaleid(5).color(0.5, 0.35, 1).out(o0)

s("bd*2 [~ sd] hh*4").bank("RolandTR909")

### Recipe: pattern drives the shader with H()
H(pattern) turns a Strudel pattern into a live value Hydra reads every frame,
so the visual follows the SAME sequence the music plays. H(p) returns a
FUNCTION: pass it bare where Hydra takes a parameter (shape(H(seq), …)), and
call it — H(p)() — inside your own arrow when you remap the value.

AVOID ~ RESTS IN AN H() PATTERN. H is
  o => () => reify(o).queryArc(getTime(), getTime())[0].value
— a zero-width query lands on a rest, returns [], and [0].value throws inside
Hydra's per-frame uniform evaluation. Use a low number where you would have
used a rest ("1 0 0.6 0" rather than "1 ~ 0.6 ~"). The widget also guards
H() so a rest yields 0 instead of throwing; on strudel.cc itself you would
need a try/catch around the call (a "?? 0" does NOT catch a throw).

await initHydra()
const seq = "<3 4 5 [6 7]>*2"
shape(H(seq), 0.4, 0.05)
  .rotate(() => time * 0.2)
  .scale(1.4)
  .color(0.9, 0.5, 1)
  .out(o0)

n(seq).scale("A:minor").s("piano").room(0.6)

### Recipe: kick pulse
Drive a parameter from a rhythm pattern (values 0–1). Wrap H() in an arrow
function when you want to remap it.

await initHydra()
const pulse = "1 0.8 0 1 0.8 0.8 0 1"   // one value per eighth, 1 on each kick
shape(6, () => 0.15 + 0.35 * H(pulse)(), 0.3)
  .repeat(3, 3)
  .modulateRotate(osc(4, 0.1), 0.4)
  .color(0.2, 0.8, 1)
  .out(o0)

stack(
  s("bd*2 [~ bd] bd*2 [~ bd]").bank("RolandTR808"),
  s("~ cp").bank("RolandTR808"),
  s("hh*8").gain(0.5)
)

### Recipe: pitch drives the shader
H() on NOTES gives their MIDI number (c3 = 48, e3 = 52, a4 = 69), so the
melody itself can steer a shader. Remap it to the range you need.

await initHydra()
osc(12, 0.08, 1.2)
  .color(1, () => (H("<c3 e3 g3 c4>")() - 48) / 12, 0.8)
  .kaleid(4)
  .out(o0)

note("<c3 e3 g3 c4>").s("gm_epiano1").room(0.5)

### Recipe: post-process the pianoroll (feedStrudel)
feedStrudel pipes the Strudel draw canvas into Hydra source s0, so you can
warp, mirror, and trail the piano roll itself.

await initHydra({ feedStrudel: true })
src(s0)
  .kaleid(4)
  .modulate(noise(3, 0.2), 0.06)
  .colorama(0.01)
  .blend(o0, 0.65)   // feedback = trails
  .out(o0)

note("<[c3,e3,g3,b3] [a2,c3,e3,g3]>*2").s("sawtooth").lpf(1400).pianoroll({ cycles: 2 })

### Recipe: slow ambient wash
await initHydra()
noise(2, 0.08)
  .color(0.15, 0.25, 0.6)
  .modulate(voronoi(3, 0.2), 0.3)
  .blend(o0, 0.9)
  .out(o0)

note("<c3 e3 g3 b3>").s("gm_pad_warm").room(0.9).size(0.9).slow(2)

## Audio-reactive: \`a\` (Strudel's output, never the microphone)
The widget publishes hydra's audio object \`a\`, wired to the same master bus
the speakers get. No getUserMedia, no permission prompt — it reacts to the
pattern that is playing. It is live once Hydra is up; before that the bands
simply read 0, so a shader never crashes on it.

  a.fft[0..3]      band levels, low → high, on log-spaced MUSICAL bands:
                   fft[0] 20–100 Hz (kick, sub)   fft[1] 100–490 Hz (bass)
                   fft[2] 490–2400 Hz (mids)      fft[3] 2.4–12 kHz (hats, air)
                   ~0 in silence, ~1 on a loud hit (can go past 1).
                   setBins(n) re-spaces the bands logarithmically over 20 Hz–12 kHz.
  a.bins           the smoothed band values fft is derived from
  a.vol            mean of bins — overall loudness
  a0(scale, off)   … a3(scale, off): shorthand for
                   () => a.fft[i] * scale + off  (already a function)
  a.setSmooth(x)   frame-to-frame inertia, 0–1     (default 0.4)
  a.setCutoff(x)   noise floor subtracted first    (default 2)
  a.setScale(x)    divisor applied after cutoff    (default 10)
  a.setBins(n)     how many bands                  (default 4)
  a.show()/a.hide()  small debug meter of the live band levels

  fft[i] = max(0, (bins[i] - cutoff) / scale)

Same formula and defaults as hydra-synth, so hydra tutorials that read a.fft[0]
or a0() work here verbatim. Barely moving? Lower setCutoff or setScale.
Twitchy? Raise setSmooth toward 0.8.

Share links and the browser fallback page have the same live \`a\` (since
0.5.12), so a reactive visual reacts there too.

Photosensitivity: the reactive recipes flash on every hit. Keep full-frame
brightness changes under ~3 per second and prefer colour/scale modulation over
hard strobing; the user may be showing this on a big screen.

PASS IT AS A FUNCTION. \`osc(10, 0, a.fft[0])\` reads the value once, at
evaluation time, and freezes; \`osc(10, 0, () => a.fft[0])\` is re-read every
frame. (a0(4) already returns such a function — no extra arrow needed.)

### Recipe: kick-driven kaleidoscope
await initHydra()
osc(10, 0, () => a.fft[0] * 4)
  .kaleid(3)
  .color(1, 0.45, 0.85)
  .out(o0)

stack(
  s("bd*4").bank("RolandTR808").gain(0.9),
  s("~ cp ~ cp").bank("RolandTR808"),
  s("hh*8").bank("RolandTR808").gain(0.35)
)

Variation — let a higher band warp the geometry instead of the colour (swap in
this chain; a.fft[1] is the low-mid band, so the shape breathes with the bass):

osc(10, 0, () => a.fft[0] * 4)
  .kaleid(3)
  .modulateScale(osc(2), () => a.fft[1])
  .out(o0)

### Recipe: the piano roll, reacting (feedStrudel + a.fft)
The two inputs combine: feed the roll into the shader, then let the kick band
choose the kaleidoscope and the low-mids warp it. The roll's .color() decides
the palette. This is the strongest single look the widget has — use it for a
peak section, and it fills the window when the picture is watched alone.

await initHydra({ feedStrudel: true })
src(s0)
  .kaleid(() => 4 + Math.round(a.fft[0] * 4))
  .modulate(noise(3, 0.2), () => 0.05 + a.fft[1] * 0.4)
  .colorama(0.02)
  .blend(o0, 0.65)
  .out(o0)
all(p => p.pianoroll({ fold: 1, cycles: 4 }))

stack(
  s("bd*4").bank("RolandTR909"),
  s("~ cp").bank("RolandTR909").room(0.3),
  note("<[a3 c4 e4 a4 c5 a4 e4 c4]!2 [f3 a3 c4 f4 a4 f4 c4 a3]!2>")
    .s("gm_epiano1").room(0.5).delay(0.25).color("cyan")
)

## Single quotes: plain strings in code, double quotes only for patterns
Strudel's transpiler rewrites DOUBLE-quoted strings into mini-notation, so an
ordinary JS string written with " dies at eval with \`[mini] parse error\`.
Use ' for URLs, option strings, and labels:

  WRONG:  await initHydra({ src: "https://unpkg.com/hydra-synth@1.4.0" })
  RIGHT:  await initHydra({ src: 'https://unpkg.com/hydra-synth@1.4.0' })

Keep " for actual patterns: s("bd sd"), note("c3 e3"), H("1 0 0.6 0").

### Hydra cheat-sheet (the parts that matter here)
Sources:  osc(freq, sync, offset) noise(scale, speed) voronoi(scale, speed)
          shape(sides, radius, smoothing) gradient(speed) solid(r, g, b) src(s0|o0)
Color:    .color(r, g, b) .colorama(amt) .saturate(x) .hue(x) .invert() .luma(th)
Geometry: .rotate(angle, speed) .scale(x) .kaleid(n) .repeat(x, y) .pixelate(x, y)
          .scroll(x, y) .scrollX(x, speed)
Combine:  .add(src, amt) .blend(src, amt) .mult(src) .diff(src) .mask(src)
Modulate: .modulate(src, amt) .modulateRotate(src, amt) .modulateScale(src, amt)
          .modulateKaleid(src, n) .modulateScrollX(src, amt)
Live:     any number can be a function: () => time, () => Math.sin(time),
          H("<0 1 2>") (pattern value), () => a.fft[0] (live audio level)
Output:   .out(o0)

### Troubleshooting
- "initHydra is not defined": the engine failed to load; ask the user to re-run.
- "osc is not defined" (or shape/noise/voronoi/src/o0 is not defined): Hydra
  never finished initialising — either await initHydra() is missing, is not on
  the first line, or the load failed. Hydra's drawing functions only exist
  AFTER initHydra() resolves. Re-run with await initHydra() at the top.
- "Cannot read properties of undefined (reading 'value')" from a frame
  callback: an H() pattern hit a ~ rest. See the H() recipe above.
- Nothing visible: you probably forgot .out(o0), or the colors are too dark.
- Choppy audio: simplify the shader (fewer modulate/kaleid stages).
- The pattern used Hydra before but not now: the widget stops the old shader
  automatically; add initHydra() again to bring it back.
- Iterating ("now make it react to the bass"): every tool call is a NEW
  widget — send the whole revised pattern and ask the user to stop the
  previous player, or two will sound at once.`,
};
