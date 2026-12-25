// The icon as a flat drawing: `node dev/icon/drawing.mjs` writes assets/icons/logo.svg, and with fewer and thicker lines logo-small.svg, for a browser's tab.
import { writeFileSync } from "node:fs";
import { field } from "./field.mjs";
const base = { gap: 1, power: 1 };
const cut = (head, lines, turn, [ground, ink, red, under]) => { const h = field({ ...base, ...head }), l = field({ ...base, ...lines }); return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><defs><clipPath id="n"><g>${h.note.replace("/><path", "/></g><path").replace(/<\/g>/, "")}</g></clipPath></defs><rect width="100" height="100" fill="${ground}"/><g transform="rotate(${turn} 50 50)"><path fill="${ink}" d="${l.bands}"/><g fill="${red}">${h.note}</g>UNDER</g></svg>`.replace(/<defs>.*<\/defs>/, `<defs><clipPath id="n">${h.note}</clipPath></defs>`).replace("UNDER", `<path fill="${under}" clip-path="url(#n)" d="${l.bands}"/>`); };

const petrol = ["#04636f", "#f7ead8", "#f0380f", "#ff7440"], lines = (more) => ({ under: [0, 140], lean: 0.3, lines: 3, more: 1, ...more });
const L = { cx: 48, cy: 45, rx: 28, ry: 18, tilt: 24, edge: [-56, 99], under: [0, 125.5], lean: 0.3, lines: 4, more: 1, thick: [0.5, 0.52] };
const save = (name, head, l) => writeFileSync(new URL(`../../assets/icons/${name}`, import.meta.url), cut(head, l, 8, petrol) + "\n");
save("logo.svg", { cx: 46, cy: 61, rx: 34, ry: 27, stem: 20, tilt: 38 }, L);
save("logo-small.svg", { cx: 45, cy: 57, rx: 37, ry: 30, stem: 23, tilt: 36 }, lines({ cx: 45, cy: 56, rx: 30, ry: 20, edge: [-50, 110], thick: [0.46, 0.5] }));
