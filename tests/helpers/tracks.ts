/** A pattern's code as it is read for the page, the answer and the files. */
import type { Part, Reading } from "../../src/lanes";
import type { Piece } from "../../src/strudel/engine";
import { run } from "./lanes";

export async function tracksOf(code: string, to: number): Promise<{ piece: Piece; reading: Reading; tracks: Part[] }> {
  const { reading } = await run(code);
  return { piece: reading.piece, reading, tracks: reading.parts(0, to).parts };
}
