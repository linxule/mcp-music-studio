/**
 * @file The reader on its own, built into one string (scripts/build-reader.mjs).
 * In a Worker it answers messages. In a page it leaves itself where src/page/reader.ts looks.
 */
import { drawScore } from "../score/read.js";

const scope = globalThis as unknown as { onmessage: unknown; postMessage(message: unknown): void; readAndDraw?: typeof drawScore; document?: unknown };

if (scope.document) scope.readAndDraw = drawScore;
else {
  scope.onmessage = ({ data }: { data: { abc: string; width: number } }) => {
    try {
      scope.postMessage(drawScore(data.abc, data.width));
    } catch (error) {
      scope.postMessage({ error: (error as Error).message });
    }
  };
  scope.postMessage("ready");
}
