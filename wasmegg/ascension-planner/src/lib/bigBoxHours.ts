/**
 * ASKING BY HOURS TOO (17 Dec 2026). search/bigBox.ts asks before a box starts by ROUTES alone (above 100,000, twice above 500,000),
 * but 4-ascension routes cost far more hours than 3-ascension ones: a Custom run of 36,051 routes took about 43 h and asked nothing.
 * This adds the hours: above 12 h of estimate it asks once, above 48 h twice, whatever the route count; the larger of the two rules
 * wins. The words are bigBox.ts's own (`bigBoxText`, `bigBoxSecondText`): both state the hours, so they read true for either trigger.
 * Here, not in search/bigBox.ts, so the result-code hash does not move. The command line (scripts/siteRun.ts) keeps the routes rule.
 */
import { bigBoxConfirms, bigBoxSecondText, bigBoxText, type BigBoxInput, type BigBoxQuestion } from '@/search/bigBox';

/** Above this many hours of estimate, starting asks (once). */
export const BIG_BOX_CONFIRM_HOURS = 12;
/** Above this many hours it asks a second time, after the first OK. */
export const BIG_BOX_SECOND_CONFIRM_HOURS = 48;

/** How many times starting asks: the larger of the routes rule and the hours rule (strictly above each line); no estimate, the routes rule alone. */
export function bigBoxConfirmsFor(input: BigBoxInput): 0 | 1 | 2 {
  const byRoutes = bigBoxConfirms(input.routes);
  const s = input.seconds;
  if (!(typeof s === 'number' && Number.isFinite(s) && s > 0)) return byRoutes;
  const hours = s / 3600;
  const byHours = hours > BIG_BOX_SECOND_CONFIRM_HOURS ? 2 : hours > BIG_BOX_CONFIRM_HOURS ? 1 : 0;
  return Math.max(byRoutes, byHours) as 0 | 1 | 2;
}

/** `confirmBigBoxFlow` with the hours rule: true to start, false when a question was answered no. */
export async function confirmBigBoxByHours(input: BigBoxInput, ask: (q: BigBoxQuestion) => Promise<boolean>): Promise<boolean> {
  const n = bigBoxConfirmsFor(input);
  if (n === 0) return true;
  if (!(await ask({ step: 1, text: bigBoxText(input) }))) return false;
  if (n === 1) return true;
  return await ask({ step: 2, text: bigBoxSecondText(input.seconds) });
}
