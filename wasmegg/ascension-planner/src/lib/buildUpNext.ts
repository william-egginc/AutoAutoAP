/**
 * The tracker's "next check-in" time and the payback tip's duration, as the page shows them (13 Dec 2026; wireframes/research-bundles-proposal-2026-12-12.md
 * sections 3a and 3c). One function for the time, so the header's "next 8:41 AM" and the new "Next check-in about 8:41 AM" line can never
 * disagree (spec: buildUpNext.spec.ts). Not a result code input: lib/buildUpTracker.ts does not import it.
 */
import { clock12, dayTitle, gapWords } from './buildUpTracker';

/** The clock time of a check-in, rounded DOWN to the minute: "12:35 PM" on `now`'s day, "Sat 9:00 AM" on another. */
export function nextCheckInClock(at: number, zone: string, now: number): string {
  const time = clock12(at, zone);
  const title = dayTitle(at, zone, now);
  return title === dayTitle(now, zone, now) ? time : `${title.split(' ')[0]} ${time}`;
}

/** Seconds under which a payback is not shown (it would read "about 0 min") and from which it is not (a day or more reads as noise). */
export const PAYBACK_TIP_MIN_SECONDS = 60;
export const PAYBACK_TIP_MAX_SECONDS = 24 * 3600;

/** The duration the payback tip says ("2 h 13 min"), or null when there is none to say: unknown, under a minute, or a day and over. */
export function paybackDuration(seconds: number | null | undefined): string | null {
  if (typeof seconds !== 'number' || !Number.isFinite(seconds)) return null;
  if (seconds < PAYBACK_TIP_MIN_SECONDS || seconds >= PAYBACK_TIP_MAX_SECONDS) return null;
  return gapWords(seconds);
}
