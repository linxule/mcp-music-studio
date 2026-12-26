import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import assert from "node:assert/strict";

const away = mkdtempSync(join(tmpdir(), "package-"));
process.on("exit", () => rmSync(away, { recursive: true, force: true }));
const [pack] = JSON.parse(execFileSync("npm", ["pack", "--ignore-scripts", "--json", "--pack-destination", away], { encoding: "utf8" }));
const files = new Set(pack.files.map(({ path }) => path));
for (const path of ["LICENSE", "LICENSES/MIT.txt", "SOURCE.md", "THIRD_PARTY_NOTICES.md",
  "dist/THIRD_PARTY_LICENSES.txt", "src/mcp-app.ts", "src/strudel-app.ts", "src/source-info.ts",
  "src/sealed/strudel-validate-child.ts", "vendor/abc2svg/COPYING.LESSER", "vendor/abc2svg/OFL.txt", "vendor/abc2svg/core/parse.js", "scripts/build-engine.mjs", "scripts/build-sealed.mjs", "dist/strudel-validate-child.js", "dist/sealed.txt", "dist/quickjs.wasm", "scripts/build-home.ts", "home.html", "listen.html", "server.ts", "main.ts", "mcp-app.html", "strudel-app.html",
  "privacy.html", "scripts/sync-version.mjs", "scripts/build.mjs", "scripts/build-reader.mjs", "scripts/build-hearing.mjs", "scripts/build-strudel.mjs", "scripts/build-stage-figures.mjs", "scripts/build-studio-schemas.mjs", "scripts/lib/strudel.mjs", "scripts/collect-licenses.mjs", "tsconfig.json",
  "tsconfig.server.json", "vite.config.ts", "bun.lock", "worker/src/index.ts",
  "worker/bun.lock", "worker/cloudflare.config.ts", "worker/wrangler.config.ts", "server.json", "kimi.plugin.json"])
  assert(files.has(path), `Published package is missing ${path}`);
for (const generated of ["src/generated/strudel-file.ts", "src/generated/stage-figures-file.ts", "src/generated/studio-tool-schemas.ts"])
  assert(!files.has(generated), `Published package should regenerate ${generated} from source rather than ship it`);
// The widgets ask for these packs by name and sha384 hash, from npm when our Worker does not answer.
const strudelWidget = readFileSync("dist/strudel-app.html", "utf8");
const sheetWidget = readFileSync("dist/mcp-app.html", "utf8");
const [, strudel] = /[`"'/](strudel-[\d.]+-[0-9a-f]{12}\.js)/.exec(strudelWidget);
const [, stageFigures] = /[`"'/](stage-figures-[\d.]+-[0-9a-f]{12}\.js)/.exec(sheetWidget);
assert(strudelWidget.includes(stageFigures), `dist/strudel-app.html is missing ${stageFigures}`);
for (const [asset, pages] of [[strudel, [strudelWidget]], [stageFigures, [sheetWidget, strudelWidget]]]) {
  assert(files.has(`dist/engine/${asset}`), `Published package is missing dist/engine/${asset}`);
  const expected = `sha384-${createHash("sha384").update(readFileSync(`dist/engine/${asset}`)).digest("base64")}`;
  for (const page of pages) assert(page.includes(expected), `Widget is missing expected integrity ${expected} for ${asset}`);
  assert.equal(`sha384-${createHash("sha384").update(readFileSync(`worker/static/engine/${asset}`)).digest("base64")}`, expected, `worker/static/engine/${asset} does not match dist/engine/${asset}`);
}
assert.equal(JSON.parse(readFileSync("package.json", "utf8")).license, "AGPL-3.0-or-later");
assert.equal(JSON.parse(readFileSync("kimi.plugin.json", "utf8")).license, "AGPL-3.0-or-later");
assert.match(readFileSync("LICENSE", "utf8"), /GNU AFFERO GENERAL PUBLIC LICENSE/);
assert.match(readFileSync("LICENSES/MIT.txt", "utf8"), /Copyright \(c\) 2025 Anthropic, PBC/);
for (const path of files) assert(!/(^|\/)(\.env(?:\.|$)|\.dev\.vars|node_modules\/|CLAUDE\.md)/.test(path), `Unexpected private input: ${path}`);

// Whoever has the package has the source, and can make the same from it (SOURCE.md): in a folder with nothing else but what it depends on.
const again = join(away, "again");
mkdirSync(again);
execFileSync("tar", ["-xzf", join(away, pack.filename), "-C", again, "--strip-components", "1"]);
rmSync(join(again, "dist"), { recursive: true });
symlinkSync(resolve("node_modules"), join(again, "node_modules"));
try { execFileSync("bun", ["run", "build"], { cwd: again, encoding: "utf8", stdio: "pipe" }); } catch (error) { assert.fail(`The package cannot be built from what it holds:\n${`${error.stdout}${error.stderr}`.slice(-2000)}`); }
for (const page of ["mcp-app.html", "strudel-app.html"]) assert(readFileSync(join(again, "dist", page)).length > 5e5, `The package builds a ${page} that is not whole`);

// Whoever imports it in TypeScript has no errors from us: alone in an empty project, and beside the SDK, whose types it then has.
const ours = join(away, "node_modules/mcp-music-studio");
mkdirSync(ours, { recursive: true });
execFileSync("tar", ["-xzf", join(away, pack.filename), "-C", ours, "--strip-components", "1"]);
const imports = 'import { createServer, type ServerOptions } from "mcp-music-studio";\nconst options: ServerOptions = { defaultRenderMode: "html" };\nexport const server = createServer(options);\n';
const compiles = (code, what, ...more) => {
  writeFileSync(join(away, "index.ts"), code);
  for (const [module, resolution] of [["nodenext", "nodenext"], ["esnext", "bundler"]]) try {
    execFileSync(resolve("node_modules/.bin/tsc"), ["--noEmit", "--strict", "--skipLibCheck", "false", "--target", "es2022", "--module", module, "--moduleResolution", resolution, ...more, "index.ts"], { cwd: away, encoding: "utf8" });
  } catch (error) { assert.fail(`An import of the package does not compile ${what} (${resolution}):\n${error.stdout || error}`); }
};
compiles(imports, "in an empty project");
// The SDK itself asks for the types of Node.
for (const peer of [...Object.keys(JSON.parse(readFileSync("package.json", "utf8")).peerDependencies), "@types/node"]) {
  mkdirSync(join(away, "node_modules", peer, ".."), { recursive: true });
  symlinkSync(resolve("node_modules", peer), join(away, "node_modules", peer));
}
compiles(`${imports}// @ts-expect-error: a server, and not anything\nexport const wrong: number = server;\n`, "beside the SDK", "--types", "node");
console.log(`Package source and license gate passed (${files.size} files, ${pack.size} packed bytes)`);
