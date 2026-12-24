/** What closes what, in code. */
export const CLOSES: Record<string, string> = { ")": "(", "]": "[", "}": "{" };

/** Where the brackets of a rhythm are wrong: one that closes nothing, or one that is never closed. Each string stands for itself. Null if they are right. */
export function unevenIn(text: string): number | null {
  const open: { c: string; at: number }[] = [], pairs: Record<string, string> = { ...CLOSES, ">": "<" };
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if ("([{<".includes(c)) open.push({ c, at: i });
    else if (c in pairs && open.pop()?.c !== pairs[c]) return i;
  }
  return open.at(-1)?.at ?? null;
}
