import { shape as drawn } from "./shape.mjs";
// The form of the glass over the decided outline.
export const shape = { ...drawn, high: 10, flat: 3.4, edge: 14, stemHigh: 10, stemFlat: 1.3, sink: 0.6, ior: 1.5, gap: 2.4, lift: 4 };
const base = {
  lamp: [-0.40, -0.52, 0.755], soft: 0.28, blur: 2.2, expose: 1, flash: [0.99, 0.34, 0.14], depth: [0.0005, 0.03, 0.05],
  print: { tooth: 0.038, flecks: 0, wobble: 0.08, thickInk: 0.05, cloudy: 0.08 },
  light: { sun: [0.74, 0.74, 0.74], sky: [0.28, 0.28, 0.28], spill: [1.0, 0.42, 0.15], warm: [1, 0.52, 0.3], dim: 0.34, contact: [0.5, 0.34, 0.32], low: 0.22, blush: 0.015, milk: [1.01, 0.035, 0.002], deepMilk: [1.01, 0.031, 0.002], cloudy: 0.05, reach: 12, relief: 2.4, bite: 0.3, glow: 1.2, fill: 0.84, shade: 0.12, inner: 0.3, sweep: 0.22, smooth_: 0.45, thrown: 0.5, hug: 0.9, even_: [0.62, 0.2, 0.09], gather: [70, 71, 0.42], window_: [0.1, 42, 55, 0],
    lamplit: 0.14, rim: [0.62, 0.18, -0.05], rimLight: [1.02, 0.8, 0.58], paneLight: [0.33, 0.1, 0.014], pane: [-0.7, -0.55, 0.62, 0.85], hotLight: [0.42, 0.17, 0.03], backLight: [0.8, 0.23, 0.02] },
};
const l = (card, ground, ground2, ink, more = {}) => ({ ...base, ...more, print: { ...base.print, card, ground, ground2, ink, dusk: "#e6d3b8", ...more.print }, light: { ...base.light, ...more.light } });
export const looks = {
  petrol: l("#f6efe0", "#007384", "#00455c", "#f7ead8"),
};
