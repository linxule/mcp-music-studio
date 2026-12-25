/** @file The picture where there is no graphics chip, or none that is worth having: `dots.ts` works it out, away from the page. */
import { RASTER_JS } from "../../generated/raster-js";
import { norm, sub } from "../solids";
import { WHILE_IT_PLAYS, atOnce, inPortions } from "../pace";
import type { Palette, Renderer } from "./ink";
import type { Mesh } from "./mesh";
import { MOST, Raster, type Asked, type Solids } from "./dots";
import { axesOf, type Shot } from "./space";
import { Tables, type Thing } from "./tables";

/** What the Worker is asked: a picture, and the solids that it does not have yet. `anew`: it needs none of those it has. */
export interface Task { asked: Asked; solids: [number, Solids][]; anew: boolean }

/** Milliseconds. A Worker that has not answered by then has been ended by somebody. */
const GONE = 20_000;

let count = 0;
const numbers = new WeakMap<Mesh, number>();
const numberOf = (mesh: Mesh): number => numbers.get(mesh) ?? numbers.set(mesh, ++count).get(mesh)!;

export class PlainRenderer extends Tables implements Renderer {
  dpr = 1;
  foot = 0;
  /** Not more dots than this are worked out for a picture. */
  most = MOST;
  private readonly raster: Raster;
  private worker: Promise<Worker | null> | null = null;
  /** The meshes that the Worker has. */
  private readonly has = new Set<number>();
  private turn = 0;
  constructor(readonly canvas: HTMLCanvasElement) { super(); this.raster = new Raster(canvas, document.createElement("canvas")); }

  show(things: readonly Thing[]): void { this.turn++; this.seat(things); this.raster.forget(); this.has.clear(); }

  /** At once, and the page waits. */
  draw(shot: Shot, palette: Palette, haze: readonly [from: number, per: number]): void {
    this.turn++;
    atOnce(this.here(shot, palette, haze));
  }
  /** As soon as it is there. Null: nobody waits for it any more. */
  async ask(shot: Shot, palette: Palette, haze: readonly [from: number, per: number]): Promise<CanvasImageSource | null> {
    const turn = ++this.turn, wanted = () => turn === this.turn, worker = await (this.worker ??= started());
    // If the Worker fails, the page draws this same picture: at rest nobody asks for it again.
    const picture = worker && wanted() ? await this.away(worker, shot, palette, haze).catch((error) => { console.error(error); return null; }) : null;
    if (!wanted()) return null;
    if (picture) return picture;
    return (await inPortions(this.here(shot, palette, haze), wanted, () => WHILE_IT_PLAYS)) ? this.canvas : null;
  }
  free(): void { this.turn++; this.stop(null); void this.worker?.then((worker) => worker?.terminate()); }

  private here(shot: Shot, palette: Palette, haze: readonly [from: number, per: number]): Generator<void, void> {
    const { asked, meshes } = this.all(shot, palette, haze);
    for (const [n, mesh] of meshes) if (!this.raster.has(n)) this.raster.learn(n, mesh);
    return this.raster.draw(asked);
  }
  private away(worker: Worker, shot: Shot, palette: Palette, haze: readonly [from: number, per: number]): Promise<CanvasImageSource | null> {
    const { has } = this, { asked, meshes } = this.all(shot, palette, haze), anew = !has.size, solids = [...meshes].filter(([n]) => !has.has(n)).map(([n, { fill, index, line }]) => { has.add(n); return [n, { fill, index, line }] as [number, Solids]; });
    return new Promise((done, failed) => {
      this.stop = (why, next = Promise.resolve(null)) => { clearTimeout(limit); worker.terminate(); this.worker = next; has.clear(); if (why) failed(why); else done(null); };
      const limit = setTimeout(() => this.stop(null, null), GONE);
      worker.onmessage = ({ data }: MessageEvent<ImageBitmap>) => { clearTimeout(limit); done(data); };
      worker.onerror = (e) => this.stop(new Error(e.message));
      worker.postMessage({ asked, solids, anew } satisfies Task);
    });
  }
  /** Ends the Worker, and with it what it was asked for. From then on the page draws, or `next`. */
  private stop: (why: Error | null, next?: Promise<Worker | null> | null) => void = () => {};

  private all(shot: Shot, palette: Palette, haze: readonly [from: number, per: number]): { asked: Asked; meshes: Map<number, Mesh> } {
    const { canvas: { width, height }, dpr, foot, most, parts, poses, first } = this, meshes = new Map<number, Mesh>(), axes = axesOf(norm(sub(shot.at, shot.eye)));
    const things = this.things.map((_, i) => { const { mesh, cm } = this.seen(i, shot.eye, (2 * shot.lens * dpr) / height), n = numberOf(mesh); meshes.set(n, mesh); return { mesh: n, part: first[i]![0], pose: first[i]![1], ...mesh.worth(cm), isIn: this.isIn(i, axes, shot.eye, (shot.lens * width) / height, shot.lens) }; });
    return { asked: { width, height, dpr, foot, most, shot, palette, haze, parts, poses, things }, meshes };
  }
}

/** A Worker that has said that it can draw, or null where a host allows none. */
const started = (): Promise<Worker | null> => new Promise((done) => {
  try {
    const url = URL.createObjectURL(new Blob([RASTER_JS], { type: "text/javascript" })), worker = new Worker(url);
    const over = (draws: boolean) => { clearTimeout(limit); URL.revokeObjectURL(url); if (!draws) worker.terminate(); done(draws ? worker : null); };
    const limit = setTimeout(() => over(false), GONE);
    worker.onmessage = () => over(true);
    worker.onerror = () => over(false);
  } catch { done(null); }
});
