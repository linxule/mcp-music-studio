/** @file Reads scores away from the page, with a time limit. */
import { READER_JS } from "../generated/reader-js.js";
import type { Score } from "../score/read.js";
import { Apart } from "./apart.js";

export { TIME_LIMIT_MS, TookTooLong } from "./apart.js";

export interface Drawing {
  score: Score;
  page: string[];
}

export class Reader extends Apart<{ abc: string; width: number }, Drawing> {
  constructor() { super(() => READER_JS, "readAndDraw"); }
  read(abc: string, width: number): Promise<Drawing> { return this.ask({ abc, width }); }
}
