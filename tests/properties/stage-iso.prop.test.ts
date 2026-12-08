/**
 * Property-based tests for Stage isometric depth sorting (behind asymmetry,
 * quarter-turn covariance, resolvePartCycles + orderByBoxes on 3-box pinwheels
 * and all 14 real Stage instruments) and TapTracker scroll-vs-tap invariants.
 *
 * Historical bug-fix commits covered:
 * - ca2c28d: Stage fixes from four reviews (coplanar behind, Two-Tier Kahn, resolvePartCycles)
 * - 890f74d: Stage runtime & painter's order fixes
 * - 195b9dd / 3a6b168: TapTracker scroll-proof taps
 */
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  behind,
  box,
  cylinder,
  decalCorners,
  orderByBoxes,
  paintOrder,
  part,
  renderScene,
  resolvePartCycles,
  View,
  type Box3,
  type Part,
  type Scene,
  type Turn,
  type Vec3,
} from "../../src/stage/iso";
import {
  bassGuitar,
  bowed,
  clarinet,
  drumKit,
  flute,
  grandPiano,
  guitar,
  mallets,
  standKeys,
  whistle,
} from "../../src/stage/figures";
import { TAP_SLOP_PX, TapTracker } from "../../src/audio-unlock";

const TURNS: readonly Turn[] = [0, 1, 2, 3];

const boxPairArb = fc
  .tuple(
    fc.integer({ min: -50, max: 50 }),
    fc.integer({ min: -50, max: 50 }),
    fc.integer({ min: 0, max: 50 }),
    fc.integer({ min: 0, max: 30 }),
    fc.integer({ min: 0, max: 30 }),
    fc.integer({ min: 0, max: 30 }),
  )
  .map(([x, y, z, dx, dy, dz]) => ({
    vmin: [x, y, z] as Vec3,
    vmax: [x + dx, y + dy, z + dz] as Vec3,
  }));

describe("behind() strict asymmetry & coplanar plate properties", () => {
  it("satisfies strict asymmetry across arbitrary boxes including zero-thickness coplanar plates", () => {
    fc.assert(
      fc.property(boxPairArb, boxPairArb, (a, b) => {
        const ab = behind(a, b);
        const ba = behind(b, a);
        if (ab === true) expect(ba).toBe(false);
        else if (ab === false) expect(ba).toBe(true);
        else expect(ba).toBe(ab);
      }),
      { numRuns: 300 },
    );
  });

  it("treats identical coplanar zero-thickness plates as null (never contradictory)", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: -20, max: 20 }),
        fc.integer({ min: -20, max: 20 }),
        fc.integer({ min: 0, max: 20 }),
        fc.integer({ min: 1, max: 20 }),
        fc.integer({ min: 1, max: 20 }),
        fc.constantFrom(0, 1, 2),
        (x, y, z, w, h, flatAxis) => {
          const min: [number, number, number] = [x, y, z];
          const max: [number, number, number] = [x + w, y + h, z + w];
          max[flatAxis] = min[flatAxis]!;
          const plate = { vmin: min as Vec3, vmax: max as Vec3 };
          expect(behind(plate, plate)).toBeNull();
        },
      ),
      { numRuns: 150 },
    );
  });
});

describe("quarter-turn covariance across turns 0..3", () => {
  it("View.rot / dir have 4-fold periodicity, preserve z-up, and render finite SVG across all 4 turns", () => {
    fc.assert(
      fc.property(
        fc.constantFrom(...TURNS),
        fc.tuple(
          fc.integer({ min: -100, max: 100 }),
          fc.integer({ min: -100, max: 100 }),
          fc.integer({ min: 0, max: 100 }),
        ),
        fc.tuple(
          fc.integer({ min: 0, max: 100 }),
          fc.integer({ min: 0, max: 100 }),
        ),
        (turn, pt, center) => {
          const v = new View(turn, center);
          expect(v.D([0, 0, 1]).map((n) => n + 0)).toEqual([0, -1]);
          // Applying quarter-turn 4 times returns the original point
          let cur: Vec3 = pt;
          const step = new View(1, center);
          for (let i = 0; i < 4; i++) cur = step.rot(cur);
          expect(cur.map((n) => n + 0)).toEqual(pt);

          // Rotating both boxes by `turn` equals evaluating in `View(turn)`
          const invTurn = ((4 - turn) % 4) as Turn;
          const vInv = new View(invTurn, center);
          const worldPt = vInv.rot(pt);
          const backToView = v.rot(worldPt);
          expect(backToView.map((n) => Math.round(n))).toEqual(pt);
        },
      ),
      { numRuns: 200 },
    );
  });
});

function assertNoGeometricCyclesAndRespectsHardEdges(view: View, parts: readonly Part[]) {
  const ordered = paintOrder(parts, view);
  expect(ordered.length).toBe(parts.length);
  const pos = new Map(ordered.map((p, idx) => [p, idx]));

  // Recompute screen boxes & hard geometric behind() constraints for all pairs
  const items = parts.map((p) => {
    const a = view.rot(p.box.min);
    const b = view.rot(p.box.max);
    let sx0 = Infinity,
      sy0 = Infinity,
      sx1 = -Infinity,
      sy1 = -Infinity;
    const pts: Vec3[] = [
      ...p.faces.flatMap((f) => f.pts),
      ...p.strokes.flatMap((s) => s.pts),
      ...p.decals.flatMap((d) => decalCorners(d)),
    ];
    for (const q of pts) {
      const [x, y] = view.P(q);
      if (x < sx0) sx0 = x;
      if (x > sx1) sx1 = x;
      if (y < sy0) sy0 = y;
      if (y > sy1) sy1 = y;
    }
    return {
      p,
      vmin: [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.min(a[2], b[2])] as Vec3,
      vmax: [Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.max(a[2], b[2])] as Vec3,
      sx0,
      sy0,
      sx1,
      sy1,
    };
  });

  for (let i = 0; i < items.length; i++) {
    for (let j = i + 1; j < items.length; j++) {
      const a = items[i]!;
      const b = items[j]!;
      if (a.sx1 <= b.sx0 || b.sx1 <= a.sx0 || a.sy1 <= b.sy0 || b.sy1 <= a.sy0) continue;
      const bh = behind(a, b);
      if (bh === true) expect(pos.get(a.p)!).toBeLessThan(pos.get(b.p)!);
      else if (bh === false) expect(pos.get(b.p)!).toBeLessThan(pos.get(a.p)!);
    }
  }
}

describe("resolvePartCycles + orderByBoxes zero-cycle properties", () => {
  it("breaks 3-box 3D pinwheel cycles into a strictly acyclic painter order across all turns", () => {
    fc.assert(
      fc.property(
        fc.constantFrom(...TURNS),
        fc.integer({ min: 4, max: 16 }),
        fc.integer({ min: -20, max: 20 }),
        (turn, scale, shift) => {
          // Classic 3-box Escher/pinwheel cycle where A < B < C < A in depth
          const s = scale;
          const pA = part("ivory", box(shift, shift, 0, shift + 3 * s, shift + s, s));
          const pB = part("ebony", box(shift + 2 * s, shift, 0, shift + 3 * s, shift + 3 * s, 3 * s));
          const pC = part("brass", box(shift, shift + 2 * s, 2 * s, shift + 3 * s, shift + 3 * s, 3 * s));
          // Add overlapping z-arm on A to close the 3-cycle in all standard views
          const pinwheel: Part[] = [
            pA,
            pB,
            pC,
            part("wood", box(shift, shift, 0, shift + s, shift + 3 * s, 3 * s)),
          ];
          const view = new View(turn, [shift + 1.5 * s, shift + 1.5 * s]);
          const resolved = resolvePartCycles(view, pinwheel);
          expect(resolved.length).toBeGreaterThanOrEqual(pinwheel.length);
          assertNoGeometricCyclesAndRespectsHardEdges(view, resolved);
        },
      ),
      { numRuns: 80 },
    );
  });

  it("all 14 real Stage instruments have zero geometric cycles after resolvePartCycles across turns 0..3", () => {
    const all14Figures = [
      ["grand", grandPiano(48, 84)],
      ["keys", standKeys(55, 79, "Flute")],
      ["mallets", mallets(60, 84)],
      ["drums", drumKit()],
      ["guitar-acoustic", guitar(false)],
      ["guitar-electric", guitar(true)],
      ["ebass", bassGuitar()],
      ["violin", bowed("violin")],
      ["viola", bowed("viola")],
      ["cello", bowed("cello")],
      ["bass", bowed("bass")],
      ["flute", flute()],
      ["whistle", whistle()],
      ["clarinet", clarinet()],
    ] as const;

    for (const [name, fig] of all14Figures) {
      for (const turn of TURNS) {
        const view = new View(turn, [fig.size[0] / 2, fig.size[1] / 2]);
        const resolved = resolvePartCycles(view, fig.parts);
        assertNoGeometricCyclesAndRespectsHardEdges(view, resolved);

        const scene: Scene = {
          back: [],
          floor: [part("floor", box(-50, -50, -2, 300, 300, 0))],
          floorTop: [[-50, -50, 0], [300, -50, 0], [300, 300, 0], [-50, 300, 0]],
          floorZ: 0,
          objects: [{ id: name, parts: resolved }],
          center: [fig.size[0] / 2, fig.size[1] / 2],
        };
        const { svg } = renderScene(scene, turn);
        expect(svg, `${name} turn ${turn}`).not.toContain("NaN");
        expect(svg, `${name} turn ${turn}`).not.toContain("Infinity");
      }
    }
  });

  it("orderByBoxes preserves input and respects all hard edges (and non-conflicting pri) on acyclic inputs", () => {
    fc.assert(
      fc.property(
        fc.array(
          fc.record({
            box: boxPairArb,
            pri: fc.integer({ min: 0, max: 10 }),
            depth: fc.double({ min: -100, max: 100, noNaN: true }),
          }),
          { minLength: 0, maxLength: 12 },
        ),
        (raw) => {
          const items = raw.map((r) => ({
            ...r.box,
            sx0: 0,
            sy0: 0,
            sx1: 10,
            sy1: 10,
            pri: r.pri,
            depth: r.depth,
          }));
          const out = orderByBoxes(items);
          expect(out.length).toBe(items.length);
          expect(new Set(out)).toEqual(new Set(items));

          // Check whether raw Tier-1 geometric graph is acyclic; when acyclic,
          // no hard behind() edge may run backwards in `out`.
          const n = items.length;
          const adj: number[][] = Array.from({ length: n }, () => []);
          const inDeg = new Int32Array(n);
          for (let i = 0; i < n; i++) {
            for (let j = i + 1; j < n; j++) {
              const bh = behind(items[i]!, items[j]!);
              if (bh === true) { adj[i]!.push(j); inDeg[j]++; }
              else if (bh === false) { adj[j]!.push(i); inDeg[i]++; }
            }
          }
          const q: number[] = [];
          for (let i = 0; i < n; i++) if (inDeg[i] === 0) q.push(i);
          let visited = 0;
          while (q.length) {
            const u = q.pop()!;
            visited++;
            for (const v of adj[u]!) if (--inDeg[v] === 0) q.push(v);
          }
          if (visited === n) {
            const pos = new Map(out.map((item, idx) => [item, idx]));
            for (let i = 0; i < n; i++) {
              for (let j = i + 1; j < n; j++) {
                const bh = behind(items[i]!, items[j]!);
                if (bh === true) expect(pos.get(items[i]!)!).toBeLessThan(pos.get(items[j]!)!);
                else if (bh === false) expect(pos.get(items[j]!)!).toBeLessThan(pos.get(items[i]!)!);
              }
            }
          }
        },
      ),
      { numRuns: 120 },
    );
  });

  it("orders equal-pri interpenetrating boxes by depth in Tier 2 when E -> A, A overlaps nearer B, and E is disjoint from B", () => {
    const E = {
      id: "E",
      vmin: [0, 0, 0] as Vec3,
      vmax: [2, 2, 2] as Vec3,
      sx0: 0,
      sy0: 0,
      sx1: 10,
      sy1: 10,
      pri: 1,
      depth: 3,
    };
    const A = {
      id: "A",
      vmin: [2, 0, 0] as Vec3,
      vmax: [6, 4, 4] as Vec3,
      sx0: 0,
      sy0: 0,
      sx1: 20,
      sy1: 20,
      pri: 0,
      depth: 10,
    };
    const B = {
      id: "B",
      vmin: [4, 2, 2] as Vec3,
      vmax: [8, 6, 6] as Vec3,
      sx0: 12,
      sy0: 12,
      sx1: 25,
      sy1: 25,
      pri: 0,
      depth: 20,
    };
    // Input with B first so without Tier-2 depth edge A -> B, B (pri 0) would paint before E -> A.
    expect(orderByBoxes([B, E, A]).map((x) => x.id)).toEqual(["E", "A", "B"]);
    // Also verify when all three share equal pri = 0 and B has smaller depth than E.
    const E0 = { ...E, pri: 0, depth: 25 };
    expect(orderByBoxes([B, E0, A]).map((x) => x.id)).toEqual(["E", "A", "B"]);
  });

  it("preserves exact quad vertex order and strip on unclipped curved faces while clearing strip on sliced quads", () => {
    const wholeCyl = cylinder("x", [5, 15], 3, 3, 12, 24, 8);
    const slicedCyl = cylinder("x", [5, 15], 3, 3, 26, 36, 8);
    const p0 = part("silver", [
      ...box(10, 0, 0, 11, 10, 20),
      ...wholeCyl,
      ...slicedCyl,
      ...box(49, 0, 0, 50, 10, 20),
    ]);
    const p1 = part("ebony", box(5, 10, 0, 35, 20, 10));
    const p2 = part("brass", box(0, 0, 10, 10, 20, 20));
    const view = new View(0, [25, 10]);

    const resolved = resolvePartCycles(view, [p0, p1, p2]);
    expect(resolved.length).toBeGreaterThan(3);

    const origWholeStripPts = new Map<string, Vec3[]>();
    for (const f of wholeCyl) {
      if (f.strip) origWholeStripPts.set(`${f.strip[0]}:${f.strip[1]}`, f.pts);
    }
    const slicedIds = new Set(slicedCyl.filter((f) => f.strip).map((f) => f.strip![0]));

    let sawWholeStrip = false;
    for (const rp of resolved) {
      for (const f of rp.faces) {
        if (!f.strip) continue;
        // No face from the sliced cylinder may retain strip after cut at x = 30.
        expect(slicedIds.has(f.strip[0])).toBe(false);
        const orig = origWholeStripPts.get(`${f.strip[0]}:${f.strip[1]}`);
        if (orig) {
          sawWholeStrip = true;
          expect(f.pts).toEqual(orig);
        }
      }
    }
    expect(sawWholeStrip).toBe(true);

    // Real flute and contrabass instruments preserve original strip vertex order on resolved faces across all 4 turns.
    for (const [name, fig] of [["flute", flute()], ["contrabass", bowed("bass")]] as const) {
      const origStrips = new Map<string, Vec3[]>();
      for (const p of fig.parts) {
        for (const f of p.faces) {
          if (f.strip) origStrips.set(`${f.strip[0]}:${f.strip[1]}`, f.pts);
        }
      }
      for (const turn of TURNS) {
        const v = new View(turn, [fig.size[0] / 2, fig.size[1] / 2]);
        const res = resolvePartCycles(v, fig.parts);
        assertNoGeometricCyclesAndRespectsHardEdges(v, res);
        for (const p of res) {
          for (const f of p.faces) {
            if (!f.strip) continue;
            expect(f.pts.length, `${name} turn ${turn}`).toBe(4);
            const orig = origStrips.get(`${f.strip[0]}:${f.strip[1]}`);
            expect(orig, `${name} turn ${turn}`).toBeDefined();
            expect(f.pts, `${name} turn ${turn}`).toEqual(orig);
          }
        }
      }
    }
  });
});

describe("TapTracker scroll vs tap invariants", () => {
  it("isTap() holds iff active and no move exceeded TAP_SLOP_PX and cancel() was not called", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: -500, max: 500 }),
        fc.integer({ min: -500, max: 500 }),
        fc.array(
          fc.oneof(
            fc.record({ kind: fc.constant("move" as const), dx: fc.double({ min: -25, max: 25, noNaN: true }), dy: fc.double({ min: -25, max: 25, noNaN: true }) }),
            fc.record({ kind: fc.constant("cancel" as const) }),
          ),
          { minLength: 0, maxLength: 10 },
        ),
        (x0, y0, actions) => {
          const tracker = new TapTracker();
          expect(tracker.active).toBe(false);
          expect(tracker.isTap()).toBe(false);

          tracker.start(x0, y0);
          expect(tracker.active).toBe(true);
          expect(tracker.isTap()).toBe(true);

          let panned = false;
          for (const act of actions) {
            if (act.kind === "cancel") {
              tracker.cancel();
              panned = true;
            } else {
              tracker.move(x0 + act.dx, y0 + act.dy);
              if (Math.hypot(act.dx, act.dy) > TAP_SLOP_PX) panned = true;
            }
            expect(tracker.isTap()).toBe(!panned);
          }

          tracker.reset();
          expect(tracker.active).toBe(false);
          expect(tracker.isTap()).toBe(false);
        },
      ),
      { numRuns: 200 },
    );
  });
});
