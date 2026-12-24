/** @file "Keep what you played": it becomes a line of the code, and is remembered until that line has sounded. */
import { readCode, type Edit, type Reading } from "../lanes";
import { readJs } from "../shared/js";
import { beatIn } from "./beat";
import { addLines } from "./new-line";
import type { Take } from "./take";

export interface KeepHost {
  /** The text as it is now. */
  code(): string;
  cps(): number;
  /** What plays, as the lanes read it. */
  reading(): Reading | null;
  /** The text is what one hears: nobody has changed it since. */
  heard(): boolean;
  /** Changes the text as somebody typing does. */
  change(edits: Edit[]): void;
  /** Puts this text there instead. */
  put(code: string): void;
  /** Plays the text as it is now. "withdrawn": something else was asked for before its turn came, and it was never heard. */
  run(): Promise<"arrived" | "mistake" | "withdrawn">;
}

/** Cycles, to hear the beat in; and how long that may take. */
const LISTEN = 4, LISTEN_MS = 40;

/**
 * "withdrawn": somebody stopped it, or other code came first. "mistake": there is one in the code that has nothing to do with it; mended, one can press again. "no place": the
 * code plays, but not with another part beside it. Then the text is as it was, and what was played is still there.
 */
export async function keep(take: Take, host: KeepHost): Promise<"kept" | "mistake" | "no place" | "withdrawn" | "nothing"> {
  if (take.empty) return "nothing";
  const code = host.code(), cps = host.cps(), alright = host.heard(), { last } = take;
  // With a bracket open nobody can tell where a line would go. Run as it is, the code names its own mistake.
  if (!readJs(code).program) {
    const ran = await host.run();
    if (ran !== "arrived") return ran;
  }
  const notes = host.reading()?.piece.notes(0, LISTEN, { ms: LISTEN_MS }).notes ?? [];
  const edits = addLines(readCode(code), take.lines(cps, code, beatIn(code, notes, cps)));
  if (!edits) return "no place";
  host.change(edits);
  const mine = host.code(), ran = await host.run();
  if (ran !== "arrived") {
    // Unless somebody has gone on writing meanwhile, or other code has come: then the text is theirs.
    if (host.code() === mine) host.put(code);
    return ran === "withdrawn" ? ran : alright ? "no place" : "mistake";
  }
  take.forget(last);
  return "kept";
}
