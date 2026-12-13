/**
 * THE CHECK-IN BUILD'S WORDS (12 Dec 2026; wireframes/research-bundles-proposal-2026-12-12.md section 3, verbatim; Words' check:
 * notes/research-bundles-words-check-2026-12-12.md). The words of the build-up tracker's fewer, bigger research check-ins: the
 * "Next check-in" line, the payback tip on a research row, the reworded tip in the "Now" paragraph, and the done-row shortening.
 * One file, so swapping a sentence is one edit. A wording-only file (`*Words.ts`): the result-code hash leaves it out
 * (lib/resultCodeHash.ts `isWordingOnly`), and lib/buildUpTracker.ts holds none of these sentences (pinned in researchBundleWords.spec.ts).
 * Times arrive already written, 12-hour with capitals ("12:35 PM", "Sat 9:00 AM"), by the tracker's own clock helpers.
 */

/** The top line of the open tracker, at the next check-in's time (rounded down to the minute, hence "about"). */
export const NEXT_CHECK_IN_WORDS = (time: string): string => `Next check-in about ${time}`;
/** The same line when the next check-in's time is already past. New player wording: Words likes it, but PENDING JORDAN's OK, so it is off
 *  (orchestrator, 13 Dec 2026). Off: the line is simply not shown when the next check-in is due or overdue (the "Due now" fold below says so). */
export const CHECK_IN_NOW_WORDS = 'Check in now';
export const CHECK_IN_NOW_OFFERED = false;

/** The mark of a tip: the app's "?" circle (HelpTip's default) or, if Jordan wants it, a literal "i" (one prop on HelpTip). PENDING JORDAN. */
export const TIP_GLYPH: 'i' | '?' = '?';

/** The payback tip on a research row (behind the small "?" tip): the first buy's payback, in the tracker's "2 h 13 min" style. */
export const PAYBACK_TIP_WORDS = (duration: string): string => `Pays for itself in about ${duration}`;
/** Words suggested naming the first buy ("Atomic Purification pays for itself in about 2 h 13 min"), because a row holds up to four
 *  research lines; Jordan has approved the shorter sentence only. False: the short one. A one-line swap once he picks. */
export const PAYBACK_TIP_NAMES_BUY = false;
export const PAYBACK_TIP_NAMED_WORDS = (name: string, duration: string): string => `${name} pays for itself in about ${duration}`;
/** The tip's sentence for one row, or '' (no tip): no duration (payback unknown, under 1 minute, or over a day) shows nothing, so it never reads "about 0 min". */
export function paybackTipWords(duration: string | null | undefined, firstBuyName: string): string {
  if (!duration) return '';
  return PAYBACK_TIP_NAMES_BUY ? PAYBACK_TIP_NAMED_WORDS(firstBuyName, duration) : PAYBACK_TIP_WORDS(duration);
}

/** The tip in the "Now" paragraph (replaces "Plan from your save of X · check-ins at least 1 min apart · lines tick themselves ..."):
 *  four sentences with full stops, in this order; the fourth is the Smart Buy rule when there is one. */
export const PLAN_TIP_WORDS = (time: string): string => `Plan from your save of ${time}.`;
export const SPACING_TIP_WORDS = 'Check-ins are spaced by how fast each buy pays for itself: about every 5 minutes during a sale, then further apart.';
export const TICK_TIP_WORDS = 'Lines tick themselves from your save; tick the rest by hand.';

/** A done row after a late visit: the first 3 names and "and 8 more". PENDING JORDAN: off until the orchestrator confirms. */
export const SHOW_MORE_DONE_WORDS = false;
export const MORE_DONE_WORDS = (n: number): string => `and ${n} more`;
