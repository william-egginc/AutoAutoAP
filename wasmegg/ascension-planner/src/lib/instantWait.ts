/**
 * The instant answer's loading line, shared (R10.4, 29 Nov 2026, UX review): on a phone the open sharing box can sit
 * between the top of the page and the answer's own "Working out ..." line during a 40 s or longer wait, so the page also shows
 * that line near the top with a "Jump to answer" button (components/InstantWaitLine.vue). InstantRoute sets `text` while it is
 * loading and clears it otherwise. Wording only; nothing here is part of the result hash.
 */
import { reactive } from 'vue';

export const instantWait = reactive({ text: '' });

/** The button's words (new, a draft for Jordan). */
export const JUMP_TO_ANSWER = 'Jump to answer';
