/** These run tens of thousands of cases: a second or two here, more on a busy machine. */
export const LONG = { timeout: 60_000 };

/**
 * Every sequence of 1 to `length` steps, each handed over whole to be run from a fresh start. Shorter ones
 * come first along each branch, so a check only has to look at the state after the last step.
 */
export function* everySequence<T>(steps: readonly T[], length: number, before: readonly T[] = []): Generator<T[]> {
  if (length === 0) return;
  for (const step of steps) {
    const sequence = [...before, step];
    yield sequence;
    yield* everySequence(steps, length - 1, sequence);
  }
}
