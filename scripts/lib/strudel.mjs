/**
 * Strudel's packages, as our pages are built with them.
 *
 * superdough, the part that makes the sound, keeps its audio context, its loaded sounds and its
 * orbits in its modules: one page, one of each. To render a pattern while another plays there must
 * be two. So its sources are built into a function that makes one, `virtual:superdough`; what
 * imports `superdough` by name gets the one that is heard.
 *
 * The sources are upstream's, but for the places named in CHANGES. A new version in which one of
 * them reads differently does not build.
 */
import { readFileSync, realpathSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { build } from "vite";

const WORKLET = "\0strudel-worklet:";
const FACTORY = "\0virtual:superdough", HEARD = "\0superdough";

/** `loaders` is what the function is given: src/strudel/loaders.ts. It also has the one thing superdough takes from nanostores. */
const CHANGES = {
  // It never looks whether the answer was one, and remembers a failure for as long as the page lives.
  "superdough/sampler.mjs": [
    [/export const loadBuffer = \(url, ac, s, n = 0\) => \{[^]*?\n\};\n/, "export const loadBuffer = (url, ac) => loaders.sample(url, ac);\n"],
    ["const bufferCache = {};", "const bufferCache = loaders.decoded;"],
    // Late, it is left out, or it would play from its beginning, beside the beat.
    ["  if (ac.currentTime > t) {\n    logger(`[sampler] loading", "  if (!loaders.worthwhile(ac, t, loop ? duration : clip == null && loop == null && value.release == null ? sliceDuration : Math.min(duration, sliceDuration))) {\n    logger(`[sampler] loading"],
    ["  bufferSource.start(time, offset);\n", "  loaders.join(bufferSource, time, offset);\n"],
    [/const loadCache = \{\};.*\n/, ""],
  ],
  // It waits until a duck is due and then asks how loud the orbit is. Rendering is long past by then, and a page that is busy is late.
  "superdough/superdoughoutput.mjs": [
    [/  duck\(t, onsettime = 0, attacktime = 0\.1, depth = 1\) \{[^]*?\n  \}\n/, "  duck(...duck) {\n    this.level ??= loaders.level(this.output.gain);\n    this.level(...duck);\n  }\n"],
    // One room to an orbit, made anew whenever a note asks for another: what rings is cut off.
    [/  getReverb\(duration, fade, lp, dim, ir, irspeed, irbegin\) \{[^]*?\n  \}\n/, "  getReverb(room, t, end) {\n    this.rooms ??= loaders.rooms(this.audioContext, this.summingNode);\n    return (this.reverbNode = this.rooms.get(room, t, end));\n  }\n"],
    ["    this.reverbNode?.disconnect();\n", "    this.rooms?.clear();\n"],
    // It asks what the delay is now, not what it will be when the note comes, and then thinks there is nothing to change.
    ["this.delayNode.delayTime.value !== delaytime && ", ""],
    ["this.delayNode.feedback.value !== feedback && ", ""],
    // What it is asked here is what somebody has to know who takes it away.
    ["    if (this.delayNode == null) {\n", "    this.echo = Math.max(this.echo ?? 0, loaders.echo(delaytime, feedback));\n    if (this.delayNode == null) {\n"],
    ["      this.output.connectToDestination(this.nodes[orbitNum].output, channels);\n", "      this.nodes[orbitNum].channels = channels;\n      this.output.connectToDestination(this.nodes[orbitNum].output, channels);\n"],
    // The first note with a filter puts it there as soon as it is given, with all of its effect, over what still sounds. And it looks once in 128 samples where it should be: so it is told that much before the note.
    ["getWorklet(this.audioContext, 'djf-processor', { value })", "getWorklet(this.audioContext, 'djf-processor', { value: 0.5 })"],
    ["    val.setValueAtTime(value, t);\n", "    val.setValueAtTime(value, Math.max(0, t - 128 / this.audioContext.sampleRate));\n"],
  ],
  // Its other processors end when nothing comes in any more. The filter of an orbit runs for as long as the page is open.
  "superdough/worklets.mjs": [
    // It counts from the beginning of its note, and so it does when it is late.
    ["      this.t = params.begin[0] * sampleRate;\n", "      this.t = (currentTime - params.begin[0] > 0.01 ? currentTime : params.begin[0]) * sampleRate;\n"],
    ["    const value = clamp(parameters.value[0], 0, 1);\n    let filterType", "    if (parameters.value[0] <= -1e9) return false;\n    const value = clamp(parameters.value[0], 0, 1);\n    let filterType"],
  ],
  // The same, and it takes whatever answer comes for a table.
  "superdough/wavetable.mjs": [
    [/const loadCache = \{\};\nconst loadBuffer = \(url, label\) => \{[^]*?\n\};\n/, "const loadBuffer = (url) => loaders.table(url);\n"],
  ],
  // The whole note waits for the recording of its room, and is lost with it. For the room of an orbit and for one in a chain of effects.
  "superdough/superdough.mjs": [
    [/      let url;\n      let sample = getSound\(ir\);\n[^]*?roomIR = await loadBuffer\(url, ac, ir, 0\);\n    \}\n([^]*?chain\.audioNodes\.push\(reverbSend\);\n)/, "      roomIR = loaders.room(getSound(ir), i, ac);\n    }\n    if (ir === undefined || roomIR) {\n$1    }\n"],
    ["orbitBus.getReverb(roomsize, roomfade, roomlp, roomdim, roomIR, irspeed, irbegin)", "orbitBus.getReverb([roomsize, roomfade, roomlp, roomdim, roomIR, irspeed, irbegin], t, endWithRelease)"],
    // Once the note's sound has come, and that may be after the one of a note that has the last word on the filter. The engine has put it there with the note (src/strudel/sound.ts), and says so on the orbit. A key that is played by hand has nobody else.
    ["orbitBus.getDjf(djf, t)", "(orbitBus.filter === undefined ? orbitBus.getDjf(djf, t) : orbitBus.djfNode)"],
    // It leaves out every note whose moment has passed when it gets to it: also a chord that is held, or eight bars of a loop. They join in (src/strudel/join.ts).
    ["  if (t < ac.currentTime) {\n", "  const joining = value.source ? 0 : loaders.held(getSound(value.bank && value.s ? `${value.bank}_${value.s}` : (value.s ?? getDefaultValue('s'))), value, hapDuration);\n  if (!loaders.worthwhile(ac, t, joining)) {\n"],
    ["  if (ac.currentTime > t) {\n    logger('[webaudio] skip", "  if (!loaders.worthwhile(ac, t, joining)) {\n    logger('[webaudio] skip"],
    // Once the page has done all that it does in one go: a source that is started before a hold-up and connected after it begins only then.
    ["    const soundHandle = await onTrigger(", "    await null;\n    if (!loaders.worthwhile(ac, t, joining)) return;\n    const soundHandle = await onTrigger("],
    // Whatever sounds can be ended before its time.
    ["  chain.connect(post);\n", "  chain.connect(post);\n  loaders.rise(post, t, postgain);\n  loaders.voice(ac, value, { out: post, from: t, to: end, rings: () => activeSoundSources.has(chainID), stop: ((handle) => (at) => handle?.stop?.(at))(activeSoundSources.get(chainID)?.deref()) });\n"],
    ["const reverbNode = ac.createReverb(\n", "const reverbNode = loaders.roomFor(\n        ac,\n"],
    [/        let url;\n        let sample = getSound\(fx\.ir\);\n[^]*?roomIR = await loadBuffer\(url, ac, fx\.ir, 0\);\n      \}\n([^]*?fxNodes\['room_mix'\] = \[wetReverb\];\n)/, "        roomIR = loaders.room(getSound(fx.ir), fx.i, ac);\n      }\n      if (fx.ir === undefined || roomIR) {\n$1      }\n"],
  ],
  // It listens to the page from when it is made, and then the page holds it, and all that it has rendered. It is enough from when there is something to be told.
  "superdough/dspworklet.mjs": [
    [/if \(typeof window !== 'undefined'\) \{\n  window\.addEventListener\('message', (\(e\) => \{[^]*?\n  \})\);\n\}\n/, "const hears = $1;\n"],
    ["  stop();\n  worklet = ", "  window.addEventListener('message', hears);\n  stop();\n  worklet = "],
  ],
  // Sounds that the code registers itself ask it for the context: while one of them is rendered, that is another one.
  "superdough/audioContext.mjs": [["    return setDefaultAudioContext();\n  }\n\n  return audioContext;\n", "    return setDefaultAudioContext();\n  }\n\n  return loaders.instead.get(audioContext) ?? audioContext;\n"]],
  // An envelope whose beginning has passed: only who plays into a context knows what time it is there.
  "superdough/helpers.mjs": [
    ["  curve = 'exponential',\n) => {\n  attack = ", "  curve = 'exponential',\n  now = getAudioContext().currentTime,\n  loudness = curve === 'linear',\n) => {\n  attack = "],
    ["  const range = max - min;\n  const sustainVal", "  if (now > begin) return loaders.envelope(param, [attack, decay, sustain, release], [min, max], begin, end, curve, now, loudness);\n  const range = max - min;\n  const sustainVal"],
    ["min, max, start, holdEnd, curve);", "min, max, start, holdEnd, curve, audioContext.currentTime, false);"],
    ["min, max, start, end, 'exponential');", "min, max, start, end, 'exponential', context.currentTime);"],
    ["export function getPitchEnvelope(param, value, t, holdEnd) {", "export function getPitchEnvelope(param, value, t, holdEnd, now) {"],
    ["min, max, t, holdEnd, curve);", "min, max, t, holdEnd, curve, now, false);"],
    ["fmEnvelopeType === 'exp' ? 'exponential' : 'linear',\n", "fmEnvelopeType === 'exp' ? 'exponential' : 'linear',\n              undefined,\n              false,\n"],
  ],
  "superdough/zzfx.mjs": [["  source.start(t);\n", "  loaders.join(source, t);\n"]],
  "@strudel/soundfonts/fontloader.mjs": [
    ["        bufferSource.start(time);\n", "        loaders.join(bufferSource, time);\n"],
    // It runs what it fetched. The same file can be read.
    [/let loadCache = \{\};\nasync function loadFont\(name\) \{[^]*?\n\}\n/, ""],
    // Where a key has no recording, or one that cannot be decoded, it is silent, or waits for ever.
    [/let bufferCache = \{\};\nexport async function getFontPitch[^]*?(?=export function registerSoundfonts)/, "export const getFontPitch = (name, pitch, ac) => loaders.tone(`${soundfontUrl}/${name}.js`, pitch, ac);\n\n"],
    // Open until its envelope begins, it lets a first sample through at full height.
    ["const envGain = ctx.createGain();", "const envGain = new GainNode(ctx, { gain: 0 });"],
  ],
};

function changed(name, text) {
  for (const [from, to] of CHANGES[name] ?? []) {
    const places = typeof from === "string" ? text.split(from).length - 1 : [...text.matchAll(new RegExp(from, "g"))].length;
    if (places !== 1) throw new Error(`${name} is not as scripts/lib/strudel.mjs knows it: ${from}`);
    text = text.replace(from, (_, kept) => to.replace("$1", () => kept));
  }
  return text;
}

/** One file with all it imports, as a script. */
async function script(root, entry, { plugins = [], globals = {} } = {}) {
  const inside = [];
  const [{ output }] = await build({
    root, configFile: false, logLevel: "error",
    define: { "process.env.NODE_ENV": '"production"' },
    plugins: [...plugins, { name: "inside", generateBundle: (_, bundle) => { for (const part of Object.values(bundle)) inside.push(...Object.keys(part.modules ?? {})); } }],
    build: {
      write: false, minify: true, target: "es2022",
      lib: { entry, formats: ["iife"], name: "made" },
      rollupOptions: { external: Object.keys(globals), output: { globals } },
    },
  });
  return { code: output[0].code, exports: output[0].exports, inside: inside.filter((id) => !id.startsWith("\0")) };
}

export function strudel(root) {
  // The bundler goes by where a file really is, and node_modules may be a link.
  const modules = realpathSync(join(root, "node_modules"));
  const inside = new Set(), done = new Set();
  let factory;

  const sources = {
    name: "strudel-sources",
    enforce: "pre",
    resolveId(source, importer) {
      if (source.endsWith("?audioworklet")) return WORKLET + resolve(source.startsWith(".") ? dirname(importer) : modules, source.slice(0, -"?audioworklet".length));
      // The soundfonts reach for the audio context through a package that puts names on patterns as well.
      if (source === "@strudel/webaudio" || source === "superdough") return join(modules, "superdough/index.mjs");
      return null;
    },
    async load(id) {
      if (id.startsWith(WORKLET)) {
        const { code } = await script(root, id.slice(WORKLET.length), { plugins: [sources] });
        return `export default ${JSON.stringify(code)};`;
      }
      const name = relative(modules, id);
      if (!(name in CHANGES)) return null;
      done.add(name);
      return changed(name, readFileSync(id, "utf8"));
    },
  };

  const make = () => (factory ??= (async () => {
    const { code, exports, inside: files } = await script(root, join(root, "src/strudel/superdough.js"), {
      plugins: [sources],
      globals: { nanostores: "loaders", "@strudel/core": "core" },
    });
    const forgotten = Object.keys(CHANGES).filter((name) => !done.has(name));
    if (forgotten.length) throw new Error(`Strudel was built without our changes to ${forgotten.join(", ")}: scripts/lib/strudel.mjs`);
    files.forEach((id) => inside.add(id));
    return {
      // `var made = (function(…) {…})({}, loaders, core);`
      factory: `import * as core from "@strudel/core";\nexport function createSuperdough(loaders) {\n${code}\nreturn made;\n}\n`,
      heard: `import { createSuperdough } from "virtual:superdough";\nimport { loaders } from ${JSON.stringify(join(root, "src/strudel/loaders.ts"))};\nexport const { ${exports.join(", ")} } = createSuperdough(loaders);\n`,
    };
  })());

  return {
    name: "strudel",
    enforce: "pre",
    /** What went into the function, for the licence record: the bundler of the page never sees it. */
    api: { inside },
    resolveId(source) {
      if (source === "virtual:superdough") return FACTORY;
      // The MIDI package reaches into superdough where it lies in Strudel's repository.
      if (source === "superdough" || source === "@strudel/webaudio" || source === "../superdough/helpers.mjs") return HEARD;
      // escodegen asks for it to make source maps, which nobody wants here.
      if (source === "source-map") return "\0nothing";
      return null;
    },
    async load(id) {
      if (id === FACTORY) return (await make()).factory;
      if (id === HEARD) return (await make()).heard;
      return id === "\0nothing" ? "export const SourceNode = undefined; export default {};" : null;
    },
  };
}
