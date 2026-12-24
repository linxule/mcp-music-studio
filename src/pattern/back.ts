/**
 * @file What "take it back" brings back. One judges a change by hearing it, so the way back is there while the text
 * waits to be played, and still there when it plays; until somebody changes something else.
 */

/** Who put this code there: somebody typing or the model, who may want it back; one of the page's own signs, which has a way back of its own; or a new piece. */
export type By = "hand" | "model" | "sign" | "piece";

export class Back {
  private playing = "";
  private before: string | null = null;
  private text = "";

  /** This code plays from now on. The same code again changes nothing. */
  plays(code: string, by: By): void {
    if (code !== this.playing) this.before = this.playing && (by === "hand" || by === "model") ? this.playing : null;
    this.playing = this.text = code;
  }

  /** The text is this now. */
  reads(code: string): void {
    if (code === this.text) return;
    this.text = code;
    // Another edit: what was heard before the last one is not what they would go back to now.
    if (code !== this.playing) this.before = null;
  }

  /** The text is not what one hears. */
  get waits(): boolean { return this.playing !== "" && this.text !== this.playing; }

  /** The code to go back to, or null. */
  get to(): string | null { return this.waits ? this.playing : this.before; }
}
