/** @file What a score is as something that goes round, on its own: built into one string (scripts/build-reader.mjs), for src/strudel/score.ts. */
import { answerApart } from "../page/apart.js";
import type { ScoreWishes } from "./score-facts.js";
import { planOf } from "./score-plan.js";

answerApart("planScore", ({ abc, wishes }: { abc: string; wishes: ScoreWishes }) => planOf(abc, wishes));
