// Previously loaded widgets still request these immutable URLs. The 0.17.0
// Worker and npm carried different Strudel builds, so keep both names intact.
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { fnv1a32 } from "../src/shared/safe-json.ts";
import { STRUDEL_FILE } from "../src/generated/strudel-file.ts";
import { STAGE_FIGURES_FILE } from "../src/generated/stage-figures-file.ts";
import { VERSION } from "../src/version.ts";

process.chdir(fileURLToPath(new URL("../", import.meta.url)));
const origin = "https://music-studio.linxule.com";
const retained = {
  "strudel-1.4.0-92f7d1398402.js": "92f7d1398402327da517525b724e94735d16b91e7f398f2a7147764a3b1332f6",
  "strudel-1.4.0-258f0aa70cc8.js": "258f0aa70cc83172e6718c09689f8d8f27d2624e1cf532882e295ad3c35aae03",
  "stage-figures-0.17.0-a9c5e9c52cab.js": "a9c5e9c52cabf669e102683cfd6a1ef9f1269032d4ee1dc807e4311e7547b63f",
};
async function live(path) {
  const res = await fetch(origin + path, { signal: AbortSignal.timeout(60000) });
  if (!res.ok) throw new Error(path + ": HTTP " + res.status);
  return Buffer.from(await res.arrayBuffer());
}

if (process.argv[2] === "retain") {
  mkdirSync("worker/static/engine", { recursive: true });
  for (const [file, digest] of Object.entries(retained)) {
    const bytes = await live("/engine/" + file);
    if (createHash("sha256").update(bytes).digest("hex") !== digest) throw new Error("Unexpected bytes for " + file);
    writeFileSync("worker/static/engine/" + file, bytes);
  }
} else if (process.argv[2] === "verify") {
  const { status, version, widgets } = JSON.parse((await live("/health")).toString());
  if (status !== "ok" || version !== VERSION || widgets.engine !== STRUDEL_FILE || widgets.stageFigures !== STAGE_FIGURES_FILE) {
    throw new Error("Deploy this version's Worker before publishing to npm.");
  }
  for (const [key, file] of [["abc", "mcp-app"], ["strudel", "strudel-app"]]) {
    const html = readFileSync("dist/" + file + ".html", "utf8");
    if (widgets[key] !== fnv1a32(html) + "-" + html.length) throw new Error("Worker widget differs: " + file);
  }
  for (const file of [STRUDEL_FILE, STAGE_FIGURES_FILE]) {
    const bytes = await live("/engine/" + file);
    if (!bytes.equals(readFileSync("dist/engine/" + file))) throw new Error("Worker engine differs: " + file);
    console.log("Matched /engine/" + file);
  }
} else {
  throw new Error("Usage: bun scripts/worker-engines.mjs retain|verify");
}
