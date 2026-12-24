// The camera's clock. Runs before anything else in every frame of the page.
//
// A take is not recorded while the player runs; the player runs while the take is
// recorded. Its timers, animation frames, CSS transitions and audio clock all wait for
// `step()`, which the rig calls once per picture. So no picture can be late or missing
// on a busy machine, and light and sound cannot drift: there is one clock.
//
// Nothing of the player is replaced. Its AudioContext is an OfflineAudioContext held at
// the picture's time, so its own graph renders its own sound, sample by sample.
(() => {
  if (globalThis.__clock) return;
  const RATE = 48000, LONGEST = 150; // seconds of sound a take may have
  const real = {
    setTimeout: globalThis.setTimeout.bind(globalThis), setInterval: globalThis.setInterval.bind(globalThis),
    clearInterval: globalThis.clearInterval.bind(globalThis), now: performance.now.bind(performance), Date: globalThis.Date,
  };
  const epoch = real.Date.now();
  let now = 0, zero = 0, held = false, last = real.now(), ids = 1e9;
  const timers = new Map(), contexts = [], moving = new Map();
  let frames = new Map();

  // ---- timers -------------------------------------------------------------
  const add = (fn, ms, args, every) => {
    const id = ++ids, wait = Math.max(0, Number(ms) || 0);
    timers.set(id, { fn, args, due: now + wait, every: every ? Math.max(1, wait) : 0 });
    return id;
  };
  globalThis.setTimeout = (fn, ms, ...args) => add(fn, ms, args, false);
  globalThis.setInterval = (fn, ms, ...args) => add(fn, ms, args, true);
  globalThis.clearTimeout = globalThis.clearInterval = (id) => void timers.delete(id);
  globalThis.requestAnimationFrame = (fn) => { const id = ++ids; frames.set(id, fn); return id; };
  globalThis.cancelAnimationFrame = (id) => void frames.delete(id);
  Object.defineProperty(Performance.prototype, "now", { configurable: true, value: () => now });
  globalThis.Date = class Date extends real.Date {
    constructor(...a) { super(...(a.length ? a : [epoch + now])); }
    static now() { return Math.round(epoch + now); }
  };
  const run = (fn, ...a) => { try { typeof fn === "function" ? fn(...a) : (0, eval)(fn); } catch (e) { real.setTimeout(() => { throw e; }, 0); } };
  const breathe = () => new Promise((done) => real.setTimeout(done, 0));
  async function fire() {
    for (let round = 0; round < 50; round++) {
      const due = [...timers].filter(([, t]) => t.due <= now).sort((a, b) => a[1].due - b[1].due);
      if (!due.length) return;
      for (const [id, t] of due) {
        if (!timers.has(id)) continue;
        if (t.every) t.due = Math.max(t.due + t.every, now - t.every);
        else timers.delete(id);
        run(t.fn, ...t.args);
        await null;
      }
    }
  }

  // ---- what is on its way -------------------------------------------------
  // Loading takes the net's time, not the film's: the clock stands until everything asked for is here.
  let coming = 0;
  const counted = (what, name) => {
    const was = what?.[name];
    if (was) what[name] = function (...a) { coming++; const p = was.apply(this, a); const here = () => void coming--; Promise.resolve(p).then(here, here); return p; };
  };
  counted(globalThis, "fetch");
  for (const name of ["arrayBuffer", "json", "text", "blob"]) counted(Response.prototype, name);
  counted(globalThis.BaseAudioContext?.prototype, "decodeAudioData");
  // A worker owes an answer to every question.
  if (globalThis.Worker) {
    globalThis.Worker = class Worker extends globalThis.Worker {
      #owed = 0;
      #answered = () => { if (this.#owed) this.#owed--, coming--; };
      constructor(...a) { super(...a); this.addEventListener("message", this.#answered); this.addEventListener("error", this.#answered); }
      postMessage(...a) { this.#owed++; coming++; super.postMessage(...a); }
      terminate() { coming -= this.#owed; this.#owed = 0; super.terminate(); }
    };
  }
  async function arrived() {
    const patience = real.now() + 20000;
    for (let quiet = 0; quiet < 2 && real.now() < patience;) { quiet = coming ? 0 : quiet + 1; await breathe(); }
  }

  // ---- sound --------------------------------------------------------------
  const Off = globalThis.OfflineAudioContext;
  if (Off) {
    const { suspend, resume, startRendering } = Off.prototype;
    globalThis.AudioContext = globalThis.webkitAudioContext = class AudioContext extends Off {
      constructor() {
        super(2, RATE * LONGEST, RATE);
        this._ = { state: "suspended", began: null, at: 0, sound: null };
        contexts.push(this);
      }
      get state() { return this._?.state ?? "suspended"; }
      get baseLatency() { return 0; }
      get outputLatency() { return 0; }
      getOutputTimestamp() { return { contextTime: this.currentTime, performanceTime: now }; }
      #be(state) { if (this._.state !== state) { this._.state = state; queueMicrotask(() => this.dispatchEvent(new Event("statechange"))); } return Promise.resolve(); }
      resume() { return this._.state === "closed" ? Promise.reject(new DOMException("closed", "InvalidStateError")) : this.#be("running"); }
      suspend() { return this.#be("suspended"); }
      close() { return this.#be("closed"); }
      async pass(seconds) {
        const _ = this._;
        if (_.state !== "running") return;
        _.at += seconds;
        const there = suspend.call(this, _.at);
        if (_.began === null) { _.began = now - seconds * 1000; _.sound = startRendering.call(this); }
        else resume.call(this);
        await there;
      }
      /** The sound so far: when it began, and its samples. */
      async sofar() {
        const _ = this._;
        if (_.began === null) return null;
        _.state = "closed";
        void resume.call(this);
        const buffer = await _.sound;
        return { began: (_.began - zero) / 1000, channels: [0, 1].map((c) => buffer.getChannelData(c).slice(0, Math.round(_.at * RATE))) };
      }
    };
  }

  // ---- CSS transitions and animations ------------------------------------
  function animate() {
    const alive = new Set();
    for (const a of document.getAnimations?.() ?? []) {
      alive.add(a);
      let m = moving.get(a);
      if (!m) { moving.set(a, (m = { since: now })); a.pause(); a.currentTime = 0; continue; }
      const at = now - m.since;
      if (at >= a.effect.getComputedTiming().endTime) { moving.delete(a); a.finish(); }
      else a.currentTime = at;
    }
    for (const a of moving.keys()) if (!alive.has(a)) moving.delete(a);
  }

  // ---- smooth scrolling: the browser's own runs on the browser's clock ----
  const gliding = new Map();
  const ease = (p) => (p < 0.5 ? 4 * p ** 3 : 1 - (-2 * p + 2) ** 3 / 2);
  const jump = Element.prototype.scrollTo;
  const glide = (el, left, top) => {
    const far = Math.max(Math.abs(left - el.scrollLeft), Math.abs(top - el.scrollTop));
    if (far >= 1) gliding.set(el, { from: [el.scrollLeft, el.scrollTop], to: [left, top], since: now, ms: Math.min(700, 250 + far * 0.6) });
  };
  for (const name of ["scrollTo", "scroll", "scrollBy"]) {
    const was = Element.prototype[name];
    Element.prototype[name] = function (...a) {
      if (a[0]?.behavior !== "smooth") { gliding.delete(this); return was.apply(this, a); }
      const by = name === "scrollBy", { left = by ? 0 : this.scrollLeft, top = by ? 0 : this.scrollTop } = a[0];
      glide(this, by ? this.scrollLeft + left : left, by ? this.scrollTop + top : top);
    };
  }
  function scroll() {
    for (const [el, g] of gliding) {
      const p = Math.min(1, (now - g.since) / g.ms), e = ease(p);
      jump.call(el, { left: g.from[0] + (g.to[0] - g.from[0]) * e, top: g.from[1] + (g.to[1] - g.from[1]) * e, behavior: "instant" });
      if (p === 1) gliding.delete(el);
    }
  }

  // -------------------------------------------------------------------------
  const inside = () => [...Array(globalThis.length).keys()].map((i) => { try { return globalThis[i].__clock; } catch { return null; } }).filter(Boolean);
  async function step(ms) {
    if (held) await arrived();
    now += ms;
    await Promise.all(contexts.map((c) => c.pass(ms / 1000)));
    await fire();
    scroll();
    const mine = frames;
    frames = new Map();
    for (const fn of mine.values()) run(fn, now);
    await Promise.all(inside().map((c) => c.step(ms)));
    await breathe(); // messages between the frames, and from workers
    animate();
  }
  // Until the rig holds it, the clock is the wall's, and the page loads as pages do.
  const free = real.setInterval(async () => {
    if (held) return real.clearInterval(free);
    const t = real.now(), ms = t - last;
    last = t;
    now += ms;
    await fire();
    const mine = frames;
    frames = new Map();
    for (const fn of mine.values()) run(fn, now);
  }, 8);
  globalThis.__clock = {
    step,
    get now() { return now; },
    /** Take the clock from the wall. Sounds are timed from here. */
    hold() { held = true; zero = now; for (const c of inside()) c.hold(); },
    /** Every AudioContext of this page and the ones inside it. */
    async sounds() {
      const mine = (await Promise.all(contexts.map((c) => c.sofar()))).filter(Boolean);
      return [...mine, ...(await Promise.all(inside().map((c) => c.sounds()))).flat()];
    },
  };
})();
