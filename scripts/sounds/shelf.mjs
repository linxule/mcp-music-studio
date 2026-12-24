// Puts the finished sounds of the shelf where the Worker serves them, and writes their list for the player.
// Usage: bun scripts/sounds/shelf.mjs <folder>, after machines.py and cut.py; then hear.mjs and index.mjs
import { copyFileSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { KITS, plain, SHELF_URL, takesOf, THINGS } from "../../src/strudel/sounds/shelf.ts";

const folder = process.argv[2];
const here = (path) => fileURLToPath(new URL(`../../${path}`, import.meta.url));
const to = here("worker/static/sounds/1");
// strudel.json is written anew, and LICENSE stays.
for (const old of readdirSync(to, { withFileTypes: true })) if (old.isDirectory()) rmSync(`${to}/${old.name}`, { recursive: true });
const sounds = {}, origins = {}, cutFrom = JSON.parse(readFileSync(`${folder}/acoustic/origins.json`, "utf8"));
const count = { files: 0, bytes: 0 };
for (const made of ["shelf", "acoustic"]) for (const [name, i, note, file] of JSON.parse(readFileSync(`${folder}/${made}/files.json`, "utf8"))) {
  // A drum has its sounds in a row, an instrument has them note by note.
  const ways = note === null ? (sounds[name] ??= []) : ((sounds[name] ??= {})[note] ??= []);
  if (ways.length !== i) throw new Error(`${name}: ${i} is out of order`);
  ways.push(file);
  if (!(origins[name] = made === "shelf" ? "shelf" : cutFrom[name])) throw new Error(`${name}: nobody knows what it is cut from`);
  for (const one of takesOf(file).flat()) {
    mkdirSync(dirname(`${to}/${one}`), { recursive: true });
    copyFileSync(`${folder}/${made}/${one}`, `${to}/${one}`);
    count.files++;
    count.bytes += statSync(`${to}/${one}`).size;
  }
}
// A beat that was written for another kit has drums that this one never had. Then somebody else's stands in.
const BORROWED = {
  boom: { tb: "tin_tb" }, punch: { tb: "tin_tb" }, tin: { cp: "boom_cp", rd: "tin_cr" },
  trio: { sh: "hands_sh", tb: "hands_tb" }, garage: { cp: "hands_cp", cb: "trio_cb", sh: "hands_sh", tb: "hands_tb", perc: "hands_perc" },
  opera: { cp: "opera_rim", rd: "opera_hh", lt: "opera_bd", mt: "opera_sd", ht: "opera_sd", cb: "opera_perc", sh: "opera_hh", tb: "opera_hh" }, junk: { tb: "junk_oh" }, sun: { tb: "sun_oh" },
};
for (const [kit, drums] of Object.entries(BORROWED)) for (const [drum, from] of Object.entries(drums)) {
  if (sounds[`${kit}_${drum}`]) throw new Error(`${kit} has its own ${drum}`);
  sounds[`${kit}_${drum}`] = sounds[from].slice(0, 1);
}
// A kit as a whole, and the few drums that are from another work, its own or borrowed.
const kits = {};
for (const { name: kit } of KITS) {
  const drums = Object.keys(sounds).filter((name) => name.startsWith(`${kit}_`) && !Object.hasOwn(THINGS, name)), of = (name) => origins[name] ?? origins[BORROWED[kit][name.slice(kit.length + 1)]];
  const many = (work) => drums.filter((name) => of(name) === work).length, most = drums.map(of).toSorted((a, b) => many(b) - many(a))[0];
  kits[kit] = most;
  for (const name of drums) if (of(name) !== most) kits[name] = of(name);
}
const things = Object.fromEntries(Object.keys(THINGS).map((name) => [name, origins[name]]));
const lines = (all) => `{\n${Object.entries(all).map(([name, files]) => `  ${JSON.stringify(name)}: ${JSON.stringify(files)}`).join(",\n")}\n}\n`;
writeFileSync(here("src/strudel/sounds/shelf.json"), lines(sounds));
writeFileSync(here("src/strudel/sounds/origins.json"), `${JSON.stringify({ kits, things }, null, 1)}\n`);
writeFileSync(`${to}/strudel.json`, lines({ _base: SHELF_URL, ...Object.fromEntries(Object.entries(sounds).map(([name, own]) => [name, plain(own)])) }));
console.log(`${Object.keys(sounds).length} sounds, ${count.files} files, ${(count.bytes / 1e6).toFixed(1)} MB`);
