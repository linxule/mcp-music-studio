/** @file What somebody who plays along counts in: how many beats a cycle of this piece has, and whether it goes at a speed of its own. */
import { readJs, type Node } from "../shared/js";
import { countOf, quartersOf } from "../strudel/count";
import type { Note } from "../strudel/engine";

export interface Beat {
  /** To a cycle. Quarters, or eighths where the quarters do not come out even, as in 7/8. */
  beats: number;
  /** `stack(…).cpm(25)`: the piece goes round 25 times a minute, whatever the player's clock says. A new line has to as well. */
  cpm: number | null;
}

type Call = Node & { callee: Node & { object?: Node; property?: Node & { name?: string } }; arguments: Node[] };
type Statement = Node & { label?: { name: string }; body?: Node; expression?: Node };

/** `25`, or `100/4`. */
function plain(node: Node | undefined): number | null {
  const { type, value, operator, left, right } = (node ?? {}) as Node & { value?: unknown; operator?: string; left?: Node; right?: Node };
  if (type === "Literal") return typeof value === "number" ? value : null;
  const [a, b] = type === "BinaryExpression" ? [plain(left), plain(right)] : [null, null];
  if (a === null || b === null) return null;
  return operator === "/" ? a / b : operator === "*" ? a * b : null;
}

/** The number in the `.cpm()` of a chain of calls. */
function speedOf(node: Node | undefined): number | null {
  for (let at = node; at?.type === "CallExpression";) {
    const { callee, arguments: [first] } = at as Call;
    if (callee.type !== "MemberExpression") return null;
    if (callee.property?.name === "cpm") return plain(first);
    at = callee.object;
  }
  return null;
}

function cpmOf(code: string): number | null {
  const body = (readJs(code).program?.body ?? []) as Statement[], labels = body.filter((s) => s.type === "LabeledStatement");
  const playing = labels.length ? labels.filter((s) => !s.label!.name.startsWith("_")).map((s) => (s.body as Statement).expression) : [body.filter((s) => s.type === "ExpressionStatement").at(-1)?.expression];
  const [speed, ...others] = playing.map(speedOf);
  return speed && speed > 0 && others.every((other) => other === speed) ? speed : null;
}

/** `notes`: what it plays in its first cycles, of which the player has `cps` a second. */
export function beatIn(code: string, notes: readonly Pick<Note, "from" | "to" | "sound">[], cps: number): Beat {
  const cpm = cpmOf(code), speed = cpm === null ? 1 : cpm / 60 / cps;
  let beats = quartersOf(countOf(code, notes.map(({ from, to, sound }) => ({ from: from * speed, to: to * speed, sound }))));
  while (beats % 1 && beats < 32) beats *= 2;
  return { beats: beats % 1 ? 4 : beats, cpm };
}
