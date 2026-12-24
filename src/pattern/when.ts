/** @file When a hand did something, as far as the browser knows. */

/** What says that it is older than this has another clock. */
const MOST_SECONDS = 1;

/** How long ago, in seconds, the press or the release was made that is being dealt with just now: a busy page comes round to it late. */
export function lateBy(event: Pick<Event, "timeStamp"> | undefined = globalThis.event, now = performance.now()): number {
  const late = event ? (now - event.timeStamp) / 1000 : 0;
  return late > 0 && late < MOST_SECONDS ? late : 0;
}
