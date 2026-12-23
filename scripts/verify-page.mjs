// The page is built from the engine's markup, and scores arrive in links from strangers.
// Every known way ABC reaches a script or the network is drawn here, in a real browser:
// nothing may run, nothing may be fetched, and only music's own elements may be on the page.
// Real scores are drawn too, to see that nothing they need is thrown away.
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { build } from "vite";
import { proofs } from "../tests/fixtures/score/hostile.mjs";
import { BROWSER, engine } from "./lib/engine.mjs";

const root = new URL("..", import.meta.url);
const { output } = (await build({
  root: fileURLToPath(root), configFile: false, logLevel: "error",
  build: { write: false, minify: false, lib: { entry: fileURLToPath(new URL("lib/page-entry.ts", import.meta.url)), formats: ["iife"], name: "studio" } },
}))[0];

const scores = ["abc", "score"].flatMap((dir) => {
  const at = new URL(`tests/fixtures/${dir}/`, root);
  return readdirSync(at).filter((f) => f.endsWith(".abc")).map((f) => [f, readFileSync(new URL(f, at), "utf8")]);
});

const browser = await engine.launch();
const page = await browser.newPage();
const fetched = [];
page.on("request", (r) => { if (!/^(http:\/\/page\.test\/|data:|about:)/.test(r.url())) fetched.push(r.url()); });
await page.route("http://page.test/**", (route) =>
  route.request().url() === "http://page.test/" ? route.fulfill({ contentType: "text/html", body: "<!doctype html><div id=page></div>" }) : (fetched.push(route.request().url()), route.abort()));
await page.goto("http://page.test/");
await page.addScriptTag({ content: output[0].code });

const failures = [];
const elements = "svg g path text tspan rect";
for (const [name, abc] of Object.entries(proofs)) {
  const bad = await page.evaluate(async ([abc, elements]) => {
    delete window.__pwn;
    const at = document.getElementById("page");
    at.replaceChildren(...studio.buildPage(studio.drawScore(abc, 400).page).lines);
    await new Promise((done) => setTimeout(done, 25));
    const strange = [...at.querySelectorAll("*")].flatMap((e) => [
      ...(elements.split(" ").includes(e.localName) ? [] : [`<${e.localName}>`]),
      ...[...e.attributes].filter((a) => /^(on.*|.*href|style|src)$/i.test(a.name) || /url\(|script:/i.test(a.value)).map((a) => `${a.name}=${a.value}`),
    ]);
    return [window.__pwn ? `ran: ${window.__pwn}` : "", ...strange].filter(Boolean);
  }, [abc, elements]);
  if (bad.length) failures.push(`${name}: ${bad.slice(0, 3).join(", ")}`);
}
if (fetched.length) failures.push(`fetched: ${[...new Set(fetched)].slice(0, 5).join(", ")}`);

for (const [name, abc] of scores) for (const width of [340, 760]) {
  const { shown, drawn, ids, missing, bare, shared } = await page.evaluate(([abc, width]) => {
    const { score, page } = studio.drawScore(abc, width);
    const built = studio.buildPage(page);
    document.getElementById("page").replaceChildren(...built.lines);
    // Every symbol the engine set in its music font must have become a shape.
    const symbols = page.join("").match(/[\ue000-\uf8ff]/g) ?? [];
    return {
      drawn: symbols.length, shown: document.querySelectorAll("#page path[transform]").length,
      ids: built.notes.size, shared: (() => { const parts = [...built.notes.values()].flat(); return parts.length - new Set(parts).size; })(), bare: built.lines.filter((line) => line.querySelector("[data-note]") && !line.querySelector(".slW")).length, missing: score.voices.flatMap((v) => v.notes).filter((n) => n.pitches.length && !(built.notes.get(n.id)?.length > 1)).length,
    };
  }, [abc, width]);
  if (!drawn || shown < drawn || !ids || missing || bare || shared) failures.push(`${name} at ${width}px: ${drawn} symbols, ${shown} shown, ${ids} boxes, ${missing} notes without a head, ${bare} lines without a staff, ${shared} shapes claimed by two notes`);
}

// Words stay on the page in whatever font the device has. Ours is replaced by a wide one, as on Linux and Android.
await page.addStyleTag({ content: readFileSync(new URL("src/page/page.css", root), "utf8") + `
  #page { width: 380px }
  @font-face { font-family: "Iowan Old Style"; src: local("Courier New"), local("CourierNewPSMT"), local("Liberation Mono"), local("DejaVu Sans Mono") }
  @font-face { font-family: "Iowan Old Style"; font-weight: bold; src: local("Courier New Bold"), local("CourierNewPS-BoldMT"), local("Liberation Mono Bold"), local("DejaVu Sans Mono Bold") }` });
const edges = `X:1\nT:A title much longer than any phone is wide, and then some more of it\nC:Somebody With a Long Name, arranged by another\nM:4/4\nL:1/4\nK:C\nV:1 name="Contrabassoon"\nCDEF|GABc|cBAG|FED"^a remark that runs well past the end of the line"C|\nw: a-men a-men a-men a-men a-men a-men a-men strengths\nCDEF|]\n`;
for (const [name, abc] of [["words at the edges", edges], ...scores]) {
  const out = await page.evaluate(async ([abc]) => {
    // Where none of the wide fonts is installed this fails, and the page falls back to what there is.
    await Promise.allSettled(["", "bold "].map((weight) => document.fonts.load(`${weight}12px "Iowan Old Style"`)));
    const at = document.getElementById("page");
    at.replaceChildren(...studio.buildPage(studio.drawScore(abc, 380).page).lines);
    const { left, right } = at.getBoundingClientRect();
    return [...at.querySelectorAll("text")].filter((t) => t.textContent.trim()).flatMap((t) => {
      const box = t.getBoundingClientRect();
      return box.left < left - 1.5 || box.right > right + 1.5 ? [`"${t.textContent}" ${Math.round(box.left - left)}..${Math.round(box.right - left)}`] : [];
    });
  }, [abc]);
  if (out.length) failures.push(`${name}: off a 380 px page: ${out.slice(0, 3).join(", ")}`);
}
await browser.close();
console.log(`${BROWSER}: ${Object.keys(proofs).length} hostile scores, ${scores.length} real ones at two widths`);
for (const failure of failures) console.log(`FAIL ${failure}`);
process.exit(failures.length ? 1 : 0);
