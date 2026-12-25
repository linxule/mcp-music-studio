import { afterAll, expect, test, vi } from "vitest";
import { hold, Holds, type SoundEngine } from "../src/pattern/held";

test("a note sounds as long as anybody holds it, and each beginning has one end", () => {
  // Two places, each pressing and letting go in turn: every order of eight steps.
  for (let order = 0; order < 2 ** 8; order++) {
    const holds = new Holds(), down = [false, false], begun: number[] = [];
    for (let step = 0; step < 8; step++) {
      const place = (order >> step) & 1;
      if ((down[place] = !down[place])) holds.press("c4", () => { const mine = begun.push(0) - 1; return () => { begun[mine]!++; }; });
      else holds.letGo("c4");
      const sounding = begun.filter((ends) => ends === 0).length;
      expect([sounding, Math.max(0, ...begun) < 2], `order ${order}, step ${step}`).toEqual([down.includes(true) ? 1 : 0, true]);
    }
  }
});

test("a key without a sound is let go like any other, and takes nothing from the next", () => {
  const holds = new Holds();
  let ends = 0;
  holds.press("c4", () => undefined);
  holds.press("c4", () => () => { ends++; });
  holds.letGo("c4");
  expect(ends).toBe(0);
  holds.letGo("c4");
  holds.letGo("c4");
  expect(ends).toBe(1);
});

/** Strudel's way with a note, as far as time goes: what is due in the past is not even asked for, and what is not ready when it is due is thrown away. */
class Slow implements SoundEngine {
  now = 1;
  readonly heard: { at: number; closes: number | null }[] = [];
  stopped = 0;
  private readonly sounds = new Map<string, NonNullable<ReturnType<SoundEngine["getSound"]>>>();
  /** Milliseconds that go by before a sound is asked for, and until it is ready: a pair for each try. */
  constructor(private readonly costs: [before: number, ready: number][], type = "synth") {
    const engine = this;
    const context = { get currentTime() { return engine.now; } } as AudioContext;
    this.registerSound("triangle", async () => {
      await this.pass((this.costs.shift() ?? [0, 0])[1]);
      return { node: Object.assign(Object.create({ connect() {} }), { context }) as AudioNode, stop: () => { this.stopped++; } };
    }, { type });
  }
  /** What happens 200 ms into a longer wait. */
  meanwhile = () => {};
  async pass(ms: number): Promise<void> {
    await null;
    if (ms > 200) this.now += 0.2, this.meanwhile(), ms -= 200;
    this.now += ms / 1000;
  }
  getAudioContext(): AudioContext { const engine = this; return { get currentTime() { return engine.now; } } as AudioContext; }
  getSound(name: string) { return this.sounds.get(name); }
  registerSound(...[name, onTrigger, data]: Parameters<SoundEngine["registerSound"]>): void { this.sounds.set(name, { onTrigger, ...(data && { data: data as { type?: string } }) }); }
  async superdough(...[value, at]: Parameters<SoundEngine["superdough"]>): Promise<void> {
    await this.pass(this.costs[0]?.[0] ?? 0);
    if (at < this.now) return void this.costs.shift();
    const handle = await this.getSound(value.s as string)!.onTrigger(at, value, () => {});
    if (!handle || this.now > at) return;
    handle.node.connect({} as AudioNode);
    this.heard.push({ at, get closes() { return (handle.node as unknown as { closes?: number }).closes ?? null; } });
  }
}
vi.stubGlobal("GainNode", class { closes: number | undefined; connect() {} gain = { setTargetAtTime: (_: number, at: number) => { this.closes = at; } }; });
afterAll(() => vi.unstubAllGlobals());
const settled = async () => { for (let i = 0; i < 100; i++) await null; };

test("a key that was pressed sounds, once, however long the first tries take", async () => {
  const some: [number, number][] = [[0, 0], [0, 4], [6, 0], [0, 30], [9, 9]];
  for (const a of some) for (const b of some) for (const c of [[0, 0], [0, 9], [0, 12]] as [number, number][]) {
    const engine = new Slow([a, b, c]), letGo = hold(engine, { s: "triangle", note: 60 }, 0.5), case_ = JSON.stringify([a, b, c]);
    await settled();
    expect(engine.heard.length, case_).toBe(1);
    expect(engine.heard[0]!.closes, case_).toBeNull();
    engine.now = 3;
    letGo();
    expect(engine.heard[0]!.closes, case_).toBeCloseTo(engine.heard[0]!.at + 2, 6);
  }
});

test("let go before its recording had come, it is as long as it was held; after a second nobody wants it any more", async () => {
  for (const [fetched, times] of [[600, 1], [1500, 0]] as const) {
    const engine = new Slow([[0, fetched]]), letGo = hold(engine, { s: "triangle" }, 0.5);
    engine.meanwhile = letGo;
    await settled();
    expect(engine.heard.map(({ at, closes }) => Number((closes! - at).toFixed(3))), `${fetched} ms`).toEqual(times ? [0.2] : []);
  }
});

test("whoever keeps the clock is told when a note sounds, however long its recording was on its way, and never of one that does not", async () => {
  for (const [fetched, times] of [[20, 1], [900, 1], [4000, 1]] as const) {
    const told = vi.fn(), engine = new Slow([[0, fetched]]);
    hold(engine, { s: "triangle" }, 0.5, told);
    await settled();
    expect([told.mock.calls.length, engine.heard.length], `${fetched} ms`).toEqual([times, times]);
  }
});

test("a recording that is not clipped plays to its end", async () => {
  const engine = new Slow([[0, 20]], "sample"), letGo = hold(engine, { s: "triangle" }, 0.5);
  await settled();
  letGo();
  expect(engine.heard).toEqual([{ at: engine.heard[0]!.at, closes: null }]);
  expect(engine.stopped).toBe(1);
});
