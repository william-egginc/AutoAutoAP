/**
 * How long a fresh ascension's opening runs: from its start to the shift into C3 (C1, K1, I1, C2, K2 and R1 come
 * before it), with nothing held. The held opening (search/routeFinder.ts `heldOpeningStart`) needs it and the table
 * does not store it (a version 2 cell's held replay starts at H1), so this is a measured curve: a stopgap until the
 * table stores each build's opening shifts (notes/heldfix.md).
 *
 * MEASURED (24 Oct 2026): `runUntilShift(startStateAt(te), 'C3')` as search/tableBuild.ts `buildAt` runs it, on the
 * maxed table's own account (the alt save with `--reference`, as table-v2.bin was made) at every TE from 55 to 360
 * but one (TE 113 takes the longer of its neighbours), with main's own account in a few even TEs above 186 (the two
 * gave the same to the second on all 34 TEs both were run at). At four hours of the week: Monday 00:00 Pacific
 * (QUIET: every hour away from the sale tried gave the same to the minute), the weekly research sale starting an hour
 * in (STARTS), inside it (INSIDE: three hours tried, the same), and ending an hour in (ENDS). In tenths of an hour,
 * rounded up. Not monotone in TE: it jumps by hours where a build first affords a bigger hab or research, then
 * shrinks as the TE grows. Above 360 no route continues (routeFinder.ts USEFUL_STOP_MAX) and the opening was under an
 * hour and a quarter on every account measured (main, the alt and a weaker one, every 10 TE): 1.2 h.
 *
 * RE-MEASURED 6 Dec 2026 (sim5, the same method as the maxed table's cells), TE 0 to 360: aaap-tools/held/opening-span-0-360-2026-12-06
 * (the first row is TE 0, so lowte-2b's 0-489 table has its openings). QUIET at TE 0-1 and ENDS at TE 0-2 measured over 1,000 h and
 * are set to the nearest ordinary value (42.4 h, 69.4 h); STARTS and INSIDE as measured. Against the 55-360 curve above: no overall
 * shift (means within 0.3 h), single cells up to about 4 h.
 */
import { getNextSaleEnd, getNextSaleStart, isResearchSaleActive } from 'lib/planners/events';

const FROM = 0;
// prettier-ignore
const QUIET = [
  424, 424, 424, 379, 341, 337, 239, 275, 263, 239, 213, 215, 184, 168, 185, 159, 140, 145, 148, 135, 133, 154, 163, 145, 131, 151, 133, 125, 123, 108,
  102, 101, 99, 88, 77, 70, 64, 59, 104, 84, 93, 86, 81, 78, 70, 61, 54, 92, 78, 71, 64, 57, 51, 47, 43, 39, 62, 43, 51, 48,
  44, 38, 34, 32, 29, 51, 47, 43, 40, 37, 34, 25, 23, 21, 22, 22, 20, 18, 16, 18, 17, 16, 16, 16, 16, 15, 52, 50, 46, 44,
  41, 75, 37, 57, 51, 47, 41, 37, 32, 31, 28, 26, 41, 36, 32, 57, 51, 47, 37, 31, 72, 58, 45, 38, 33, 59, 47, 51, 38, 32,
  29, 29, 26, 24, 23, 22, 20, 19, 18, 16, 15, 14, 15, 14, 13, 12, 14, 11, 14, 13, 12, 11, 10, 10, 13, 12, 11, 11, 48, 44,
  41, 40, 34, 31, 29, 26, 24, 22, 20, 21, 20, 18, 18, 17, 16, 14, 16, 14, 14, 13, 14, 13, 13, 12, 13, 12, 12, 12, 12, 12,
  11, 10, 9, 57, 44, 36, 31, 28, 26, 24, 22, 20, 19, 18, 17, 16, 15, 14, 13, 13, 12, 12, 11, 10, 47, 43, 40, 37, 34, 31,
  28, 26, 24, 22, 20, 21, 19, 18, 17, 16, 15, 14, 13, 13, 12, 12, 11, 11, 10, 10, 9, 9, 8, 8, 7, 7, 6, 6, 6, 5,
  5, 5, 5, 4, 4, 7, 7, 7, 7, 7, 7, 6, 6, 6, 7, 6, 6, 6, 6, 5, 50, 43, 35, 31, 28, 26, 25, 23, 22, 21,
  20, 18, 17, 15, 15, 42, 38, 35, 32, 30, 28, 26, 24, 23, 21, 19, 19, 17, 16, 15, 15, 14, 13, 12, 12, 11, 11, 10, 10, 10,
  9, 9, 8, 9, 8, 8, 8, 8, 8, 7, 7, 7, 7, 7, 6, 7, 7, 7, 6, 6, 7, 6, 6, 6, 6, 7, 6, 6, 7, 7,
  7, 7, 6, 7, 6, 6, 6, 6, 6, 6, 5, 5, 5, 5, 4, 4, 43, 16, 14, 13, 12, 11, 10, 10, 9, 8, 11, 11, 10, 10,
  10,
];
// prettier-ignore
const STARTS = [
  916, 836, 334, 297, 259, 247, 248, 225, 210, 193, 155, 160, 138, 149, 129, 125, 137, 124, 107, 125, 106, 137, 182, 159, 140, 124, 125, 112, 101, 86,
  106, 98, 85, 78, 69, 70, 57, 55, 75, 88, 78, 64, 81, 71, 64, 58, 61, 53, 75, 62, 50, 49, 44, 37, 34, 31, 56, 37, 46, 42,
  39, 36, 33, 31, 28, 50, 46, 42, 38, 35, 32, 24, 23, 60, 57, 53, 49, 45, 42, 39, 37, 34, 32, 30, 28, 26, 25, 23, 22, 22,
  21, 20, 20, 44, 40, 34, 32, 30, 26, 26, 24, 22, 36, 30, 27, 53, 47, 44, 33, 58, 46, 41, 65, 52, 42, 35, 31, 31, 27, 24,
  22, 22, 20, 19, 19, 18, 17, 16, 15, 14, 13, 13, 13, 13, 12, 12, 13, 12, 46, 42, 39, 36, 33, 31, 31, 26, 25, 23, 22, 20,
  19, 20, 18, 17, 16, 15, 14, 13, 12, 13, 14, 13, 13, 12, 11, 11, 12, 12, 12, 11, 12, 11, 12, 11, 12, 11, 12, 11, 12, 11,
  11, 44, 35, 31, 28, 25, 23, 21, 20, 19, 18, 18, 17, 48, 45, 41, 38, 35, 33, 30, 28, 26, 24, 23, 22, 20, 19, 18, 17, 16,
  15, 14, 13, 12, 11, 12, 12, 11, 11, 11, 11, 11, 11, 11, 11, 11, 10, 9, 9, 8, 8, 7, 7, 7, 6, 6, 6, 6, 6, 5,
  5, 5, 5, 4, 4, 7, 7, 7, 7, 7, 7, 6, 6, 6, 7, 6, 6, 6, 51, 32, 26, 25, 23, 52, 48, 45, 41, 39, 36, 34,
  32, 30, 28, 26, 25, 23, 22, 19, 17, 17, 16, 14, 14, 14, 13, 12, 12, 11, 11, 11, 11, 11, 11, 11, 11, 11, 11, 10, 10, 10,
  9, 9, 8, 9, 8, 8, 8, 8, 8, 7, 7, 7, 7, 7, 6, 7, 7, 7, 6, 6, 7, 6, 6, 6, 6, 6, 5, 5, 7, 7,
  7, 7, 6, 6, 43, 40, 36, 33, 31, 28, 26, 24, 22, 20, 19, 18, 16, 15, 14, 13, 12, 12, 10, 10, 9, 8, 12, 11, 10, 10,
  10,
];
// prettier-ignore
const INSIDE = [
  909, 836, 324, 289, 251, 240, 207, 203, 200, 199, 155, 161, 162, 151, 134, 143, 133, 122, 110, 111, 112, 143, 171, 150, 134, 119, 97, 101, 76, 71,
  91, 82, 73, 90, 57, 74, 70, 87, 76, 68, 62, 55, 74, 65, 84, 76, 74, 65, 59, 53, 43, 38, 35, 32, 29, 52, 49, 45, 41, 50,
  44, 58, 38, 33, 33, 28, 26, 24, 22, 22, 21, 19, 18, 59, 54, 50, 47, 43, 41, 40, 36, 33, 31, 28, 28, 57, 52, 47, 59, 30,
  30, 26, 53, 48, 41, 35, 31, 29, 27, 35, 28, 63, 53, 45, 47, 40, 24, 30, 27, 26, 23, 22, 50, 42, 34, 30, 29, 26, 24, 23,
  21, 19, 18, 16, 16, 15, 17, 16, 14, 14, 13, 12, 11, 11, 13, 12, 12, 47, 43, 40, 36, 33, 34, 28, 26, 24, 22, 22, 20, 20,
  18, 17, 17, 16, 15, 14, 14, 13, 14, 13, 12, 13, 12, 13, 12, 11, 12, 11, 11, 11, 10, 10, 11, 12, 11, 10, 9, 10, 9, 9,
  56, 40, 32, 28, 24, 22, 20, 19, 18, 17, 16, 15, 47, 44, 40, 37, 34, 31, 29, 26, 24, 22, 20, 21, 19, 18, 17, 16, 15, 14,
  13, 13, 12, 12, 11, 11, 10, 10, 9, 8, 8, 7, 7, 7, 6, 6, 5, 5, 5, 5, 5, 4, 7, 7, 7, 7, 7, 7, 7, 7,
  7, 6, 6, 7, 6, 6, 5, 5, 7, 7, 7, 7, 6, 6, 5, 6, 6, 6, 51, 32, 26, 24, 48, 45, 41, 38, 35, 32, 30, 28,
  26, 24, 22, 21, 20, 18, 17, 16, 15, 14, 13, 13, 13, 12, 11, 10, 11, 10, 9, 9, 9, 9, 8, 8, 8, 8, 7, 7, 8, 8,
  7, 7, 6, 7, 7, 6, 6, 6, 7, 7, 6, 6, 6, 6, 7, 7, 7, 7, 6, 6, 6, 7, 6, 7, 6, 6, 6, 5, 5, 5,
  5, 4, 4, 4, 41, 15, 14, 13, 12, 11, 10, 9, 8, 11, 11, 10, 10, 10, 10, 9, 9, 9, 9, 8, 8, 8, 8, 8, 8, 7,
  7,
];
// prettier-ignore
const ENDS = [
  694, 694, 694, 694, 604, 540, 495, 459, 423, 401, 372, 324, 282, 260, 170, 211, 198, 180, 186, 194, 174, 156, 130, 115, 166, 136, 123, 112, 139, 126,
  113, 102, 99, 104, 73, 86, 92, 72, 95, 86, 80, 78, 71, 73, 92, 79, 89, 80, 70, 62, 58, 50, 46, 42, 38, 59, 57, 51, 47, 55,
  46, 63, 39, 34, 34, 31, 27, 25, 24, 22, 21, 20, 19, 20, 17, 17, 16, 17, 16, 17, 17, 16, 15, 14, 16, 46, 80, 74, 82, 52,
  48, 42, 67, 60, 52, 44, 39, 36, 33, 41, 33, 43, 36, 31, 34, 29, 24, 51, 46, 42, 38, 35, 32, 29, 26, 51, 58, 38, 33, 29,
  26, 22, 18, 17, 17, 15, 19, 18, 15, 14, 13, 12, 11, 11, 15, 13, 12, 11, 10, 10, 9, 9, 11, 10, 10, 9, 8, 47, 41, 40,
  35, 32, 32, 28, 26, 23, 23, 20, 22, 18, 16, 17, 15, 17, 15, 14, 15, 13, 11, 13, 10, 10, 12, 13, 12, 10, 9, 10, 9, 9,
  8, 8, 8, 44, 32, 26, 21, 19, 18, 17, 16, 15, 14, 14, 13, 12, 11, 11, 10, 9, 9, 8, 44, 42, 39, 36, 33, 31, 29, 27,
  24, 23, 22, 20, 19, 11, 10, 10, 9, 9, 9, 8, 9, 8, 6, 6, 5, 5, 5, 5, 5, 4, 7, 7, 7, 7, 7, 7, 7, 7,
  7, 6, 6, 7, 6, 6, 5, 5, 7, 7, 7, 7, 6, 6, 5, 6, 6, 6, 6, 6, 48, 41, 22, 19, 18, 17, 16, 15, 14, 14,
  13, 12, 45, 42, 39, 36, 33, 31, 28, 26, 24, 23, 22, 20, 11, 10, 11, 10, 9, 9, 9, 9, 8, 8, 8, 8, 7, 7, 8, 8,
  7, 7, 6, 7, 7, 6, 6, 6, 7, 7, 6, 6, 6, 6, 7, 7, 7, 7, 6, 6, 6, 7, 6, 7, 6, 6, 7, 7, 6, 6,
  6, 6, 7, 45, 42, 26, 24, 22, 20, 11, 10, 9, 8, 16, 16, 10, 10, 10, 10, 9, 9, 9, 9, 8, 8, 8, 8, 8, 8, 7,
  7,
];

/** Added to every value: a player's own eggs and gear move it a little. */
const MARGIN_HOURS = 0.1;
/** Above the curves (TE 360). */
const ABOVE_HOURS = 1.2;

function hoursAt(list: number[], te: number): number {
  const i = Math.floor(te) - FROM;
  if (i >= list.length) return ABOVE_HOURS;
  return list[Math.max(0, i)] / 10 + MARGIN_HOURS;
}

/**
 * Seconds from `start` within which a fresh ascension at TE `te` makes its egg shifts before C3 (an estimate from
 * above). Inside the sale: INSIDE when the sale outlasts every curve, else the longest of QUIET, INSIDE and ENDS.
 * Before it: QUIET, or the longest of QUIET, STARTS and INSIDE when the sale begins within that.
 */
export function openingSpan(te: number, start: number): number {
  const quiet = hoursAt(QUIET, te);
  const inside = hoursAt(INSIDE, te);
  if (isResearchSaleActive(start)) {
    const all = Math.max(quiet, inside, hoursAt(ENDS, te));
    return (getNextSaleEnd(start) > start + all * 3600 ? inside : all) * 3600;
  }
  const pre = Math.max(quiet, hoursAt(STARTS, te), inside);
  return (getNextSaleStart(start) < start + pre * 3600 ? pre : quiet) * 3600;
}
