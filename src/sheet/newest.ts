/**
 * Work that is worth doing for the newest value only, while values come faster than it is done:
 * for the first at once, then no more often than every `ms`, never two at a time, and always for the last.
 */
export function newest<T>(work: (value: T) => Promise<unknown>, ms: number): { put(value: T): void; /** Forget what has not begun. */ stop(): void } {
  let waiting: { value: T } | null = null;
  let busy = false;
  const next = async () => {
    if (!waiting) return void (busy = false);
    busy = true;
    const { value } = waiting;
    waiting = null;
    await Promise.all([work(value).catch(() => {}), new Promise((done) => setTimeout(done, ms))]);
    void next();
  };
  return {
    put(value) {
      waiting = { value };
      if (!busy) void next();
    },
    stop() { waiting = null; },
  };
}
