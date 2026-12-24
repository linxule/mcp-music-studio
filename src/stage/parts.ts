/**
 * @file Who is heard. A part is quiet because the listener muted it, or because somebody
 * took the place of the player who plays it. Leaving that place gives back what was taken
 * and nothing else, whatever has been edited, arranged or muted meanwhile.
 */
import type { Sound } from "../score/sounds";
import { firstPrograms, partKey, partsOf, playersFrom, type Player, type Voice } from "./stage-model";

export class Parts {
  private readonly quiet = new Set<string>();
  private place: { player: string; parts: string[]; taken: Set<string> } | null = null;
  private voices: readonly Voice[] = [];
  private sounds: readonly Sound[] = [];

  /** `mute` is told about every voice of the performance after each change. */
  constructor(private readonly mute: (voice: number, off: boolean) => void) {}

  /** Another score, or the same one arranged differently. */
  follow(voices: readonly Voice[], sounds: readonly Sound[]): void {
    this.voices = voices;
    this.sounds = sounds.filter((s) => s.at >= 0);
    if (this.place) {
      const player = this.players().find((p) => p.id === this.place!.player);
      if (player) this.take(player);
      else this.leave();
    }
    this.tell();
  }

  /** Every player on the Stage, each note marked as heard or not. */
  players(): Player[] {
    return playersFrom(this.sounds, this.isQuiet, this.voices);
  }

  /** One for each button. */
  list(): { key: string; name: string; muted: boolean; yours: boolean }[] {
    return partsOf(this.voices, firstPrograms(this.sounds)).map(({ key, name }) => ({ key, name, muted: this.quiet.has(key), yours: this.quiet.has(key) && Boolean(this.place?.parts.includes(key)) }));
  }

  isQuiet = (voice: number): boolean => this.quiet.has(partKey(this.voices[voice]!));

  /** The listener's own button. */
  toggle(key: string): void {
    if (!this.quiet.delete(key)) this.quiet.add(key);
    this.tell();
  }

  /** Take a player's place, or nobody's. */
  join(player: Player | null): void {
    this.leave();
    if (player) {
      this.place = { player: player.id, parts: [], taken: new Set() };
      this.take(player);
    }
    this.tell();
  }

  /** Everybody plays, and nobody is away. */
  clear(): void {
    this.place = null;
    this.quiet.clear();
    this.tell();
  }

  /** The place is this player's, whose parts may not be the ones it had. A part the listener has turned on again stays on. */
  private take({ parts }: Player): void {
    const { parts: before, taken } = this.place!;
    for (const key of parts) if (!before.includes(key) && !this.quiet.has(key)) taken.add(key), this.quiet.add(key);
    for (const key of before) if (!parts.includes(key) && taken.delete(key)) this.quiet.delete(key);
    this.place!.parts = parts;
  }

  private leave(): void {
    for (const key of this.place?.taken ?? []) this.quiet.delete(key);
    this.place = null;
  }

  private tell(): void {
    this.voices.forEach((_, i) => this.mute(i, this.isQuiet(i)));
  }
}
