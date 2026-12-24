import { expect } from "vitest";

/**
 * A law that was never put to the test holds. This says that each kind of case came up among those that chance
 * picked. How often is chance's business: a number to reach would fail one run in a hundred for no reason.
 */
export function met(counts: Record<string, number>): void {
  for (const [kind, n] of Object.entries(counts)) expect(n, `never met: ${kind}`).toBeGreaterThan(0);
}
