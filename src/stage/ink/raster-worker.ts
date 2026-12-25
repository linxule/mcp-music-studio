/** @file What draws without a chip on its own, built into one string (scripts/build-reader.mjs) that `raster.ts` starts as a Worker. */
import { Raster } from "./dots";
import type { Task } from "./raster";

const scope = globalThis as unknown as { onmessage: (e: MessageEvent<Task>) => void; postMessage(message: unknown, transfer?: Transferable[]): void };
const surface = () => { const c = new OffscreenCanvas(1, 1); if (!c.getContext("2d")) throw new Error("nothing to draw on"); return c; }, canvas = surface(), raster = new Raster(canvas, surface());
scope.onmessage = ({ data: { asked, solids, anew } }) => {
  if (anew) raster.forget();
  for (const [n, mesh] of solids) raster.learn(n, mesh);
  for (const _ of raster.draw(asked));
  const picture = canvas.transferToImageBitmap();
  scope.postMessage(picture, [picture]);
};
scope.postMessage("ready");
