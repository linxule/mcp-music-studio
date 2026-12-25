// =============================================================================
// Raw browser speech — not an API of ours, but kept safe for pieces that use it
// =============================================================================

import type {
  BrowserSpeechSynthesisLike,
  BrowserSpeechUtteranceCtor,
  BrowserSpeechUtteranceLike,
  SpeechGuard,
} from "./types.js";

/**
 * A piece may still call speechSynthesis directly (it works in some desktop
 * browsers). Two defaults make that safe: unlock() speaks one silent space
 * inside a user gesture (WebKit only lets a frame speak after a speak() made in
 * one), and cancel() stops a sentence when the music stops.
 */
export function guardBrowserSpeech<
  T extends BrowserSpeechUtteranceLike = BrowserSpeechUtteranceLike,
>(
  synth: BrowserSpeechSynthesisLike<T> | null | undefined,
  Utterance: BrowserSpeechUtteranceCtor<T> | null | undefined,
): SpeechGuard {
  let unlocked = false;
  return {
    unlock() {
      if (unlocked || !synth || typeof Utterance !== "function") return;
      unlocked = true;
      try {
        const u = new Utterance(" ");
        u.volume = 0;
        synth.speak(u);
      } catch {
        /* best effort */
      }
    },
    cancel() {
      if (!synth || (!synth.speaking && !synth.pending)) return;
      try {
        synth.cancel();
      } catch {
        /* nothing to cancel */
      }
    },
  };
}
