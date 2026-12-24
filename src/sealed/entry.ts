/** @file The world that the pattern runs in, inside QuickJS (scripts/build-sealed.mjs makes a script of it). */
import { forget, missed, wake } from "./world.js";
// eslint-disable-next-line import/order -- the world first, then what lives in it
import * as core from "@strudel/core";
import { language } from "./intact.js";
import { running } from "./runs.js";
import { shorten } from "./shorter.js";

shorten(core);
const { looks, held, ask, was, run } = running();
/* eslint-disable-next-line @typescript-eslint/no-explicit-any */
(globalThis as any).sealed = { run: (code: string): void => { forget(); void run(code); }, wake, looks, held, ask, was, missed, language: language() };
