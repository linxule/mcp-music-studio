/**
 * @file What is made once and kept for whoever needs it again: figures, their meshes, their outlines. Some are made
 * from the very notes that somebody plays, as the pins of a music box are, so that every edit makes another:
 * what was asked for longest ago goes.
 */
export class Shelf<T extends object> {
  private readonly all = new Map<string, T>();
  get size(): number { return this.all.size; }
  get(key: string): T | undefined { const it = this.all.get(key); return it && this.put(key, it); }
  put(key: string, it: T): T {
    this.all.delete(key);
    this.all.set(key, it);
    return it;
  }
  /** Only the `most` that were asked for last stay. */
  keep(most: number): void {
    for (const key of this.all.keys()) if (this.all.size > most) this.all.delete(key);
  }
}
