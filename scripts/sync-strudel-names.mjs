#!/usr/bin/env bun
/**
 * What a pattern can call in our player and Strudel's reference has no entry for: src/shared/data/strudel-names.json.
 * The search asks it before it calls a name somebody's own. After sync-strudel-reference.mjs: bun scripts/sync-strudel-names.mjs
 */
import { writeFileSync } from "node:fs";
import { strudelNames } from "../tests/helpers/names.ts";

const names = await strudelNames();
writeFileSync(new URL("../src/shared/data/strudel-names.json", import.meta.url), `${JSON.stringify(names)}\n`);
console.log(`${names.length} names`);
process.exit(0);
