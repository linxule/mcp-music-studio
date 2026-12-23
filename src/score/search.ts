/** How many items at the start of a sorted list `belongs` is true of. Tunes are long, and these questions are asked for every note. */
export function countWhile<T>(list: readonly T[], belongs: (item: T) => boolean): number {
  let [low, high] = [0, list.length];
  while (low < high) {
    const middle = (low + high) >> 1;
    if (belongs(list[middle]!)) low = middle + 1;
    else high = middle;
  }
  return low;
}
