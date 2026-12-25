// The recorded instruments in patterns, and what one can keep of a pattern, in a real browser: measured, for nobody listens.
//
//   node scripts/verify-keep.mjs              # BROWSER=webkit for Safari's engine
//
// The recordings come from worker/static/recordings (scripts/recordings/files.mjs), not from the network. Without
// them the checks that need them are skipped, and said to be.
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "vite";
import { viteSingleFile } from "vite-plugin-singlefile";
import { BROWSER, engine as browserType } from "./lib/engine.mjs";
import { strudel } from "./lib/strudel.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), ".."), RECORDINGS = join(root, "worker/static/recordings/1");
let failed = 0;
const check = (name, ok, said = "") => { console.log(`${ok ? "✓" : "✗"} ${name}${said === "" ? "" : ` — ${said}`}`); if (!ok) failed++; };

const out = mkdtempSync(join(tmpdir(), "keep-"));
await build({ configFile: false, logLevel: "error", root: join(root, "dev"), plugins: [strudel(root), viteSingleFile()], build: { target: "es2022", outDir: out, emptyOutDir: true, rollupOptions: { input: join(root, "dev/keep.html") } } });
const page = readFileSync(join(out, "keep.html"), "utf8");
rmSync(out, { recursive: true });

const browser = await browserType.launch({ args: ["--autoplay-policy=no-user-gesture-required"] });
const real = existsSync(join(RECORDINGS, "violin-arco-mf-76.mp3"));

/** A page with the engine. `has` says which recordings there are, `slow` how many milliseconds each takes, or that one. */
async function open({ has = () => true, slow = 0 } = {}) {
  const tab = await browser.newPage(), errors = [];
  tab.on("pageerror", (error) => errors.push(String(error)));
  tab.on("console", (message) => { if (/^rendered again/.test(message.text())) console.log(`- ${message.text()}`); });
  await tab.route("https://keep.test/", (route) => route.fulfill({ contentType: "text/html", body: page }));
  await tab.route("https://music-studio.linxule.com/recordings/1/*", async (route) => {
    const name = route.request().url().split("/").pop(), headers = { "access-control-allow-origin": "*" };
    const takes = typeof slow === "function" ? slow(name) : slow;
    if (takes) await new Promise((resolve) => setTimeout(resolve, takes));
    await route.fulfill(has(name) && existsSync(join(RECORDINGS, name)) ? { body: readFileSync(join(RECORDINGS, name)), contentType: "audio/mpeg", headers } : { status: 404, body: "", headers }).catch(() => {});
  });
  await tab.goto("https://keep.test/");
  await tab.waitForFunction(() => globalThis.engine, null, { timeout: 30_000 });
  await tab.click("button");
  await tab.evaluate((webkit) => {
    Object.assign(globalThis, {
      evaluated: async (code) => { const it = await engine.evaluate(code); if (!it.ok) throw new Error(it.problem.message); return it.piece; },
      /** As it comes, without the level of the piece. */
      rendered: async (code, options = {}) => engine.render(await evaluated(code), { from: 0, to: 1, level: 1, ...options }),
      /** Decibels of a stretch in seconds. */
      level: (data, from, to, rate = 48_000) => { let sum = 0; const [a, b] = [Math.round(from * rate), Math.round(to * rate)]; for (let i = a; i < b; i++) sum += (data[i] ?? 0) ** 2; return 10 * Math.log10(sum / (b - a) + 1e-12); },
      /** Cents by which it is off from a MIDI pitch, by the lag at which it is most like itself. */
      cents: (data, at, midi, rate = 48_000) => {
        const hz = 440 * 2 ** ((midi - 69) / 12), first = Math.round(at * rate), size = Math.round(Math.max(0.05, 12 / hz) * rate);
        let [best, off] = [-1, 0];
        for (let c = -150; c <= 150; c += 2) {
          const lag = (5 * rate) / (hz * 2 ** (c / 1200)), whole = Math.floor(lag), part = lag - whole;
          let [both, a2, b2] = [0, 1e-12, 1e-12];
          for (let i = first; i < first + size; i++) { const b = data[i + whole] * (1 - part) + data[i + whole + 1] * part; both += data[i] * b; a2 += data[i] ** 2; b2 += b * b; }
          const like = both / Math.sqrt(a2 * b2);
          if (like > best) [best, off] = [like, c];
        }
        return off;
      },
      /** All that a node gives, until it is stopped. The tape counts for itself: Chromium leaves `currentFrame` as it was for a block when the page is just connecting something, and is right again after it. That may be its very first one. */
      recorder: async (from) => {
        const { audio } = engine, module = "registerProcessor('tape', class extends AudioWorkletProcessor { process([[x]]) { this.at = Math.max(currentFrame, (this.at ?? -128) + 128); this.port.postMessage([this.at, x ? x.slice() : new Float32Array(128)]); return true; } })";
        if (!globalThis.taping) await (globalThis.taping = audio.audioWorklet.addModule(`data:text/javascript,${encodeURIComponent(module)}`));
        const node = new AudioWorkletNode(audio, "tape"), blocks = [];
        node.port.onmessage = ({ data }) => blocks.push(data);
        from?.connect(node); node.connect(audio.destination);
        return { node, stop: () => { const start = blocks[0][0], data = new Float32Array(blocks.at(-1)[0] - start + 128); for (const [at, block] of blocks) data.set(block, at - start); node.disconnect(); return { data, rate: audio.sampleRate }; } };
      },
      /**
       * How far apart two renderings of the same notes are, in decibels. WebKit's garbage collector takes the lock of each source it looks at, and a source that is due
       * for its next 128 samples just then is silent for as long and late from there on. That is not ours, and hardly ever happens twice: what is ours is there again.
       */
      alike: async (measure) => { const apart = await measure(); if (apart < -60 || !webkit) return apart; const again = await measure(); console.log(`rendered again: ${Math.round(apart)} dB apart, then ${Math.round(again)}`); return Math.min(apart, again); },
      wav: (file) => { const v = new DataView(file.buffer, file.byteOffset), frames = (file.byteLength - 44) / 4, data = new Float32Array(frames); for (let i = 0; i < frames; i++) data[i] = v.getInt16(44 + 4 * i, true) / 32768; return { data, rate: v.getUint32(24, true), channels: v.getUint16(22, true) }; },
    });
  }, BROWSER === "webkit");
  return { tab, errors };
}

const { tab, errors } = await open();

if (!real) console.log("- the recorded instruments: skipped, worker/static/recordings/1 is not here (scripts/recordings/files.mjs)");
else {
  console.log("── The recorded instruments");
  const same = await tab.evaluate(async () => {
    const { Samples, RECORDED_ONLY, loadAll, strike, ceiling, chair } = sheet;
    const cases = { "a tune": ["violin", 40, "d4 [f4 a4] d5 ~ a4*8 g4@3 f4", 2], "32 to a cycle": ["flute", 73, "c5*32", 1], "eight seconds": ["cello", 42, "c2/4", 4], "chords": ["horn", 60, "[c4,e4,g4] [f4,a4,c5]", 1], "struck": ["studio_marimba", 12, "c4 e4 g4 c5", 1] };
    const found = {};
    for (const [name, [sound, program, notes, cycles]] of Object.entries(cases)) found[name] = await alike(async () => {
      const piece = await evaluated(`setcps(0.5); note("${notes}").s("${sound}")`), theirs = await engine.render(piece, { from: 0, to: cycles, tailSeconds: 1, level: 1 });
      // The same notes, by the sheet player's one way to play them. Strudel's gain is 0.8 when nobody says anything.
      const lead = 0.25, ctx = new OfflineAudioContext(2, theirs.length + (lead + 0.05) * 48_000, 48_000), top = ceiling(ctx), samples = new Samples(() => ctx, RECORDED_ONLY), all = piece.notes(0, cycles).notes.map((n) => ({ program, pitch: n.pitch, at: n.from / 0.5, hold: (n.to - n.from) / 0.5 }));
      await loadAll(samples, all);
      // On the same chair, as loud as in the middle.
      const gain = ctx.createGain(); gain.gain.value = 0.8 * Math.SQRT2; gain.connect(chair(ctx, { violin: -0.42, flute: 0.22, cello: 0.42, horn: -0.35 }[sound] ?? 0, top.input));
      for (const n of all) strike(ctx, gain, samples.get(program, n.pitch), { pitch: n.pitch, hold: n.hold, release: 0.5, gain: 1, fades: 1 }, lead + n.at);
      const [a, b] = [theirs.getChannelData(0), (await ctx.startRendering()).getChannelData(0).subarray(Math.round((lead + top.late) * 48_000))];
      let [off, all2] = [0, 0]; for (let i = 0; i < a.length; i++) { off += (a[i] - b[i]) ** 2; all2 += b[i] ** 2; }
      return Math.round(10 * Math.log10(off / all2));
    });
    return found;
  });
  for (const [name, decibels] of Object.entries(same)) check(`${name}: the same through Strudel as in sheet music`, decibels < -60, `differs by ${decibels} dB`);

  const played = await tab.evaluate(async () => {
    const data = async (code, options) => (await rendered(`setcps(0.5); ${code}`, options)).getChannelData(0);
    const plain = await data('note("a4").s("violin")'), shaken = await data('note("a4").s("violin").vib(5).vibmod(1)'), slid = await data('note("a4").s("violin").penv(12).pattack(0.001).pdecay(1).psustain(0).panchor(0)');
    const [soft, loud] = [await data('note("a4").s("trumpet").gain(.2)'), await data('note("a4").s("trumpet").gain(1.6)')];
    /** How much of it lies above 3 kHz. */
    const bright = (x) => { let high = x.slice(24_000, 72_000); const k = Math.exp((-2 * Math.PI * 3000) / 48_000); for (let pass = 0; pass < 4; pass++) { let [y, before] = [0, 0]; high = high.map((v) => { y = k * (y + v - before); before = v; return y; }); } return level(high, 0.1, 1) - level(x, 0.6, 1.5); };
    const off = (x) => Array.from({ length: 24 }, (_, i) => cents(x, 0.5 + i * 0.02, 69));
    const low = await data('note("c3").s("violin")');
    return {
      plain: Math.max(...off(plain).map(Math.abs)), shaken: [Math.min(...off(shaken)), Math.max(...off(shaken))],
      slid: [0.25, 0.5, 0.75].map((t) => cents(slid, t, 69 + 12 * (1 - t - 0.04))), later: cents(slid, 1.4, 69),
      bright: bright(loud) - bright(soft), low: [level(low, 0.2, 1.8), cents(low, 1, 48)],
      let: { usual: [level(plain, 1.9, 2), level(plain, 2.2, 2.4)], long: level(await data('note("a4").s("violin").release(2)', { tailSeconds: 3 }), 2.8, 3.2), swell: await data('note("a4").s("violin").attack(1)').then((x) => [level(x, 0.05, 0.15), level(x, 1.1, 1.4)]) },
      problems,
    };
  });
  check("in tune", played.plain <= 20, `within ${played.plain} cents`);
  check(".vib() shakes it as far as it is told", played.shaken[0] < -70 && played.shaken[1] > 70, played.shaken.join(" to "));
  check(".penv() slides it", played.slid.every((c) => Math.abs(c) < 25) && Math.abs(played.later) < 20, `${played.slid.join(", ")} cents from where it should be, ${played.later} after`);
  check("a loud note is a brighter one, not only louder", played.bright > 3, `${played.bright.toFixed(1)} dB more above 3 kHz`);
  check("a note below the instrument is played by Strudel's", played.low[0] > -45 && Math.abs(played.low[1]) < 30, played.low.map(Math.round).join(" dB, "));
  check("it stops soon after its time, and later or slower where it is told to", played.let.usual[1] < -80 && played.let.long > played.let.usual[0] - 20 && played.let.swell[0] < played.let.swell[1] - 12, JSON.stringify(played.let, (_, x) => (typeof x === "number" ? Math.round(x) : x)));
  check("nothing is missing and nothing failed", played.problems.length === 0, played.problems.join("; "));

  // What Strudel does to a sample. The same notes without it are what they are measured against.
  const parts = await tab.evaluate(async () => {
    const data = async (code, options) => (await rendered(`setcps(0.5); ${code}`, options)).getChannelData(0), like = (a, b, from, to) => { let [off, all] = [0, 1e-12]; for (let i = Math.round(from * 48_000); i < to * 48_000; i++) { off += (a[i] - b[i]) ** 2; all += b[i] ** 2; } return 10 * Math.log10(off / all + 1e-12); };
    const plain = await data('note("c5").s("marimba").bank("studio")'), bow = await data('note("a3").s("cello")');
    const back = await data('note("c5*4").s("marimba").bank("studio").speed(-1)'), first = 'note("a2 ~").s("cello").clip(2)', second = 'note("~ e4").s("cello")', two = (more) => data(`stack(${first}${more}, ${second}${more})`);
    const [alone, both, cut, group, chord] = [await data(second), await two(""), await two(".cut(1)"), await data(`stack(${first}.cut(1), ${second}.cut(2))`), await alike(async () => like(await data('note("[a2,e3,a3]").s("cello").scut(1)'), await data('note("[a2,e3,a3]").s("cello")'), 0.1, 1.9))];
    return {
      octave: [cents(await data('note("a3").s("cello").speed(2)'), 0.5, 69), cents(await data('note("a3").s("cello").speed(.5)'), 0.5, 45)], still: level(await data('note("a3").s("cello").speed(0)'), 0, 1.9),
      back: [level(back, 0, 0.1) - level(back, 0.4, 0.5), cents(back, 0.3, 72)], begin: [level(await data('note("c5").s("marimba").bank("studio").begin(.3)'), 0, 0.1) - level(plain, 0, 0.1), cents(await data('note("a3").s("cello").begin(.5)'), 0.5, 57)],
      end: [level(await data('note("a3").s("cello").end(.1)'), 0.1, 0.2) - level(bow, 0.1, 0.2), level(await data('note("a3").s("cello").end(.1)'), 1.2, 1.8)], nothing: level(await data('note("a3").s("cello").begin(.6).end(.4)'), 0, 1.9),
      cut: like(cut, alone, 1.05, 1.9), uncut: like(both, alone, 1.05, 1.9), group: like(group, both, 1.05, 1.9), before: like(cut, both, 0, 0.9), chord,
      chopped: await data('note("a3").s("cello").chop(4)').then((x) => [level(x, 0.1, 1.9) - level(bow, 0.1, 1.9), cents(x, 0.6, 57)]), problems,
    };
  });
  check(".speed() plays it faster and higher, slower and lower, and not at all", parts.octave.every((c) => Math.abs(c) < 20) && parts.still < -100, `${parts.octave.join(" and ")} cents off, ${Math.round(parts.still)} dB`);
  check("and backwards, so that the note ends with its attack", parts.back[0] < -10 && Math.abs(parts.back[1]) < 30, `it begins ${Math.round(parts.back[0])} dB under its end`);
  check(".begin() and .end() take a part of it, and .chop() all of its parts", parts.begin[0] < -6 && Math.abs(parts.begin[1]) < 20 && Math.abs(parts.end[0]) < 1 && parts.end[1] < -70 && parts.nothing < -100 && Math.abs(parts.chopped[0]) < 3 && Math.abs(parts.chopped[1]) < 20, JSON.stringify(parts, (_, x) => (typeof x === "number" ? Math.round(x) : x)));
  check(".cut() ends the one before, in its own group and not in another; .scut() leaves a chord whole", parts.cut < -60 && parts.uncut > -10 && parts.group < -60 && parts.before < -60 && parts.chord < -60, [parts.cut, parts.uncut, parts.group, parts.before, parts.chord].map(Math.round).join(", "));

  const seats = await tab.evaluate(async () => {
    const sides = async (code) => { const x = await rendered(`setcps(0.5); ${code}`), [l, r] = [level(x.getChannelData(0), 0.2, 1.8), level(x.getChannelData(1), 0.2, 1.8)]; return { leans: r - l, all: 10 * Math.log10(10 ** (l / 10) + 10 ** (r / 10)) }; };
    const at = async (code) => (await sides(code)).leans;
    const seated = await sides('note("a4").s("violin")'), middle = await sides('note("a4").s("violin").pan(.5)');
    return {
      violin: seated.leans, cello: await at('note("a3").s("cello")'), piano: await at('note("a3").s("piano").bank("studio")'), middle: middle.leans,
      right: await at('note("a4").s("violin").pan(1)'), jux: await at('note("a4").s("violin").jux(x => x.gain(.4))'), twin: await at('note("c3").s("violin")'),
      // Strudel's own panner takes 3 dB off a mono sound in the middle, as it does to all of its own.
      louder: seated.all - middle.all,
    };
  });
  check("each player has a chair, also for a note that Strudel's sound plays", Math.abs(seats.violin + 6.2) < 0.4 && Math.abs(seats.cello - 6.2) < 0.4 && Math.abs(seats.twin + 6.2) < 0.4 && Math.abs(seats.piano) < 0.1, JSON.stringify(seats, (_, x) => (typeof x === "number" ? +x.toFixed(1) : x)));
  check(".pan() and .jux() put them where they say, and nobody is louder for a chair", Math.abs(seats.middle) < 0.1 && seats.right > 60 && Math.abs(seats.jux + 6) < 1.5 && Math.abs(seats.louder - 3) < 0.3);

  // Where a held note goes round is looked up, not looked for (scripts/recordings/loops.py): so it must hold however a browser decodes.
  for (const rate of [48_000, 44_100]) {
    const rounds = await tab.evaluate(async (rate) => {
      const samples = new sheet.Samples(() => new OfflineAudioContext(1, 1, rate), sheet.RECORDED_ONLY), notes = [40, 41, 42, 43, 48, 56, 57, 58, 60, 64, 65, 68, 70, 71, 73].flatMap((program) => [0.25, 1, 2.2].flatMap((gain) => [43, 52, 60, 67, 74].map((pitch) => ({ program, pitch, gain }))));
      const own = [], join = []; let ms = 0; const all = new Set();
      for (const n of notes) {
        await samples.load(n.program, n.pitch, n).catch(() => {});
        const it = samples.get(n.program, n.pitch, n);
        if (!it?.held || all.has(it.buffer)) continue;
        all.add(it.buffer);
        const x = it.buffer.getChannelData(0), [from, to] = [it.held.from, it.held.to].map((s) => Math.round(s * rate)), long = to - from, w = Math.round(0.04 * rate);
        const at = (i) => { let sum = 1e-12; for (let k = 0; k < w; k++) sum += x[from + ((i + k + 2 * long) % long)] ** 2; return 10 * Math.log10(sum / w); };
        // Each moment beside the half second around it, as the ear does.
        const curve = Array.from({ length: Math.floor(long / (w / 4)) }, (_, i) => at((i * w) / 4)), n2 = curve.length, near = 25;
        const drop = curve.map((v, i) => { const around = Array.from({ length: 2 * near + 1 }, (_, k) => curve[(i - near + k + 2 * n2) % n2]).sort((a, b) => a - b); return around[near] - v; });
        const atJoin = Math.max(...drop.slice(0, 5), ...drop.slice(-11)), elsewhere = Math.max(...drop.slice(5, -11), 0);
        join.push(atJoin); own.push(atJoin - elsewhere);
        const buffer = new AudioBuffer({ length: x.length, sampleRate: rate }), t = performance.now();
        buffer.copyToChannel(x, 0); sheet.goRound(buffer, it.held); ms += performance.now() - t;
      }
      const most = (v, share) => v.sort((a, b) => a - b)[Math.floor(share * (v.length - 1))];
      return { files: join.length, middle: most(join, 0.5), tenth: most(join, 0.9), worst: most(join, 1), more: most(own, 1), ms: ms / join.length };
    }, rate);
    check(`held notes go round without a hole, decoded at ${rate} Hz`, rounds.files > 100 && rounds.tenth < 2.5 && rounds.more < 3, JSON.stringify(rounds, (_, x) => (typeof x === "number" ? +x.toFixed(2) : x)));
  }

  // A bow begins to speak before the beat: the end of a loop has the beginning of its next round in it.
  const early = await tab.evaluate(async () => {
    const piece = await evaluated('setcps(0.5); note("a4 d5 f5 e5").s("violin").clip(.6)'), round = wav((await files.toWav(engine, piece, { from: 0, to: 1, round: true })).file).data;
    const long = (await engine.render(piece, { from: 0, to: 4 })).getChannelData(0), L = round.length;
    let [off, all] = [0, 0]; for (let i = L - 4800; i < L; i++) { off += (round[i] - long[L + i]) ** 2; all += long[L + i] ** 2; }
    return [10 * Math.log10(off / all), 10 * Math.log10(all / 4800)];
  });
  check("a loop of a bowed instrument ends with the bow already on the string", early[0] < -40 && early[1] > -70, `its last tenth of a second differs by ${Math.round(early[0])} dB from the music going on, and is at ${Math.round(early[1])} dB`);

  // Heard live, with a slow network and nothing fetched before.
  const slow = await open({ slow: 120 });
  const live = await slow.tab.evaluate(async () => {
    const tape = await recorder(engine.output), piece = await evaluated('setcps(0.5); note("<[d4 f4 a4 d5] [c5 a4 f4 e4] [g4 b4 d5 g5]>").s("cello").clip(.4)');
    await engine.play(piece);
    await new Promise((resolve) => setTimeout(resolve, 7000));
    engine.stop();
    const { data, rate } = tape.stop(), pitches = piece.notes(0, 3).notes.map((n) => n.pitch);
    // The first note is where the tape first is not silent; all others are half a second apart.
    const first = data.findIndex((x) => Math.abs(x) > 0.01) / rate;
    return pitches.map((midi, i) => { const at = first + i * 0.5 + 0.08; return [level(data, at, at + 0.1, rate), cents(data, at, midi, rate)]; });
  });
  check("live, each note is there on its beat the first time round, though every file takes 120 ms", live.every(([decibels, off]) => decibels > -45 && Math.abs(off) < 40), live.map(([d, c]) => `${Math.round(d)}/${c}`).join(" "));
  await slow.tab.close();

  const saved = await tab.evaluate(async () => {
    const { Player, Samples, ceiling, font, piece, render } = sheet, it = piece("X:1\nL:1/4\nQ:1/4=60\nK:C\nV:1\n%%MIDI program 0\nA z A z|\nV:2\n%%MIDI program 40\nz A z A|\n");
    const samples = new Samples(() => engine.audio, font), file = await render(it, samples, { room: false }), tape = await recorder();
    let out; const player = new Player({ context: () => engine.audio, output: (ctx) => (out ??= (() => { const { input, output } = ceiling(ctx); output.connect(tape.node); return input; })()), samples, on: () => {} });
    player.load?.(it); await player.play();
    await new Promise((resolve) => setTimeout(resolve, 5200));
    player.pause(); player.dispose();
    const { data, rate } = tape.stop(), first = data.findIndex((x) => Math.abs(x) > 0.003) / rate, x = file.getChannelData(0), start = x.findIndex((v) => Math.abs(v) > 0.003) / file.sampleRate;
    const balance = (d, from, r) => level(d, from + 0.1, from + 0.9, r) - level(d, from + 1.1, from + 1.9, r);
    return [balance(data, first, rate), balance(x, start, file.sampleRate)];
  });
  check("a saved score has the balance that was heard: piano against violin", Math.abs(saved[0] - saved[1]) < 0.5, `${saved.map((x) => x.toFixed(1)).join(" dB live, ")} dB in the file`);

  // The browser's limiter is shut when a context begins, and the level of a piece is found before it is heard (src/sound/level.ts).
  const loud = await tab.evaluate(async () => {
    const { Samples, ceiling, font, levelOf, loudnessOf, piece, render, weighed } = sheet, samples = new Samples(() => new OfflineAudioContext(2, 1, 44_100), font), D = (x) => 20 * Math.log10(x);
    const abc = (music, program = 40) => piece(`X:1\nL:1/4\nM:4/4\nQ:1/4=60\nK:C\n%%MIDI program ${program}\n${music}|\n`), at = (b, from, to) => level(b.getChannelData(0), from, to, b.sampleRate);
    const first = async (it, more = {}) => { const b = await render(it, samples, { room: false, ...more }); return [[0, 0.02], [0.02, 0.06], [0.06, 0.2]].map(([from, to]) => at(b, from, to) - at(b, 4 + from, 4 + to)); };
    // Live there is no time to wait: a graph that has just been made, and the note at once.
    const context = new OfflineAudioContext(1, 4 * 48_000, 48_000), into = ceiling(context).input;
    for (const when of [0.005, 3.005]) { const o = context.createOscillator(), g = context.createGain(); g.gain.value = 0.3; o.frequency.value = 440; o.connect(g).connect(into); o.start(when); o.stop(when + 0.5); }
    const live = await context.startRendering(), scales = { "a violin, f and ffff": ["!f!G A B c|!ffff!G A B c", 40], "low brass, p and fff": ["!p!C D E F|!fff!C D E F", 57], "chords, mf and ffff": ["!mf![CEGc] [CFAc]|!ffff![CEGc] [CFAc]", 68] };
    const found = {};
    for (const [name, [music, program]] of Object.entries(scales)) {
      const it = abc(music, program), half = it.seconds / 2, bare = await render(it, samples, { room: false, limit: false }), made = await render(it, samples, { room: false, level: levelOf(it) }), far = (b) => at(b, half + 0.2, 2 * half - 0.2) - at(b, 0.2, half - 0.2);
      const heard = weighed(made);
      found[name] = { bare: far(bare), made: far(made), lufs: heard.integrated, peak: heard.truePeak, off: loudnessOf(it).whole - weighed(await render(it, samples, { limit: false })).integrated };
    }
    // Nothing comes before the first sound: neither the silence that opened the limiter, nor what it takes to look ahead.
    const begins = async (buffer) => { const x = (await buffer).getChannelData(0); return (1000 * x.findIndex((v) => Math.abs(v) > 1e-4)) / (await buffer).sampleRate; };
    const late = [await begins(render(abc("C z z z", 0), samples, { room: false })), await begins(render(abc("C z z z", 0), samples, { room: false, limit: false })), await begins(rendered('s("sbd")', { tailSeconds: 0 }))];
    // A drum is weighed by itself, and one that is alone gets what it may.
    return { late, first: [await first(abc("C z z z|C z z z", 0)), await first(abc("G z z z|G z z z"))].flat(), live: [[0, 0.02], [0.02, 0.06], [0.06, 0.2], [0.2, 0.4]].map(([from, to]) => at(live, 0.011 + from, 0.011 + to) - at(live, 3.011 + from, 3.011 + to)), found };
  });
  check("a first note is as loud as the same note later, in a file and live", [...loud.first, ...loud.live].every((d) => Math.abs(d) < 0.2), [...loud.first, ...loud.live].map((d) => d.toFixed(2)).join(" "));
  check("nothing comes before the first sound of a file", Math.abs(loud.late[0] - loud.late[1]) < 0.1 && loud.late[2] < 1, `${loud.late.map((ms) => ms.toFixed(2)).join(", ")} ms`);
  check("very loud stays as far above loud as it was played", Object.values(loud.found).every((it) => Math.abs(it.made - it.bare) < 0.5 && it.bare > 4), JSON.stringify(loud.found, (_, x) => (typeof x === "number" ? +x.toFixed(1) : x)));
  check("a loud score comes to about -16 LUFS, found from its notes alone, and no file is above -1 dBTP", Object.values(loud.found).every((it) => it.lufs > -19.5 && it.lufs < -13.5 && it.peak < -0.95 && Math.abs(it.off) < 2.5));

  // Another piece is pressed while the first still waits for its sounds, all of which are slow.
  const two = await open({ slow: (name) => (name.startsWith("cello") ? 2500 : 20) });
  const second = await two.tab.evaluate(async () => {
    const { Player, Samples, ceiling, font, piece } = sheet, samples = new Samples(() => engine.audio, font), tape = await recorder();
    let out; const player = new Player({ context: () => engine.audio, output: (ctx) => (out ??= (() => { const { input, output } = ceiling(ctx); output.connect(tape.node); return input; })()), samples, on: () => {} });
    const notes = ["C,", "D,", "E,", "F,", "G,", "A,", "B,", "C", "D", "E", "F", "G", "A", "B", "c", "d", "e", "f"], abc = (music, program) => piece(`X:1\nL:1/8\nM:4/4\nQ:1/4=120\nK:C\n%%MIDI program ${program}\n${music}|\n`);
    player.load(abc(notes.join("") + notes.map((n) => `^${n}`).join(""), 42)); void player.play();
    await new Promise((resolve) => setTimeout(resolve, 100));
    player.pause(); player.load(abc("e2 g2 b2 e'2", 40)); const pressed = performance.now(); await player.play(); const waited = performance.now() - pressed;
    await new Promise((resolve) => setTimeout(resolve, 900)); player.pause(); player.dispose();
    const { data, rate } = tape.stop(), first = data.findIndex((x) => Math.abs(x) > 0.003) / rate;
    return [waited, cents(data, first + 0.1, 76, rate)];
  });
  check("a second piece does not wait for the first one's sounds", second[0] < 1000 && Math.abs(second[1]) < 40, `it began after ${Math.round(second[0])} ms, where each file of the first takes 2500`);
  await two.tab.close();

  const without = await open({ has: (name) => !name.startsWith("flute") });
  const twin = await without.tab.evaluate(async () => { const x = (await rendered('setcps(0.5); note("c5 e5").s("flute")')).getChannelData(0); return [level(x, 0.2, 0.8), cents(x, 0.4, 72), problems.length]; });
  check("an instrument whose files cannot be had is Strudel's", twin[0] > -45 && Math.abs(twin[1]) < 30 && !twin[2], twin.map(Math.round).join(", "));
  await without.tab.close();
}

if (real) {
  console.log("── Sheet music as a sound");
  const other = await open({ slow: 60 });
  const score = await other.tab.evaluate(async () => {
    // Two bars after a pickup, a note to a beat; written at 100, played at 120.
    const tune = "X:1\nM:4/4\nL:1/4\nQ:1/4=100\nK:C\nV:1 name=\"Violin\"\nV:2 name=\"Cello\" clef=bass\n[V:1]G|c e g e|d B G|]\n[V:2]z|C,4|G,,3|]\n", violin = [72, 76, 79, 76, 74, 71, 67, 67];
    const head = `setcps(0.5)\nawait score("duo", \`${tune}\`, { room: false })\n`, seconds = { beat: 0.5 };
    const data = async (code, options = {}) => (await rendered(code, { from: 0, to: 2, tailSeconds: 0, ...options })).getChannelData(0);
    const tuneful = (x, notes, from = 0) => Math.max(...notes.map((midi, i) => Math.abs(cents(x, from + i * seconds.beat + 0.2, midi))));
    const t = performance.now(), whole = await data(`${head}s("duo_violin").loopAt(2)`), first = performance.now() - t, u = performance.now();
    await evaluated(`${head}s("duo_violin").loopAt(2).gain(.5)`);
    const again = performance.now() - u;
    const like = (a, b) => { let [ab, aa, bb] = [0, 0, 0]; for (let i = 0; i < Math.min(a.length, b.length); i++) { ab += a[i] * b[i]; aa += a[i] ** 2; bb += b[i] ** 2; } return 10 * Math.log10(1 - ab ** 2 / (aa * bb) + 1e-15); };
    // Bars that are struck, for when a note begins: the steepest rise within 60 ms of its beat.
    const bells = await data('setcps(0.7)\nawait score("bells", `X:1\nM:4/4\nL:1/4\nQ:1/4=100\nK:C\n%%MIDI program 12\ncdef|gfed|\n`, { room: false })\ns("bells").loopAt(2)');
    const rise = (x, at) => { let [most, where] = [-1e9, 0]; for (let d = -0.06; d <= 0.06; d += 0.002) { const now = level(x, at + d, at + d + 0.005) - level(x, at + d - 0.01, at + d); if (now > most) [most, where] = [now, d]; } return where; };
    const said = async (code) => { try { await evaluated(code); return "went on"; } catch (error) { return error.message; } };
    const back = await (async () => { let it; globalThis.__facts = (x) => (it = x); await evaluated(`setcps(0.5)\n__facts(await score("duo", \`${tune}\`, { room: false }))\ns("duo")`); return it; })();
    const { sounds, begins, seconds: long } = sheet.piece(tune);
    const paper = (await sheet.render({ sounds, begins, seconds: long }, new sheet.Samples(() => new OfflineAudioContext(1, 1, 48_000), sheet.font), { room: false, rate: 1.2, sampleRate: 48_000, limit: false })).getChannelData(0).subarray(24_000);
    const both = await data(`${head}s("<duo ~>")`, { tailSeconds: 1 });
    const slow = await data(`setcps(0.4)\n${head.split("\n").slice(1).join("\n")}s("duo_violin").loopAt(2)`);
    const endless = await (async () => { const v = performance.now(), message = await said(`await score("endless", \`X:1\nM:4/4\nL:1/4\nK:C\n${"C/0 ".repeat(3)}|\n\`)\ns("endless")`); return [message, performance.now() - v]; })();
    return {
      facts: back, first, again,
      tuned: tuneful(whole, violin), slower: Math.max(...violin.map((midi, i) => Math.abs(cents(slow, i * 0.625 + 0.25, midi)))),
      cello: Math.abs(cents(await data(`${head}s("duo_cello").loopAt(2)`), 0.8, 48)),
      onsets: [1, 2, 3, 4, 5, 6, 7].map((i) => rise(bells, i / 2.8)), // From the second beat on, for on paper the pickup rings into the first; and later by what the player's limiter looks ahead.
      paper: Math.min(...Array.from({ length: 400 }, (_, late) => like(both.subarray(24_000 + late, 24_000 * 6 + late), paper.subarray(24_000, 24_000 * 6)))),
      chopped: like(await data(`${head}s("duo").loopAt(2).chop(16)`), (await data(`${head}s("duo").loopAt(2)`))),
      cut: tuneful(await data(`${head}s("duo_violin").slice(8, "<[2 1 0 5] [2 ~ 3 4]>")`), [79, 76, 72, 71]), 
      tape: Math.abs(cents(await data(`${head.replace("{ room", "{ cps: 0.5, room")}s("duo_violin").speed(${2 ** (3 / 12)})`), 0.2, 75)),
      ring: await (async () => { const x = await data(head.replace(", { room: false }", "") + 's("<duo ~>")', { tailSeconds: 1 }); return [level(x, 3.8, 3.95), level(x, 4.1, 4.3), level(x, 4.7, 4.9)]; })(), endless,
      errors: [await said(`await score("piano", \`${tune}\`)\ns("piano")`), await said('await score("nothing", `X:1\nK:C\n`)\ns("nothing")'), await said('await score("a b", `X:1\nK:C\nC`)\ns("bd")')], problems,
    };
  });
  check("await score() says what it is", score.facts.bars === 2 && Math.abs(score.facts.cps - 100 / 240) < 1e-6 && score.facts.parts.join() === "duo_violin,duo_cello" && !score.facts.problems.length, JSON.stringify(score.facts));
  check("it is played at the pattern's tempo, at its own pitch, each note on its beat, the pickup at the end", score.tuned <= 20 && score.slower <= 20 && score.cello <= 20 && Math.max(...score.onsets) - Math.min(...score.onsets) <= 0.004 && Math.max(...score.onsets) <= 0.016, `within ${score.tuned}, ${score.slower} and ${score.cello} cents; onsets ${score.onsets.map((d) => Math.round(1000 * d)).join(" ")} ms`);
  check("it sounds as the sheet player plays it", score.paper < -40, `all that differs is ${Math.round(score.paper)} dB`);
  check("chopped and put together it is the same; sliced, each beat is where the numbers say", score.chopped < -14 && score.cut <= 20, `${Math.round(score.chopped)} dB, ${score.cut} cents`);
  check("held to a tempo of its own it can be bent like a tape", score.tape <= 20, `${score.tape} cents from three semitones up`);
  check("once is once: the last note rings out", score.ring[1] > -60 && score.ring[2] < score.ring[1] - 6, score.ring.map(Math.round).join(" dB, then "));
  check("it is quick, and at once when it is known", score.first < 8000 && score.again < 300, `${Math.round(score.first)} ms with slow files, then ${Math.round(score.again)}`);
  check("it says what is wrong with a name or a tune, and gives up on one that never ends", /a sound already/.test(score.errors[0]) && /no notes/.test(score.errors[1]) && /cannot be the name/.test(score.errors[2]) && score.endless[0] !== "went on" && score.endless[1] < 6000, [...score.errors, ...score.endless].join(" | "));
  // Which recordings were let go shows in what has to be played once more.
  const kept = await other.tab.evaluate(async () => {
    const tune = 'setcps(1)\nawait score("kept", `X:1\nM:4/4\nL:1/4\nK:C\nV:1 name="Violin"\nCDEF|]\n`, { room: false })\ns("kept").loopAt(1)', none = 'setcps(1)\ns("~")', { OfflineAudioContext: Real } = window;
    let made = 0;
    window.OfflineAudioContext = class extends Real { constructor(...how) { super(...how); made++; } };
    const runs = async (code) => { const before = made; await evaluated(code); return made - before; };
    try {
      const first = await runs(tune);
      engine.rest();
      const back = await runs(tune);
      await runs(none), engine.rest();
      const gone = await runs(tune);
      // It plays, and other code has only been run.
      await engine.play(await evaluated(tune)), await runs(none), engine.rest();
      const plays = await runs(tune);
      await runs(none), engine.stop(), engine.rest();
      return { first, back, gone, plays, stopped: await runs(tune) };
    } finally { window.OfflineAudioContext = Real; }
  });
  check("a score is kept for the code that has it and for the piece that plays, and let go when neither has it", kept.first > 0 && kept.back === 0 && kept.gone > 0 && kept.plays === 0 && kept.stopped > 0, `played again ${JSON.stringify(kept)}`);
  check("no problems", !score.problems.length && !other.errors.length, [...score.problems, ...other.errors].join("; "));
  await other.tab.close();

  // Somebody edits a note while it plays, and once more before that one's recording is there; then a code with a mistake at its end.
  const far = await open({ slow: 2000 });
  const live = await far.tab.evaluate(async () => {
    const wait = (ms) => new Promise((done) => setTimeout(done, ms)), { audio, output } = engine, ear = audio.createScriptProcessor(1024, 2, 1), silent = new GainNode(audio, { gain: 0 }), heard = [];
    ear.onaudioprocess = ({ inputBuffer }) => heard.push(inputBuffer.getChannelData(0).slice());
    output.connect(ear).connect(silent).connect(audio.destination);
    /** All that is heard from here on until `during` is over: its longest hole in ms, and how loud each of these notes is in it. */
    const listen = async (during) => {
      const from = heard.length; await during(); await wait(100);
      const all = heard.slice(from), x = new Float32Array(all.length * 1024), rate = audio.sampleRate, size = Math.round(rate / 100); all.forEach((it, i) => x.set(it, i * 1024));
      let [hole, now] = [0, 0]; for (let i = 0; i + size <= x.length; i += size) { now = x.subarray(i, i + size).some((v) => Math.abs(v) > 0.004) ? 0 : now + 10; hole = Math.max(hole, now); }
      // In stretches of 40 ms, for a violin is not on its pitch to the hertz.
      const some = Math.round(rate / 25), tone = (midi) => {
        const w = (2 * Math.PI * 440 * 2 ** ((midi - 69) / 12)) / rate;
        let sum = 0;
        for (let from = 0; from + some <= x.length; from += some) { let [re, im] = [0, 0]; for (let i = 0; i < some; i++) { const v = x[from + i] * Math.sin((Math.PI * i) / some) ** 2; re += v * Math.cos(w * i), im += v * Math.sin(w * i); } sum += re * re + im * im; }
        return Math.round(10 * Math.log10((sum * some) / x.length / some ** 2 + 1e-12));
      };
      return { hole, seconds: +(x.length / rate).toFixed(1), g: tone(79), a: tone(81), b: tone(83), d: tone(86) };
    };
    const code = (third, end = "") => `setcps(1)\nawait score("line", \`X:1\nM:4/4\nL:1/4\nQ:1/4=240\nK:C\nV:1 name="Violin"\nce${third}e|]\n\`, { room: false })\ns("line").loopAt(1).chop(4)${end}`;
    await engine.play(await evaluated(code("g"))), await wait(500);
    const as = await listen(() => wait(2000)), first = new AbortController();
    let [took, bar] = [0, 0];
    const edited = await listen(async () => {
      void engine.evaluate(code("a"), { signal: first.signal });
      await wait(400), first.abort();
      const t = performance.now(), piece = await evaluated(code("b"));
      took = performance.now() - t;
      await engine.play(piece, { onArrive: () => (bar = engine.clock.asked()) });
    });
    // What sounds at that moment ends as it is written: a quarter of a bar later at most, and there the old bow already begins its next note.
    while (engine.clock.heard() < bar + 0.35) await wait(10);
    const after = await listen(() => wait(2000));
    let wrong; const mistake = await listen(async () => { wrong = !(await engine.evaluate(code("d'", "\nnope()"))).ok; await wait(3000); });
    engine.stop();
    return { as, edited, after, mistake, wrong, took: Math.round(took) };
  });
  const said = JSON.stringify(live);
  check("a score that is edited while it plays goes on until its new recording is here, also when it is edited twice", live.took > 1900 && live.as.hole <= 60 && live.edited.hole <= 60 && live.after.hole <= 60, said);
  check("then it has the note of the last edit, and never that of one before, or of a code with a mistake", live.wrong && live.after.b > Math.max(live.after.g + 15, live.after.a + 2) && live.edited.a < live.edited.g - 20 && live.mistake.b > live.mistake.d + 20 && live.mistake.hole <= 60, `${live.mistake.seconds} s with a mistake`);
  await far.tab.close();
}

console.log("── Files");
const files_ = await tab.evaluate(async () => {
  let run = 0;
  const code = 'setcps(0.5)\nstack(s("sbd*4").gain(1.5), note("c2 eb2 g2 bb1").s("sawtooth").lpf(900).gain(1.2), note("<c5 g4>").s("triangle").delay(.6).delaytime(.4).delayfeedback(.6))'; // no room: its walls are new at every rendering
  const piece = await evaluated(code), playing = await evaluated('note("c4*8").s("sine")');
  await engine.play(playing);
  const was = { cycle: engine.clock.heard(), context: engine.audio };
  const t = performance.now(), ending = await files.toWav(engine, piece, { from: 0, to: 2 }), took = performance.now() - t;
  const round = await files.toWav(engine, piece, { from: 0, to: 2, round: true });
  await new Promise((resolve) => setTimeout(resolve, 300));
  const goes = engine.playing === playing && engine.audio === was.context && engine.audio.state === "running" && engine.clock.heard() > was.cycle;
  engine.stop();
  const [a, b] = [wav(ending.file), wav(round.file)];
  // Without the kick: its click is by chance, another at every rendering. What is left can be compared to the last bit.
  const steady = await evaluated(code.replace('s("sbd*4").gain(1.5), ', "")), seam = wav((await files.toWav(engine, steady, { from: 0, to: 2, round: true })).file).data;
  const long = (await engine.render(steady, { from: 0, to: 6 })).getChannelData(0);
  // Round and round, it must be what plays the second time when it goes on.
  let [off, all] = [0, 0]; const L = seam.length; for (let i = 0; i < L; i++) { const real = long[L + i]; off += (seam[i] - real) ** 2; all += real ** 2; }
  const step = Math.abs(seam[0] - seam[L - 1]), usual = seam.reduce((most, v, i) => (i ? Math.max(most, Math.abs(v - seam[i - 1])) : most), 0);
  const silent = await evaluated('_kick: s("sbd*4")\nlead: note("c5").s("sine")'), alone = await evaluated('lead: note("c5").s("sine")');
  const [x, y] = [wav((await files.toWav(engine, silent, { from: 0, to: 1 })).file).data, wav((await files.toWav(engine, alone, { from: 0, to: 1 })).file).data];
  const forever = await files.toWav(engine, await evaluated('s("sbd").delay(.8).delaytime(.3).delayfeedback(.97)'), { from: 0, to: 1 }), end = wav(forever.file).data;
  const without = (await files.toWav(engine, await evaluated('bell: note("c4").onSchedule(() => {})\ndrum: s("sbd gonesound gonesound")'), { from: 0, to: 1 })).left;
  const stopped = new AbortController(); stopped.abort();
  // Given up when all is rendered and only the file is still to be written.
  const late = new AbortController(), lately = await files.toWav(engine, piece, { from: 0, to: 2, signal: late.signal, onProgress: (done) => { if (done >= 1) late.abort(); } }).then(() => "went on", (error) => error.name);
  // Past the limiter: that takes a gain of about 100, in WebKit of 30, and a piece that is left as loud as it is.
  globalThis.say = globalThis.onTap = () => {};
  const burst = await evaluated('setcps(0.5)\nsay("la")\ns("sbd*4").gain(1000)');
  const raw = (await engine.render(burst, { from: 0, to: 1, level: 1 })).getChannelData(0).reduce((most, v) => Math.max(most, Math.abs(v)), 0), loud = await files.toWav(engine, burst, { from: 0, to: 1 }), square = wav(loud.file).data;
  return {
    took, seconds: [ending.seconds, round.seconds], peak: [ending.peak, round.peak], goes, header: [a.rate, a.channels, a.data.length / a.rate],
    tail: [level(a.data, 3.6, 3.9), level(a.data, ending.seconds - 0.05, ending.seconds)], round: 10 * Math.log10(off / all), step, usual,
    silent: x.length === y.length && x.every((v, i) => v === y[i]), forever: [forever.seconds, Math.max(...end.slice(-20).map(Math.abs))],
    aborted: await files.toWav(engine, piece, { from: 0, to: 2, signal: stopped.signal }).then(() => "went on", (error) => error.name),
    lately, without, raw, loud: loud.peak, flat: square.reduce((most, v, i) => { run = i && Math.abs(v) > 0.999 && v === square[i - 1] ? run + 1 : 0; return Math.max(most, run); }, 0),
    listens: files.listensTo('onTap(() => {}); // mic()\ns("mic()").gain(mic("m"))'), problems,
  };
});
check("a file says what is not in it", files_.without.join("; ") === "gonesound; what the code plays by itself (bell)", files_.without.join("; "));
check("four seconds of a loop are a file at once", files_.took < 4000, `${Math.round(files_.took)} ms`);
check("what plays goes on, in the same audio", files_.goes);
check("48 kHz, stereo, and what rings on is in it, until it is not heard", files_.header[0] === 48_000 && files_.header[1] === 2 && files_.seconds[0] > 4.2 && files_.seconds[0] < 10 && files_.tail[1] < -55, `${files_.seconds[0].toFixed(2)} s, ends at ${Math.round(files_.tail[1])} dB`);
check("never more than full scale, and not turned down", files_.peak.every((p) => p <= 1 && p > 0.5), files_.peak.map((p) => p.toFixed(2)).join(", "));
check("a loop is as long as it is", Math.abs(files_.seconds[1] - 4) < 1e-4, `${files_.seconds[1]} s`);
check("going round, it is what plays when it goes on", files_.round < -60 && files_.step <= files_.usual, `differs by ${Math.round(files_.round)} dB; at the join a step of ${files_.step.toFixed(3)}, elsewhere up to ${files_.usual.toFixed(3)}`);
check("a part that is silenced is not in it", files_.silent);
const filter = await tab.evaluate(async () => { const x = (await rendered('setcps(1)\nstack(note("a4*8").s("sawtooth").decay(.1).sustain(0), note("c3").slow(4).late(3).gain(.0001).djf(.1))', { to: 4 })).getChannelData(0); return [0, 1, 2, 3].map((s) => level(x, s, s + 0.99)); });
check("a filter begins with the note that sets it, not when that is given to be played", Math.abs(filter[2] - filter[0]) < 1 && filter[3] < filter[0] - 20, filter.map(Math.round).join(" dB, "));
check("an echo without an end is faded out", files_.forever[0] > 10 && files_.forever[0] <= 14.01 && files_.forever[1] < 0.002, `${files_.forever[0].toFixed(1)} s`);
check("what is over full scale is turned down to -1 dBTP, not cut off", files_.raw > 1 && files_.loud > 0.8 && files_.loud < 0.892 && files_.flat < 3, `it was ${files_.raw.toFixed(2)}; at most ${files_.flat} equal samples at the top`);
check("it can be given up, also at the very end", files_.aborted === "AbortError" && files_.lately === "AbortError", `${files_.aborted}, ${files_.lately}`);
check("it knows what a rendering would miss", files_.listens.join() === "taps,the microphone", files_.listens.join());
// One gain for all of a pattern: found while it begins, and then it stands (src/strudel/level.ts).
const even = await tab.evaluate(async () => {
  const chord = (gain) => `setcps(1)\nnote("[c3,g3,c4,e4]").s("sawtooth").lpf(2000).gain(${gain})`, wait = (s) => new Promise((resolve) => setTimeout(resolve, 1000 * s)), t = performance.now();
  const loud = await evaluated(chord(2)), soft = await evaluated(chord(0.2)), tape = await recorder(engine.output), at = () => (performance.now() - began) / 1000;
  const saved = async (piece) => sheet.weighed(await engine.render(piece, { from: 0, to: 6 }));
  const u = performance.now(); await engine.play(loud); const asked = performance.now() - u, began = performance.now(), marks = {};
  await wait(7); marks.settled = at();
  await engine.play(soft); await wait(3); marks.edited = at();
  // What is saved now is what one hears: the piece that was changed, at the level of the one it was made from.
  const changed = (await saved(soft)).integrated;
  engine.stop(); await wait(1); await engine.play(loud); await wait(1.5); marks.again = at();
  // Another piece, as soft as that one, from a bar on.
  const other = await evaluated(chord(0.2) + "\n// another"); await engine.play(other, { at: Math.ceil(engine.clock.asked()) + 1, own: true }); await wait(4.5); marks.taken = at();
  engine.stop(); await wait(1);
  // The one that was turned down while it played, begun again.
  await engine.play(soft); await wait(2); marks.begun = at();
  engine.stop(); await wait(1);
  // In the second of the four bars of a loud chord a softer piece takes over: nothing of the chord is under it half a second later.
  const pad = await evaluated('setcps(1)\nnote("[c3,e3,g3]").s("sawtooth").lpf(1500).slow(4).gain(2)');
  await engine.levelOf(pad); await engine.play(pad); await wait(1.3); await engine.play(other, { own: true }); await wait(2.6); marks.after = at();
  engine.stop(); await wait(1);
  const { data, rate } = tape.stop(), first = data.findIndex((v) => Math.abs(v) > 0.001) / rate, dB = (mark) => level(data, first + mark - 1, first + mark - 0.2, rate);
  const buffer = (from, to) => { const x = data.subarray(Math.round(from * rate), Math.round(to * rate)), b = new AudioBuffer({ length: x.length, sampleRate: rate, numberOfChannels: 2 }); b.copyToChannel(x, 0); b.copyToChannel(x, 1); return b; };
  // One stroke by itself: heard after silence, as a meter does not know when a file begins with it.
  const click = await engine.render(await evaluated('s("sbd")'), { from: 0, to: 1, tailSeconds: 0 }), after = new AudioBuffer({ length: click.length + 0.4 * click.sampleRate, sampleRate: click.sampleRate, numberOfChannels: 2 });
  for (const c of [0, 1]) after.copyToChannel(click.getChannelData(c), c, 0.4 * click.sampleRate);
  const stroke = sheet.weighed(after).integrated;
  const alive = await evaluated('say("la")\n' + chord(2)), spoken = sheet.weighed(await engine.render(alive, { from: 0, to: 6 })), bare = sheet.weighed(await engine.render(alive, { from: 0, to: 6, level: 1 }));
  const waits = (await saved(await evaluated('onTap(() => {})\n' + chord(2)))).integrated;
  return { asked, settled: sheet.weighed(buffer(first + marks.settled - 1.5, first + marks.settled - 0.2)).integrated, edited: dB(marks.edited) - dB(marks.settled), again: dB(marks.again) - dB(marks.settled), changed, taken: dB(marks.taken) - dB(marks.settled), begun: dB(marks.begun) - dB(marks.settled), after: dB(marks.after) - dB(marks.settled), at: [1, 2, 3, 4, 5, 6].map((s) => dB(s + 0.2) - dB(marks.settled)), stroke, saved: [await saved(loud), await saved(other)].map((it) => [it.integrated, it.truePeak]), alive: spoken.integrated - bare.integrated, waits, problems };
}).catch((error) => ({ error: String(error) }));
const told = JSON.stringify(even, (_, x) => (typeof x === "number" ? +x.toFixed(1) : x));
check("a loud pattern that nobody knows begins a little soft, never louder than it will be, and is at -16 LUFS within seconds", Math.abs(even.settled + 16) < 1.5 && even.at?.[0] < 0.5 && even.at[0] > -8 && even.at.slice(-2).every((d) => Math.abs(d) < 0.5), told);
check("an edit while it plays does not move that; pressed again, it begins there", Math.abs(even.edited + 20) < 1.5 && Math.abs(even.again) < 0.5);
check("another piece brings its own level at its bar, and a file of a changed one is as loud as it was heard", Math.abs(even.changed + 36) < 1.5 && Math.abs(even.taken - (even.saved[1][0] - even.saved[0][0])) < 1.5 && even.taken > even.edited + 10);
check("what was turned down is as soft after Stop and Play, and the chord of a piece that has gone is not under the next", Math.abs(even.begun - even.edited) < 1 && Math.abs(even.after - even.taken) < 1, `${even.begun?.toFixed(1)} after ${even.edited?.toFixed(1)}, ${even.after?.toFixed(1)} beside ${even.taken?.toFixed(1)}`);
// A note that is over may ring on: by its release, or as a recording that is longer than it.
const tails = await tab.evaluate(async () => {
  const wait = (s) => new Promise((resolve) => setTimeout(resolve, 1000 * s)), next = "note('e6*2').s('triangle').decay(.05).sustain(0).gain(.1)";
  engine.sounds.register("nine", { play(cue, context) { const source = new OscillatorNode(context, { frequency: 220 }); source.start(cue.atSeconds); source.stop(cue.atSeconds + 9); return { out: source, stop: (at) => source.stop(at), ended: new Promise((done) => (source.onended = done)) }; } });
  const under = async (before, after) => {
    const [a, b] = [await evaluated(`setcps(1)\n${before}`), await evaluated(`setcps(1)\n${after}`)]; await engine.levelOf(a); await engine.levelOf(b);
    const tape = await recorder(engine.output); await engine.play(a); void engine.play(b, { at: 2, own: true }); await wait(4.4); engine.stop(); await wait(0.6);
    const { data, rate } = tape.stop(), first = data.findIndex((v) => Math.abs(v) > 0.001) / rate;
    // The old tone alone: before the bar, and from half a second after it on.
    const tone = (at) => { const n = Math.round(rate / 4), from = Math.round((first + at) * rate); let re = 0, im = 0; for (let i = 0; i < n; i++) { const w = (2 * Math.PI * 220 * i) / rate; re += data[from + i] * Math.cos(w); im += data[from + i] * Math.sin(w); } return 20 * Math.log10((2 * Math.hypot(re, im)) / n + 1e-6); };
    return [1.5, 2.6, 3.5].map(tone);
  };
  const released = 'note("a3").s("sine").attack(.001).release(20).slow(8).clip(.0625)', recorded = 's("nine").slow(8).clip(.0625).gain(.3)';
  // How much louder it is at any moment after the bar than before: a chord behind a filter, its room and its echo, and a piece without one; the part with the filter muted; the echo of a loud piece in a soft one.
  const b = await evaluated(`setcps(1)\n${next.replace("gain(.1)", "gain(.001)")}`), flares = {}, muted = `setcps(1)\nlead: note("[a2,e3,a3]*4").s("sawtooth").decay(.1).sustain(0).gain(1.5).room(1).roomsize(8).djf(.1)\nhat: ${next}`; await engine.levelOf(b);
  for (const [name, [code, to = b, own = true]] of Object.entries({
    chord: ['note("[a2,e3,a3]").s("sawtooth").attack(.01).gain(.5).slow(8).djf(.1)'], room: ['note("[a3,e4,a4]*4").s("sawtooth").decay(.1).sustain(0).gain(.5).room(1).roomsize(8).djf(.1)'],
    echo: ['note("[a3,e4,a4]*4").s("sawtooth").decay(.1).sustain(0).gain(.5).delay(.8).delaytime(.19).delayfeedback(.8).djf(.1)'],
    muted: [muted, await evaluated(muted.replace("lead:", "_lead:")), false],
    level: ['note("[a3,e4,a4,c5,e5]*4").s("sawtooth").decay(.1).sustain(0).gain(1.5).delay(.8).delaytime(.19).delayfeedback(.95)', await evaluated(`setcps(1)\n${next.replace("gain(.1)", "gain(.02)")}`)],
  })) {
    const a = await evaluated(code.startsWith("setcps") ? code : `setcps(1)\n${code}`); await engine.levelOf(a); await engine.levelOf(to);
    const tape = await recorder(engine.output); await engine.play(a); void engine.play(to, { at: 2, own }); await wait(3.4); engine.stop(); await wait(0.6);
    const { data, rate } = tape.stop(), first = data.findIndex((v) => Math.abs(v) > 1e-5) / rate, short = (at) => level(data, first + at, first + at + 0.05, rate);
    flares[name] = Math.max(...Array.from({ length: 50 }, (_, i) => short(1.95 + i / 40))) - Math.max(...Array.from({ length: 20 }, (_, i) => short(1.4 + i / 40)));
  }
  // What stays behind goes when it has rung out: at once after a short note, later with a long echo, and not while a note goes on in its room.
  const { disconnect } = AudioWorkletNode.prototype, gone = async (...codes) => {
    const [one, two] = [await evaluated(codes[0]), await evaluated(codes[1])]; await engine.levelOf(one); await engine.levelOf(two);
    await engine.play(one); await wait(0.7);
    const { djfNode } = getSuperdoughAudioController().nodes[1]; let at = null; djfNode.disconnect = function (...x) { at ??= djfNode.context.currentTime; return disconnect.apply(this, x); };
    let bar; await engine.play(two, { at: Math.ceil(engine.clock.asked()) + 1, own: true, onArrive: () => (bar = engine.audio.currentTime) }); await wait(5);
    // Its processor has been told to end, or it would run on.
    const it = at === null ? null : [Math.round(at - bar), djfNode.parameters.get("value").value < -1]; engine.stop(); await wait(0.6); return it;
  };
  const short = 'setcps(2)\nnote("a3*4").s("sine").decay(.1).sustain(0).djf(.3)', drone = 'note("a2").s("sine").slow(1000).djf(.3)', beside = (code) => `setcps(2)\nstack(${code}, s("sbd*4").gain(.01), note("c6 d6 e6 f6").s("triangle").gain(.01).orbit(3).hpf(500).attack(.01))`;
  const left = [await gone(short, b.code), await gone(`${short}.delay(.5).delaytime(.1).delayfeedback(.5)`, b.code), await gone(`setcps(2)\n${drone}`, beside(drone)), await gone(`setcps(2)\n${drone}.room(.3)`, beside(`${drone}.room(.3)`)), await gone(`setcps(2)\n${drone}.room(.3).roomsize(.5)`, b.code)];
  return { flares, left, another: [await under(released, next), await under(recorded, next)], version: [await under(released, `${released}.late(.01)`)] };
}).catch((error) => ({ error: String(error) }));
check("what rings after its note ends where another piece begins, and goes on over a version of its own", tails.another?.every(([before, ...after]) => before > -40 && after.every((x) => x < before - 50)) && tails.version.every(([before, ...after]) => after.every((x) => x > before - 6)), JSON.stringify(tails, (_, x) => (typeof x === "number" ? Math.round(x) : x)));
check("nothing flares up where another piece or a version takes over: from behind a filter, or with its level", Object.values(tails.flares ?? { none: 99 }).every((x) => x < 3), JSON.stringify(tails.flares, (_, x) => (typeof x === "number" ? Math.round(x) : x)));
check("what stays behind goes when it has rung out, and not while a note that both pieces have goes on in its room", tails.left && [0, 1, 2].every((i) => tails.left[i]?.[1]) && tails.left[0][0] <= 3 && tails.left[1][0] > tails.left[0][0] && tails.left[2][0] <= 3 && tails.left[3] === null && tails.left[4]?.[0] <= 4, JSON.stringify(tails.left));
// The law behind that, for any mix of parts, filters, rooms, echoes and levels: the second after a change is no louder than the louder of the two by themselves. Rendered, a few at a time; SEED=… for others.
const SEED = Number(process.env.SEED ?? 16), PAIRS = Number(process.env.PAIRS ?? 48);
const law = await tab.evaluate(async ([seed, pairs]) => {
  let x = seed * 7919 + 1; const chance = () => (x = (Math.imul(x, 1103515245) + 12345) & 0x7fffffff) / 0x80000000, one = (...of) => of[Math.floor(chance() * of.length)], out = [], RATE = 24_000, SECONDS = 4.6;
  const filter = () => one("", ".djf(.1)", ".djf(.8)", '.djf("<.1 .5>")', '.djf("<.5 .1>")'), level = () => one(0.06, 0.25, 1, 2);
  // Not two filters for one orbit: which of them is right is then a matter of who comes last.
  const part = (orbit, filters) => `${one('note("[a2,e3,a3]*4").s("sawtooth").decay(.1).sustain(0)', 'note("[a2,e3,a3]").s("sawtooth").attack(.01).slow(4)', 'note("[c3,g3]").s("square").slow(2)', 'note("a3 ~ ~ e4").s("triangle").decay(.2).sustain(0)', 'note("~ ~ ~ [~ a4]").s("sawtooth")', 'note("c6*2").s("sine").decay(.02).sustain(0)', 'note("a2").s("sawtooth").slow(100)')}.gain(${one(0.02, 0.1, 0.5, 1.5)})${filters ? filter() : ""}${one("", "", ".room(1).roomsize(8)", ".room(.5)", ".room(1).roomsize(.5)")}${one("", "", ".delay(.8).delaytime(.19).delayfeedback(.8)", ".delay(.5).delaytime(.3).delayfeedback(.95)")}.orbit(${orbit})`;
  const known = async (code) => { const piece = await evaluated(code); return { piece, level: level(), alone: await changed([{ piece, level: 1 }], SECONDS) }; };
  const pool = []; while (pool.length < 16) { const [a, b] = [one(1, 2), one(1, 2)]; pool.push(await known(`setcps(1)\na: ${part(a, true)}${chance() < 0.7 ? `\nb: ${part(b, a !== b)}` : ""}`)); }
  const loudest = (data, from, to) => { let most = 0; for (let at = from; at < to - 0.049; at += 0.025) { let sum = 0; const i = Math.round(at * RATE); for (let k = i; k < i + RATE / 20; k++) sum += data[k] ** 2; most = Math.max(most, (20 * sum) / RATE); } return most; }, dB = (power) => 10 * Math.log10(power + 1e-10);
  const weigh = async (a, b, { bar, own, what, then }) => {
    // Sometimes a third takes over half a second later.
    const both = await changed([{ ...a, own: true }, { ...b, at: bar, own }, ...(then ? [{ ...then, at: bar + 0.5, own: true }] : [])], SECONDS), end = bar + (then ? 1.5 : 1), late = [bar + 1.4, bar + 2.4];
    const of = (it, ...when) => it.level ** 2 * loudest(it.alone, ...when), pair = [what, bar, own, a.level, b.level, a.piece.code, b.piece.code, then?.level ?? "", then?.piece.code ?? ""].join(" | ");
    // Until just before its bar nothing is heard of the new one. A level that falls does so in the last hundredths, and noise is another one each time.
    let [off, all] = [0, 1e-6]; for (let k = 0; k < (bar - 0.04) * RATE; k++) { off += (both[k] - a.level * a.alone[k]) ** 2; all += (a.level * a.alone[k]) ** 2; }
    out.push({ over: dB(loudest(both, bar, end)) - dB(of(a, 0, end) + of(b, 0, end) + (then ? of(then, 0, end) : 0)), under: then || /slow/.test(b.piece.code) ? 0 : dB(of(b, ...late)) - dB(loudest(both, ...late)), early: what === "echo" ? -120 : 10 * Math.log10(off / all + 1e-12), pair });
  };
  // Long noise in the echo of a version that hardly gets softer: it would pile up in it.
  const [noise, echo] = ['s("white").slow(4).gain(.3).delay(.9).delaytime(.05).delayfeedback(.5)', 'note("c6*2").s("sine").decay(.02).sustain(0).gain(.02).delay(.9).delaytime(.05).delayfeedback(.98)'];
  await weigh({ ...(await known(`setcps(1)\na: ${noise}`)), level: 1 }, { ...(await known(`setcps(1)\n_a: ${noise}\nb: ${echo}`)), level: 1 }, { bar: 2, own: false, what: "echo" });
  while (out.length < pairs) {
    const a = one(...pool), { code } = a.piece, what = one("another", "another", "muted", "turned"), own = chance() < 0.7;
    const other = what === "another" ? one(...pool) : await known(what === "muted" ? code.replace(/\na:/, "\n_a:") : code.replace(/\.djf\([^)]*\)/g, filter));
    if (other.piece.code === code || (what === "muted" && !/\nb:/.test(code))) continue;
    // A version that does not bring its own level has that of the piece it was made from.
    await weigh(a, own ? other : { ...other, level: a.level }, { bar: one(1.5, 2), own, what, then: chance() < 0.3 ? one(...pool) : null });
  }
  return out;
}, [SEED, PAIRS]).catch((error) => [{ over: 99, under: 99, early: 99, pair: String(error) }]);
const worst = (which) => law.reduce((most, it) => (it[which] > most[which] ? it : most));
check(`in ${law.length} changes at random the second after is never louder than the louder of the two pieces by themselves`, worst("over").over < 5, `at most ${worst("over").over.toFixed(1)} dB over both together${worst("over").over < 5 ? "" : `; SEED=${SEED}: ${worst("over").pair}`}`);
check("and the new one is as loud as by itself, not behind a filter of the old one", worst("under").under < 6, `at most ${worst("under").under.toFixed(1)} dB softer${worst("under").under < 6 ? "" : `: ${worst("under").pair}`}`);
check("and before its bar nothing is heard of it", worst("early").early < -50, `it differs by ${worst("early").early.toFixed(0)} dB at most${worst("early").early < -50 ? "" : `: ${worst("early").pair}`}`);
// Somebody plays by hand and stops the music: their keys are as loud as they were beside it.
const key = await tab.evaluate(async () => {
  const wait = (s) => new Promise((resolve) => setTimeout(resolve, 1000 * s)), piece = await evaluated('setcps(1)\nnote("[c2,c3,c4]*4").s("sawtooth").gain(1.5)'), level = await engine.levelOf(piece);
  const press = async () => {
    const tape = await recorder(engine.output); superdough({ s: "sine", note: 84, gain: 0.3, attack: 0.01 }, engine.audio.currentTime + 0.1, 0.8); await wait(1.2);
    const { data, rate } = tape.stop(); return 20 * Math.log10(Math.sqrt(data.subarray(Math.round(0.5 * rate), Math.round(0.8 * rate)).reduce((sum, x) => sum + x * x, 0) / (0.3 * rate)));
  };
  // The same note in a file with that level, for the gain of the page is what the last piece left.
  const alone = await engine.render(await evaluated('setcps(1)\nnote(84).s("sine").gain(.3).attack(.01).clip(.8)'), { from: 0, to: 1, level: 1 }), x = alone.getChannelData(0), n = alone.sampleRate;
  const bare = 20 * Math.log10(Math.sqrt(x.subarray(0.4 * n, 0.7 * n).reduce((sum, v) => sum + v * v, 0) / (0.3 * n)));
  await engine.play(piece); await wait(1.5); engine.stop(); await wait(0.6); const once = await press(); engine.stop(); await wait(0.6); const twice = await press();
  // And one that they hold while another piece takes over goes on until they let it go.
  await engine.play(piece); await wait(0.7); superdough({ s: "sine", note: 84, gain: 0.3, attack: 0.01 }, engine.audio.currentTime + 0.05, 5); await wait(0.5);
  await engine.play(await evaluated('setcps(1)\nnote("<c2 d2>").s("triangle").decay(.05).sustain(0).gain(.01)'), { own: true }); await wait(3.4);
  const tape = await recorder(engine.output); await wait(0.5); const { data } = tape.stop(); engine.stop(); await wait(0.5);
  const held = 20 * Math.log10(Math.sqrt(data.reduce((sum, x) => sum + x * x, 0) / data.length));
  // A chord of six bars, and in the third a version with another chord behind another filter: the old one ends as it is written.
  const chord = (notes, filter) => `setcps(1)\nstack(note("${notes}").s("sine").attack(.01).gain(.3).slow(6).djf(${filter}), note("e6*2").s("square").decay(.02).sustain(0).gain(.02))`;
  const [one, two] = [await evaluated(chord("[a3,e4]", 0.45)), await evaluated(chord("[b2,e4,g4]", 0.3))]; await engine.levelOf(one); await engine.levelOf(two);
  const all = await recorder(engine.output); await engine.play(one); void engine.play(two, { at: 2, own: false }); await wait(5.8); engine.stop(); await wait(0.4);
  const { data: rung, rate } = all.stop(), first = rung.findIndex((v) => Math.abs(v) > 0.001) / rate;
  const a3 = [1.5, 5.2].map((at) => { const n = Math.round(rate / 4), from = Math.round((first + at) * rate); let re = 0, im = 0; for (let i = 0; i < n; i++) { const w = (2 * Math.PI * 220 * i) / rate; re += rung[from + i] * Math.cos(w); im += rung[from + i] * Math.sin(w); } return 20 * Math.log10((2 * Math.hypot(re, im)) / n + 1e-6); });
  return { level: 20 * Math.log10(level), once: once - bare, twice: twice - bare, held: held - bare, left: a3[1] - a3[0] };
}).catch((error) => ({ error: String(error) }));
const hands = JSON.stringify(key, (_, x) => (typeof x === "number" ? +x.toFixed(1) : x));
check("a key that is pressed after Stop is as loud as it was beside the piece", key.level < -2 && Math.abs(key.once - key.level) < 0.5 && Math.abs(key.twice - key.level) < 0.5, hands);
check("a key that is held goes on when another piece takes over", Math.abs(key.held - key.level) < 1);
check("a chord that stays behind its old filter ends as it is written", Math.abs(key.left) < 1);
check("a file has the same level, and is never above -1 dBTP; what speaks is left as it is, and what waits for a tap is not", Math.abs(even.waits + 16) < 1.5 && Math.abs(even.stroke + 16) < 2 && Math.abs(even.saved?.[0][0] + 16) < 1.5 && even.saved.every(([, peak]) => peak < -0.95) && Math.abs(even.alive) < 0.05);
// Five thousandths of a second at eight times full scale, out of silence: what the level is not made for, the limiter holds.
const blip = await tab.evaluate(async () => {
  engine.sounds.register("blip", { play(cue, context) {
    const buffer = new AudioBuffer({ length: Math.round(0.005 * context.sampleRate), sampleRate: context.sampleRate }), x = buffer.getChannelData(0), source = context.createBufferSource();
    for (let i = 0; i < x.length; i++) x[i] = 8 * Math.sin((2 * Math.PI * 1000 * i) / context.sampleRate);
    source.buffer = buffer; source.start(cue.atSeconds);
    return { out: source, stop() {}, ended: new Promise((done) => (source.onended = done)) };
  } });
  const out = [];
  for (const code of ['setcps(2)\ns("blip")', 'setcps(2)\nsay("la")\ns("blip")']) {
    const piece = await evaluated(code), file = (await files.toWav(engine, piece, { from: 0, to: 4 })).peak, tape = await recorder(engine.output);
    await engine.play(piece); await new Promise((done) => setTimeout(done, 2000)); engine.stop();
    await new Promise((done) => setTimeout(done, 300));
    const { data, rate } = tape.stop(), buffer = new AudioBuffer({ length: data.length, sampleRate: rate, numberOfChannels: 2 });
    for (const c of [0, 1]) buffer.copyToChannel(data, c);
    out.push(sheet.weighed(buffer).truePeak, 20 * Math.log10(file));
  }
  return out;
});
check("a very short sound far over full scale stays under it, as one hears it, and in a file under -1 dBTP, whether it has a level or not", blip.every((peak, i) => peak < (i % 2 ? -1 : 0) && peak > -6), `${blip.map((x) => x.toFixed(1)).join(", ")} dBTP`);
check("no problems", files_.problems.length === 0 && errors.length === 0, [...files_.problems, ...errors].join("; "));

await browser.close();
console.log(failed ? `\n✗ ${failed} failed (${BROWSER})` : `\nall well (${BROWSER})`);
process.exit(failed ? 1 : 0);
