/**
 * What an open tab is told when a newer build goes live (vite.config.ts writes this into
 * version.json; src/composables/useNewVersion.ts reads it; src/components/NewVersionBanner.vue
 * shows it). THREE LEVELS, and a tab's level only ever goes up:
 *
 * - SMALL (the default): a quiet corner note, "Small update available ...". For wording, looks,
 *   small tweaks and small features. Nothing is asked of the player.
 * - BIG: a full-width banner across the top, "New on the planner: <note> (and N earlier updates)".
 *   For something players should hear about: a new view, a new way to search, a change in what
 *   the planner does for them. Still no reload needed ("you'll get it next time you open the
 *   page, or reload when convenient"); dismissable. Mark the entry with `level: 'big'`.
 * - ESSENTIAL: asks the player to reload. Driven ONLY by `reloadIfBuiltBefore` below, never by an
 *   entry. Use it only for a fix an open tab would trip over (e.g. the collector now refuses what
 *   old tabs send, or a bug that corrupts saved runs or submissions); NEVER for features. Ask the
 *   user before using it.
 *
 * A tab shows ESSENTIAL if its own build is older than `reloadIfBuiltBefore`, else BIG if ANY
 * update it missed is marked big, else SMALL.
 *
 * - reloadIfBuiltBefore: the time of the most recent change that an open tab could trip over. Set
 *   it to (roughly) now only when such a fix ships (see ESSENTIAL), and leave it alone otherwise. A
 *   tab whose own build is older is asked to reload, even if it skipped the deploy that set it.
 * - history: one entry per deploy players will notice, NEWEST FIRST, one entry per line (so merges
 *   from other branches stay easy), at most ~8. `at` is the deploy time in ISO UTC; `level` is
 *   'big' or omitted (small). A tab built before several of them shows the newest note (the newest
 *   big one, when the level is big) plus "and N earlier updates" with the rest.
 * - note: the newest note, derived from history[0] (old open tabs read this field).
 *
 * With every deploy that players will notice, add an entry at the TOP of history, dropping the
 * oldest past ~8. Notes are cut at 200 chars: `pnpm build` warns when src/ has commits
 * newer than this file's last one (vite.config.ts `warnIfReleaseStale`).
 *
 * A .ts file on purpose: the repo ignores *.json in this folder (it is for player backups).
 */
const history: { at: string; note: string; level?: 'small' | 'big' }[] = [
  { at: '2026-12-18T23:59:00Z', note: 'Research buys close together are now one check-in, so there are fewer, with “Next check-in” under Now. New Humility option “Wait for ships, then shift”. Kept answers are worked out again once.', level: 'big' },
  { at: '2026-12-12T12:00:00Z', note: 'Fixed: after a newer save or switching accounts, the tracker and Right now could keep a plan from a half-loaded farm. Once after this update, Right now shows “Working out your shifts” for a while.' },
  { at: '2026-12-09T18:00:00Z', note: 'The build-up tracker now times buying from a played-through run: research is a bit quicker, and habs, vehicles, train cars, silos and artifact swaps now count too.' },
  { at: '2026-12-07T03:30:02Z', note: 'Instant answers match your gear the same way every time, and some gear sets now get more accurate dates.' },
  { at: '2026-12-07T03:30:01Z', note: 'The build-up tracker allows a couple of seconds per research, warns 30 minutes before a sale ends, and folds missed check-ins into one ‘Due now’ list.' },
  { at: '2026-12-07T03:30:00Z', note: 'Choices you change just before leaving the page are now saved.' },
  { at: '2026-12-05T21:00:02Z', note: 'Instant answers now cover more gear at lower TE, including weaker earnings sets from TE 60.' },
  { at: '2026-12-05T21:00:01Z', note: 'The build-up tracker re-times the buys you haven’t made from each newer save. Buys in each check-in are listed in the game’s research order.' },
  { at: '2026-12-05T21:00:00Z', note: 'If a run finishes without being sent to the Leaderboard, it now says so, with Send it now.' },
  { at: '2026-12-05T03:00:00Z', note: 'Put my plan in my calendar now starts ticked in Setup. Nothing is shared and no link is made until you press Get link, and unticking it stops every link.' },
  { at: '2026-12-04T20:00:00Z', note: 'Next step leads with a shift that is due (“Shift to … now”). The build-up tracker no longer says you’re behind on skipped optional buys or check-ins. The first Curiosity stop keeps its Kindness time' },
  { at: '2026-12-04T17:19:03Z', note: 'Right now and My Runs show “Prestige now” on a fresh start and follow your newest save, not the old run’s shift times' },
  { at: '2026-12-04T17:19:02Z', note: 'A followed route plans to finish your current ascension. A fresh start is offered only if it is over an hour sooner' },
  { at: '2026-12-04T17:19:01Z', note: 'Continue my build-up no longer adds Kindness or Integrity shifts you have already done, and a Humility farm past the opening keeps the gear it wears' },
  { at: '2026-12-04T17:19:00Z', note: 'Odd lines like “73 billion days sooner” are gone, and the “best by Egg Day” box compares like with like' },
  { at: '2026-11-25T23:00:00Z', note: 'Release 10: instant answers for more gear sets, a mission optimizer that plans around your awake hours, and honest times for short ascensions', level: 'big' },
  { at: '2026-11-20T23:00:00Z', note: 'Simpler By Egg Day goal, clearer tour, Instant Answer and My Runs labels' },
  { at: '2026-11-17T22:00:15Z', note: 'Your calendar link is saved with your account, scrambled on your device first, so all your browsers show the same link. Reset link and Delete everything saved online remove it' },
  { at: '2026-11-17T22:00:14Z', note: 'Your eggs’ “to goal” view has a picker (A1 · A2 · A3 · goal) to see each egg’s times for any ascension. Where the instant answer keeps no shifts, a note says to run a search from Try next' },
  { at: '2026-11-17T22:00:13Z', note: 'My Runs is one timeline now: each ascension’s row in You are here opens to its shifts and dates (blocks start closed; press to open), and the Full timeline box is gone' },
  { at: '2026-11-17T22:00:12Z', note: 'Release 9: Quick and Full tours, My Runs follows the plan on your newest save, Put my plan in my calendar is on, and instant answers on the newest simulator (sim5) where rebuilt', level: 'big' },
  { at: '2026-11-17T22:00:11Z', note: 'Target TE(s) checks your numbers. Ascensions from/to keep your edits. A link shows each ascension’s dates. Setup names hours and time off. A fresh first ascension no longer reads as under way.' },
  { at: '2026-11-17T22:00:10Z', note: 'A Quick tour (7 slides) and a Full tour (42, or fewer when it carries on from the Quick tour), in More and in the page footer. Show the tour again is in Setup' },
  { at: '2026-11-17T22:00:09Z', note: 'My Runs follows the plan on your newest save and says “worked out on your save from…” for an older one. A box shows when the best for your date is below the TE you follow' },
  { at: '2026-11-17T22:00:08Z', note: 'Setup shows When the route starts in view, and on a smaller screen Setup is a round gear button at the bottom' },
  { at: '2026-11-17T22:00:07Z', note: 'The save line says how old your save is. The silo warning shows only when your save is fresh and your silos are low; otherwise you just see the save’s age' },
  { at: '2026-11-17T22:00:06Z', note: 'Put my plan in my calendar is on in Setup: a private link for Google or Apple Calendar with your shifts, buys and ascensions, and a cloud calendar that updates itself. It may be a day behind' },
  { at: '2026-11-17T22:00:05Z', note: 'Instant Answers use the newest simulator (sim5) where rebuilt, with a yellow note where one still comes from an older simulator. Answers can differ by about a week on a 490 route' },
];

export default {
  // R9 (18 Nov 2026): one second after live R8.1's build time (2026-11-19T02:12:17.356Z), so open R8 and R8.1 tabs are asked
  // to reload into R9; the maintainer OK'd it. Was 2026-11-10T06:15:19.000Z (R8.1).
  reloadIfBuiltBefore: '2026-11-19T02:12:18.000Z',
  note: history[0].note,
  history,
};
