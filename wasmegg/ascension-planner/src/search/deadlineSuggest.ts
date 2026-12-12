/**
 * "Suggest a space" for Highest TE by a date (DeadlinePanel.vue) and the Full sweep (InsanePanel.vue): the early
 * stops of one chain from two sliders, "how far around each stop" (`SPACE_WIDTHS`) and "step between the TEs
 * tried" (`SPACE_STEPS`) (the user, 4 Oct 2026: one slider for the width checked, one for the step), held to a
 * budget of sets by coarser steps (`cappedStopsByWidth`).
 *
 * WHAT THE RUNS SAY. The 13 by-date answers on the board (Egg Day 2027, 1 Oct) put the first stop
 * anywhere from 1 to 38 TE above the player's TE: 137 -> 148, 168 -> 172 and 206, 184 -> 194 and
 * 215, 199 -> 201, 231 and 234. So the first stop is always tried at every TE, from just above your TE
 * when its centre is near it; the later stops at the step picked, lined up so each centre is tried.
 *
 * Centres come from the caller (`suggestBase`): the instant answer for that many ascensions, else the last
 * answer, else the player's route, else evenly spaced.
 *
 * The older one-slider suggestion (`suggestStops`, sized in sets) went with code review 22 Nov 2026, dead-ui-9.
 */
import { countBandShapes } from './deadline';

export interface StopSuggestion {
  bands: number[][];
  text: string;
  sets: number;
}

interface Band {
  lo: number;
  hi: number;
  step: number;
}

function values(b: Band): number[] {
  const out: number[] = [];
  for (let v = b.lo; v <= b.hi; v += b.step) out.push(v);
  return out;
}

/** "How far around each stop" (TE either side), the first of Suggest a space's two sliders (the
 *  user, 4 Oct: one slider for the width checked, one for the step). */
export const SPACE_WIDTHS = [3, 5, 8, 10, 15, 20, 30];
/** "Step between the TEs tried" for every stop after the first, the second slider. The first stop
 *  is always tried at every TE, since that is where the board's answers spread most. */
export const SPACE_STEPS = [1, 2, 3, 5, 10];
export const DEFAULT_WIDTH_IX = 3;
export const DEFAULT_STEP_IX = 1;

/**
 * Bands for a chain from the two sliders: each early stop tried `halfWidth` TE either side of its
 * centre, the first at every TE (from just above your TE when its centre is near it), the rest every
 * `step` TE, lined up so the centre itself is always tried. Null when the stops don't fit between
 * your TE and the last stop.
 */
export function stopsByWidth(
  currentTE: number,
  early: number[],
  lastHi: number,
  halfWidth: number,
  step: number
): StopSuggestion | null {
  const te = Math.floor(currentTE);
  const top = Math.floor(lastHi) - 1;
  if (!early.length || top <= te) return null;
  const w = Math.max(0, Math.floor(halfWidth));
  const s = Math.max(1, Math.floor(step));
  const c0 = early[0];
  const firstCap = Math.min(top, (early[1] ?? top + 1) - 1, c0 + w);
  const bands: Band[] = [{ lo: Math.max(te + 1, c0 - w), hi: Math.max(Math.max(te + 1, c0 - w), firstCap), step: 1 }];
  for (const c of early.slice(1)) {
    let lo = Math.max(te + 1, c - w);
    lo = c - Math.floor((c - lo) / s) * s;
    const hi = Math.min(top, c + Math.floor(w / s) * s);
    bands.push({ lo, hi: Math.max(lo, hi), step: s });
  }
  if (bands.some(b => b.hi < b.lo)) return null;
  const text = bands.map(b => (b.lo === b.hi ? `${b.lo}` : `${b.lo}-${b.hi}:${b.step}`)).join('; ');
  return {
    bands: bands.map(values),
    text,
    sets: countBandShapes(bands.map(values), te, Math.floor(lastHi)),
  };
}

/**
 * The most sets of early stops a suggested box may hold (By a date's Exhaustive: Suggest a space, the
 * default box, the sliders). Every set is about log2(span) + 2 routes, so this is about 80,000 routes:
 * a few hours on a typical machine. A box the player types is never capped.
 *
 * WHY (the user's beta test, 18 Oct 2026, a TE 93 account with no instant answer): `stopsByWidth` grows
 * as about (2w + 1) x (2w / step + 1)^(stops - 1), with no ceiling. Six ascensions spaced evenly up to
 * the quick scan's last stop (182; its answers cover 1 to 5 ascensions, so a 6-ascension box had none
 * to centre on), ±30 at every TE, came out at 57,650,850 sets, about 230 million routes, "4.4 years";
 * the default ±10 every 2 TE at 8 ascensions is 21.6 million. Find started it with no warning.
 */
export const MAX_SUGGESTED_SETS = 20_000;
/** The box's helper text when `cappedStopsByWidth` had to coarsen the steps to stay under the cap. */
export const COARSE_SUGGESTION_NOTE = 'Coarse steps so this stays small; narrow them where you want to look closer.';
/** Steps tried, finer to coarser, when a suggestion is over the cap. Past the ± itself every stop after
 *  the first is just its centre, so the box always fits in the end. */
const COARSE_STEPS = [1, 2, 3, 5, 10, 15, 20, 30, 60];

/**
 * `stopsByWidth`, never over `maxSets` sets (`MAX_SUGGESTED_SETS` by default), counted as the panel
 * counts them (`countBandShapes`, its "sets of early stops"). The ± and step asked for when they fit;
 * else the same ± at the next coarser step that fits (`coarse`: say so, `COARSE_SUGGESTION_NOTE`);
 * else, only when even every stop after the first at its centre is too many, a narrower ±. Null when
 * the stops don't fit between your TE and the last stop.
 */
export function cappedStopsByWidth(
  currentTE: number,
  early: number[],
  lastHi: number,
  halfWidth: number,
  step: number,
  maxSets: number = MAX_SUGGESTED_SETS
): (StopSuggestion & { halfWidth: number; step: number; coarse: boolean }) | null {
  const cap = Math.max(1, Math.floor(maxSets));
  const w = Math.max(0, Math.floor(halfWidth));
  const s = Math.max(1, Math.floor(step));
  const asked = stopsByWidth(currentTE, early, lastHi, w, s);
  if (!asked) return null;
  if (asked.sets <= cap) return { ...asked, halfWidth: w, step: s, coarse: false };
  for (const c of COARSE_STEPS) {
    if (c <= s) continue;
    const sug = stopsByWidth(currentTE, early, lastHi, w, c);
    if (sug && sug.sets <= cap) return { ...sug, halfWidth: w, step: c, coarse: true };
  }
  // Every later stop at its centre and still too many (only a cap far below the first stop's own
  // width): the ± narrows, coarsest step kept.
  const last = COARSE_STEPS[COARSE_STEPS.length - 1];
  for (let n = w - 1; n >= 0; n--) {
    const sug = stopsByWidth(currentTE, early, lastHi, n, last);
    if (sug && sug.sets <= cap) return { ...sug, halfWidth: n, step: last, coarse: true };
  }
  return null;
}

/** Where a chain's suggested space is centred, and how to say so. */
export interface SuggestBase {
  /** The early stops (one per ascension before the last) and the last stop guessed. */
  early: number[];
  last: number;
  from: 'instant' | 'answer' | 'route' | 'even';
  /** The route the space is around, for the "suggested around …" line (empty when spaced evenly). */
  around: number[];
}

/**
 * What Suggest a space centres an `n`-ascension chain on, best first: the instant answer's route for
 * that many ascensions (worked out for this save and plan start just now), then the last By a date
 * answer (which can be from an older save or start), then the player's own route, then even spacing
 * up to a last stop guessed from the TE.
 */
export function suggestBase(
  n: number,
  te: number,
  sources: { instant?: number[] | null; answer?: number[] | null; anyAnswer?: number[] | null; route: number[] }
): SuggestBase {
  const fits = (c: number[] | null | undefined): c is number[] => !!c && c.length === n && c[0] > te;
  if (fits(sources.instant)) {
    return {
      early: sources.instant.slice(0, -1),
      last: sources.instant[n - 1],
      from: 'instant',
      around: sources.instant,
    };
  }
  if (fits(sources.answer)) {
    return { early: sources.answer.slice(0, -1), last: sources.answer[n - 1], from: 'answer', around: sources.answer };
  }
  const anyLast = sources.anyAnswer?.length ? sources.anyAnswer[sources.anyAnswer.length - 1] : 0;
  const last = anyLast > te ? anyLast : Math.min(490, te + 110);
  const route = sources.route.filter(v => v > te && v < last);
  if (route.length >= n - 1)
    return { early: route.slice(0, n - 1), last, from: 'route', around: route.slice(0, n - 1) };
  const early = Array.from({ length: n - 1 }, (_, i) => Math.round(te + ((i + 1) * (last - te)) / n));
  return { early, last, from: 'even', around: [] };
}

/**
 * The Full sweep's Suggest a space around a route (precompute: the instant answer's, for that many
 * ascensions): bands centred on its early stops, as wide as fit `maxChains` playable sets. Resolution
 * first: every TE (step 1) if that still leaves at least 5 TE either side, else the finest step that
 * does, else the widest found. Null when the route has no early stops or nothing fits.
 */
export function routeSpace(
  currentTE: number,
  route: number[],
  maxChains: number
): (StopSuggestion & { halfWidth: number; step: number }) | null {
  const early = route.slice(0, -1);
  const last = route[route.length - 1];
  if (!early.length || !(last > currentTE)) return null;
  let fallback: (StopSuggestion & { halfWidth: number; step: number }) | null = null;
  for (const step of [1, 2, 3, 5]) {
    for (let w = 30; w >= step; w--) {
      const s = stopsByWidth(currentTE, early, last, w, step);
      if (!s || s.sets > maxChains) continue;
      const found = { ...s, halfWidth: w, step };
      if (w >= 5) return found;
      if (!fallback || w > fallback.halfWidth) fallback = found;
      break;
    }
  }
  return fallback;
}

/** A chain's two Suggest a space sliders as positions in SPACE_WIDTHS / SPACE_STEPS. Null on both is
 *  "not moved": the space is sized to a chain budget (`routeSpace`). Moving either pins both. */
export interface SpaceSliderPos {
  widthIx: number | null;
  stepIx: number | null;
}
export type SlidSpace = StopSuggestion & { halfWidth: number; step: number; moved: boolean; coarse?: boolean };

/** What the sliders show before they are moved: 5 TE either side, every 2 TE (what `routeSpace` finds
 *  at the Full sweep's default size). */
export const NOMINAL_WIDTH_IX = SPACE_WIDTHS.indexOf(5);
export const NOMINAL_STEP_IX = SPACE_STEPS.indexOf(2);

/** The position in `list` nearest `v`. */
export function nearestIx(list: number[], v: number): number {
  let best = 0;
  list.forEach((x, i) => {
    if (Math.abs(x - v) < Math.abs(list[best] - v)) best = i;
  });
  return best;
}

/** A route to centre on when there is no instant answer: the middle value of each band, then the target. */
export function routeFromBands(bands: number[][], finalTE: number): number[] {
  return [...bands.map(b => b[Math.floor((b.length - 1) / 2)]), finalTE];
}

/**
 * The Full sweep's Suggest a space around `route`, sized by the two sliders (the same `stopsByWidth` as
 * By a date, so the first stop is tried at every TE from just above your TE). Unmoved sliders give
 * `routeSpace(maxChains)`, which is what Suggest filled in before the sliders existed.
 */
export function spaceBySliders(
  currentTE: number,
  route: number[],
  sliders: SpaceSliderPos,
  maxChains: number
): SlidSpace | null {
  const auto = routeSpace(currentTE, route, maxChains);
  if (sliders.widthIx == null && sliders.stepIx == null) return auto && { ...auto, moved: false };
  const wi = sliders.widthIx ?? (auto ? nearestIx(SPACE_WIDTHS, auto.halfWidth) : NOMINAL_WIDTH_IX);
  const si = sliders.stepIx ?? (auto ? nearestIx(SPACE_STEPS, auto.step) : NOMINAL_STEP_IX);
  const halfWidth = SPACE_WIDTHS[wi] ?? SPACE_WIDTHS[NOMINAL_WIDTH_IX];
  const step = SPACE_STEPS[si] ?? SPACE_STEPS[NOMINAL_STEP_IX];
  const early = route.slice(0, -1);
  const last = route[route.length - 1];
  if (!early.length || !(last > currentTE)) return null;
  // Moved sliders are still a suggestion: held to the same `maxChains` the unmoved ones are (wide and
  // fine at 8 ascensions ran to tens of millions), coarser steps first (`coarse`).
  const s = cappedStopsByWidth(currentTE, early, last, halfWidth, step, maxChains);
  return s && { ...s, moved: true };
}

/** One chain's own Suggest-a-space slider positions (By a date's rows). */
export interface SliderRow {
  widthIx?: number;
  stepIx?: number;
  pm?: number;
  /** `pm` is the width Simple's boxes were built with ("Open in Advanced"), not a Science card's. */
  simple?: boolean;
}

/**
 * Move a Suggest-a-space slider on chain `k`. Chains are independent unless `linked` (the "move every
 * chain's sliders together" box): then every chain takes the value, from whichever row was moved.
 * Unlinked, ONLY chain k changes -- the shared fallback that chains without a setting of their own
 * read is left alone, or moving one slider would drag every untouched chain with it.
 * Returns the indexes of the rows that changed, so the caller can re-fill their boxes.
 */
export function moveSlider(rows: SliderRow[], k: number, key: 'widthIx' | 'stepIx', value: number, linked: boolean): number[] {
  const moved: number[] = [];
  rows.forEach((row, i) => {
    if (i !== k && !linked) return;
    row[key] = value;
    // Moving the width slider ends a Science card's (or Simple's) own width.
    if (key === 'widthIx') {
      delete row.pm;
      delete row.simple;
    }
    moved.push(i);
  });
  return moved;
}
