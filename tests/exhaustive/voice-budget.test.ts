// The voice budget, run through every short sequence of charges, refunds and clock changes. The expected
// ledger is a plain list of the lines that were paid for and not given back.
import { expect, it } from "vitest";
import { current, refund, reserve, type VoiceLedger } from "../../src/shared/voice-budget";
import { everySequence, LONG } from "./every";

const MONTH = 40;
const DAY = 4; // a tenth
const MINUTE = 60_000;
const DAY_MS = 24 * 60 * MINUTE;

const steps = ["charge 1", "charge 3", "refund the first", "refund the last", "a day passes", "a minute passes", "the clock steps back a minute"] as const;

// Three starts: an empty ledger, a month with one day's share left to give, and a month about to end.
const starts = [
  { name: "a new month", at: "2026-10-04T23:59:30Z", spent: 0 },
  { name: "a month nearly spent", at: "2026-10-20T23:59:30Z", spent: MONTH - DAY - 1 },
  { name: "the last minute of a month", at: "2026-10-31T23:59:30Z", spent: 0 },
];

it.each(starts)("from $name: no day over its tenth, no month over budget, refunds only where charged: every sequence of up to 5", LONG, ({ at, spent }) => {
  const earlier = { month: "2026-10", day: "2026-10-01" };
  for (const sequence of everySequence(steps, 5)) {
    let now = Date.parse(at);
    let ledger: VoiceLedger | undefined = spent ? { ...earlier, monthMicro: spent, dayMicro: spent } : undefined;
    const paid = spent ? [{ ...earlier, cost: spent }] : [];
    const mine: typeof paid = [];
    const sum = (part: "month" | "day", when: string) => paid.filter((p) => p[part] === when).reduce((s, p) => s + p.cost, 0);
    const why = sequence.join(", ");
    for (const step of sequence) {
      if (step === "a day passes") now += DAY_MS;
      else if (step === "a minute passes") now += MINUTE;
      else if (step === "the clock steps back a minute") now -= MINUTE;
      else if (step.startsWith("charge")) {
        const cost = Number(step.slice(-1));
        const result = reserve(ledger, cost, MONTH, new Date(now));
        const { month, day } = result.ledger;
        expect(result.ok, why).toBe(sum("month", month) + cost <= MONTH && sum("day", day) + cost <= DAY);
        if (result.ok) {
          paid.push({ month, day, cost });
          mine.push(paid.at(-1)!);
        }
        ledger = result.ledger;
      } else {
        const back = step === "refund the first" ? mine.shift() : mine.pop();
        if (!back) continue;
        paid.splice(paid.indexOf(back), 1);
        ledger = refund(ledger, back.cost, back, new Date(now));
      }
    }
    const l = current(ledger, new Date(now));
    expect(l, why).toMatchObject({ monthMicro: sum("month", l.month), dayMicro: sum("day", l.day) });
  }
});
