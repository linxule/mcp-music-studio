// What holds for every pattern that a server reads: it is over in time, it stays within its memory, its answer has
// an end, and the next one is read as if there had been none before.
// Used by tests/sealed.test.ts and, for the versions of Node and for Bun, by scripts/check-sealed.mjs.

const plain = "s('bd*4')";
/** None of these ever ends by itself, or not soon. */
export const ENDLESS = {
  "at once": `while (true) {} ${plain}`,
  "after something to wait for": `await Promise.resolve(); for (;;) {} ${plain}`,
  "after a while": `await new Promise((r) => setTimeout(r, 20)); for (;;) {} ${plain}`,
  "waiting": `await new Promise(() => {}); ${plain}`,
  "one promise after the other": `const again = () => Promise.resolve().then(again); await again(); ${plain}`,
  "one timer after the other": `await new Promise(() => { const again = () => setTimeout(again, 0); again() }); ${plain}`,
  "calling itself": `const again = () => again() + 1; again(); ${plain}`,
  "whatever is caught": `for (;;) { try { for (;;) {} } catch {} finally { continue } } ${plain}`,
  "in a text": `/^(\\w+\\s?)*$/.test('a'.repeat(60) + '!'); /(x+x+)+y/.test('x'.repeat(60)); ${plain}`,
  "in one long step": `let x = 3n; for (let i = 0; i < 40; i++) x = x * x; ${plain}`,
  "in a number": `Array.from({ length: 2e6 }, (_, i) => 2e6 - i).sort((a, b) => { let n = 0; while (n < 100) n++; return a - b }); ${plain}`,
  "when it is drawn": `onFrame(() => { for (;;) {} }); ${plain}`,
  "when it remembers": `remember('n', 0, { merge: () => { for (;;) {} } }); ${plain}`,
  "when it is asked for its notes": `${plain}.fmap((v) => { for (;;) {} })`,
  "in a later bar": `${plain}.withHap((h) => { if (h.part.begin >= 9) for (;;) {} return h })`,
  "when its answer is written": `${plain}.fmap((v) => ({ ...v, x: { valueOf() { for (;;) {} } } }))`,
  "with more cycles than there are": `${plain}.fast(1e9)`,
};
/** More than there is. */
export const TOO_MUCH = {
  "of a list": `const a = []; for (;;) a.push([1, 2, 3, 4]); ${plain}`,
  "of a text": `let t = 'x'; for (;;) t += t; ${plain}`,
  "of a text at once": `'x'.repeat(2 ** 29); ${plain}`,
  "of bytes": `const a = []; for (;;) a.push(new Uint8Array(2 ** 24)); ${plain}`,
  "of bytes at once": `new ArrayBuffer(2 ** 40); ${plain}`,
  "of an array at once": `Array(1e9).fill(0); ${plain}`,
  "of depth": `let a = []; for (let i = 0; i < 1e6; i++) a = [a]; JSON.stringify(a); String(a); ${plain}`,
  "whatever is caught": `const a = []; for (;;) { try { a.push(new Array(1e5).fill(1)) } catch { } } ${plain}`,
  "in the bars that are read": `${plain}.fmap((v) => ({ ...v, x: Array.from({ length: 1e5 }, (_, i) => i) }))`,
};
/** Short texts that Strudel makes something very large of when it only reads them, or something very deep. */
const deep = (open, close, n) => open.repeat(n) + "1" + close.repeat(n);
export const SHORT = {
  "a rhythm": `s("bd(3,1000000000)")`,
  "a rhythm of large numbers": `s("bd(1000000000,1000000001)")`,
  "a rhythm in backticks": "s(`bd(3,1000000000)`)",
  "a rhythm in tidal": 'tidal`d1 $ s "bd(3,1000000000)"`',
  "a rhythm given by a pattern": `s("bd(<3 5>,<1000000000 8>)")`,
  "many rhythms": `s("${"bd(3,4000) ".repeat(3000)}")`,
  "faster": `s("bd*1000000000")`,
  "again and again": `s("bd!1000000000")`,
  "a range": `s("0 .. 1000000000")`,
  "ranges over groups": `s("${"..[".repeat(28)}")`,
  "ranges over a long row": `s("${"0 ..<".repeat(40)}${"a,".repeat(20000)}")`,
  ...Object.fromEntries(["[", "<", "(", "{", "`", "${", "K(", "a=>", "-", "!"].flatMap((open) => [[`many ${open} in a string`, `s("${open.repeat(20000)}")`], [`many ${open}`, open.repeat(20000)]])),
  "steps within steps": `s("${deep("[", "]", 3000)}")`,
  "calls within calls": deep("K(", ")", 3000),
};
/** An answer without end. What is told of it is short. */
export const LOUD = {
  "an error": `throw new Error('x'.repeat(5e6))`,
  "sounds": `s(Array.from({ length: 30000 }, (_, i) => 'n' + i).join(' '))`,
  "names of parts": `const all = {}; for (let i = 0; i < 3000; i++) s('bd').p('part' + i + 'y'.repeat(300)); ${plain}`,
  "the console": `for (let i = 0; i < 1e5; i++) console.log('z'.repeat(200) + i); ${plain}`,
  "controls": `${plain}.fmap((v) => Object.fromEntries(Array.from({ length: 5000 }, (_, i) => ['k' + i, 'v'.repeat(1000)])))`,
};
/** Each changes the world it runs in for the worse. */
export const SPOILING = {
  "the lists": `for (const k of ['map', 'filter', 'push', 'concat', 'flatMap', 'sort']) Array.prototype[k] = () => []; ${plain}`,
  "the texts": `String.prototype.slice = () => 'spoiled'; String.prototype.replace = () => 'spoiled'; ${plain}`,
  "the objects": `Object.keys = Object.entries = Object.fromEntries = Object.assign = () => ({}); ${plain}`,
  "Strudel": `Pattern.prototype.queryArc = () => []; Pattern.prototype.p = () => 1; Pattern.prototype.fast = null; ${plain}`,
  "a name": `globalThis.s = globalThis.note = globalThis.stack = () => silence; globalThis.left = 'here'; ${plain}`,
  "the promises": `Promise.prototype.then = () => {}; ${plain}`,
  "its answer": `JSON.parse = () => ({}); JSON.stringify = () => { throw 1 }; ${plain}`,
  "all that is there": `for (const k of Object.getOwnPropertyNames(globalThis)) { try { delete globalThis[k] } catch { } }`,
};
const ORDINARY = `setcps(0.5)
$: s("bd*2, ~ cp").bank("RolandTR909")
bass: note("<c2 eb2 g1 bb1>").s("sawtooth").lpf(sine.range(300, 900).slow(8)).gain(.6)
$: chord("<Cm7 Bb>").voicing().s("gm_epiano1").room(.4)`;

/**
 * `validate`: what the server asks. `check(truth, says)`: fails with these words. `cost`: told how long each took.
 * `more`: given `run`, holds other patterns to the same.
 */
export async function limits(validate, check, cost = () => {}, more = null) {
  const ordinary = JSON.stringify(await validate(ORDINARY));
  check(JSON.parse(ordinary).ok && /bass/.test(JSON.parse(ordinary).reading), `the ordinary pattern is read: ${ordinary.slice(0, 300)}`);
  const run = async (kind, name, code, holds) => {
    const began = performance.now(), said = await validate(code), ms = performance.now() - began, words = JSON.stringify(said);
    cost(`${kind}: ${name}`, ms, said);
    check(typeof said?.ok === "boolean", `${kind}, ${name}: there is an answer`);
    check(ms < 20_000, `${kind}, ${name}: it is over in time, and not after ${Math.round(ms)} ms`);
    check(words.length < 60_000, `${kind}, ${name}: the answer has an end, and not ${words.length} characters`);
    holds?.(said, words);
    const after = JSON.stringify(await validate(ORDINARY));
    check(after === ordinary, `${kind}, ${name}: the next pattern is read as if nothing had been, and not: ${after.slice(0, 300)}`);
  };
  for (const [kind, all] of Object.entries({ endless: ENDLESS, "too much": TOO_MUCH, short: SHORT, loud: LOUD, spoiling: SPOILING })) for (const [name, code] of Object.entries(all)) await run(kind, name, code);
  await more?.(run, check);
}
