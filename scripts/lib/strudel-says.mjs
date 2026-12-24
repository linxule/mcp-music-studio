/** What the Strudel we build with says of itself: the sounds it has registered and the scales it knows. */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { build } from "vite";
import { strudel } from "./strudel.mjs";

const ASK = "\0ask";

export async function strudelSays(root) {
  const { output } = await build({
    root, configFile: false, logLevel: "error",
    plugins: [{
      name: "ask",
      enforce: "pre",
      resolveId: (id) => (id === "ask" ? ASK : null),
      load: (id) => (id === ASK ? [
        `import ${JSON.stringify(join(root, "src/strudel/sound.ts"))};`,
        `import { soundMap } from "superdough";`,
        `import * as core from "@strudel/core";`,
        `import { ScaleType } from "@tonaljs/tonal";`,
        `import { gone } from ${JSON.stringify(join(root, "src/strudel/gone.ts"))};`,
        `import { shelf } from ${JSON.stringify(join(root, "src/strudel/sounds/shelf.ts"))};`,
        `gone(core, {});`,
        // Without the recorded instruments and the shelf: those are ours, and src/strudel/instrument-names.ts and sounds/shelf.ts have them.
        `export const said = { sounds: Object.entries(soundMap.get()).filter(([name, sound]) => sound.data.type !== "ours" && !(name in shelf)).map(([name]) => name), scales: ScaleType.all().flatMap(({ name, aliases }) => [name, ...aliases]) };`,
      ].join("\n") : null),
    }, strudel(root)],
    build: { write: false, minify: false, target: "node22", rollupOptions: { input: "ask", preserveEntrySignatures: "strict", output: { format: "es", codeSplitting: false } } },
  });
  const { said } = await import(`data:text/javascript;base64,${Buffer.from(output[0].code).toString("base64")}`);
  return said;
}

/** The lists that the checks on the server and the tests go by. `sounds` and `scales` are the text of their files. */
export async function strudelLists(root) {
  const said = await strudelSays(root), { packs, aliases } = JSON.parse(readFileSync(join(root, "src/strudel/maps.json"), "utf8"));
  const { version } = JSON.parse(readFileSync(join(root, "node_modules/superdough/package.json"), "utf8"));
  const sorted = (names) => [...new Set(names)].sort();
  const samples = sorted(packs.flatMap((pack) => Object.keys(pack).filter((name) => !name.startsWith("_"))));
  // The drum machines are the first pack: RolandTR808_bd.
  const machines = Object.keys(packs[0]).filter((name) => name.indexOf("_") > 0).map((name) => name.slice(0, name.indexOf("_")));
  const drumBanks = sorted([...machines, ...Object.entries(aliases).flat()]);
  // The engine knows a sound by its small letters, and one of a machine by the machine's short name too.
  const listed = new Set(samples.map((name) => name.toLowerCase())), short = Object.values(aliases).map((name) => `${name.toLowerCase()}_`);
  const rest = said.sounds.filter((name) => !listed.has(name) && !short.some((bank) => name.startsWith(bank)));
  const note = "Made by scripts/sync-strudel.mjs: not to be edited by hand.", text = (value) => `${JSON.stringify(value, null, 2)}\n`;
  return {
    sounds: text({ _comment: note, strudelReplVersion: version, samples, drumBanks, gm: sorted(rest.filter((name) => name.startsWith("gm_"))), synths: sorted(rest.filter((name) => !name.startsWith("gm_"))) }),
    scales: text({ _comment: `${note} They are written with colons in Strudel: .scale("C:whole:tone").`, strudelReplVersion: version, names: sorted(said.scales) }),
  };
}
