/**
 * @file Where the score should scroll while it plays — pure, so it is testable.
 *
 * The follow used to call `scrollIntoView({ block: "nearest" })` on the FIRST
 * highlighted notehead of every beat. Three things went wrong:
 *
 *  * "nearest" scrolls just far enough to show that one notehead, at the
 *    bottom edge. On a two-staff system that is a treble note, so the bass
 *    staff under it stayed out of view — until a beat where the top voice
 *    rested, the bass note became "first", and the view lurched down mid-line.
 *  * It ran on every beat with smooth scrolling, so a hand scroll during
 *    playback was pulled back within a beat or two.
 *  * `scrollIntoView` scrolls every scrollable ancestor, not just the score.
 *
 * Now the unit is the SYSTEM (all staves of one line), the view moves only when the playing system is out
 * of view or a new one starts below the reading band, and it moves the score
 * scroller alone. The caller also stands down for a few seconds after the user
 * scrolls by hand.
 */

export interface FollowInput {
  /** Playing system's top and bottom, px, in the scroller's content coordinates. */
  systemTop: number;
  systemBottom: number;
  scrollTop: number;
  /** The scroller's clientHeight / scrollHeight. */
  viewHeight: number;
  scrollHeight: number;
  /** A different system than the last event's. */
  lineChanged: boolean;
}

/** Space left above the system when it is brought to the top of the view. */
export const FOLLOW_MARGIN_PX = 12;

/**
 * A new system whose top already sits in the upper part of the view (and fits)
 * is left where it is: the lines after it are visible, which is what reading
 * ahead needs, and the title stays on screen for the first line.
 */
export const READING_BAND = 1 / 3;

/** How long a hand scroll suspends the follow. */
export const USER_SCROLL_GRACE_MS = 4000;

/** The scrollTop to move to, or null to leave the view alone. */
export function followScrollTarget(input: FollowInput): number | null {
  const { systemTop, systemBottom, scrollTop, viewHeight, scrollHeight } = input;
  if (!(viewHeight > 0) || !Number.isFinite(systemTop) || !Number.isFinite(systemBottom)) {
    return null;
  }
  const maxScroll = Math.max(0, scrollHeight - viewHeight);
  if (maxScroll === 0) return null; // the whole score fits

  const viewBottom = scrollTop + viewHeight;
  const fullyVisible = systemTop >= scrollTop && systemBottom <= viewBottom;
  if (fullyVisible) {
    if (!input.lineChanged) return null;
    if (systemTop - scrollTop <= viewHeight * READING_BAND) return null;
  }

  // Bring the system to the top so the lines after it show below; a system
  // taller than the view at least shows its first staff.
  const target = Math.min(maxScroll, Math.max(0, Math.round(systemTop - FOLLOW_MARGIN_PX)));
  return Math.abs(target - scrollTop) < 2 ? null : target;
}

/** A voice named in the margin: silent, or silent because the listener plays it. */
export interface Heard { voice: string; muted: boolean; yours: boolean }
/**
 * Which staves of a system, counted from 0, somebody has to see where there is no room for all of them: those of
 * the part they play themselves, or else of whoever is left when others are silenced. Null: nobody in particular.
 */
export function stavesToSee(staves: readonly { voices: readonly string[] }[], names: readonly Heard[]): [first: number, last: number] | null {
  const mine = names.filter((n) => n.yours), heard = names.filter((n) => !n.muted);
  const wanted = mine.length ? mine : heard.length < names.length ? heard : [];
  const at = staves.flatMap((staff, i) => (wanted.some((n) => staff.voices.includes(n.voice)) ? [i] : []));
  return at.length ? [at[0]!, at.at(-1)!] : null;
}

/** By how much to move so that all from `top` to `bottom` is between `from` and `to`: 0 if it is, and never further than it takes. Of what is taller than that, the top is seen. */
export function moveToSee(top: number, bottom: number, from: number, to: number): number {
  if (top < from || bottom - top > to - from) return top - from;
  return Math.max(0, bottom - to);
}
