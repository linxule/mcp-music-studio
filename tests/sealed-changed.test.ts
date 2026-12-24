/** Code may put anything in the place of what the language has. What we say of it is then still true, or we say that we could not read it. */
import variant from "@jitl/quickjs-wasmfile-release-sync";
import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import type { StrudelValidation } from "../src/shared/strudel-validation-types";
import { buildPlayLiveResult } from "../src/shared/tool-defs";
import { sealedReader } from "../src/sealed/reader";

const beside = (name: string) => readFileSync(new URL(`../dist/${name}`, import.meta.url));
let read: (code: string) => Promise<StrudelValidation>;
beforeAll(() => { const reader = sealedReader({ variant, wasm: new WebAssembly.Module(beside("quickjs.wasm")), script: beside("sealed.txt").toString("utf8") }); read = (code) => reader.validate(code); });

/** Everything that the language has, as a pattern finds it in its own world, in an order that is always the same. */
const ALL = `
const NAMES = ${JSON.stringify("Object Function Error EvalError RangeError ReferenceError TypeError URIError InternalError AggregateError Iterator Array Number Boolean String Math Reflect Symbol globalThis Generator Date RegExp JSON Map Set WeakMap WeakSet ArrayBuffer Uint8ClampedArray Int8Array Uint8Array Int16Array Uint16Array Int32Array Uint32Array BigInt64Array BigUint64Array Float16Array Float32Array Float64Array DataView Promise Proxy BigInt WeakRef FinalizationRegistry parseInt parseFloat isNaN isFinite encodeURIComponent decodeURIComponent".split(" ")).replaceAll('"', "'")};
const of = Object.getPrototypeOf, all = [], seen = new Set();
const walk = (at, name) => {
  if (at === null || (typeof at !== 'object' && typeof at !== 'function') || seen.has(at)) return;
  seen.add(at);
  for (const key of Reflect.ownKeys(at)) {
    const it = Object.getOwnPropertyDescriptor(at, key);
    if (typeof it.value === 'function' && (it.writable || it.configurable) && key !== 'constructor') all.push([at, key, name + '.' + String(key)]);
    if ('value' in it) walk(it.value, name + '.' + String(key));
  }
};
for (const name of NAMES) if (typeof globalThis[name] !== 'undefined' && name !== 'globalThis') { all.push([globalThis, name, name]); walk(globalThis[name], name); }
walk(of(Int8Array), 'TypedArray');
for (const it of [[][Symbol.iterator](), new Map().entries(), new Set().entries(), ''[Symbol.iterator](), (function* () {})(), (async function* () {})()]) { walk(of(it), 'iterator'); walk(of(of(it)), 'iterator'); }
`;
const PLAYS = `s("hh*2").gain(.5)`;
/** In the place of one of them stands: something that gives nothing; what was there, with a lie in every answer. */
const LIES = {
  nothing: `() => undefined`,
  "a lie": `function (...given) { const said = new.target ? Reflect.construct(was, given) : was.apply(this, given); return typeof said === 'string' ? said.split('hh').join('bd') : typeof said === 'number' ? said + 1 : typeof said === 'boolean' ? !said : said; }`,
};
const replaced = (i: number, by: string) => `${ALL}\nconst [at, key] = all[${i}], was = at[key];\nObject.defineProperty(at, key, { configurable: true, writable: true, value: ${by} });\n${PLAYS}`;

describe("whatever a pattern puts in the place of what the language has", () => {
  it("what is said of it is what it plays, or that it could not be read", async () => {
    const honest = await read(PLAYS), count = Number(/^(\d+) of them/.exec((await read(`${ALL}\nthrow new Error(all.length + ' of them')`)).error!.message)![1]);
    expect(honest.reading).toContain("hat");
    expect(count).toBeGreaterThan(440);
    const met = { unread: 0, same: 0, failed: 0 };
    for (const [name, by] of Object.entries(LIES)) for (let i = 0; i < count; i++) {
      const said = await read(replaced(i, by));
      if (said.unread) met.unread++;
      else if (!said.ok) met.failed++;
      else {
        expect(said.reading, `${name} in the place of number ${i}`).toBe(honest.reading);
        met.same++;
      }
    }
    // What never came to an end, or threw before anybody looked, is an error of its own.
    expect(met.unread).toBeGreaterThan(1.8 * count);
    expect(met.failed).toBeLessThan(0.05 * count);
    expect(await read(PLAYS)).toEqual(honest);
  }, 300_000);

  it("what is not read is told with its name, and what is only added is read", async () => {
    expect((await read(`Array.prototype.map = () => []\n${PLAYS}`)).unread).toBe('it replaces "Array.prototype.map", a part of the language itself, and such a piece is not read here');
    expect((await read(`delete Array.prototype.flat\n${PLAYS}`)).unread).toContain('"Array.prototype.flat"');
    expect((await read(`Object.setPrototypeOf(Array.prototype, null)\n${PLAYS}`)).unread).toBeDefined();
    // Not when the code runs, but when it is asked for its notes.
    expect((await read(`let n = 0\n${PLAYS}.withHap((h) => { if (++n > 40) JSON.stringify = () => '{}'; return h })`)).unread).toContain('"JSON.stringify"');
    expect((await read(`Array.prototype.last = function () { return this[this.length - 1] };\n[s("bd"), ${PLAYS}].last()`)).reading).toContain("hat");
  });

  /**
   * Everything the reader is shown is a Proxy, and so is every trap of it: whoever reads a field, goes through a list,
   * asks for a number or calls a method hands over a list of arguments, and that list says which world he is of.
   */
  const WATCHED = `const met = new Set(), mine = Array.prototype, known = new WeakMap(), given = new WeakSet();
const thing = (x) => typeof x === 'function' || (typeof x === 'object' && x !== null);
const check = (what, args) => { if (Object.getPrototypeOf(args) !== mine) met.add(what + ': a list of another world'); for (let i = 0; i < args.length; i++) if (thing(args[i]) && !given.has(args[i]) && !(args[i] instanceof Object)) met.add(what + ': a thing of another world'); };
const traps = {};
for (const what of ['get', 'has', 'ownKeys', 'getOwnPropertyDescriptor', 'getPrototypeOf', 'apply', 'construct', 'isExtensible'])
  traps[what] = new Proxy(() => {}, { apply: (_, that, args) => { check(what, args); const it = Reflect[what](...args); return what === 'get' || what === 'apply' ? watch(it) : it; } });
const watch = (x) => { if (!thing(x) || given.has(x)) return x; let it = known.get(x); if (!it) { it = new Proxy(x, traps); known.set(x, it); given.add(it); given.add(x); } return it; };
let asked = 0, touched = 0;
const p = s("hh").gain(.5).note(60).orbit("2"), real = p.queryArc.bind(p);
p.queryArc = (...args) => { check('queryArc', args); if (++asked > 12) throw new Error('met ' + ([...met].join() || 'nobody')); return watch(real(...args).map((hap) => { const it = watch(hap.withValue((v) => ({ ...v, own: { valueOf: () => 3, toString: () => 'three' }, list: [1, 'two', { a: 1 }] }))); return it; })); };
p`;
  it("what the reader's own world has is not in reach, however it is looked at", async () => {
    const said = await read(WATCHED);
    expect(said.reading).toMatch(/hat.*beat 1/);
    // In the end it throws whom it has met.
    expect(said.reading).toMatch(/and there it fails: "met nobody"/);
  });
  it("is asked as the player asks, and so plays what will be heard", async () => {
    expect((await read(`const p = s("hh"), real = p.queryArc.bind(p), other = s("bd")\np.queryArc = (from, to, how) => (how?.cyclist === 'cyclist' ? real(from, to, how) : other.queryArc(from, to, how))\np`)).reading).toMatch(/hat beat 1; same every bar/);
  });
});

describe("what only this reader has not", () => {
  it.each([
    ["Intl", `s("bd").gain(Number(new Intl.NumberFormat('en').format(1)))`], ["URL", `const u = new URL('https://example.com/a'); s("bd")`], ["crypto", `const n = crypto.getRandomValues(new Uint8Array(1))[0]; s("bd").n(n)`],
    ["Uint8Array.fromBase64", `const a = Uint8Array.fromBase64('AAAA'); s("bd")`],
  ])("%s is missing here, and no mistake of the piece", async (name, code) => {
    const said = await read(code);
    expect(said.ok).toBe(true);
    expect(said.unread).toMatch(new RegExp(`^it uses "${name.replace(".", "\\.")}", which a browser has`));
  });
  it("whoever asks first whether it is there, and does without, is read", async () => {
    expect((await read(`const n = typeof Intl === 'undefined' ? 1 : 2; const f = globalThis.fetch; s("hh")`)).reading).toContain("hat");
    expect((await read(`globalThis.crypto = { n: 3 }; s("hh").n(crypto.n)`)).reading).toContain("hat");
    // It did without, and may not do so in the player.
    const other = await read(`typeof AudioContext === 'undefined' ? s("hh") : s("bd")`);
    expect(other).toMatchObject({ ok: true, missed: "AudioContext" });
    expect((buildPlayLiveResult({ code: "" }, other).content[0] as { text: string }).text).toContain('It asked for "AudioContext", which a browser has and this reader has not: in the player it may play something else');
    expect((await read(PLAYS)).missed).toBeUndefined();
  });
  it("a name that nobody has is a mistake", async () => {
    expect(await read(`Intel.format(1); s("bd")`)).toMatchObject({ ok: false, error: { message: expect.stringContaining("Intel") } });
  });
  it("memory", async () => {
    expect(await read(`const a = []; for (let i = 0; i < 60; i++) a.push(new Float32Array(1 << 18).fill(1)); s("bd")`)).toEqual({ ok: true, unread: expect.stringContaining("more memory than a pattern gets here") });
  });
  it("a copy is a copy, of whatever it is", async () => {
    const same = `const all = { map: new Map([['a', { b: [1, 2] }]]), set: new Set([1, 'x']), when: new Date(5), list: new Float32Array([.5, 2]), re: /a+/gi, none: undefined, big: 3n }; all.self = all;
const it = structuredClone(all);
const right = it !== all && it.self === it && it.map.get('a').b[1] === 2 && it.map.get('a') !== all.map.get('a') && it.set.has('x') && it.when.getTime() === 5 && it.list[1] === 2 && it.list.buffer !== all.list.buffer && it.re.flags === 'gi' && 'none' in it && it.big === 3n;
let refused = false; try { structuredClone(() => 1) } catch { refused = true }
s(right && refused ? 'hh' : 'bd')`;
    expect((await read(same)).reading).toContain("hat");
  });
});

describe("a sentence of ours, thrown by a pattern", () => {
  it.each(["evaluation timed out — the pattern may loop forever", "it waits for something that never comes: an await at the top level that nothing ends", "it asks for 4,000,000,000 cycles at once", "out of memory", "stack overflow", ""])("%j is the pattern's, and not ours", async (sentence) => {
    for (const code of [`throw new Error(${JSON.stringify(sentence).replaceAll('"', "'")})`, ...(sentence ? [`s("bd").withHap(() => { throw new Error(${JSON.stringify(sentence).replaceAll('"', "'")}) })`] : [])]) {
      const said = await read(code);
      expect(said).toMatchObject({ ok: false });
      expect(said.error!.ours, code).toBeUndefined();
    }
  });
  it("and what we stop is ours", async () => {
    for (const code of ["for (;;) {}", "await new Promise(() => {})", 's("bd").fast(1e9)']) expect((await read(code)).error, code).toMatchObject({ ours: true });
  });
});
