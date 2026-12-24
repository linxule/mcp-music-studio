/**
 * @file Hearing: samples in, facts out. No page, no Web Audio, no ABC, no Strudel: it runs in a worker
 * thread, in Bun and in a test alike.
 *
 *     const heard = hear({ mix: listen(audioOf(whole)), parts: [{ name, trace: listen(audioOf(part), itsNotes) }], bars });
 *
 * `listen` hears a sound once and keeps a small trace of it, so that a long piece need never be in
 * memory as a whole: an `Ear` takes it as it comes. `hear` says what is in the traces.
 */
export * from "./heard.js";
export { audioOf, Ear, listen, type Trace } from "./listen.js";
export { hear, type Asked } from "./hear.js";
export { toneOf } from "./tone.js";
