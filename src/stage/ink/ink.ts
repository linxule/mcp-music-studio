/**
 * @file The Stage's own small renderer: solids as ink on paper. The graphics chip hides what
 * is behind, and decides for every edge, in every picture, whether form ends there: an
 * outline, a crease, or nothing. Two tones, lit and not; a shadow is the second tone too.
 */
import { dot, norm, scale, type Vec3 } from "../solids";
import { FILL_STRIDE, INKS, type Ink, type Mesh } from "./mesh";
import { axesOf, projection, type Pose, type Shot } from "./space";

/** Something that stands on the stage: its mesh, and a pose for each thing in it that moves by itself. */
export interface Thing { mesh: Mesh; /** The same, for close by. */ fine?: Mesh; poses: Pose[]; /** Which of the poses each part has. */ of: (part: number) => number }

/** What draws a scene: the chip, or a plain canvas. */
export interface Renderer {
  show(things: readonly Thing[], corners: readonly Vec3[]): void;
  pose(thing: number, k: number, pose: Pose): void;
  light(thing: number, part: number, sounds: number, hand?: number, swing?: number, stop?: number): void;
  draw(shot: Shot, palette: Palette, haze: readonly [from: number, per: number]): void;
  /** Pixels of the canvas for one of the page: lines are measured in those. */
  dpr: number;
  /** Over so many of the page's pixels the floor comes up out of the lower edge of the picture, and in from its sides. */
  foot: number;
  /** Give the chip back. */
  free(): void;
}

export type Rgb = readonly [number, number, number];
export interface Palette { lit: Record<Ink, Rgb>; shade: Record<Ink, Rgb>; ground: Rgb; sound: Rgb; soundShade: Rgb; hand: Rgb; shadow: Rgb; shadowAlpha: number; board: Rgb; boardAlpha: number; /** Lines on the side away from the light are heavier; in the dark, those toward it. */ heavy: number }

const MOST_PARTS = 512, MOST_POSES = 128;
const COMMON = /* glsl */ `#version 300 es
precision highp float; precision highp int; precision highp sampler2D;
uniform highp sampler2D uParts, uPoses; uniform int uThing; uniform mat4 uSee; uniform vec3 uEye;
vec4 state(uint part) { return texelFetch(uParts, ivec2(int(part) * 2, uThing), 0); }
float stopped(uint part) { return texelFetch(uParts, ivec2(int(part) * 2 + 1, uThing), 0).x; }
void pose(float k, out vec4 a, out vec4 b, out vec4 c) { int x = int(k) * 3; a = texelFetch(uPoses, ivec2(x, uThing), 0); b = texelFetch(uPoses, ivec2(x + 1, uThing), 0); c = texelFetch(uPoses, ivec2(x + 2, uThing), 0); }
`;
const FILL_VS = /* glsl */ `${COMMON}
layout(location=0) in vec3 aAt; layout(location=1) in vec4 aNormal; layout(location=2) in uint aPart; layout(location=3) in uint aInk;
uniform mat4 uSun; uniform vec3 uLit[${INKS.length}], uShade[${INKS.length}]; uniform vec3 uSound, uSoundShade, uHand; uniform float uPixel, uAside;
out vec3 vNormal, vSun, vWorld; flat out vec3 vLit, vDim, vCast; flat out float vBelly;
void main() {
  vec4 s = state(aPart), a, b, c; pose(s.x, a, b, c);
  vec4 p = vec4(aAt, 1.0); vec3 w = vec3(dot(a, p), dot(b, p), dot(c, p));
  vNormal = vec3(dot(a.xyz, aNormal.xyz), dot(b.xyz, aNormal.xyz), dot(c.xyz, aNormal.xyz));
  vWorld = w; vSun = (uSun * vec4(w + normalize(vNormal) * uAside, 1.0)).xyz * 0.5 + 0.5;
  vec3 v = uEye - w; float d = length(v);
  // Line art lies on its plane: a little nearer than the plane, so that it is not lost in it.
  vec3 q = w + v / d * (aNormal.w > 0.0 ? 0.04 + d * uPixel * 0.4 : 0.0);
  gl_Position = uSee * vec4(q, 1.0);
  // What sounds is printed in the second colour: a key all of it, the body of an instrument in its shade.
  float all = max(s.y, 0.0), shade = max(-s.y, all);
  vLit = mix(uLit[aInk], uSound, all); vDim = mix(uShade[aInk], uSoundShade, aInk == uint(2) ? all : shade);
  vLit = mix(vLit, uHand, s.z); vDim = mix(vDim, uHand * 0.86, s.z);
  // On wood and lacquer the second colour follows the form, and what only falls on it stays a shadow. But a key
  // that sounds, or is under a hand, is so in the shade too.
  vCast = mix(mix(uShade[aInk], uSoundShade, all), uHand * 0.86, s.z); vBelly = aInk <= uint(1) ? 1.0 : 0.0;
}`;
const LIGHT = /* glsl */ `
uniform highp sampler2DShadow uShadow; uniform float uTexel;
float lit(vec3 at) {
  float s = 0.0;
  for (int i = -1; i <= 1; i++) for (int j = -1; j <= 1; j++) s += texture(uShadow, vec3(at.xy + vec2(i, j) * uTexel, at.z));
  s /= 9.0; float w = clamp(fwidth(s), 0.08, 0.5);
  // Past the edge of its map there is no shadow: it would be the last one before the edge, drawn on for ever.
  vec2 off = abs(at.xy - 0.5);
  return max(off.x, off.y) > 0.5 ? 1.0 : smoothstep(0.5 - w, 0.5 + w, s);
}`;
const FILL_FS = /* glsl */ `#version 300 es
precision highp float; precision highp sampler2DShadow;
in vec3 vNormal, vSun, vWorld; flat in vec3 vLit, vDim, vCast; flat in float vBelly; out vec4 oInk; uniform float uClose;
uniform vec3 uSunward, uGround, uEye; uniform vec2 uHaze; ${LIGHT}
void main() {
  float n = dot(normalize(vNormal), uSunward), w = max(fwidth(n), 0.004);
  float form = smoothstep(0.02 - w, 0.02 + w, n), fallen = 1.0 - lit(vSun + vec3(0.0, 0.0, -0.0012));
  vec3 c = mix(mix(vDim, vLit, form), mix(vDim, vCast, vBelly), fallen * form * mix(1.0, uClose, vBelly));
  float far = clamp((distance(vWorld, uEye) - uHaze.x) * uHaze.y, 0.0, 0.75);
  oInk = vec4(mix(c, uGround, far), 1.0);
}`;
const LINE_VS = /* glsl */ `${COMMON}
uniform highp usampler2D uLines;
vec4 bytes(uint v) { int i = int(v); return vec4(i << 24 >> 24, i << 16 >> 24, i << 8 >> 24, i >> 24) / 127.0; }
uniform vec2 uHalf; uniform float uDot, uPixel, uHeavy; uniform vec3 uSunward, uGround, uSound, uHand; uniform vec3 uLit[${INKS.length}]; uniform vec2 uHaze; uniform vec4 uWeights;
out float vAcross; flat out float vWidth; out vec4 vInk;
vec3 at(vec4 a, vec4 b, vec4 c, vec3 p) { vec4 q = vec4(p, 1.0); return vec3(dot(a, q), dot(b, q), dot(c, q)); }
vec3 dir(vec4 a, vec4 b, vec4 c, vec3 n) { return vec3(dot(a.xyz, n), dot(b.xyz, n), dot(c.xyz, n)); }
void main() {
  // Four corners for each line, which is looked up by its number.
  int k = gl_VertexID >> 2, corner = gl_VertexID & 3; ivec2 where = ivec2((k % 680) * 3, k / 680);
  uvec4 q0 = texelFetch(uLines, where, 0), q1 = texelFetch(uLines, where + ivec2(1, 0), 0), q2 = texelFetch(uLines, where + ivec2(2, 0), 0);
  vec3 aA = uintBitsToFloat(q0.xyz), aB = uintBitsToFloat(uvec3(q0.w, q1.xy)); vec4 aN0 = bytes(q1.z), aN1 = bytes(q1.w);
  uvec2 aRef = uvec2(q2.x & 65535u, q2.x >> 16); uvec4 aInk = uvec4(q2.y & 255u, q2.y >> 8 & 255u, q2.y >> 16 & 255u, 0u);
  vec4 s = state(aRef.x), a, b, c; pose(s.x, a, b, c);
  vec3 p0 = at(a, b, c, aA), p1 = at(a, b, c, aB), n0 = dir(a, b, c, aN0.xyz), n1 = dir(a, b, c, aN1.xyz);
  vec3 v = uEye - p0; bool f0 = dot(n0, v) > 0.0, f1 = dot(n1, v) > 0.0;
  int kind = int(aN0.w * 127.0 + 0.5); bool outline = f0 != f1;
  gl_Position = vec4(2.0, 2.0, 2.0, 1.0); vAcross = 0.0; vWidth = 0.0; vInk = vec4(0.0);
  if (kind == 0 ? !(f0 || f1) : kind == 1 ? !outline : kind == 2 ? !f0 : false) return;
  float d = length(v), lift = 0.05 + d * uPixel * (kind == 2 ? 1.6 : 1.1);
  vec4 c0 = uSee * vec4(p0 + v / d * lift, 1.0), c1 = uSee * vec4(p1 + normalize(uEye - p1) * lift, 1.0);
  const float NEAR = 1.0;
  if (c0.w < NEAR && c1.w < NEAR) return;
  if (c0.w < NEAR) c0 = mix(c1, c0, (c1.w - NEAR) / (c1.w - c0.w));
  if (c1.w < NEAR) c1 = mix(c0, c1, (c0.w - NEAR) / (c0.w - c1.w));
  vec2 s0 = c0.xy / c0.w * uHalf, s1 = c1.xy / c1.w * uHalf, along = s1 - s0; float len = length(along);
  if (len < 1e-4) return;
  along /= len; vec2 across = vec2(-along.y, along.x);
  float weight = aN1.w * 254.0 / 100.0, perPixel = (kind == 3 ? 1.0 : 1.0) / max(uPixel * d, 1e-5);
  if (kind < 2) {
    // The side away from the light has the heavier line, as draughtsmen do it.
    vec3 out3 = f0 ? n1 : n0; float away = -dot(normalize(n0 + n1 + 1e-4), uSunward) * uHeavy;
    weight = outline ? mix(uWeights.x, uWeights.y, smoothstep(-0.5, 0.7, away)) : uWeights.z;
  }
  // A string rings between the bridge and the finger.
  float t0 = float(aInk.y) / 255.0, t1 = float(aInk.z) / 255.0, stop = max(stopped(aRef.x), 0.01), rings = kind == 3 && (t1 <= 0.0 || max(t0, t1) <= stop + 0.03) ? 1.0 : 0.0;
  float swell = kind == 3 ? s.w * perPixel * rings : 0.0;
  bool end = (corner & 2) != 0; float side = (corner & 1) == 0 ? -1.0 : 1.0;
  float w = weight * uDot + swell * sin(3.14159 * min(1.0, (end ? t1 : t0) / stop)) * 2.0;
  // A line thinner than a dot is a paler one.
  float pale = min(1.0, w / 1.0); w = max(w, 1.0);
  // Where the next line is nearer than two lines' width, they would only make a blot.
  float room = float(aRef.y) / 100.0 * perPixel;
  if (kind != 3 || swell == 0.0) pale *= mix(kind != 3 && outline ? 0.5 : 0.0, 1.0, smoothstep(0.7, 3.2, room / (weight * uDot + 0.35 * uDot)));
  float far = clamp((d - uHaze.x) * uHaze.y, 0.0, 0.85);
  // Chairs are there, and say little: less and less toward the floor.
  if (aInk.x == uint(9)) pale *= mix(0.25, 0.9, smoothstep(0.0, 75.0, p0.z));
  if (pale < 0.02) return;
  // What is dark ends in a dark line, and its own creases are light ones.
  uint tone = outline && aInk.x == uint(8) ? uint(4) : aInk.x;
  vec3 colour = mix(uLit[tone], uSound, max(s.y, 0.0) * (kind == 3 ? rings : outline ? 0.0 : 0.85)); colour = mix(colour, uHand, s.z * (kind == 3 ? rings : 0.85));
  vInk = vec4(mix(colour, uGround, far), pale);
  float reach = w * 0.5 + 1.0; vec4 q = end ? c1 : c0;
  vec2 off = across * side * reach + along * (end ? 1.0 : -1.0) * min(w * 0.4, 1.5);
  gl_Position = q + vec4(off / uHalf * q.w, 0.0, 0.0); vAcross = side * reach; vWidth = w * 0.5;
}`;
const LINE_FS = /* glsl */ `#version 300 es
precision highp float; in float vAcross; flat in float vWidth; in vec4 vInk; out vec4 oInk;
void main() { float a = clamp(vWidth + 0.5 - abs(vAcross), 0.0, 1.0) * vInk.a; if (a < 0.004) discard; oInk = vec4(vInk.rgb * a, a); }`;
const FLOOR_VS = /* glsl */ `#version 300 es
precision highp float; uniform mat4 uSee, uSun; uniform vec4 uFloor; out vec2 vAt; out vec3 vSun;
void main() { vec2 c = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2.0 - 1.0; vAt = uFloor.xy + c * uFloor.zw; vSun = (uSun * vec4(vAt, 0.0, 1.0)).xyz * 0.5 + 0.5; gl_Position = uSee * vec4(vAt, 0.0, 1.0); }`;
const FLOOR_FS = /* glsl */ `#version 300 es
precision highp float; precision highp sampler2DShadow; in vec2 vAt; in vec3 vSun; out vec4 oInk;
uniform vec4 uShade4, uBoard, uFloor; uniform vec4 uBoards; uniform vec2 uFoot; ${LIGHT}
float hash(float n) { return fract(sin(n * 12.9898) * 43758.5453); }
void main() {
  float shadow = 1.0 - lit(vSun + vec3(0.0, 0.0, -0.0006));
  vec2 e = (vAt - uFloor.xy) / uFloor.zw; float fade = 1.0 - smoothstep(0.35, 1.0, length(e));
  // Boards run to the back; each ends somewhere.
  float x = vAt.x / uBoards.x, dx = fwidth(x), line = 1.0 - smoothstep(0.5, 1.5, abs(fract(x + 0.5) - 0.5) / dx);
  float row = floor(x), y = vAt.y / uBoards.y + hash(row), dy = fwidth(y); line = max(line, 1.0 - smoothstep(0.5, 1.5, abs(fract(y + 0.5) - 0.5) / dy));
  line *= 1.0 - smoothstep(0.12, 0.5, dx);
  vec2 p = gl_FragCoord.xy; float foot = uFoot.x > 0.0 ? smoothstep(0.0, uFoot.x, p.y) * smoothstep(0.0, uFoot.x, min(p.x, uFoot.y - p.x)) : 1.0;
  float b = line * uBoard.a * fade * foot, s = shadow * uShade4.a * foot;
  vec4 c = vec4(uShade4.rgb * s, s); oInk = c + vec4(uBoard.rgb * b, b) * (1.0 - c.a);
}`;

export const SUNWARD: Vec3 = norm([-0.55, -0.5, 1.05]);

export class InkRenderer implements Renderer {
  dpr = 1;
  foot = 0;
  private readonly gl: WebGL2RenderingContext;
  private readonly fill; private readonly line; private readonly floor; private readonly sunFill;
  private readonly partsTexture: WebGLTexture; private readonly posesTexture: WebGLTexture;
  private readonly shadowTexture: WebGLTexture; private readonly shadowTarget: WebGLFramebuffer;
  private readonly SHADOW = 2048;
  private things: { thing: Thing; far: Made; fine?: Made }[] = [];
  private readonly meshes = new Map<Mesh, Made>();
  private most = 0; private readonly quads: WebGLVertexArrayObject;
  parts = new Float32Array(0); poses = new Float32Array(0);
  private sun = new Float32Array(16);
  /** What the light has to reach, and how much of it (cm) one dot of the shadow is. */
  private points: readonly Vec3[] = [];
  private sunTexel = 0.2;
  floorRect: readonly [number, number, number, number] = [0, 0, 500, 500];
  drawnMs = 0;
  worth = { corners: 0, lines: 0 };

  constructor(readonly canvas: HTMLCanvasElement) {
    const gl = canvas.getContext("webgl2", { antialias: true, alpha: true, premultipliedAlpha: true, powerPreference: "low-power", preserveDrawingBuffer: false });
    if (!gl) throw new Error("no WebGL 2");
    // WebGL that the processor works out takes seconds for a picture (raster.ts takes a twentieth of one).
    const about = gl.getExtension("WEBGL_debug_renderer_info");
    if (/swiftshader|llvmpipe|softpipe|software|basic render/i.test(`${gl.getParameter(gl.RENDERER)} ${about ? gl.getParameter(about.UNMASKED_RENDERER_WEBGL) : ""}`)) {
      gl.getExtension("WEBGL_lose_context")?.loseContext();
      throw new Error("no graphics chip");
    }
    this.gl = gl;
    this.fill = program(gl, FILL_VS, FILL_FS); this.line = program(gl, LINE_VS, LINE_FS); this.floor = program(gl, FLOOR_VS, FLOOR_FS);
    this.sunFill = program(gl, FILL_VS, `#version 300 es\nprecision mediump float; void main() {}`);
    const table = () => { const t = gl.createTexture()!; gl.bindTexture(gl.TEXTURE_2D, t); for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.NEAREST); return t; };
    this.partsTexture = table(); this.posesTexture = table(); this.quads = gl.createVertexArray()!;
    this.shadowTexture = gl.createTexture()!; gl.bindTexture(gl.TEXTURE_2D, this.shadowTexture);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT16, this.SHADOW, this.SHADOW);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL);
    for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.LINEAR);
    for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE);
    this.shadowTarget = gl.createFramebuffer()!; gl.bindFramebuffer(gl.FRAMEBUFFER, this.shadowTarget);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, this.shadowTexture, 0); gl.drawBuffers([gl.NONE]);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  /** Who stands there. `points`: what the light has to reach. */
  show(things: readonly Thing[], points: readonly Vec3[]): void {
    this.parts = new Float32Array(MOST_PARTS * 8 * things.length); this.poses = new Float32Array(MOST_POSES * 3 * 4 * things.length);
    this.things = things.map((thing, t) => {
      thing.mesh.parts.forEach((_, p) => { this.parts[(t * MOST_PARTS + p) * 8] = thing.of(p); this.parts[(t * MOST_PARTS + p) * 8 + 4] = 1; });
      thing.poses.forEach((pose, k) => this.pose(t, k, pose));
      return { thing, far: this.madeOf(thing.mesh) };
    });
    this.points = points;
  }

  /** The light looks from far away at what is in the picture, and so makes a sharper shadow of what is near. */
  private sunOn(at: Vec3, reach: number): void {
    const { right, up, ahead } = axesOf(scale(SUNWARD, -1)), span = (d: Vec3, near: boolean) => { let [a, b] = [Infinity, -Infinity]; for (const p of this.points) { const v = dot(p, d); a = Math.min(a, v); b = Math.max(b, v); } const c = dot(at, d); return near ? [Math.max(a - 8, Math.min(b, c - reach)), Math.min(b + 8, Math.max(a, c + reach))] as const : [a - 8, b + 8] as const; };
    const rows = [right, up, ahead].map((d, i) => { const [a, b] = span(d, i < 2); return [...scale(d, 2 / (b - a)), -(a + b) / (b - a)]; });
    this.sunTexel = 2 / Math.hypot(rows[0]![0]!, rows[0]![1]!, rows[0]![2]!) / this.SHADOW;
    this.sun = new Float32Array([0, 1, 2, 3].flatMap((c) => [...rows.map((r) => r[c]!), c === 3 ? 1 : 0]));
  }

  pose(thing: number, k: number, pose: Pose): void { this.poses.set(pose, (thing * MOST_POSES + k) * 12); }
  /** How much a part sounds (below zero: only its shade does), how much it is your hand's, how far it swings (cm), and over how much of its length. */
  light(thing: number, part: number, sounds: number, hand = 0, swing = 0, stop = 1): void { const at = (thing * MOST_PARTS + part) * 8; this.parts[at + 1] = sounds; this.parts[at + 2] = hand; this.parts[at + 3] = swing; this.parts[at + 4] = stop; }

  draw(shot: Shot, palette: Palette, haze: readonly [from: number, per: number], opts: { shadows?: boolean; weights?: readonly [number, number, number]; boards?: readonly [number, number] } = {}): void {
    const began = performance.now(), { gl } = this, n = this.things.length;
    const { dpr } = this, aspect = this.canvas.width / this.canvas.height;
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, this.partsTexture); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, MOST_PARTS * 2, n, 0, gl.RGBA, gl.FLOAT, this.parts);
    gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, this.posesTexture); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, MOST_POSES * 3, n, 0, gl.RGBA, gl.FLOAT, this.poses);
    // How many centimetres a pixel of the page is, where each of them stands; and so which of them are made finely enough.
    const dots = (2 * shot.lens * dpr) / this.canvas.height;
    const seen = this.things.map((t) => {
      const p = t.thing.poses[0]!, cm = dots * Math.max(20, Math.hypot(shot.eye[0] - p[3], shot.eye[1] - p[7], shot.eye[2] - p[11]) - 100);
      const it = t.thing.fine && cm < 0.42 ? (t.fine ??= this.madeOf(t.thing.fine)) : t.far;
      return { it, worth: it.mesh.worth(cm) };
    });
    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL);
    this.sunOn(shot.at, Math.hypot(shot.at[0] - shot.eye[0], shot.at[1] - shot.eye[1], shot.at[2] - shot.eye[2]) * shot.lens * Math.hypot(aspect, 1) * 1.7);
    if (opts.shadows !== false) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.shadowTarget); gl.viewport(0, 0, this.SHADOW, this.SHADOW); gl.depthMask(true); gl.clear(gl.DEPTH_BUFFER_BIT); gl.disable(gl.BLEND);
      gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(1.5, 2);
      const p = this.sunFill; gl.useProgram(p.it); gl.uniform1i(p.at("uParts"), 1); gl.uniform1i(p.at("uPoses"), 2); gl.uniformMatrix4fv(p.at("uSee"), false, this.sun); gl.uniform3f(p.at("uEye"), 0, 0, 1e5);
      seen.forEach((t, i) => { gl.uniform1i(p.at("uThing"), i); gl.bindVertexArray(t.it.fill); gl.drawElements(gl.TRIANGLES, t.it.mesh.worth(this.sunTexel * 36).corners, gl.UNSIGNED_INT, 0); });
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    }
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.shadowTexture);
    const see = projection(shot, aspect, 6, 4000), pixel = (2 * shot.lens) / this.canvas.height;
    gl.viewport(0, 0, this.canvas.width, this.canvas.height); gl.depthMask(true); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    const common = (p: Program) => {
      gl.useProgram(p.it); gl.uniform1i(p.at("uShadow"), 0); gl.uniform1i(p.at("uParts"), 1); gl.uniform1i(p.at("uPoses"), 2); gl.uniform1f(p.at("uTexel"), 1 / this.SHADOW);
      gl.uniformMatrix4fv(p.at("uSee"), false, see); gl.uniformMatrix4fv(p.at("uSun"), false, this.sun); gl.uniform3f(p.at("uEye"), ...shot.eye); gl.uniform3f(p.at("uSunward"), ...SUNWARD); gl.uniform1f(p.at("uPixel"), pixel); gl.uniform1f(p.at("uAside"), this.sunTexel * 3); gl.uniform1f(p.at("uClose"), 1 - Math.min(1, Math.max(0, (this.sunTexel - 0.07) / 0.09)));
      gl.uniform3f(p.at("uGround"), ...palette.ground); gl.uniform2f(p.at("uHaze"), haze[0], haze[1]); gl.uniform3f(p.at("uSound"), ...palette.sound); gl.uniform3f(p.at("uSoundShade"), ...palette.soundShade); gl.uniform3f(p.at("uHand"), ...palette.hand);
      gl.uniform3fv(p.at("uLit"), INKS.flatMap((k) => [...palette.lit[k]])); gl.uniform3fv(p.at("uShade"), INKS.flatMap((k) => [...palette.shade[k]]));
    };
    this.worth = { corners: seen.reduce((n, s) => n + s.worth.corners, 0), lines: seen.reduce((n, s) => n + s.worth.lines, 0) };
    // The floor hides nothing.
    gl.depthMask(false); gl.disable(gl.POLYGON_OFFSET_FILL); common(this.floor); gl.bindVertexArray(null);
    gl.uniform4f(this.floor.at("uShade4"), ...palette.shadow, palette.shadowAlpha); gl.uniform4f(this.floor.at("uBoard"), ...palette.board, palette.boardAlpha); gl.uniform4f(this.floor.at("uFloor"), ...this.floorRect); gl.uniform2f(this.floor.at("uFoot"), this.foot * this.dpr, this.canvas.width); gl.uniform4f(this.floor.at("uBoards"), ...(opts.boards ?? [14, 260]), 0, 0);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    // A surface steps back behind its own outline, by half of it: or it covers that here and there, and a rim is dotted. Further, and what is behind a thin tube shines through.
    gl.depthMask(true); gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(Math.min(2, Math.max(1, this.dpr)), 1); common(this.fill);
    seen.forEach((t, i) => { gl.uniform1i(this.fill.at("uThing"), i); gl.bindVertexArray(t.it.fill); gl.drawElements(gl.TRIANGLES, t.worth.corners, gl.UNSIGNED_INT, 0); });
    gl.depthMask(false); gl.disable(gl.POLYGON_OFFSET_FILL); common(this.line); gl.uniform1i(this.line.at("uLines"), 3); gl.activeTexture(gl.TEXTURE3); gl.bindVertexArray(this.quads);
    gl.uniform2f(this.line.at("uHalf"), this.canvas.width / 2, this.canvas.height / 2); gl.uniform1f(this.line.at("uDot"), dpr); gl.uniform1f(this.line.at("uHeavy"), palette.heavy); gl.uniform4f(this.line.at("uWeights"), ...(opts.weights ?? [0.7, 1.7, 0.6]), 0);
    seen.forEach((t, i) => { gl.uniform1i(this.line.at("uThing"), i); gl.bindTexture(gl.TEXTURE_2D, t.it.line); gl.drawElements(gl.TRIANGLES, t.worth.lines * 6, gl.UNSIGNED_INT, 0); });
    gl.bindVertexArray(null); gl.depthMask(true);
    this.drawnMs = performance.now() - began;
  }

  /** A page may have only so many of these at once. */
  free(): void { if (!this.gl.isContextLost()) this.gl.getExtension("WEBGL_lose_context")?.loseContext(); }

  /** Wait for the chip (for measuring only). */
  finish(): void { this.gl.readPixels(0, 0, 1, 1, this.gl.RGBA, this.gl.UNSIGNED_BYTE, new Uint8Array(4)); }

  private madeOf(mesh: Mesh): Made { return this.meshes.get(mesh) ?? this.meshes.set(mesh, { mesh, fill: this.fillOf(mesh), line: this.lineOf(mesh) }).get(mesh)!; }

  private fillOf(mesh: Mesh): WebGLVertexArrayObject {
    const { gl } = this, vao = gl.createVertexArray()!; gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, mesh.fill, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, mesh.index, gl.STATIC_DRAW);
    for (const k of [0, 1, 2, 3]) gl.enableVertexAttribArray(k);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, FILL_STRIDE, 0); gl.vertexAttribPointer(1, 4, gl.BYTE, true, FILL_STRIDE, 12);
    gl.vertexAttribIPointer(2, 1, gl.UNSIGNED_SHORT, FILL_STRIDE, 16); gl.vertexAttribIPointer(3, 1, gl.UNSIGNED_BYTE, FILL_STRIDE, 18);
    gl.bindVertexArray(null); return vao;
  }
  /** The lines, as a table to look them up in: drawing many small copies of one thing is what some chips are slowest at. */
  private lineOf(mesh: Mesh): WebGLTexture {
    const { gl } = this, t = gl.createTexture()!, rows = Math.max(1, Math.ceil(mesh.lines / 680)), table = new Uint32Array(680 * 3 * 4 * rows), from = new Uint32Array(mesh.line);
    for (let k = 0; k < mesh.lines; k++) table.set(from.subarray(k * 10, k * 10 + 10), (Math.floor(k / 680) * 680 + (k % 680)) * 12);
    gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, t); for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.NEAREST);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32UI, 680 * 3, rows, 0, gl.RGBA_INTEGER, gl.UNSIGNED_INT, table);
    if (mesh.lines > this.most) {
      this.most = mesh.lines; const index = new Uint32Array(mesh.lines * 6);
      for (let k = 0; k < mesh.lines; k++) index.set([k * 4, k * 4 + 1, k * 4 + 2, k * 4 + 2, k * 4 + 1, k * 4 + 3], k * 6);
      gl.bindVertexArray(this.quads); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, index, gl.STATIC_DRAW); gl.bindVertexArray(null);
    }
    return t;
  }
}

/** A mesh on the chip. */
interface Made { mesh: Mesh; fill: WebGLVertexArrayObject; line: WebGLTexture }

interface Program { it: WebGLProgram; at(name: string): WebGLUniformLocation | null }
function program(gl: WebGL2RenderingContext, vs: string, fs: string): Program {
  const it = gl.createProgram()!;
  for (const [type, source] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]] as const) {
    const s = gl.createShader(type)!; gl.shaderSource(s, source); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? "shader");
    gl.attachShader(it, s);
  }
  gl.linkProgram(it);
  if (!gl.getProgramParameter(it, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(it) ?? "program");
  const known = new Map<string, WebGLUniformLocation | null>();
  return { it, at: (name) => { if (!known.has(name)) known.set(name, gl.getUniformLocation(it, name)); return known.get(name)!; } };
}
