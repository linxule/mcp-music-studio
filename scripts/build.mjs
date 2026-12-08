import { spawn } from "node:child_process";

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

await runPhase([
  ["sync-version", "bun", ["scripts/sync-version.mjs"]],
  ["build-stage-runtime", "bun", ["scripts/build-stage-runtime.mjs"]],
]);

await runPhase([
  ["tsc --noEmit", "bunx", ["tsc", "--noEmit"]],
  ["tsc -p tsconfig.server.json", "bunx", ["tsc", "-p", "tsconfig.server.json"]],
  ["vite build (mcp-app.html)", "bunx", ["vite", "build"], { INPUT: "mcp-app.html" }],
  ["vite build (strudel-app.html)", "bunx", ["vite", "build"], { INPUT: "strudel-app.html" }],
  ["vite build (share-host.html)", "bunx", ["vite", "build"], { INPUT: "share-host.html" }],
  ["bun build server.ts", "bun", ["build", "server.ts", "--outdir", "dist", "--target", "node"]],
  [
    "bun build strudel-validate-child.ts",
    "bun",
    ["build", "src/shared/strudel-validate-child.ts", "--outdir", "dist", "--target", "node"],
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
    ],
  ],
]);

await runPhase([
  ["collect-licenses", "bun", ["scripts/collect-licenses.mjs"]],
]);
