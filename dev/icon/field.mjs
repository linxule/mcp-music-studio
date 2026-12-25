// A heavy note strikes the five lines. All edges of all lines come from ONE smooth function: level s = 0 lies under the head, s = 1 at the bottom.
const rad = Math.PI / 180, f2 = (n) => Number(n.toFixed(2));
export const DEFAULT = { cx: 46, cy: 40, rx: 29.5, ry: 20.6, tilt: 24, stemRight: 75.6, stem: 9.4, gap: 2.2, edge: [30, 104], under: [0, 100.5], wide: [30, 58], power: 1.25, thick: [0.5, 0.5], lines: 5, lean: 0 };
/** How low the head reaches at x, or null beside it. */
export const lower = (o, x) => { const c = Math.cos(o.tilt * rad), s = Math.sin(o.tilt * rad), dx = x - o.cx, A = (s * s) / o.rx ** 2 + (c * c) / o.ry ** 2, B = 2 * dx * c * s * (1 / o.rx ** 2 - 1 / o.ry ** 2) * -1, C = dx * dx * ((c * c) / o.rx ** 2 + (s * s) / o.ry ** 2) - 1, D = B * B - 4 * A * C; return D < 0 ? null : o.cy + (-B + Math.sqrt(D)) / (2 * A); };
export function field(opts = {}) {
  const o = { ...DEFAULT, ...opts }; let low = -1, at = 0; for (let x = 0; x <= 100; x += 0.1) { const y = lower(o, x); if (y !== null && y > low) { low = y; at = x; } }
  const mix = (a, b, t) => a + (b - a) * t;
  // The first line has to go round the head with the same air everywhere: its middle and its width are looked for until it does.
  const shape = (x, s, m, wl, wr) => { const k = mix(1, 1.7, s), w = mix(wl, wr, 1 / (1 + Math.exp(-(x - m) / 9))) * k, u = (x - m) / w; return (1 + Math.abs(u) ** 2 / o.power) ** -o.power; };
  const Y = (x, s, m, wl, wr, deep) => { const edge = mix(o.edge[0], o.edge[1], s) + o.lean * (x - 50) * (1 - s), under = mix(deep, o.under[1], s ** 0.92); return edge + (under - edge) * shape(x, s, m, wl, wr); };
  let best = null;
  for (let m = at - 2; m <= at + 14; m += 1) for (let wl = 12; wl <= 74; wl += 2) for (let wr = 12; wr <= 74; wr += 2) {
    let deep = low + o.gap, cost = 0, need = 0; for (let x = 0; x <= 100; x += 4) { const y = lower(o, x); if (y !== null) need = Math.max(need, y + o.gap - Y(x, 0, m, wl, wr, deep)); }
    if (need > 5) continue; deep += need * 1.05; let worst = 9;
    for (let x = 0; x <= 100; x += 4) { const y = lower(o, x); if (y !== null) { const air = Y(x, 0, m, wl, wr, deep) - y; worst = Math.min(worst, air); if (Math.abs(x - o.cx) < o.rx * 0.72) cost += (air - o.gap) ** 2; } }
    if (worst < o.gap * 0.7) continue; cost += need * 3; if (!best || cost < best.cost) best = { cost, m, wl, wr, deep };
  }
  if (!best) throw new Error("no line fits round this head");
  const curve = (s) => { const n = 16, pts = Array.from({ length: n + 1 }, (_, i) => -16 + (132 * i) / n), y = (x) => Y(x, s, best.m, best.wl, best.wr, best.deep), slope = (x) => (y(x + 0.01) - y(x - 0.01)) / 0.02; return pts.map((x) => [x, y(x), slope(x)]); };
  const path = (c, back) => { const q = back ? [...c].reverse() : c; let d = `${back ? "L" : "M"}${f2(q[0][0])} ${f2(q[0][1])}`; for (let i = 1; i < q.length; i++) { const [x0, y0, s0] = q[i - 1], [x1, y1, s1] = q[i], h = (x1 - x0) / 3; d += `C${f2(x0 + h)} ${f2(y0 + h * s0)} ${f2(x1 - h)} ${f2(y1 - h * s1)} ${f2(x1)} ${f2(y1)}`; } return d; };
  const bands = [], step = 1 / o.lines; for (let i = 0; i < o.lines + (o.more ?? 0); i++) { const t = mix(o.thick[0], o.thick[1], Math.min(1, i / Math.max(1, o.lines - 1))); bands.push(path(curve(i * step)) + path(curve((i + t) * step), true) + "Z"); }
  // The head and its stem are one form; the stem meets the head where the head is widest.
  const c = Math.cos(o.tilt * rad), s = Math.sin(o.tilt * rad), wideAt = Math.hypot(o.rx * c, o.ry * s), lift = ((o.rx ** 2 - o.ry ** 2) * s * c) / wideAt, right = o.cx + wideAt;
  const note = `<ellipse cx="${o.cx}" cy="${o.cy}" rx="${o.rx}" ry="${o.ry}" transform="rotate(-${o.tilt} ${o.cx} ${o.cy})"/><path d="M${f2(right - o.stem)} ${o.top ?? -45}H${f2(right)}V${f2(o.cy - lift)}H${f2(right - o.stem)}Z"/>`;
  return { bands: bands.join(""), note, best, right };
}
export const svg = (g, [ground, lines, head]) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="100" fill="${ground}"/><path fill="${lines}" d="${g.bands}"/><g fill="${head}">${g.note}</g></svg>`;
