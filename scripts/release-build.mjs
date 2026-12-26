// Restore the same verified build for a manual Worker deploy and for the npm tag.
// Only a successful push of this exact commit to main can supply release files.
import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

process.chdir(fileURLToPath(new URL("../", import.meta.url)));
const run = (bin, ...args) => execFileSync(bin, args, { encoding: "utf8" }).trim();
const sha = run("git", "rev-parse", "HEAD");
if (run("git", "status", "--porcelain", "--", ".", ":(exclude)src/source-info.ts")) {
  throw new Error("Deploy from a clean checkout of the verified commit.");
}
const repo = process.env.GITHUB_REPOSITORY || "linxule/mcp-music-studio";
const id = run("gh", "run", "list", "--repo", repo, "--workflow", "ci.yml",
  "--branch", "main", "--event", "push", "--commit", sha, "--status", "success",
  "--limit", "1", "--json", "databaseId", "--jq", ".[0].databaseId // empty");
if (!id) throw new Error("No successful main CI run found for " + sha);

const dir = mkdtempSync(join(tmpdir(), "studio-release-"));
try {
  run("gh", "run", "download", id, "--repo", repo, "--name", "studio-" + sha, "--dir", dir);
  if (!readFileSync(join(dir, "src/source-info.ts"), "utf8").includes("/blob/" + sha + "/SOURCE.md")) {
    throw new Error("The downloaded build does not point to this commit.");
  }
  for (const path of ["dist", "src/source-info.ts", "src/generated", "worker/static/strudel.js"]) {
    cpSync(join(dir, path), path, { recursive: true });
  }
  mkdirSync("worker/static/engine", { recursive: true });
  cpSync(join(dir, "dist/engine"), "worker/static/engine", { recursive: true });
  console.log("Restored " + sha + " from CI run " + id);
} finally {
  rmSync(dir, { recursive: true, force: true });
}
