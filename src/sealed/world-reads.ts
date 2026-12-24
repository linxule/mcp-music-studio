/** @file What the reader's own world needs besides the language: the same clock that seal.ts hands to the pattern's. */
/* eslint-disable-next-line @typescript-eslint/no-explicit-any */
const world = globalThis as any;
world.performance = { now: world.work };
delete world.work;
