/**
 * The one-line "Help improve the planner" strip (components/StudyBox.vue; Jordan, 14 Nov 2026: one line at the top of every
 * tab, opening the full form). Words' final text: the name is the heading (NAMES.study), then the quiet line, then
 * "Choose what to share" (opens the form in place; "Hide" while it is open) and "No thanks" (for good).
 */
/** One line in the Help improve box, before an answer (R10.4, 29 Nov 2026, Jordan OK): the which-table count is on by default, so "anything you leave unticked stays off" needs this beside it. */
export const TABLE_COUNT_ON_LINE = 'One anonymous count is already on: which table answered. No thanks turns it off, or untick it in Setup › Sharing.';

export const STUDY_STRIP_WORDS = { quiet: 'You choose what to share.', choose: 'Choose what to share', no: 'No thanks' } as const;
