export const FAST_BUDGET = !process.env.CI && process.env.TEST_BUDGET === "fast";

export const budgetRuns = (full: number, fast: number): number => (FAST_BUDGET ? fast : full);
