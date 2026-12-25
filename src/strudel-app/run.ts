/**
 * @file The one way the text is run: by Play, the editor's key, a tool call, an update. Until the new piece arrives
 * the old one keeps its music, its picture and its lanes, and it keeps them if there is a mistake.
 */
import type { Listener, Trace } from "../lanes";
import type { Stage } from "../shared/stage-runtime";
import type { Engine, EvaluateOptions, Piece, PlayOptions, Problem } from "../strudel/engine";

export interface RunHost {
  engine: Pick<Engine, "evaluate" | "play" | "playing" | "clock">;
  stage: Pick<Stage, "begin" | "commit" | "rollback" | "activateState" | "globals">;
  listener: Listener;
  /** How the lanes listen to `stack`, `$:` and `.hush()`. */
  listening: Pick<EvaluateOptions, "around" | "methods">;
  /** What the first bar needs beside recordings: spoken lines. Null when there are none. */
  voice(code: string): Promise<void> | null;
  /** Its first note is about to be asked for: from here on the page is this piece's. `from` is the cycle it is heard from. */
  arrived(piece: Piece, trace: Trace, from: number): void;
}

export interface RunOptions {
  /** Play it. Without this it plays only if something plays already. */
  play?: boolean;
  /** The cycle from which it is heard: a bar to come. */
  at?: PlayOptions["at"];
  /** Whether it is another piece than the one that plays, or that one changed (PlayOptions). */
  own?: boolean;
  /** Withdrawn: by whoever asked for it, or because something else has been asked for since. */
  signal?: AbortSignal;
}

/** What became of it. */
export interface Ran {
  mistake: Problem | null;
  /** It plays, or was shown. Not when it was withdrawn, stopped, or overtaken before its turn. */
  arrived: boolean;
}

export async function run({ engine, stage, listener, listening, voice, arrived }: RunHost, code: string, { play = true, at, own, signal }: RunOptions = {}): Promise<Ran> {
  let token = 0, trace: Trace | null = null;
  const ran = await engine.evaluate(code, {
    ...listening,
    scope: stage.globals,
    signal,
    onStart() {
      token = stage.begin();
      trace = listener.begin();
    },
  });
  if (trace) listener.end(trace);
  const not = (mistake: Problem | null = null): Ran => {
    if (token) stage.rollback(token);
    return { mistake, arrived: false };
  };
  if (signal?.aborted) return not();
  if (!ran.ok) return not(ran.problem);
  const { piece } = ran;
  const arrive = () => {
    const from = engine.clock.asked() ?? 0;
    // What the piece remembers changes on its bar. Its first notes ask for it.
    stage.commit(token, { deferState: at !== undefined });
    if (at !== undefined) stage.activateState(token, from);
    arrived(piece, trace!, from);
  };
  if (!play && !engine.playing) {
    arrive();
    return { mistake: null, arrived: true };
  }
  if (!engine.playing) {
    await voice(code);
    if (signal?.aborted) return not();
  }
  return (await engine.play(piece, { at, own, signal, onArrive: arrive })) ? { mistake: null, arrived: true } : not();
}
