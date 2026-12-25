/** @file What has been fetched, decoded or made, for as long as there is room for it. A page may play for a whole evening. */

interface Entry { value: Promise<unknown>; /** As soon as it is there. */ here?: unknown; bytes: number; asked: number }
interface Limits {
  most: number;
  /** What was asked for in this time stays, however much it is. For whoever asks once for what he will need, and does not say when that is over. */
  safeMs: number;
  now(): number;
}

/** For all that a page has as samples. A chat on a phone has three such players in sight, and iOS gives all of them and the chat a gigabyte and a half. */
export const MOST_BYTES = 64e6;

export class Kept {
  /** In the order they were last asked for. */
  private readonly all = new Map<string, Entry>();
  private readonly needs = new Map<object, ReadonlySet<string>>();
  private bytes = 0;

  constructor(readonly limits: Limits) {}

  /** Made once, however many ask. What fails is tried again after `againMs`; until then everybody is told at once. `gone` is called when there was no room for it any more. */
  get<T>(key: string, make: () => Promise<T>, sizeOf: (it: T) => number, { againMs, gone }: { againMs: number; gone?(it: T): void }): Promise<T> {
    const known = this.all.get(key), asked = this.limits.now();
    if (known) {
      known.asked = asked;
      this.all.delete(key);
      this.all.set(key, known);
      // What had to stay until now may be the oldest one here.
      this.makeRoom();
      return known.value as Promise<T>;
    }
    const value = make(), entry: Entry = { value, bytes: 0, asked };
    this.all.set(key, entry);
    if (!this.since.has(key)) this.since.set(key, asked);
    value.then((it) => {
      this.since.delete(key);
      entry.here = it;
      this.bytes += entry.bytes = sizeOf(it);
      if (gone) this.leaving.set(entry, () => gone(it));
      this.makeRoom();
    }, () => (againMs ? setTimeout(() => this.all.delete(key), againMs) : this.all.delete(key)));
    return value;
  }
  private readonly leaving = new WeakMap<Entry, () => void>();

  /** It, if it is there. */
  here<T>(key: string): T | undefined { return this.all.get(key)?.here as T | undefined; }

  /** For how many milliseconds it has been asked for and has not come, however often. */
  age(key: string): number { const now = this.limits.now(); return now - (this.since.get(key) ?? now); }
  private readonly since = new Map<string, number>();

  /** What these take, as far as they are here. */
  sum(keys: readonly string[]): number { return keys.reduce((sum, key) => sum + (this.all.get(key)?.bytes ?? 0), 0); }

  /** What `who` needs from now on is what he says to this, and nothing that he needed before. It stays, however much it is. False when he has asked for something else since. */
  need(who: object): (key: string) => boolean {
    const keys = new Set<string>();
    this.needs.set(who, keys);
    queueMicrotask(() => this.makeRoom()); // when he has said it all
    return (key) => (keys.add(key), this.needs.get(who) === keys);
  }
  /** He needs nothing any more. */
  leave(who: object): void {
    this.needs.delete(who);
    this.makeRoom();
  }

  /** Nobody needs any of it for now. */
  clear(): void {
    this.needs.clear();
    this.makeRoom({ ...this.limits, most: 0, safeMs: 0 });
  }

  private makeRoom({ most, safeMs, now } = this.limits): void {
    const old = now() - safeMs, needs = [...this.needs.values()];
    for (const [key, entry] of this.all) {
      if (this.bytes <= most || entry.asked > old) return;
      if (!entry.bytes || needs.some((keys) => keys.has(key))) continue;
      this.all.delete(key);
      this.bytes -= entry.bytes;
      this.leaving.get(entry)?.();
    }
  }
}

export const bytesOf = (buffer: AudioBuffer | null): number => (buffer ? buffer.length * buffer.numberOfChannels * 4 : 0);
/** Of a pattern. It asks once for each cycle that begins in the next 40 seconds (src/strudel/supply.ts), and that can be a long one. */
export const kept = new Kept({ most: MOST_BYTES, safeMs: 90_000, now: () => performance.now() });
