/**
 * The done rows' "and 8 more" (13 Dec 2026; wireframes/research-bundles-proposal-2026-12-12.md section 6). A done row after a late visit lists
 * every research it bought; with SHOW_MORE_DONE_WORDS on it lists the first DONE_NAMES_SHOWN and says how many more. OFF until Jordan says yes
 * (lib/researchBundleWords.ts), so today's rows are unchanged. Words in lib/researchBundleWords.ts only. Not a result code input.
 */
import { MORE_DONE_WORDS, SHOW_MORE_DONE_WORDS } from './researchBundleWords';

export const DONE_NAMES_SHOWN = 3;

/** The research ranges a done row names: all of them, or (switch on, `show`) the first DONE_NAMES_SHOWN and "and N more". */
export function doneRangesShown(ranges: readonly string[], show: boolean = SHOW_MORE_DONE_WORDS): string[] {
  if (!show || ranges.length <= DONE_NAMES_SHOWN) return [...ranges];
  return [...ranges.slice(0, DONE_NAMES_SHOWN), MORE_DONE_WORDS(ranges.length - DONE_NAMES_SHOWN)];
}
