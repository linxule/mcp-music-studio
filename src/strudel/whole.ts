/** @file The engine as a file of its own (scripts/build-strudel.mjs), for a page that fetches it (fetched.ts) or carries it inside (src/shared/standalone.ts). */
import { HERE } from "./here.js";
import { createEngine } from "./player.js";

(globalThis as Record<symbol, unknown>)[HERE] = createEngine;
