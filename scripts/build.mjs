import { spawn } from "node:child_process";
import { globSync, readFileSync, writeFileSync } from "node:fs";

const active = new Set();

function run(label, cmd, args, env) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, {
      env: env ? { ...process.env, ...env } : process.env,
      stdio: ["ignore", "pipe", "pipe"],
    });
    active.add(child);
    const out = [];
    const err = [];
    child.stdout.on("data", (d) => out.push(d));
    child.stderr.on("data", (d) => err.push(d));
    child.on("error", (error) => {
      active.delete(child);
      reject({
        label,
        error,
        stdout: Buffer.concat(out).toString("utf8"),
        stderr: Buffer.concat(err).toString("utf8"),
      });
    });
    child.on("close", (code, signal) => {
      active.delete(child);
      const stdout = Buffer.concat(out).toString("utf8");
      const stderr = Buffer.concat(err).toString("utf8");
      if (code === 0) {
        if (stdout) process.stdout.write(stdout);
        if (stderr) process.stderr.write(stderr);
        resolve();
      } else {
        reject({ label, code, signal, stdout, stderr });
      }
    });
  });
}

async function runPhase(steps) {
  try {
    await Promise.all(
      steps.map(([label, cmd, args, env]) => run(label, cmd, args, env)),
    );
  } catch (failure) {
    for (const child of active) {
      try {
        child.kill("SIGTERM");
      } catch {}
    }
    const detail = failure.error
      ? failure.error.message
      : `exit ${failure.code ?? failure.signal}`;
    process.stderr.write(`\n[build] FAILED: ${failure.label} (${detail})\n`);
    if (failure.stdout) process.stderr.write(failure.stdout);
    if (failure.stderr) process.stderr.write(failure.stderr);
    process.exit(1);
  }
}

await runPhase([["build-reader", "node", ["scripts/build-reader.mjs"]]]);
await runPhase([["build-strudel", "node", ["scripts/build-strudel.mjs"]]]);
await runPhase([["build-hearing", "node", ["scripts/build-hearing.mjs"]]]);

await runPhase([
  ["sync-version", "bun", ["scripts/sync-version.mjs"]],
  ["build-studio-schemas", "bun", ["scripts/build-studio-schemas.mjs"]],
  ["build-home", "bun", ["scripts/build-home.ts"]],
]);
await runPhase([["build-stage-figures", "node", ["scripts/build-stage-figures.mjs"]]]);

// Each bundler writes down what it put in a file, for collect-licenses.
const record = (file) => `--metafile=dist/bundled/${file}.json`;
await runPhase([
  ["build-sealed", "bun", ["scripts/build-sealed.mjs"]],
  ["tsc --noEmit", "bunx", ["tsc", "--noEmit"]],
  ["tsc -p tsconfig.server.json", "bunx", ["tsc", "-p", "tsconfig.server.json"]],
  ["bun build server.ts", "bun", ["build", "server.ts", "--outdir", "dist", "--target", "node", record("server.js")]],
  [
    "bun build strudel-validate-child.ts",
    "bun",
    ["build", "src/sealed/strudel-validate-child.ts", "--outdir", "dist", "--target", "node", record("strudel-validate-child.js")],
  ],
  [
    "bun build main.ts",
    "bun",
    [
      "build",
      "main.ts",
      "--outfile",
      "dist/index.js",
      "--target",
      "node",
      "--external",
      "./server.js",
      "--banner",
      "#!/usr/bin/env node",
      record("index.js"),
    ],
  ],
]);

// npm does not fetch these two for whoever imports us: without them their types are `any`, and no error.
const OPTIONAL = /^import [^;]*? from "(?:@modelcontextprotocol\/server|zod)";$/gm;
for (const file of globSync("dist/{server,src/**/*}.d.ts"))
  writeFileSync(file, readFileSync(file, "utf8").replace(OPTIONAL, (line) => `// @ts-ignore: an optional peer\n${line.replace(/\s+/g, " ")}`));

// For strudel.cc and pages like it; the Worker serves it as it is.
await runPhase([["bun build elsewhere.ts", "bun", ["build", "src/strudel/elsewhere.ts", "--outfile", "worker/static/strudel.js", "--target", "browser", "--minify",
  "--banner", "/*! Recorded instruments, kits and other sounds for Strudel, from Music Studio. AGPL-3.0-or-later. Source: https://github.com/linxule/mcp-music-studio. Recordings: University of Iowa Musical Instrument Samples; VSCO 2 Community Edition (CC0); and others, all named in THIRD_PARTY_NOTICES.md there. */"]]]);

// One at a time: Vite 8.4 refuses a second build of the same project while one runs.
for (const page of ["mcp-app.html", "strudel-app.html", "share-host.html", "home.html", "listen.html", "film.html", "privacy.html"])
  await runPhase([[`vite build (${page})`, "bunx", ["vite", "build"], { INPUT: page }]]);

await runPhase([
  ["collect-licenses", "bun", ["scripts/collect-licenses.mjs"]],
]);
