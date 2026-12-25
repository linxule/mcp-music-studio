// Glass on print. The tile is 100 x 100 units, y down, z towards the eye. Three passes: the print, the lamp's light through the glass, the picture.
// Begun from ../../red/print/shaders.mjs (the way of the light and the paper are from there); shape, form of the glass, room and colours are new.
const f = (n) => { const s = String(Number(n)); return /[.e]/.test(s) ? s : s + "."; }, rad = Math.PI / 180;
export const common = (g) => `#version 300 es
precision highp float; precision highp int; precision highp sampler2D;
const float PI = 3.14159265;
const vec2 HEAD = vec2(${f(g.cx)}, ${f(g.cy)}), AXES = vec2(${f(g.rx)}, ${f(g.ry)}), TC = vec2(${f(Math.cos(g.tilt * rad))}, ${f(Math.sin(g.tilt * rad))}), TURN = vec2(${f(Math.cos(g.turn * rad))}, ${f(Math.sin(g.turn * rad))});
const vec2 CORNER = vec2(${f(g.corner[0])}, ${f(g.corner[1])});
const float HH = ${f(g.high)}, FLAT = ${f(g.flat)}, STEMX = ${f(g.right - g.stem / 2)}, STEMW = ${f(g.stem / 2)}, STEMH = ${f(g.stemHigh)}, STEMF = ${f(g.stemFlat)}, SINK = ${f(g.sink)}, FOOT = ${f(g.foot)}, EDGE = ${f(g.edge)}, IOR = ${f(g.ior)}, GAP = ${f(g.gap)}, LIFT = ${f(g.lift)}, TOP = ${f(Math.max(g.high, g.stemHigh) * 1.06)};
// The drawing stands upright in its own frame; all of it is turned on the tile.
vec2 own(vec2 p) { p -= 50.; return vec2(TURN.x * p.x + TURN.y * p.y, -TURN.y * p.x + TURN.x * p.y) + 50.; }
// The square of the height of the glass: a flattened ellipsoid and a rod. Their cubes are added, so the outline is exactly the drawn one, corner and all, and the inside flows.
float segment(vec2 p, vec2 a, vec2 b) { vec2 e = b - a, d = p - a; return length(d - e * clamp(dot(d, e) / dot(e, e), 0., 1.)); }
// How far a point lies inside the note's one outline (negative outside): the head's arc from the foot of the stem round to the corner, and the stem's two sides.
float inside(vec2 s) {
  vec2 p = own(s), d = p - HEAD, q = vec2(d.x * TC.x - d.y * TC.y, d.x * TC.y + d.y * TC.x), k = abs(q), t = vec2(.7071), foot = vec2(STEMX + STEMW, FOOT);
  // The nearest point of an ellipse, by the circle that fits it there.
  for (int i = 0; i < 4; i++) { vec2 e = vec2((AXES.x * AXES.x - AXES.y * AXES.y) * t.x * t.x * t.x / AXES.x, (AXES.y * AXES.y - AXES.x * AXES.x) * t.y * t.y * t.y / AXES.y), r = AXES * t - e, c = k - e; t = normalize(clamp((c * length(r) / max(length(c), 1e-5) + e) / AXES, 0., 1.)); }
  vec2 n = AXES * t * vec2(q.x < 0. ? -1. : 1., q.y < 0. ? -1. : 1.), on = HEAD + vec2(n.x * TC.x + n.y * TC.y, -n.x * TC.y + n.y * TC.x);
  bool gone = on.x > CORNER.x && on.y < FOOT; float arc = gone ? min(distance(p, CORNER), distance(p, foot)) : distance(p, on);
  float near = min(arc, min(segment(p, CORNER, vec2(CORNER.x, -90)), segment(p, foot, vec2(foot.x, -90))));
  bool within = dot(q / AXES, q / AXES) < 1. || (p.x > CORNER.x && p.x < foot.x && p.y < FOOT); return within ? near : -near;
}
// A sheet of even height with a rounded edge.
float glass(vec2 s) { float t = inside(s) / EDGE; return t <= 0. ? t * HH * HH : HH * HH * (1. - pow(1. - min(t, 1.), FLAT)); }
vec2 slope(vec2 p) { const float e = .012; return vec2(glass(p + vec2(e, 0)) - glass(p - vec2(e, 0)), glass(p + vec2(0, e)) - glass(p - vec2(0, e))) / (2. * e); }
vec3 normalAt(vec2 p, float h) { return normalize(vec3(-slope(p) * .5, max(h, 1e-4))); }
float hash(uvec2 q) { q = q * uvec2(1597334673u, 3812015801u); uint n = (q.x ^ q.y) * 1597334673u; n ^= n >> 15; n *= 2246822519u; n ^= n >> 13; return float(n >> 8) / 16777216.; }
float cell(vec2 p) { ivec2 i = ivec2(floor(p)) + 4096; vec2 u = fract(p); u = u * u * u * (u * (u * 6. - 15.) + 10.); float a = hash(uvec2(i)), b = hash(uvec2(i + ivec2(1, 0))), c = hash(uvec2(i + ivec2(0, 1))), d = hash(uvec2(i + ivec2(1, 1))); return mix(mix(a, b, u.x), mix(c, d, u.x), u.y); }
float cloud(vec2 p) { float v = 0., a = .5; for (int i = 0; i < 4; i++) { v += a * cell(p); p = mat2(1.6, 1.2, -1.2, 1.6) * p + 17.3; a *= .5; } return v / .9375; }
vec3 aim(vec3 lamp, float soft, vec2 r) { float a = r.x * 2. * PI, q = sqrt(r.y) * soft; vec3 u = normalize(cross(lamp, vec3(0, 0, 1))), v = cross(lamp, u); return normalize(lamp + (u * cos(a) + v * sin(a)) * q); }
float fres(float c, float n) { float r = (1. - n) / (1. + n); r *= r; return r + (1. - r) * pow(1. - c, 5.); }
`;
export const quad = `#version 300 es
void main() { vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); gl_Position = vec4(p * 2. - 1., 0, 1); }`;

// The print: colour in rgb, height of ink and card in a.
export const print = (g) => { const l = g.line; return `${common(g)}
uniform float SIZE; uniform vec3 card, ground, ground2, ink, dusk; uniform float tooth, flecks, wobble, thickInk, cloudy; out vec4 o;
const float E0 = ${f(l.edge[0])}, E1 = ${f(l.edge[1])}, U0 = ${f(l.deep)}, U1 = ${f(l.under[1])}, M = ${f(l.m)}, WL = ${f(l.wl)}, WR = ${f(l.wr)}, POW = ${f(l.power)}, LEAN = ${f(l.lean)}, LINES = ${f(l.lines)}, T0 = ${f(l.thick[0])}, T1 = ${f(l.thick[1])};
// Every edge of every line is one level s of the same smooth sag (field2.mjs).
float sag(float x, float s) { float k = mix(1., 1.7, s), w = mix(WL, WR, 1. / (1. + exp(-(x - M) / 9.))) * k, u = (x - M) / w, e = mix(E0, E1, s) + LEAN * (x - 50.) * (1. - s), b = mix(U0, U1, s < 0. ? s : pow(s, .92)); return e + (b - e) * pow(1. + u * u / POW, -POW); }
// How deep a point lies inside a line, in units; negative beside it.
float line(vec2 t) {
  vec2 p = own(t); float a = -.6, b = 1.7; for (int i = 0; i < 26; i++) { float m = (a + b) * .5; if (sag(p.x, m) < p.y) a = m; else b = m; } float s = (a + b) * .5;
  float dy = (sag(p.x, s + .002) - sag(p.x, s - .002)) / .004, dx = (sag(p.x + .02, s) - sag(p.x - .02, s)) / .04, unit = dy / sqrt(1. + dx * dx), n = s * LINES, i = max(floor(n), 0.), t1 = mix(T0, T1, min(1., i / (LINES - 1.))), r = n - i; if (n >= 2.) return unit / LINES * (n - 2.);
  return unit / LINES * (r < 0. ? r : r <= t1 ? min(r, t1 - r) : -min(r - t1, 1. - r));
}
void main() {
  vec2 p = gl_FragCoord.xy / SIZE * 100.; float px = 100. / SIZE;
  vec2 rough = (vec2(cloud(p * 1.7), cloud(p * 1.7 + 40.)) - .5) * wobble;
  float d = line(p + rough), on = smoothstep(-px, px, d);
  // Card: its tooth is what the ink does not quite fill.
  float t = cloud(p * 2.7 + 7.), t2 = cell(p * 6.4 + 90.), pit = t * .72 + t2 * .28;
  float bare = smoothstep(.0, .05, pit - (1. - flecks)), bare2 = smoothstep(.0, .05, cloud(p * 2.3 + 60.) * .72 + cell(p * 5.9 + 9.) * .28 - (1. - flecks * .93));
  float mottle = 1. + (cloud(p * .22 + 3.) - .5) * cloudy + (t - .5) * .10;
  vec3 g0 = mix(mix(ground, ground2, smoothstep(0., 100., p.y + (cloud(p * .5) - .5) * 6.)) * mottle, card, bare2 * .7), c = mix(g0, mix(mix(ink, dusk, smoothstep(86., 101., p.y)) * mottle, g0, bare), on);
  float bead = exp(-pow((d - .16) / .13, 2.)), rise = smoothstep(-.03, .26, d);
  o = vec4(c, (t * .7 + t2 * .3) * tooth * (1. - .35 * rise) + rise * thickInk * (1. - bare * .6) );
}`; };

// Light: each point is a ray of the lamp that would land at its place on the card; if the glass is in its way it is bent, coloured and set down elsewhere.
export const photon = (g) => `${common(g)}
uniform int SIDE; uniform uint seed; uniform vec3 lamp; uniform float soft; uniform vec3 flash_, depth_; out vec3 power;
float body(vec3 p) { return glass(p.xy) - p.z * p.z; }
void main() {
  gl_PointSize = 1.; power = vec3(0); gl_Position = vec4(9, 9, 0, 1); uvec2 q = uvec2(gl_VertexID % SIDE, gl_VertexID / SIDE); uvec2 k = q + uvec2(seed * 7919u, seed * 104729u);
  vec2 p = (vec2(q) + vec2(hash(k), hash(k + 77771u))) / float(SIDE) * 170. - 35.; vec3 L = aim(lamp, soft, vec2(hash(k + 31337u), hash(k + 91193u)));
  // Down along the ray to the first glass.
  p += L.xy / L.z * GAP; float a = TOP / L.z, st = a / 56., t = a; bool hit = false; for (int i = 0; i < 56; i++) { t -= st; if (body(vec3(p, 0) + L * t) > 0.) { hit = true; break; } } if (!hit) return;
  float lo = t, hi = t + st; for (int i = 0; i < 14; i++) { float m = (lo + hi) * .5; if (body(vec3(p, 0) + L * m) > 0.) lo = m; else hi = m; }
  vec3 x = vec3(p, 0) + L * lo, n = normalAt(x.xy, x.z); float c = max(dot(n, L), 0.), w = 1. - fres(c, IOR); vec3 d = refract(-L, n, 1. / IOR); float way = 0.;
  for (int b = 0; b < 4; b++) {
    float s = 0., stp = .55; bool out_ = false, floor_ = false; vec3 y = x + d * .02;
    for (int i = 0; i < 130; i++) { vec3 z = y + d * stp; if (z.z <= 0.) { floor_ = true; break; } if (body(z) < 0.) { out_ = true; break; } y = z; s += stp; }
    if (floor_) { float r = y.z / max(-d.z, 1e-4); way += s + r; vec2 e = y.xy + d.xy * r; if (GAP > 0.) { vec3 u = refract(d, vec3(0, 0, 1), IOR); if (dot(u, u) < .5) return; w *= 1. - fres(u.z * -1., IOR); e += u.xy * (GAP / -u.z); } power = flash_ * exp(-depth_ * way) * w; gl_Position = vec4((e + 10.) / 120. * 2. - 1., 0, 1); return; }
    if (!out_) return;
    float l = 0., h = stp; for (int i = 0; i < 12; i++) { float m = (l + h) * .5; if (body(y + d * m) > 0.) l = m; else h = m; } x = y + d * l; way += s + l; n = normalAt(x.xy, x.z); vec3 r = refract(d, -n, IOR);
    if (dot(r, r) > .5) { if (r.z > -.02) return; w *= 1. - fres(abs(dot(r, n)), IOR); vec2 e = x.xy + r.xy * ((x.z + GAP) / -r.z); power = flash_ * exp(-depth_ * way) * w; gl_Position = vec4((e + 10.) / 120. * 2. - 1., 0, 1); return; }
    d = reflect(d, n);
  }
}`;
export const drop = `#version 300 es
precision highp float; in vec3 power; out vec4 o; uniform float unit; void main() { o = vec4(power * unit, 1); }`;

export const picture = (g) => `${common(g)}
uniform sampler2D sheet, light; uniform vec2 jitter, r1, r2; uniform float SIZE, PX; uniform vec3 lamp, flash_, depth_, sun, sky, spill, milk, deepMilk, rimLight, paneLight, backLight, hotLight; uniform float soft, relief, glow, cloudy, fill, bite, reach, shade; uniform vec4 pane; uniform vec3 rim, gather; uniform vec4 window_; uniform vec3 warm; uniform float lamplit, blush, dim, inner, sweep, smooth_, thrown, hug; uniform vec3 even_; uniform float low; uniform vec3 contact; const vec3 glowAt = vec3(.74); out vec4 o;
vec4 sheetAt(vec2 p) { return textureLod(sheet, p / 100., 0.); }
bool blocked(vec2 p, vec3 L) { p += L.xy / L.z * GAP; float a = TOP / L.z, st = a / 40., t = st * r2.y; for (int i = 0; i < 40; i++) { vec3 q = vec3(p, 0) + L * t; if (glass(q.xy) > q.z * q.z) return true; t += st; } return false; }
vec3 printNormal(vec2 p, float k) { const float e = .05; float a = sheetAt(p + vec2(e, 0)).a - sheetAt(p - vec2(e, 0)).a, b = sheetAt(p + vec2(0, e)).a - sheetAt(p - vec2(0, e)).a; return normalize(vec3(-vec2(a, b) / (2. * e) * k, 1)); }
vec3 caustic(vec2 p) { return textureLod(light, (p + 10.) / 120., 0.).rgb; }
// The room as the polished surface shows it: n is the direction the surface looks in. A bright rim towards the lamp (white at the very edge, then yellow, then red, so it never turns pink), one large soft window, a warm glow at the far side.
vec3 room(vec2 p, vec3 n, vec3 tint, float calm) {
  vec2 a = normalize(n.xy + 1e-5), l = normalize(lamp.xy); float t = dot(a, l), low = 1. - n.z; vec3 at = rim.x + vec3(0., .16, .26) * rim.y;
  vec3 edge = smoothstep(at, at + rim.y, vec3(low)) * smoothstep(rim.z, 1., t);
  // The window is a round soft lamp: what of the surface looks near its direction shows it, with a clean edge on the inside.
  float w = dot(n, normalize(pane.xyz)), seen = smoothstep(pane.w, pane.w + window_.x, w) * calm * (1. - smoothstep(window_.y, window_.z, p.y)), here = mix(gather.z, 1., exp(-dot(p - gather.xy, p - gather.xy) / 420.));
  return edge * rimLight + smoothstep(.88, .995, low) * hotLight * .4 * here + seen * paneLight * tint + smoothstep(.1, .95, -t) * here * (smoothstep(.35, .98, low) * backLight * tint + smoothstep(.86, .99, low) * hotLight); }
void main() {
  vec2 p = (vec2(gl_FragCoord.x, PX - gl_FragCoord.y) + jitter) / PX * 100.; float g = glass(p); vec3 L = aim(lamp, soft, r1), c;
  float an = r2.x * 2. * PI; vec3 up = normalize(vec3(cos(an) * sqrt(1. - r2.y), sin(an) * sqrt(1. - r2.y), max(sqrt(r2.y), .02)));
  if (g <= 0.) {
    vec4 s = sheetAt(p); vec3 n = printNormal(p, relief); bool dark = blocked(p, L), near = blocked(p, up), wide = blocked(p, normalize(vec3(L.xy * 1.17, L.z))); float lit = max(dot(n, L) / L.z, low), stands = exp(g / length(slope(p)) / 1.7), takes = smoothstep(0., .6, s.r);
    // Paper takes the red light of the glass; petrol swallows it and shows a plain shadow. Close to the glass both are darker: there it stands. (g over its slope is the distance to the outline.)
    vec3 red = mix(vec3(dim), spill, takes), air = (near ? red * .6 : vec3(1)) * (dark ? mix(vec3(.85), warm, takes) : vec3(1));
    // Around the shadow blue goes first, so its edge fades from red over apricot to paper, not over pink.
    // What the lamp does not reach is lit by its own colour once more: edges of the lines turn warm there, not grey.
    c = s.rgb * mix(s.rgb, vec3(1), min(lit, 1.)) * (sun * (dark ? red : wide ? mix(vec3(1), vec3(1, .84, .34), takes) : vec3(1)) * lit + sky * air) * (dark ? mix(vec3(1), contact, stands) : vec3(1)) + (s.rgb + blush) * glowAt * glow * thrown * caustic(p); c *= mix(vec3(1), contact, hug * exp(g / length(slope(p)) / .55) * smoothstep(-.2, .7, dot(normalize(-slope(p)), -normalize(lamp.xy))));
  } else {
    float h = sqrt(g); vec3 n = normalAt(p, h), d = refract(vec3(0, 0, -1), n, 1. / IOR); float way = sqrt(g + LIFT * LIFT) / max(-d.z, .05); vec2 q = p + d.xy * way; q += (r1.yx - .5) * smooth_; vec3 thrownIn = mix(even_, caustic(q), inner);
    vec4 s = sheetAt(q); vec3 m = printNormal(q, relief * bite), Li = -refract(-lamp, vec3(0, 0, 1), 1. / IOR); float lit = max(dot(m, Li), 0.) / Li.z, side = dot(n.xy, -normalize(lamp.xy));
    vec3 under = (1. + sweep * side) * s.rgb * (glowAt * glow * thrownIn * lit + fill * mix(1., lit, .8) * flash_ * exp(-depth_ * h)) * flash_ * exp(-depth_ * way);
    float veil = 1. - exp(-cloudy * (way + reach)); vec3 body = mix(deepMilk, milk, smoothstep(-.9, .9, side)) * mix(1., lit, .35) * mix(1., thrownIn.r, lamplit) * (1. + sweep * side);
    // Reflections take the colour of the glass where it is dark (a black line under it), or they would turn brown there.
    c = under * (1. - veil * .5) + body * veil; float deep = smoothstep(.15, .55, c.r);
    c += room(p, n, vec3(1, vec2(mix(.25, 1., deep))), smoothstep(4., 27., distance(own(p), CORNER)));
  }
  c *= 1.03 - shade * smoothstep(20., 150., dot(p, vec2(.62, .78)));
  o = vec4(c, 1);
}`;
export const develop = `#version 300 es
precision highp float; uniform sampler2D film; uniform float PX, expose; out vec4 o;
float hash(uvec2 q) { q = q * uvec2(1597334673u, 3812015801u); uint n = (q.x ^ q.y) * 1597334673u; n ^= n >> 15; n *= 2246822519u; n ^= n >> 13; return float(n >> 8) / 16777216.; }
vec3 curve(vec3 x) { const float a = .80; return mix(x, a + (1. - a) * (1. - exp(-(x - a) / (1. - a))), step(a, x)); }
void main() { vec4 t = texelFetch(film, ivec2(gl_FragCoord.xy), 0); vec3 c = curve(max(t.rgb / t.a * expose, 0.)); c = mix(12.92 * c, 1.055 * pow(c, vec3(1. / 2.4)) - .055, step(.0031308, c)); uvec2 k = uvec2(gl_FragCoord.xy); o = vec4(c + (hash(k) + hash(k + 999u) - 1.) / 255., 1); }`;
