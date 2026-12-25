// The icon as red glass on print: `node dev/icon/glass.mjs <out.png> [size] [samples]`. Light is traced; it needs a graphics card. Then drawing.mjs for the smallest sizes.
// It goes to assets/logo.png (1024), and smaller to assets/icons, worker/static/icon.png and worker/static/apple-touch-icon.png.
import { chromium } from "playwright";
import { writeFileSync } from "node:fs";
import { deflateSync, crc32 } from "node:zlib";
import * as S from "./shaders.mjs";
import { shape, looks } from "./looks.mjs";
const lin = (h) => [1, 3, 5].map((i) => { const v = parseInt(h.slice(i, i + 2), 16) / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
// Three channels and no fourth: Apple refuses an icon with an alpha channel, even an opaque one, and a canvas always writes it.
const png = (rgba, n) => {
  const rows = [], bpp = 3; let above = Buffer.alloc(n * bpp);
  for (let y = 0; y < n; y++) { const row = Buffer.alloc(n * bpp); for (let x = 0; x < n; x++) rgba.copy(row, x * bpp, (y * n + x) * 4, (y * n + x) * 4 + 3);
    let best = null; for (let t = 0; t < 5; t++) { const o = Buffer.alloc(row.length + 1); o[0] = t; let sum = 0; for (let i = 0; i < row.length; i++) { const a = i < bpp ? 0 : row[i - bpp], b = above[i], c = i < bpp ? 0 : above[i - bpp], q = a + b - c, pa = Math.abs(q - a), pb = Math.abs(q - b), pc = Math.abs(q - c), v = (row[i] - [0, a, b, (a + b) >> 1, pa <= pb && pa <= pc ? a : pb <= pc ? b : c][t]) & 255; o[i + 1] = v; sum += v < 128 ? v : 256 - v; } if (!best || sum < best.sum) best = { o, sum }; } rows.push(best.o); above = row; }
  const part = (k, d) => { const b = Buffer.concat([Buffer.from(k), d]), h = Buffer.alloc(4), t = Buffer.alloc(4); h.writeUInt32BE(d.length); t.writeUInt32BE(crc32(b)); return Buffer.concat([h, b, t]); }, head = Buffer.alloc(13); head.writeUInt32BE(n, 0); head.writeUInt32BE(n, 4); head.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), part("IHDR", head), part("sRGB", Buffer.from([0])), part("IDAT", deflateSync(Buffer.concat(rows), { level: 9 })), part("IEND", Buffer.alloc(0))]);
};
async function render(names, { px = 512, samples = 64, sheet = 2048, throws = 10 } = {}) {
  const b = await chromium.launch({ args: ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"] }), p = await b.newPage(), done = {}; p.on("console", (m) => console.log(m.text())); await p.setContent("<canvas></canvas>");
  const all = names.map((name) => { const k = looks[name], colours = Object.fromEntries(["card", "ground", "ground2", "ink", "dusk"].map((c) => [c, lin(k.print[c])])); return { name, ...k, print: { ...k.print, ...colours } }; });
  // The light through the glass is the same for all looks that share lamp and glass, so it is thrown once.
  const urls = await p.evaluate(async ({ src, all, px, samples, sheet, throws }) => {
    const cv = document.createElement("canvas"); cv.width = cv.height = px; const gl = cv.getContext("webgl2", { preserveDrawingBuffer: true, antialias: false, alpha: false }); for (const e of ["EXT_color_buffer_float", "EXT_float_blend", "OES_texture_float_linear"]) if (!gl.getExtension(e)) throw new Error(`no ${e}`);
    const whole = new Set(["SIDE", "sheet", "light", "film"]);
    const prog = (v, f) => { const q = gl.createProgram(); for (const [t, s] of [[gl.VERTEX_SHADER, v], [gl.FRAGMENT_SHADER, f]]) { const h = gl.createShader(t); gl.shaderSource(h, s); gl.compileShader(h); if (!gl.getShaderParameter(h, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(h)); gl.attachShader(q, h); } gl.linkProgram(q); if (!gl.getProgramParameter(q, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(q)); const at = {}; return { use: () => gl.useProgram(q), set: (o) => { for (const [k, v] of Object.entries(o)) { const l = (at[k] ??= gl.getUniformLocation(q, k)); if (l === null) continue; if (Array.isArray(v)) gl[`uniform${v.length}fv`](l, v); else if (whole.has(k)) gl.uniform1i(l, v); else if (k === "seed") gl.uniform1ui(l, v); else gl.uniform1f(l, v); } } }; };
    const target = (n, f, unit) => { const t = gl.createTexture(); gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t); gl.texStorage2D(gl.TEXTURE_2D, 1, f, n, n); for (const [k, v] of [["MIN_FILTER", "LINEAR"], ["MAG_FILTER", "LINEAR"], ["WRAP_S", "CLAMP_TO_EDGE"], ["WRAP_T", "CLAMP_TO_EDGE"]]) gl.texParameteri(gl.TEXTURE_2D, gl[`TEXTURE_${k}`], gl[v]); const fb = gl.createFramebuffer(); return { on: () => { gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0); gl.viewport(0, 0, n, n); } }; };
    const wait = () => gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.FLOAT, new Float32Array(4)), draw = () => gl.drawArrays(gl.TRIANGLES, 0, 3), halton = (i, b) => { let f = 1, r = 0; while (i > 0) { f /= b; r += f * (i % b); i = Math.floor(i / b); } return r; }; gl.bindVertexArray(gl.createVertexArray());
    const LN = 1200, SIDE = 2000, A = target(sheet, gl.RGBA32F, 0), B = target(LN, gl.RGBA32F, 1), C = target(px, gl.RGBA32F, 2), D = target(LN, gl.RGBA32F, 3), k0 = all[0], lampOf = (l) => ({ lamp: l.lamp, soft: l.soft, flash_: l.flash, depth_: l.depth });
    const ph = prog(src.photon, src.drop); ph.use(); B.on(); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); ph.set({ SIDE, ...lampOf(k0), unit: ((170 / SIDE) ** 2 / (120 / LN) ** 2) / throws });
    for (let i = 0; i < throws; i++) { ph.set({ seed: i + 1 }); gl.drawArrays(gl.POINTS, 0, SIDE * SIDE); wait(); } gl.disable(gl.BLEND);
    // A small blur takes the last grain out of the thrown light.
    const bl = prog(src.quad, `#version 300 es
precision highp float; uniform sampler2D light; uniform vec2 dir; out vec4 o; void main() { vec4 s = vec4(0); float w = 0.; for (int i = -12; i <= 12; i++) { float k = exp(-float(i * i) / ${(2 * k0.blur ** 2).toFixed(2)}); s += k * texelFetch(light, clamp(ivec2(gl_FragCoord.xy) + i * ivec2(dir), ivec2(0), ivec2(${LN - 1})), 0); w += k; } o = s / w; }`); bl.use(); bl.set({ light: 1, dir: [1, 0] }); D.on(); draw(); bl.set({ light: 3, dir: [0, 1] }); B.on(); draw(); wait();
    const pr = prog(src.quad, src.print), pic = prog(src.quad, src.picture), dev = prog(src.quad, src.develop), urls = [];
    for (const look of all) {
      pr.use(); pr.set({ SIZE: sheet, ...look.print }); A.on(); draw(); wait(); pic.use(); C.on(); gl.clear(gl.COLOR_BUFFER_BIT); gl.enable(gl.BLEND); pic.set({ sheet: 0, light: 1, SIZE: sheet, PX: px, ...lampOf(look), ...look.light });
      for (let i = 1; i <= samples; i++) { pic.set({ jitter: [(halton(i, 2) - 0.5) * 1.3, (halton(i, 3) - 0.5) * 1.3], r1: [halton(i, 5), halton(i, 7)], r2: [halton(i, 11), halton(i, 13)] }); draw(); if (i % 8 === 0) wait(); }
      gl.disable(gl.BLEND); gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, px, px); dev.use(); dev.set({ film: 2, PX: px, expose: look.expose }); draw(); const e = gl.getError(); if (e) console.log("gl error", e); { const raw = new Uint8Array(px * px * 4), flat = new Uint8Array(raw.length); gl.readPixels(0, 0, px, px, gl.RGBA, gl.UNSIGNED_BYTE, raw); for (let y = 0; y < px; y++) flat.set(raw.subarray((px - 1 - y) * px * 4, (px - y) * px * 4), y * px * 4); let t = ""; for (let i = 0; i < flat.length; i += 32768) t += String.fromCharCode(...flat.subarray(i, i + 32768)); urls.push(btoa(t)); }
    } gl.getExtension("WEBGL_lose_context").loseContext(); return urls;
  }, { src: { quad: S.quad, print: S.print(shape), photon: S.photon(shape), drop: S.drop, picture: S.picture(shape), develop: S.develop }, all, px, samples, sheet, throws });
  await b.close(); names.forEach((n, i) => (done[n] = png(Buffer.from(urls[i], "base64"), px))); return done;
}
const [out, size = "1024", samples = "512"] = process.argv.slice(2), px = Number(size), large = px > 700;
writeFileSync(out, (await render(["petrol"], { px, samples: Number(samples), sheet: large ? 4096 : 2048, throws: large ? 48 : 10 })).petrol);
