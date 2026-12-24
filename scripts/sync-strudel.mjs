// To run with a new Strudel, or when a recording has moved.
//   1. Fetches the lists of recordings that Strudel's own page fetches at every start (its
//      prebake.mjs) and writes them down small: src/strudel/maps.json. With them in the player
//      every sound has its name before anything is fetched.
//   2. Asks the Strudel we build with for all its sounds and scales, for the checks on the server
//      and the tests. tests/strudel-lists.test.ts sees to it that nobody forgets.
//   node scripts/sync-strudel.mjs            both
//   node scripts/sync-strudel.mjs --offline  only 2
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { strudelLists } from "./lib/strudel-says.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));

const DOUGH = "https://raw.githubusercontent.com/felixroos/dough-samples/main";
/** In the order in which a later one may replace an earlier one's sound. */
const PACKS = [
  `${DOUGH}/tidal-drum-machines.json`,
  `${DOUGH}/piano.json`,
  `${DOUGH}/Dirt-Samples.json`,
  `${DOUGH}/vcsl.json`,
  `${DOUGH}/mridangam.json`,
  "https://raw.githubusercontent.com/tidalcycles/uzu-drumkit/main/strudel.json",
];
const ALIASES = "https://raw.githubusercontent.com/todepond/samples/main/tidal-drum-machines-alias.json";

const read = async (url) => {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${response.status} for ${url}`);
  return response.json();
};
if (!process.argv.includes("--offline")) {
  const packs = await Promise.all(PACKS.map(read));
  for (const [i, pack] of packs.entries()) if (typeof pack._base !== "string") throw new Error(`${PACKS[i]} does not say where its recordings are`);
  const text = JSON.stringify({ packs, aliases: await read(ALIASES) });
  writeFileSync(`${root}/src/strudel/maps.json`, text + "\n");
  console.log(`${packs.reduce((sum, pack) => sum + Object.keys(pack).length - 1, 0)} recordings, ${text.length} characters`);
}
const lists = await strudelLists(root);
writeFileSync(`${root}/src/shared/data/strudel-sounds.json`, lists.sounds);
writeFileSync(`${root}/tests/fixtures/strudel-scale-names.json`, lists.scales);
