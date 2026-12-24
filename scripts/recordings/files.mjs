// The recorded notes and the sounds of the shelf are too big for the repository. This makes sure the
// Worker has every one of them before it is deployed: a deploy without them would take them away
// from everybody. Each of the two is kept as an archive with a GitHub release of its own.
// Usage: bun scripts/recordings/files.mjs                          checks, and fetches what is missing
//        bun scripts/recordings/files.mjs --pack <name> <folder>   makes `recordings` or `sounds`, and notes its checksum
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { shelf, takesOf } from "../../src/strudel/sounds/shelf.ts";
import { checked, sumOf } from "../sounds/checked.mjs";

const here = (path) => fileURLToPath(new URL(`../../${path}`, import.meta.url));
const { sets } = JSON.parse(readFileSync(here("src/sound/recordings.json"), "utf8"));
const ARCHIVES = {
  recordings: { version: 1, wanted: Object.entries(sets).flatMap(([set, notes]) => notes.map(([pitch]) => `${set}-${Math.round(pitch)}.mp3`)) },
  sounds: { version: 1, wanted: [...new Set(Object.values(shelf).flatMap((own) => Object.values(own).flat()).flatMap((written) => takesOf(written).flat()))] },
};
const tar = (...args) => {
  if (spawnSync("tar", args, { stdio: "inherit", env: { ...process.env, COPYFILE_DISABLE: "1" } }).status !== 0) throw new Error("tar failed");
};
const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");
const placeOf = (name) => {
  const { version, wanted } = ARCHIVES[name], files = here(`worker/static/${name}/${version}`);
  return { wanted, files, sums: here(`worker/static-${name}.sha256`), release: `${name}-${version}`, missing: (dir) => wanted.filter((file) => !existsSync(join(dir, file))) };
};

const [, , doing, only, folder] = process.argv;
if (doing === "--pack") {
  const { files, wanted, sums, release, missing } = placeOf(only);
  if (missing(files).length) throw new Error(`Not here: ${missing(files).slice(0, 5).join(", ")}…`);
  if (only === "sounds" && sumOf(files, wanted) !== checked()) throw new Error("These are not the files that scripts/sounds/check.py measured and found well. Run it first.");
  const out = join(folder, `${release}.tar`), list = join(mkdtempSync(join(tmpdir(), "pack-")), "list");
  writeFileSync(list, wanted.toSorted().join("\n"));
  tar("-cf", out, "-C", files, "-T", list);
  writeFileSync(sums, `${sha256(readFileSync(out))}  ${release}.tar\n`);
  console.log(out);
} else for (const name of Object.keys(ARCHIVES)) {
  const { files, wanted, sums, release, missing } = placeOf(name);
  if (missing(files).length) {
    const url = `https://github.com/linxule/mcp-music-studio/releases/download/${release}/${release}.tar`;
    console.log(`${missing(files).length} of ${wanted.length} ${name} are not here. Fetching ${url}`);
    const response = await fetch(url);
    if (!response.ok) throw new Error(`${url}: ${response.status}`);
    const bytes = Buffer.from(await response.arrayBuffer());
    if (sha256(bytes) !== readFileSync(sums, "utf8").split(" ")[0]) throw new Error("This is not the archive that was made for this version");
    const dir = mkdtempSync(join(tmpdir(), `${name}-`)), unpacked = join(dir, "files");
    writeFileSync(join(dir, "archive.tar"), bytes);
    mkdirSync(unpacked);
    tar("-xf", join(dir, "archive.tar"), "-C", unpacked);
    if (missing(unpacked).length) throw new Error(`The archive does not have all of the ${name}`);
    mkdirSync(files, { recursive: true });
    cpSync(unpacked, files, { recursive: true });
    rmSync(dir, { recursive: true });
  }
  console.log(`${wanted.length} ${name} are ready`);
}
