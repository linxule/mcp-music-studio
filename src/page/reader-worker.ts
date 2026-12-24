/** @file The reader on its own, built into one string (scripts/build-reader.mjs), for src/page/reader.ts and src/read-in-thread.ts. */
import { drawScore } from "../score/read.js";
import { answerApart } from "./apart.js";

answerApart("readAndDraw", ({ abc, width }: { abc: string; width: number }) => drawScore(abc, width));
