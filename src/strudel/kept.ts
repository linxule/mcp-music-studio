/** @file What has been fetched, decoded or made, for as long as there is room for it. A page may play for a whole evening. */

interface Entry { value: Promise<unknown>; bytes: number; asked: number }
interface Limits {
  most: number;
  /** What was asked for in this time stays, however much it is. A piece asks again for all that it needs in its next 40 seconds (supply.ts). */
  safeMs: number;
  now(): number;
}

export class Kept {
  /** In the order they were last asked for. */
  private readonly all = new Map<string, Entry>();
  private bytes = 0;

  constructor(private readonly limits: Limits) {}

  /** Made once, however many ask. What fails is tried again after `againMs`; until then everybody is told at once. `gone` is called when there was no room for it any more. */
  get<T>(key: string, make: () => Promise<T>, sizeOf: (it: T) => number, { againMs, gone }: { againMs: number; gone?(): void }): Promise<T> {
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
    value.then((it) => {
      this.bytes += entry.bytes = sizeOf(it);
      if (gone) this.leaving.set(entry, gone);
      this.makeRoom();
    }, () => setTimeout(() => this.all.delete(key), againMs));
    return value;
  }
  private readonly leaving = new WeakMap<Entry, () => void>();

  private makeRoom(): void {
    const { most, safeMs, now } = this.limits, old = now() - safeMs;
    for (const [key, entry] of this.all) {
      if (this.bytes <= most || entry.asked > old) return;
      if (!entry.bytes) continue;
      this.all.delete(key);
      this.bytes -= entry.bytes;
      this.leaving.get(entry)?.();
    }
  }
}

export const bytesOf = (buffer: AudioBuffer | null): number => (buffer ? buffer.length * buffer.numberOfChannels * 4 : 0);
export const kept = new Kept({ most: 200e6, safeMs: 120_000, now: () => performance.now() });
