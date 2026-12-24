/**
 * Widest query span, in cycles, that any single `splitQueries` is allowed to
 * expand — see `installSpanGuard` for why this is the load-bearing safety net.
 * 20k cycles is orders of magnitude past any real pattern (`.fast(64)` over 4
 * cycles is 256) and still cheap to materialise.
 */
export const SPAN_CEILING = 20_000;
