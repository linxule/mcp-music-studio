// The engine alone on a page (dev/engine.html), in a real browser, under the policy a chat gives a player.
//   INPUT=dev/engine.html bunx vite build && node scripts/verify-engine.mjs
//   BROWSER=webkit for Safari's engine
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { BROWSER, engine as browsers } from "./lib/engine.mjs";

const page = readFileSync(new URL("../dist/dev/engine.html", import.meta.url));
const SOUNDS = "https://raw.githubusercontent.com https://cdn.jsdelivr.net https://felixroos.github.io";
/** As ext-apps' own host has it, with only one kind of address for worklets: a frame may allow either. */
const policy = (worklets) => `default-src 'none'; style-src 'unsafe-inline'; img-src data: blob:; script-src 'unsafe-inline' 'unsafe-eval' ${worklets} https://unpkg.com; connect-src ${SOUNDS}`;
const server = createServer((request, response) => {
  const worklets = new URL(request.url, "http://x").searchParams.get("worklets") ?? "data:";
  response.writeHead(200, { "content-type": "text/html; charset=utf-8", "content-security-policy": policy(worklets) }).end(page);
}).listen(0, "127.0.0.1");
await new Promise((resolve) => server.once("listening", resolve));
const at = `http://127.0.0.1:${server.address().port}/`;

let failed = 0;
const check = (what, ok, more = "") => { if (!ok) failed++; console.log(`${ok ? "✓" : "✗"} ${what}${more === "" ? "" : ` (${more})`}`); };
const near = (x, y, by) => Math.abs(x - y) <= by;

const browser = await browsers.launch({ args: ["--autoplay-policy=no-user-gesture-required"] });
const errors = [];
async function open(query = "") {
  const tab = await browser.newPage({ viewport: { width: 900, height: 700 } });
  tab.on("pageerror", (error) => errors.push(String(error)));
  tab.on("console", (message) => { if (/Content.Security|Refused/i.test(message.text())) errors.push(message.text()); });
  await tab.goto(at + query);
  await tab.waitForFunction(() => window.engine, null, { timeout: 20_000 });
  await tab.mouse.click(880, 20);
  await tab.evaluate(async () => {
    const { audio } = engine;
    // Everything that leaves the engine, with the time it leaves at.
    const source = `registerProcessor("keep", class extends AudioWorkletProcessor { process([input]) { if (input.length) this.port.postMessage([currentTime, input[0].slice()]); return true; } })`;
    await audio.audioWorklet.addModule(`data:text/javascript,${encodeURIComponent(source)}`).catch(() => audio.audioWorklet.addModule(URL.createObjectURL(new Blob([source], { type: "text/javascript" }))));
    const keep = new AudioWorkletNode(audio, "keep");
    let kept = null;
    keep.port.onmessage = ({ data }) => kept?.push(data);
    engine.output.connect(keep);
    window.wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
    window.pieceOf = async (code, options) => { const ran = await engine.evaluate(code, options); if (!ran.ok) throw new Error(ran.problem.message); return ran.piece; };
    /** Peaks of 10 ms, by time. */
    window.hear = async (during) => {
      kept = [];
      const value = await during();
      const got = kept;
      kept = null;
      const peaks = [];
      for (const [time, samples] of got) { const slot = Math.floor(time * 100); (peaks.at(-1)?.slot === slot ? peaks.at(-1) : (peaks.push({ slot, time, peak: 0 }), peaks.at(-1))).peak = samples.reduce((most, x) => Math.max(most, Math.abs(x)), peaks.at(-1).peak); }
      // The same without a gap, from the first sound on.
      const all = new Float32Array(got.length * 128);
      got.forEach(([, samples], i) => all.set(samples, i * 128));
      return { value, peaks, sound: all.subarray(all.findIndex((x) => Math.abs(x) > 0.02)) };
    };
    window.levels = (buffer, from, to) => { const data = buffer.getChannelData(0).subarray(from * buffer.sampleRate, to * buffer.sampleRate); return Math.sqrt(data.reduce((sum, x) => sum + x * x, 0) / data.length); };
    window.quiet = async () => { engine.stop(); events.length = 0; await wait(700); };
  });
  return tab;
}

const tab = await open();
check("the browser's own names stay the browser's", await tab.evaluate(() => [window.open, window.close, window.focus, window.stop, window.fetch, window.SyntaxError].every((f) => typeof f === "function" && /\[native code\]/.test(Function.prototype.toString.call(f)))));

{
  const open = 'globalThis.__ran = true\ns("bd").gain(.5\nnote("c")';
  const said = await tab.evaluate((open) => [engine.check(open), engine.check("globalThis.__ran = true\nscore('a', `X:1\nK:C\n\"Am\"c2|`)"), globalThis.__ran], open);
  check("code is read for mistakes without being run", said[0]?.message && said[0].at?.from >= open.indexOf(".5") && said[1] === null && said[2] === undefined, JSON.stringify(said));
}

// ------------------------------------------------------------------ sound
let r = await tab.evaluate(async () => {
  const began = performance.now(), piece = await pieceOf('setcps(1)\ns("square!4").note("c3").decay(.05).sustain(0)');
  const { peaks } = await hear(async () => { await engine.play(piece); await wait(1500); });
  const first = peaks.find(({ peak }) => peak > 0.02);
  return { ms: performance.now() - began - 1500, first: !!first, playing: engine.playing === piece, heard: engine.clock.heard(), asked: engine.clock.asked(), events: events.map(String), loaded: loadedMs };
});
check("a pattern sounds", r.first && r.playing && r.events[0] === "playing,true", `engine up in ${r.loaded.toFixed(0)} ms, playing ${r.ms.toFixed(0)} ms after it was asked`);
check("the heard cycle runs behind the asked one", r.heard > 1 && r.asked - r.heard > 0.05 && r.asked - r.heard < 0.6, `${r.heard.toFixed(2)} / ${r.asked.toFixed(2)}`);

r = await tab.evaluate(async () => {
  await quiet();
  // Clicks: a low one eight times a cycle, then from the bar on a high one, at another tempo.
  const tick = (note) => `s("square!8").note(${note}).decay(.01).sustain(0)`;
  const before = await pieceOf(`setcps(1)\n${tick(40)}.gain(.2)`), after = await pieceOf(`setcps(2)\n${tick(90)}.gain(.9)`);
  let arrived = null;
  const { peaks } = await hear(async () => {
    await engine.play(before);
    await wait(500);
    await engine.play(after, { at: 2, onArrive: () => { arrived = engine.clock.asked(); } });
    await wait(2500);
  });
  const loud = peaks.filter(({ peak }) => peak > 0.15).map(({ time }) => time), any = peaks.filter(({ peak }) => peak > 0.02).map(({ time }) => time);
  const onsets = (times) => times.filter((time, i) => !i || time - times[i - 1] > 0.03);
  return { arrived, cps: engine.cps, start: onsets(any)[0], bar: onsets(loud)[0], gap: onsets(loud).slice(1, 9).map((time, i) => time - onsets(loud)[i]) };
});
check("another piece takes over on its bar", near(r.bar - r.start, 2, 0.025) && r.arrived <= 2, `${((r.bar - r.start - 2) * 1000).toFixed(0)} ms off`);
check("and brings its tempo", r.cps === 2 && r.gap.length === 8 && near(r.gap.reduce((a, b) => a + b, 0) / 8, 1 / 16, 0.003), `${(r.gap.reduce((a, b) => a + b, 0) / 8 * 1000).toFixed(1)} ms from click to click`);

r = await tab.evaluate(async () => {
  await quiet();
  const given = new AbortController(), said = [], arrived = (name) => ({ onArrive: () => said.push(name) });
  engine.cps = 1;
  const plays = await engine.play(await pieceOf('s("hh")'), arrived("first"));
  const waiting = [engine.play(await pieceOf('s("cp")'), { at: 1, signal: given.signal, ...arrived("withdrawn") }), engine.play(await pieceOf('s("bd")'), { at: 50, ...arrived("stopped") })];
  given.abort();
  await wait(1500);
  const on = engine.playing !== null;
  engine.stop();
  return { answers: [plays, ...(await Promise.all(waiting))], said, on };
});
{
  const left = await tab.evaluate(async () => {
    await quiet();
    const calls = new AbortController(), { signal } = calls, piece = await pieceOf('setcps(4)\ns("hh")');
    let there = 0;
    const [add, remove] = [signal.addEventListener.bind(signal), signal.removeEventListener.bind(signal)];
    signal.addEventListener = (...args) => { there++; add(...args); };
    signal.removeEventListener = (...args) => { there--; remove(...args); };
    for (let i = 0; i < 5; i++) await engine.play(piece, { signal });
    await engine.play(piece, { signal, at: Math.ceil(engine.clock.asked()) + 1 });
    await engine.render(piece, { from: 0, to: 1, signal });
    const waits = engine.play(piece, { signal, at: 1000 });
    await wait(300);
    const waiting = there;
    engine.stop();
    return [waiting, await waits, there];
  });
  check("whoever could have been given up lets go of the signal", left.join() === "1,false,0", left.join());
}
check("play says whether its turn came", r.answers.join() === "true,false,false" && r.said.join() === "first" && r.on, `${r.answers.join()}; ${r.said.join()}`);

r = await tab.evaluate(async () => {
  await quiet();
  const errors = [];
  for (const code of ['s("bd"', "nobody()", 's("[bd")', 'const a = 1; a.b.c()']) { const ran = await engine.evaluate(code); errors.push(ran.ok ? null : ran.problem.message); }
  engine.cps = 0.5;
  await engine.play(await pieceOf('s("nosuchsound bd")'));
  await wait(1200);
  await engine.play(await pieceOf(`s("hh*4").fmap(() => { throw new Error('no such thing') })`));
  await wait(400);
  return { errors, events: events.map(String) };
});
check("what the code throws comes back", r.errors.every(Boolean), r.errors.map((e) => String(e).slice(0, 40)).join(" | "));
check("a sound that is not there is named, once", r.events.filter((e) => e === "missing,nosuchsound").length === 1, r.events.join(" "));
check("a pattern that throws says so, once", r.events.filter((e) => e === "problem,no such thing").length === 1);

r = await tab.evaluate(async () => {
  await quiet();
  const out = {};
  for (const [name, code] of Object.entries({
    supersaw: 'note("c3").s("supersaw")', pulse: 'note("c3").s("pulse")', crush: 's("sawtooth").crush(4)', djf: 's("sawtooth").djf(.3)', ladder: 's("sawtooth").lpf(900).ftype("ladder")',
    drum: 's("bd").bank("RolandTR909")', piano: 'note("c4").piano()', soundfont: 'note("c4").s("gm_flute")', vcsl: 's("kalimba")', zzfx: 's("z_sine")', noise: 's("pink")', room: 's("sine").room(1)', stand_ins: 's("sine").delayspeed(1).supradough()',
  })) {
    const buffer = await engine.render(await pieceOf(code), { from: 0, to: 1, cps: 0.5, tailSeconds: 0 });
    out[name] = levels(buffer, 0, 2);
  }
  return out;
});
check("every kind of sound can be rendered", Object.values(r).every((level) => level > 0.003), Object.entries(r).map(([name, level]) => `${name} ${level.toFixed(3)}`).join(", "));

// A note that comes late on a busy machine is missing from what is heard. Whoever is right once is right.
// Rendered at the rate that is heard: a server's sound runs at 44,100, and a file is made at 48,000.
for (let turn = 0; turn < 3 && !(turn && r.apart < -30); turn++) r = await tab.evaluate(async () => {
  await quiet();
  const piece = await pieceOf('setcps(1)\nstack(s("bd*4").bank("RolandTR909").duck(2).duckattack(.2), note("<c2 g1>*2").s("sawtooth").lpf(700).orbit(2), s("hh*8").gain(.4), s("cp").late(.5))');
  await engine.sounds.load(piece, 0, 4);
  const { value, sound } = await hear(async () => {
    await engine.play(piece);
    const began = performance.now(), buffer = await engine.render(piece, { from: 0, to: 4, sampleRate: engine.audio.sampleRate }), ms = performance.now() - began;
    await wait(4400);
    return { buffer, ms, still: engine.clock.heard() };
  });
  // Both from their first sound on: how much is left when one is taken from the other, a tenth of a second at a time.
  const { sampleRate } = value.buffer, whole = value.buffer.getChannelData(0), made = whole.subarray(whole.findIndex((x) => Math.abs(x) > 0.02));
  const step = sampleRate / 10, loud = (at, of) => { let sum = 0; for (let i = at; i < at + step; i++) sum += of(i) ** 2; return Math.sqrt(sum / step); };
  let apart = -Infinity;
  for (let at = 0; at < 3.5 * sampleRate; at += step) apart = Math.max(apart, 20 * Math.log10(loud(at, (i) => sound[i] - made[i]) / loud(at, (i) => made[i])));
  return { ms: value.ms, seconds: value.buffer.duration, still: value.still, apart, events: events.map(String) };
});
check("what is rendered is what is heard", r.apart < -30, `what differs is ${(-r.apart).toFixed(0)} dB quieter, or more; ${r.events.join(" ")}`);
// A drum that the net does not give here and now is said to be missing. The music goes on all the same.
check("and the music goes on meanwhile", r.still > 4 && r.events.filter((event) => !event.startsWith("unfetched")).join() === "playing,true", `${r.seconds.toFixed(0)} s in ${r.ms.toFixed(0)} ms, ${r.still.toFixed(1)} cycles on; ${r.events.join(" ")}`);

r = await tab.evaluate(async () => {
  await quiet();
  const contexts = new Set(), cues = [];
  engine.sounds.register("Our Bell", {
    load: async (cue) => void cues.push(["load", cue.pitch]),
    play(cue, context) {
      contexts.add(context.constructor.name);
      const source = new OscillatorNode(context, { frequency: 440 * 2 ** ((cue.pitch - 69) / 12) }), out = new GainNode(context, { gain: 0.5 });
      source.connect(out);
      source.start(cue.atSeconds);
      source.stop(cue.atSeconds + cue.seconds);
      cues.push(["play", cue.pitch, cue.variant, +cue.seconds.toFixed(3), cue.controls.lpf ?? cue.controls.cutoff]);
      return { out, stop: (at) => source.stop(at), ended: new Promise((resolve) => (source.onended = resolve)) };
    },
  });
  const piece = await pieceOf('setcps(1)\nnote("a4 [e5 e5]").s("our_bell:2").lpf(2000)'), buffer = await engine.render(piece, { from: 0, to: 1, tailSeconds: 0 });
  const live = await hear(async () => { await engine.play(piece); await wait(700); });
  return { level: levels(buffer, 0, 0.5), heard: Math.max(...live.peaks.map(({ peak }) => peak)), contexts: [...contexts], cues: cues.slice(0, 6), has: engine.sounds.has("our_bell") };
});
check("an instrument of ours plays, live and rendered", r.has && r.level > 0.05 && r.heard > 0.05 && r.contexts.length === 2, `${r.contexts.join(" and ")}; ${JSON.stringify(r.cues[3])}`);

r = await tab.evaluate(async () => {
  await quiet();
  const own = (name, get, shape = "") => `registerSound('${name}', async (t, value, onEnded) => {
    ${get}
    const o = new OscillatorNode(ac, { frequency: 440 }), node = new GainNode(ac, { gain: .3 });
    ${shape}
    o.connect(node); o.start(t); o.stop(t + value.duration); o.onended = onEnded;
    return { node, stop: (at) => o.stop(at) };
  });\nsetcps(1)\n`, gone = (piece, more) => { const left = []; return engine.render(piece, { from: 0, to: 1, tailSeconds: 0, onLeftOut: ({ sound, part }, why) => left.push([part, sound, why].join(" ")), ...more }).then((buffer) => [levels(buffer, 0, 0.45), left]); };
  const piece = await pieceOf(`${own("mine", "const ac = getAudioContext();")}s("mine ~")`), live = await hear(async () => { await engine.play(piece); await wait(500); });
  engine.stop();
  return {
    heard: Math.max(...live.peaks.map(({ peak }) => peak)), mine: await gone(piece),
    // Strudel's envelope is for whatever context it is given. The one that is heard is long past this note.
    shaped: await gone(await pieceOf(`${own("shaped", "const ac = getAudioContext(); await 0;", "node.gain.value = 0; getParamADSR(node.gain, .01, .01, 1, .01, 0, .3, t, t + value.duration, 'linear');")}s("shaped ~")`)),
    late: await gone(await pieceOf(`${own("later", "await 0; const ac = getAudioContext();")}s("later ~")`)),
    // The code makes the sound itself: a triangle in its place is one that nobody has heard.
    elsewhere: await gone(await pieceOf('setcps(1)\nbell: note("c4").onSchedule(() => {})\ndrum: s("~ square").onSchedule(() => {}, false)')),
    back: getAudioContext() === engine.audio,
  };
});
check("a sound that the code makes itself is in the rendering", r.heard > 0.1 && r.mine[0] > 0.05 && r.mine[1].length === 0 && near(r.shaped[0], r.mine[0], 0.1 * r.mine[0]) && r.back, JSON.stringify([r.heard, r.mine, r.shaped]));
check("and what cannot be in it is named", r.late[1].join() === " later no sound" && r.elsewhere[0] < 1e-6 && r.elsewhere[1].join() === "bell triangle played elsewhere", JSON.stringify([r.late, r.elsewhere]));

r = await tab.evaluate(async () => {
  await quiet();
  const loud = await pieceOf('setGainCurve((x) => x * x)\nsetcps(1)\ns("sine").note("a3")'), plain = await pieceOf('setcps(1)\ns("sine").note("a3")');
  const level = async (piece) => levels(await engine.render(piece, { from: 0, to: 1, tailSeconds: 0 }), 0.2, 0.8);
  return { a: await level(plain), b: await level(loud), c: await level(plain) };
});
check("a gain curve belongs to its piece", near(r.a, r.c, 1e-4) && near(r.b / r.a, 0.8, 0.01), `${r.a.toFixed(3)}, ${r.b.toFixed(3)}, ${r.c.toFixed(3)}`);

// ------------------------------------------------------------- the end of it
// Without the limiter, which would smooth a click.
const plain = await open("?bare");
r = await plain.evaluate(async () => {
  const most = (peaks, from, to) => Math.max(0, ...peaks.filter(({ time }) => time > from && time < to).map(({ peak }) => peak));
  const tick = 'setcps(1)\nnote("c5*4").s("sine").decay(.03).sustain(0).gain(.3)', out = {};
  for (const [name, code] of Object.entries({
    held: 'note("c4").s("sine").attack(.01).sustain(1).release(4)', drone: 'note("c3").s("sawtooth").slow(1000).gain(.3)', room: 's("square*8").note("c4").decay(.02).sustain(0).room(1).roomsize(9)',
    echo: 's("square*8").note("c4").decay(.02).sustain(0).delay(.9).delayfeedback(.95).delaytime(.15)', worklet: 'note("c3").s("supersaw").release(5).djf(.4)', chain: 's("square*8").note("c4").decay(.02).sustain(0).orbit("<1 2 3>*8").pan(.2).delay(.5).room(1).dry(.2)',
  })) {
    await quiet();
    const piece = await pieceOf(`setcps(1)\n${code}`), next = await pieceOf(tick);
    let stopped, again;
    const { peaks } = await hear(async () => {
      await engine.play(piece);
      await wait(900);
      stopped = engine.audio.currentTime;
      engine.stop();
      await wait(400);
      await engine.play(piece);
      await wait(600);
      // And at once something else.
      again = engine.audio.currentTime;
      engine.stop();
      await engine.play(next);
      await wait(1200);
    });
    const first = peaks.find(({ time, peak }) => time > again + 0.1 && peak > 0.05).time;
    out[name] = { before: most(peaks, stopped - 0.2, stopped), after: most(peaks, stopped + 0.1, stopped + 0.4), between: most(peaks, again + 0.1, first - 0.02), rest: Math.max(...[0, 1, 2].map((n) => most(peaks, first + n / 4 + 0.12, first + n / 4 + 0.22))), ticks: most(peaks, first, first + 1) };
  }
  // The wave goes down to nothing, and does not break off.
  await quiet();
  const { sound } = await hear(async () => { await engine.play(await pieceOf('setcps(1)\nnote("a3").s("sine").attack(.05).sustain(1)')); await wait(500); engine.stop(); await wait(200); });
  let step = 0;
  for (let i = 1; i < sound.length; i++) step = Math.max(step, Math.abs(sound[i] - sound[i - 1]));
  const said = [];
  window.addEventListener("message", ({ data }) => said.push(data));
  await engine.play(await pieceOf(tick));
  engine.stop();
  await wait(50);
  return { out, said, step, wave: (2 * Math.PI * 220 / engine.audio.sampleRate) * Math.max(...sound) };
});
for (const [name, { before, after, between, rest, ticks }] of Object.entries(r.out))
  check(`Stop ends all that sounds, and what plays next begins clean: ${name}`, before > 0.02 && after < 1e-4 && between < 1e-4 && rest < 1e-4 && ticks > 0.05, [before, after, between, rest, ticks].map((x) => x.toFixed(5)).join(" "));
check("and is told to MIDI, as in Strudel", r.said.join() === "strudel-stop", r.said.join());
check("and it does not click", r.step < 1.3 * r.wave, `${r.step.toFixed(4)} from sample to sample, ${r.wave.toFixed(4)} in the wave itself`);

r = await plain.evaluate(async () => {
  /** How loud one tone is, a quarter of a second at a time from the change on. */
  const levelOf = (got, hertz, from) => { const { sampleRate } = engine.audio, n = sampleRate / 4, out = []; for (let at = Math.round(from * sampleRate); at + n <= got.length; at += n) { let re = 0, im = 0; for (let i = 0; i < n; i++) { const w = 2 * Math.PI * hertz * i / sampleRate; re += got[at + i] * Math.cos(w); im += got[at + i] * Math.sin(w); } out.push(2 * Math.hypot(re, im) / n); } return out; };
  const swap = async (old, next) => {
    await quiet();
    const [a, b] = [await pieceOf(`setcps(2)\n${old}`), await pieceOf(`setcps(2)\n${next}`)];
    const { sound } = await hear(async () => { await engine.play(a); await engine.play(b, { at: 2 }); await wait(5200); });
    return levelOf(sound, 220, 0);
  };
  const beat = 'note("a6*2").s("sine").decay(.02).sustain(0).gain(.1)', hold = (cycles) => `note("a3").s("sine").attack(.001).slow(${cycles})`;
  return { drone: await swap(hold(1000), beat), chord: await swap(hold(4), beat), same: await swap(hold(1000), `stack(${hold(1000)}.gain(.7), ${beat})`), late: await swap(hold(1000), `stack(${hold(500)}, ${beat})`) };
});
{
  // The change is after a second: four quarters.
  const has = (levels, from, to) => levels.slice(from, to).every((level) => level > 0.1), hasNot = (levels, from) => levels.slice(from).every((level) => level < 0.01), line = (levels) => levels.map((x) => x.toFixed(2)).join(" ");
  check("a drone ends where another piece begins", has(r.drone, 0, 4) && hasNot(r.drone, 6), line(r.drone));
  check("a chord that is held over the bar ends as it is written", has(r.chord, 0, 7) && hasNot(r.chord, 9), line(r.chord));
  check("what the new version holds too rings on", has(r.same, 0, 18), line(r.same));
  check("a drone that is another one in the new version does not", has(r.late, 0, 4) && hasNot(r.late, 6), line(r.late));
}
// A filter and a room belong to the orbit. Taken out of the code they are out of the sound.
r = await plain.evaluate(async () => {
  const heard = async (...codes) => {
    await quiet();
    const pieces = []; for (const code of codes) pieces.push(await pieceOf(`setcps(2)\n${code}`));
    const { sound } = await hear(async () => { for (const [i, piece] of pieces.entries()) await engine.play(piece, i ? { at: 4 } : {}); await wait(codes.length > 1 ? 6000 : 4000); });
    const { sampleRate } = engine.audio, last = sound.slice(-2 * sampleRate), size = Math.round(sampleRate / 50);
    const parts = Array.from({ length: Math.floor(last.length / size) }, (_, k) => last.slice(k * size, (k + 1) * size).reduce((sum, v) => sum + v * v, 0) / size).sort((a, b) => a - b);
    // All of it, and the quiet between the notes, where the room is.
    return [parts.reduce((a, b) => a + b, 0) / parts.length, parts[Math.floor(parts.length / 4)]].map((x) => 10 * Math.log10(x + 1e-12));
  };
  const tone = 'note("a6").s("square").decay(.04).sustain(0)', tick = 's("sine").note("c4*2").decay(.01).sustain(0).gain(.001)';
  // One that the new code has as well, in a note that it holds, or in one that comes once in eight cycles.
  const drone = 'note("a5").s("square").attack(.01).slow(1000).djf(.2)', rare = `stack(note("a5*4").s("square").decay(.08).sustain(0), ${tick}.slow(16).djf(.2))`;
  // The same in a piece that takes long to look through.
  const wide = `stack(${Array.from({ length: 24 }, (_, i) => `note("c3 e3 g3 b3".add(${i})).s("sine").struct("x*16").decay(.01).sustain(0).gain(.0001).orbit(3)`).join(", ")}, note("a5*4").s("square").decay(.08).sustain(0), s("sine").note("c4 ~ ~ ~").decay(.01).sustain(0).gain(.001).slow(16).djf(.2))`;
  // And one that says another filter while its note goes on: only what it said at its beginning is ever heard.
  const turns = rare.replace(".djf(.2)", '.djf("<.2 .5>*4")');
  const stays = []; for (const code of [drone, rare, wide, turns]) stays.push([(await heard(code))[0], (await heard(code, `stack(${code}, ${tick})`))[0]]);
  // A page that is busy gives its notes too late for some to be heard.
  const busy = setInterval(() => { for (const end = performance.now() + 95; performance.now() < end; ); }, 100), late = [];
  for (let i = 0; i < 3; i++) late.push((await heard(wide))[0]);
  clearInterval(busy);
  // Of two that begin together the later one in the code has the last word, also if the sound of the other one takes longer to come.
  const slowly = "registerSound('slowly', async (t, value, over) => { await new Promise((r) => setTimeout(r, 30)); const node = new GainNode(getAudioContext()); setTimeout(over, 400); return { node, stop() {} }; }, { type: 'synth' })", open = 'note("a5*4").s("square").decay(.08).sustain(0)';
  const last = [(await heard(`${open}.djf(.5)`))[0], (await heard(`${slowly}\nstack(note("a5*4").s("slowly").djf(.2), ${open}.djf(.5))`))[0]];
  return { stays, late, last, filter: [await heard(tone), await heard(`${tone}.djf(.2)`, tone)], out: [await heard(wide.replace(".djf(.2)", "")), await heard(wide, wide.replace(".djf(.2)", ""))], room: [await heard(`${tone}.room(.6)`), await heard(`${tone}.room(.6).roomsize(9)`, `${tone}.room(.6)`)] };
});
check("a filter that is taken out of the code is out of the sound", [r.filter, r.out].every(([own, after]) => Math.abs(own[0] - after[0]) < 1), [r.filter, r.out].map((x) => x.map(([all]) => all.toFixed(1)).join(" and ")).join("; "));
check("a filter that is still in it stays, though it was set long ago", r.stays.every(([before, after]) => Math.abs(before - after) < 1), r.stays.map((x) => x.map((v) => v.toFixed(1)).join(" and ")).join("; "));
check("a filter stands though the note that set it came too late", r.late.every((level) => Math.abs(level - r.stays[2][0]) < 1), `${r.late.map((x) => x.toFixed(1)).join(", ")}, and at ease ${r.stays[2][0].toFixed(1)}`);
check("of two filters at one moment the later one in the code stands, whichever sound comes first", Math.abs(r.last[0] - r.last[1]) < 1, r.last.map((x) => x.toFixed(1)).join(" and "));
check("the size of a room that is taken out is, too", Math.abs(r.room[0][1] - r.room[1][1]) < 3, `${r.room.map(([, between]) => between.toFixed(1)).join(" and ")} dB between the notes`);
// Whoever saves a file may scroll on. What is let go then is let go when the file is done.
r = await plain.evaluate(async () => {
  await quiet();
  const piece = await pieceOf('setcps(1)\ns("bd hh")'), left = [], fetched = window.fetch;
  const buffer = await engine.render(piece, { from: 0, to: 8, onProgress: () => { engine.rest(); window.fetch = () => Promise.reject(new Error("nothing can be fetched now")); }, onLeftOut: ({ sound }) => left.push(sound) }).finally(() => { window.fetch = fetched; });
  // How much has to be fetched for the same once more: what was let go. And what is not, while music plays.
  const asks = async () => { let count = 0; window.fetch = (...what) => (count++, fetched(...what)); await engine.render(piece, { from: 0, to: 1, tailSeconds: 0 }).finally(() => { window.fetch = fetched; }); return count; };
  const after = [await asks(), await asks()], meanwhile = async (then) => { let once = false; await engine.render(piece, { from: 0, to: 8, onProgress: () => { if (!once) once = true, engine.rest(), then?.(); } }); };
  let plays; await meanwhile(() => { plays = engine.play(piece); }); await plays; await engine.render(piece, { from: 0, to: 1 }); const beside = await asks(); await quiet();
  await meanwhile(() => engine.sounds.load(piece, 0, 1)); const back = await asks();
  return { left, begin: levels(buffer, 0, 1), end: levels(buffer, 7, 8), after, beside, back };
});
check("a file has all its sounds though nobody looks while it is made", !r.left.length && Math.abs(20 * Math.log10(r.end / r.begin)) < 1, `${r.left.length} left out, ${(20 * Math.log10(r.end / r.begin)).toFixed(1)} dB between its last second and its first`);
check("and when it is done they are let go, unless music plays by then or somebody looks again", r.after[0] > 0 && r.after[1] === 0 && r.beside === 0 && r.back === 0, `fetched again ${r.after.join(", then ")}; beside music ${r.beside}, for somebody who looks ${r.back}`);
// Keys that somebody plays by hand after Stop: they make the orbit, and each has the filter of the note it is like.
r = await plain.evaluate(async () => {
  const key = async (djf) => { const { peaks } = await hear(async () => { superdough({ s: "square", note: 81, gain: 0.5, djf }, engine.audio.currentTime + 0.1, 0.3); await wait(700); }); return 20 * Math.log10(Math.max(1e-6, ...peaks.map(({ peak }) => peak))); };
  const alone = []; for (const djf of [0.2, 0.5]) await quiet(), alone.push(await key(djf));
  await quiet();
  return { alone, inTurn: [await key(0.2), await key(0.5), await key(0.2)] };
});
check("of keys that are played by hand after Stop each has its own filter", r.alone[1] - r.alone[0] > 5 && [0, 1, 0].every((which, i) => Math.abs(r.inTurn[i] - r.alone[which]) < 1), `${r.inTurn.map((x) => x.toFixed(1)).join(", ")}; alone ${r.alone.map((x) => x.toFixed(1)).join(" and ")}`);
// A page that is held up for a tenth of a second when a note is due, or between asking for it and hearing it.
{
  // Two seconds with a click every quarter of one, and a drum that is over in 0.3 s. A loop over two bars of two seconds plays the first at half its speed.
  const rate = 44100, wav = (seconds, at) => { const n = Math.round(seconds * rate), bytes = Buffer.alloc(44 + 2 * n); bytes.write("RIFF", 0); bytes.writeUInt32LE(36 + 2 * n, 4); bytes.write("WAVEfmt ", 8); [16, 1 | (1 << 16), rate, 2 * rate, 2 | (16 << 16)].forEach((x, i) => bytes.writeUInt32LE(x, 16 + 4 * i)); bytes.write("data", 36); bytes.writeUInt32LE(2 * n, 40); for (let i = 0; i < n; i++) bytes.writeInt16LE(Math.round(30000 * at(i / rate)), 44 + 2 * i); return bytes; };
  const files = { beats: wav(2, (t) => (t % 0.25 < 0.01 ? Math.sin(2 * Math.PI * 2000 * t) : 0)), drum: wav(0.3, (t) => Math.sin(2 * Math.PI * 100 * t)), boom: wav(1.4, (t) => Math.sin(2 * Math.PI * 55 * t) * Math.exp(-5 * t)) };
  await plain.route(/raw\.githubusercontent\.com\/test\//, (route) => route.fulfill({ headers: { "access-control-allow-origin": "*" }, contentType: "audio/wav", body: files[/(\w+)\.wav/.exec(route.request().url())[1]] }));
}
r = await plain.evaluate(async () => {
  const from = "https://raw.githubusercontent.com/test", busy = (ms) => { const t = performance.now(); while (performance.now() - t < ms); };
  const list = `samples({ beats: '${from}/beats.wav', drum: '${from}/drum.wav', boom: '${from}/boom.wav' })\nregisterSound('own', (t, value, over) => { const o = new OscillatorNode(getAudioContext()); o.start(t); o.stop(t + value.duration); o.onended = over; return { node: o, stop: (at) => o.stop(at) }; }, { type: 'synth' })\nsetcps(0.5)\n`;
  await engine.sounds.load(await pieceOf(`${list}stack(s("beats"), s("drum"), s("boom"))`), 0, 1);
  const alone = async (value, seconds) => {
    const most = [];
    for (const [late, after] of [[0.15, 0], [-0.03, 150]]) { await quiet(); const { peaks } = await hear(async () => { superdough({ gain: 0.5, ...value }, engine.audio.currentTime - late, seconds); busy(after); await wait(500); }); most.push(+Math.max(0, ...peaks.map(({ peak }) => peak)).toFixed(4)); }
    return most;
  };
  const sine = { s: "sine", note: 57 }, chord = await alone(sine, 4), pluck = { decay: 0.3, sustain: 0 };
  const left = { stroke: await alone(sine, 0.125), drum: await alone({ s: "drum" }, 4), "drum, cut to its slot": await alone({ s: "drum", clip: 1 }, 4), "a long drum": await alone({ s: "boom" }, 4), own: await alone({ s: "own" }, 4),
    pluck: await alone({ ...sine, ...pluck }, 4), "only decay": await alone({ s: "supersaw", note: 45, decay: 0.3 }, 4), pulse: await alone({ s: "pulse", note: 45, ...pluck }, 4), sbd: await alone({ s: "sbd" }, 4), "a recording that is bent": await alone({ s: "beats", penv: 12 }, 4) };
  // It begins with a stroke, three times as loud as what is held of it. A synth that is told nothing is held at 0.6.
  const accent = await alone({ ...sine, decay: 0.6, sustain: 0.3 }, 4);
  // The page is held up when it asks for this cycle, and not when it looks ahead for what to fetch. The loop begins again in the third.
  const around = async (cycle, ms) => {
    await quiet();
    let held = false;
    globalThis.asked = ({ begin, end }) => { if (!held && begin >= cycle && end - begin < 0.03 && engine.clock.heard() > cycle - 0.3) held = true, busy(ms); };
    const piece = await pieceOf(`${list}stack(new Pattern((state) => (asked(state.span), [])), s("beats").loopAt(2), note("a3").s("sine").gain(.3).slow(2))`);
    const { sound } = await hear(async () => { await engine.play(piece); await wait(8000); }), half = engine.audio.sampleRate / 2, clicks = [];
    for (let i = 0; i < sound.length; i++) if (Math.abs(sound[i]) > 0.4) clicks.push(i), (i += half / 5);
    const beats = clicks.map((i) => (i - clicks[0]) / half), between = [10, 11, 12, 13].map((beat) => sound.subarray(clicks[0] + (beat + 0.3) * half, clicks[0] + (beat + 0.7) * half).reduce((most, x) => Math.max(most, Math.abs(x)), 0));
    return { beats: beats.map(Math.round), beside: +Math.max(...beats.map((beat) => Math.abs(beat - Math.round(beat)) * 500)).toFixed(2), held: +Math.min(...between).toFixed(3) };
  };
  return { chord, accent, left, short: await around(2, 300), long: await around(1.9, 900) };
});
check("a long note that is late is there from then on, without the stroke it begins with", r.chord.every((peak) => peak > 0.05) && r.accent.every((peak, i) => near(peak / r.chord[i], 0.3 / 0.6, 0.03)), JSON.stringify([r.chord, r.accent]));
check("what ends by itself is left out when it is late, and so is a sound of the code's own", Object.values(r.left).flat().every((peak) => peak < 0.001), JSON.stringify(r.left));
for (const [how, { beats, beside, held }, from] of [["a little", r.short, 9], ["for most of a second", r.long, 10]])
  check(`a page that is held up ${how} where a loop begins has it on its beat afterwards, and a held note too`, !beats.includes(8) && [11, 12, 13, 14, 15].every((beat) => beats.includes(beat)) && beats.includes(from) && beside < 1 && held > 0.02, JSON.stringify({ beats: beats.join(" "), ms: beside, held }));
await plain.close();

// ------------------------------------------------------- sounds on their way
{
  const slow = await open();
  const wav = (hertz) => { const rate = 44100, bytes = Buffer.alloc(44 + rate); bytes.write("RIFF", 0); bytes.writeUInt32LE(36 + rate, 4); bytes.write("WAVEfmt ", 8); [16, 1 | (1 << 16), rate, 2 * rate, 2 | (16 << 16)].forEach((x, i) => bytes.writeUInt32LE(x, 16 + 4 * i)); bytes.write("data", 36); bytes.writeUInt32LE(rate, 40); for (let i = 0; i < rate / 2; i++) bytes.writeInt16LE(Math.round(20000 * Math.sin((2 * Math.PI * hertz * i) / rate)), 44 + 2 * i); return bytes; };
  // Each takes a second to come.
  await slow.route(/raw\.githubusercontent/, async (route) => { await new Promise((resolve) => setTimeout(resolve, 1000)); await route.fulfill({ headers: { "access-control-allow-origin": "*" }, contentType: "audio/wav", body: wav(330) }).catch(() => {}); });
  r = await slow.evaluate(async () => {
    const list = `samples({ ${["entry", "chorus", "next", "sudden"].map((name) => `${name}: 'https://raw.githubusercontent.com/test/${name}.wav'`).join(", ")} })\nsetcps(1)\n`;
    const late = () => events.filter(([what]) => what === "late").map(([, sound]) => sound);
    const song = await pieceOf(`${list}s("<entry entry chorus>")`), next = await pieceOf(`${list}s("next")`), sudden = await pieceOf(`${list}s("sudden*2")`);
    let begins = 0;
    const loud = await hear(async () => { await engine.play(song); begins = engine.audio.currentTime; await wait(3300); });
    // In the third cycle, though nobody has heard it before.
    const third = Math.max(...loud.peaks.filter(({ time }) => time > begins + 2 && time < begins + 2.6).map(({ peak }) => peak)), before = late();
    const bar = Math.ceil(engine.clock.asked()) + 1;
    await engine.play(next, { at: bar });
    await wait(500);
    const waiting = late();
    await engine.play(sudden);
    await wait(2600);
    const after = late();
    engine.stop();
    return { third, before, waiting, after };
  });
  check("an instrument that comes in later is there by then, and so is the next piece's", r.third > 0.05 && r.before.length === 0 && r.waiting.length === 0, JSON.stringify([+r.third.toFixed(3), r.before, r.waiting]));
  check("a sound that comes too late is named, once", JSON.stringify(r.after) === '["sudden"]', JSON.stringify(r.after));
  await slow.close();
}

// ------------------------------------------------------- rooms and echoes
// Without the limiter, which gives everything out a little later.
const bare = await open("?bare");
r = await bare.evaluate(async () => {
  await quiet();
  const render = async (code, to = 2) => engine.render(await pieceOf(`setcps(0.5)\n${code}`), { from: 0, to, cps: 0.5, tailSeconds: 0.5 });
  const apart = (x, y) => { const [a, b] = [x, y].map((buffer) => buffer.getChannelData(0)); let most = 0; for (let i = 0; i < a.length; i++) most = Math.max(most, Math.abs(a[i] - b[i])); return most; };
  /** Where one sample is far from the last, and those around are not far from each other. */
  const jumps = (buffer) => [0, 1].reduce((n, c) => { const d = buffer.getChannelData(c); for (let i = 2; i < d.length - 1; i++) { const step = Math.abs(d[i] - d[i - 1]); if (step > 0.01 && step > 6 * Math.max(Math.abs(d[i - 1] - d[i - 2]), Math.abs(d[i + 1] - d[i]))) n++; } return n; }, 0);
  const two = (orbit) => `stack(note("a4").s("<square ~>").decay(.03).sustain(0).room(1).roomsize(9), note("e4").s("<~ square>").decay(.03).sustain(0).room(1).roomsize(1)${orbit})`;
  const one = await render(two("")), own = await render(two(".orbit(2)"));
  const often = await render('stack(note("c4*2").s("sine").room(.8).roomsize(6).decay(.1).sustain(0), note("e4*3").s("sine").room(.8).roomsize(2).decay(.1).sustain(0))', 4);
  // A size that is another one for every note: how many rooms are there at a time?
  let there = 0, most = 0;
  const { connect, disconnect } = AudioNode.prototype;
  ConvolverNode.prototype.connect = function (...to) { most = Math.max(most, ++there); return connect.apply(this, to); };
  ConvolverNode.prototype.disconnect = function (...from) { there--; return disconnect.apply(this, from); };
  const many = await render('note("a4*16").s("sine").decay(.05).sustain(0).room(.5).roomsize(sine.range(.5, 9).slow(4))', 4);
  delete ConvolverNode.prototype.connect; delete ConvolverNode.prototype.disconnect;
  // Eight sizes one after the other, and only two of them ring at a time.
  const turns = 'note("a5*4").s("square").decay(.03).sustain(0).room(1).roomsize("<[.12 .2 .3 .4] [.5 .6 .25 .16]>")', inTurn = await render(turns, 4), alone = await render(`${turns}.orbit("<[2 3 4 5] [6 7 8 9]>")`, 4);
  // Numbers that are exact in 32 bits: those superdough takes for no change.
  const asked = [0.25, 0.125, 0.25, 0.375, 0.125, 0.25, 0.375, 0.25], echo = (await render(`s("square*4").note("a4").decay(.01).sustain(0).delay(.8).delayfeedback(0.01).delaytime("<${asked.join(" ")}>*4")`)).getChannelData(0);
  const came = asked.map((_, note) => { const from = note * 24000 + 2400; for (let i = from; i < from + 20000; i++) if (Math.abs(echo[i]) > 0.01) return Math.round((i - note * 24000) / 48) / 1000; return 0; });
  return { apart: apart(one, own), turns: apart(inTurn, alone), tail: levels(one, 1.5, 1.9), jumps: jumps(often), most, may: navigator.hardwareConcurrency <= 4 ? 2 : 4, many: levels(many, 7.6, 7.9), asked, came };
});
check("two rooms on one orbit ring as if each had its own", r.apart < 1e-3 && r.tail > 0.005 && r.jumps === 0, `${r.apart.toExponential(1)} apart, ${r.jumps} jumps`);
check("a room of another size for every note does not pile them up", r.most === r.may && r.many > 1e-3, `${r.most} at a time`);
// With four cores or fewer there are two rooms at a time, and a third size takes the nearest of them.
check("a file, whose notes are given ahead, counts the rooms that ring and not those that are there", r.may < 4 || r.turns < 1e-3, `${r.turns.toExponential(1)} apart, with ${r.may} rooms`);
check("an echo comes after the time that its own note asks for", r.came.every((s, i) => near(s, r.asked[i], 0.002)), r.came.join(" "));
await bare.close();

// ----------------------------------------------------- what does not come
{
  const other = await open("?bare");
  /** A second of a sine, as a WAV file. */
  const wav = (hertz, wave = Math.sin) => { const rate = 44100, bytes = Buffer.alloc(44 + 2 * rate); bytes.write("RIFF", 0); bytes.writeUInt32LE(36 + 2 * rate, 4); bytes.write("WAVEfmt ", 8); [16, 1 | (1 << 16), rate, 2 * rate, 2 | (16 << 16)].forEach((x, i) => bytes.writeUInt32LE(x, 16 + 4 * i)); bytes.write("data", 36); bytes.writeUInt32LE(2 * rate, 40); for (let i = 0; i < rate; i++) bytes.writeInt16LE(Math.round(20000 * wave((2 * Math.PI * hertz * i) / rate)), 44 + 2 * i); return bytes; };
  const zone = (low, high, pitch, file) => `{keyRangeLow:${low},keyRangeHigh:${high},originalPitch:${pitch},loopStart:0,loopEnd:0,coarseTune:0,fineTune:0,sampleRate:44100,file:'${file.toString("base64")}'}`;
  // As the file of the vibraphone is: from D6 up a few bytes that nobody can read, and a good one behind them. And a pitch that is a sum.
  const font = `var _tone_0110={zones:[${[zone(0, 84, "7000-100", wav(440)), zone(84, 108, 9600, Buffer.alloc(225, 7)), zone(90, 96, 8100, wav(880))].join(",")}]};`;
  await other.route(/webaudiofontdata|raw\.githubusercontent/, (route) => {
    const url = route.request().url(), headers = { "access-control-allow-origin": "*" };
    if (/0040_/.test(url)) return route.fulfill({ headers, contentType: "text/javascript", body: `var _tone_0040={zones:[${zone(0, 108, 6900, wav(440, Math.cos))}]};` });
    if (/_sf2_file/.test(url)) return route.fulfill({ headers, contentType: "text/javascript", body: font });
    return /hall|tone/.test(url) ? route.fulfill({ headers, contentType: "audio/wav", body: wav(220) }) : route.fulfill({ headers, status: 404, body: "no" });
  });
  r = await other.evaluate(async () => {
    const at = "https://raw.githubusercontent.com/test/", own = `samples({ tone: '${at}tone.wav', hall: '${at}hall.wav', gone: '${at}gone.wav' })\nsetcps(1)\n`;
    const render = async (code) => engine.render(await pieceOf(code), { from: 0, to: 1, tailSeconds: 1, cps: 1 });
    /** From one rise through zero to another, within a tenth of a second: high up a recording is over soon. */
    const hertz = (buffer) => { const data = buffer.getChannelData(0).subarray(2400, 7200), ups = []; for (let i = 1; i < data.length; i++) if (data[i - 1] < 0 && data[i] >= 0) ups.push(i - data[i] / (data[i] - data[i - 1])); return ((ups.length - 1) * 48000) / (ups.at(-1) - ups[0]); };
    const keys = {};
    for (const key of ["a3", "a4", "d6", "c8"]) { const buffer = await render(`setcps(1)\nnote("${key}").s("gm_vibraphone")`); keys[key] = [levels(buffer, 0.05, 0.15) > 0.03, Math.round(hertz(buffer))]; }
    // At round times, where a sample and the beginning of a note meet: the first sound after silence.
    const first = [];
    for (const [code, sampleRate] of [["a4*8", 44100], ["a4*8", 48000], ["a4*5", 44100], ["a4*12", 48000]]) {
      const d = (await engine.render(await pieceOf(`setcps(.6)\nnote("${code}").s("gm_epiano1").clip(.3)`), { from: 0, to: 6, cps: 0.6, sampleRate })).getChannelData(0);
      for (let i = 0, silent = 0; i < d.length; i++) { if (Math.abs(d[i]) < 1e-5) silent++; else { if (silent > 200) first.push(Math.abs(d[i])); silent = 0; } }
    }
    const same = (x, y) => { const [a, b] = [x, y].map((buffer) => buffer.getChannelData(0)); let most = 0; for (let i = 0; i < a.length; i++) most = Math.max(most, Math.abs(a[i] - b[i])); return most; };
    const dry = await render(`${own}s("tone")`), gone = await render(`${own}s("tone").room(.8).ir("gone")`), hall = await render(`${own}s("tone").room(.8).ir("hall")`), nobody = await render(`${own}s("tone").room(.8).ir("nobody")`);
    const holed = await render(`${own}stack(s("gone*4"), s("tone"))`);
    engine.sounds.register("never", { play: () => new Promise(() => {}) });
    const began = performance.now(), waited = await render(`${own}stack(s("never*4"), s("tone"))`), ms = performance.now() - began;
    return { keys, first: Math.max(...first), notes: first.length, level: levels(dry, 0, 0.9), gone: same(dry, gone), nobody: same(dry, nobody), hall: levels(hall, 1.2, 1.8), after: levels(dry, 1.2, 1.8), holed: same(dry, holed), waited: same(dry, waited), ms, told: events.filter(([what]) => what === "problem").map(String) };
  });
  check("every key of a soundfont has a sound at its pitch, also where its recording is broken or missing", Object.entries({ a3: 220, a4: 440, d6: 1174.7, c8: 4186 }).every(([key, hz]) => r.keys[key][0] && near(r.keys[key][1] / hz, 1, 0.003)), JSON.stringify(r.keys));
  check("a note of a soundfont begins with its envelope, not with a sample at full height", r.first < 0.02 && r.notes > 150, `${r.first.toFixed(4)} at most, in ${r.notes} notes`);
  check("a room that does not come leaves the part dry, and the page is told", r.level > 0.1 && r.gone < 1e-6 && r.nobody < 1e-6 && r.hall > 0.001 && r.after < 1e-5 && r.told.some((e) => /404/.test(e)) && r.told.some((e) => /no such room/.test(e)), JSON.stringify([r.gone, r.nobody, r.hall, r.after, r.told]));
  check("a rendering ends without what does not come, and with all the rest", r.holed < 1e-6 && r.waited < 1e-6 && r.ms < 14_000, `${r.ms.toFixed(0)} ms for a sound that never begins`);
  await other.close();
}

// ---------------------------------------------------------------- pictures
r = await tab.evaluate(async () => {
  await quiet();
  const code = 'setcps(1)\nstack(\n  s("sawtooth*4").note("c3").gain(slider(0.8, 0, 1))._scope(),\n  note("<c5 e5>*4").s("triangle").gain(.3).pianoroll()\n)', hands = [];
  const editor = (window.editor = await engine.editor(document.getElementById("code"), { code, onChange: (_, byHand) => hands.push(byHand), onEvaluate: () => (window.evaluated = (window.evaluated ?? 0) + 1), onStop: () => (window.stopped = true) }));
  const piece = await pieceOf(code);
  await engine.play(piece);
  editor.show(piece);
  await wait(1200);
  const painted = (canvas) => { const { data } = canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height); let count = 0; for (let i = 3; i < data.length; i += 4) if (data[i]) count++; return count; };
  const lit = () => document.querySelectorAll(".cm-content [style*=outline]").length;
  const out = { lit: lit(), scope: painted(document.querySelector(".cm-content canvas")), roll: painted(document.getElementById("test-canvas")) };
  const slider = document.querySelector(".cm-slider input");
  slider.value = "0.1";
  slider.dispatchEvent(new Event("input"));
  await wait(50);
  Object.assign(out, { line: editor.code.split("\n")[2], gain: piece.notes(0, 0.2).notes[0].gain });
  editor.code = code;
  out.hands = hands;
  engine.stop();
  await wait(100);
  return { ...out, dark: lit() };
});
check("the code lights up while it sounds, and not after", r.lit > 3 && r.dark === 0, `${r.lit} places`);
check("a scope in the text and a piano roll behind it draw", r.scope > 500 && r.roll > 5000);
check("a slider changes the sound and the text", r.gain === 0.1 && r.line.includes("slider(0.1, 0, 1)") && r.hands.join() === "true,false");
await tab.click(".cm-content");
await tab.keyboard.press("Control+Enter");
await tab.keyboard.press("Control+.");
check("the editor's keys", await tab.evaluate(() => window.evaluated === 1 && window.stopped));

r = await tab.evaluate(async () => {
  await quiet();
  const frames = () => new Promise((resolve) => { let count = 0; const until = performance.now() + 500, next = () => (count++, performance.now() < until ? requestAnimationFrame(next) : resolve(count)); requestAnimationFrame(next); });
  const pixels = () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(async () => { const bitmap = await createImageBitmap(document.getElementById("hydra-canvas")), own = new OffscreenCanvas(8, 8).getContext("2d"); own.drawImage(bitmap, 0, 0, 8, 8); resolve(own.getImageData(0, 0, 8, 8).data.reduce((sum, x) => sum + x, 0)); })));
  const shader = await pieceOf('await initHydra()\nosc(10, 0.1, () => 1 + H("1 ~")()).color(1, .5, .2).out()\ns("hh*8").speed(1.5)');
  await engine.play(shader);
  await frames();
  const out = { running: !!document.getElementById("hydra-canvas"), pixels: await pixels(), speed: typeof window.speed };
  // The same start again: Hydra goes on, and its names are its own.
  await engine.play(await pieceOf('await initHydra()\nnoise(3).out()\ns("hh*8")'));
  await engine.play(await pieceOf('s("bd").speed(2).shape(.2)'));
  await wait(300);
  return { ...out, gone: !document.getElementById("hydra-canvas"), names: [typeof window.speed, typeof window.shape, window.shape === undefined], events: events.map(String) };
});
check("Hydra runs beside the music, and stops with its piece", r.running && r.gone && r.speed === "number" && r.names[0] === "function" && r.events.every((e) => e.startsWith("playing")), `${JSON.stringify(r)}`);

// ------------------------------------------------------------ rarer things
r = await tab.evaluate(async () => {
  await quiet();
  const midi = await engine.evaluate('note("c4").s("sine").midichan(1)'), sf2 = await engine.evaluate("typeof loadSoundfont + typeof soundfontList; silence"), both = await engine.evaluate('[typeof midin, typeof midikeys, typeof note("c").midi, typeof loadSoundfont].join()\nsilence');
  return { midi: midi.ok, sf2: sf2.ok, both: both.ok, names: [typeof window.midin, typeof Pattern.prototype.midi] };
});
check("MIDI and sf2 are there for code that names them", r.midi && r.sf2 && r.both && r.names[1] === "function", r.names.join());

{
  // A piece may bring its own recordings under the names of ours: here a hat, called bd.
  const other = await open();
  r = await other.evaluate(async () => {
    const { packs } = { packs: soundMap.get().hh.data.samples }, first = async (code) => { const piece = await pieceOf(code); await engine.sounds.load(piece, 0, 1); return Array.from((await engine.render(piece, { from: 0, to: 1, cps: 1, tailSeconds: 0 })).getChannelData(0).subarray(0, 4000)); };
    const kick = await first('s("bd")'), hat = await first('s("hh")'), own = await first(`samples({ bd: '${packs[0]}' })\ns("bd")`), again = await first('s("bd").bank("RolandTR909")');
    const apart = (a, b) => Math.max(...a.map((x, i) => Math.abs(x - b[i])));
    return { kick: apart(own, kick), hat: apart(own, hat), others: apart(again, kick) };
  });
  check("a recording that a piece brings under a name of ours is rendered too", r.hat < 1e-3 && r.kick > 0.05 && r.others > 0.05, JSON.stringify(r));
  await other.close();
}

for (const worklets of ["blob:", "data:"]) {
  const other = await open(`?worklets=${worklets}`);
  const level = await other.evaluate(async () => { const { peaks } = await hear(async () => { await engine.play(await pieceOf('note("c3").s("supersaw")')); await wait(900); }); return Math.max(...peaks.map(({ peak }) => peak)); });
  check(`worklet sounds where only ${worklets} is allowed`, level > 0.02, level.toFixed(2));
  await other.close();
}

// The refusal of the address that is not allowed is not a fault: the other one is tried.
const real = errors.filter((text) => !/data:text\/javascript|worklet/i.test(text));
check("nothing else went wrong", real.length === 0, real.slice(0, 3).join(" | "));
await browser.close();
server.close();
console.log(failed ? `${failed} failed (${BROWSER})` : `all passed (${BROWSER})`);
process.exit(failed ? 1 : 0);
