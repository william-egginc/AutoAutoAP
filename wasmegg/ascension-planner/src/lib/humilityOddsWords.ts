/**
 * THE ODDS CARD'S WORDS (9 Dec 2026). A DRAFT: they go to Words, then Jordan, before anything ships; HUMILITY_ODDS_DRAFT stays true
 * until both have seen them. They say what the study found and never what to craft ("craft this" is advice Jordan has to OK
 * line by line). Words-only file: the result-code hash leaves it out (lib/resultCodeHash.ts `isWordingOnly`).
 */
import type { OddsFile, OddsPiece } from './humilityOdds';

export const HUMILITY_ODDS_DRAFT = true;

export const ODDS_TITLE = 'What a Humility stop typically gets you';
export const ODDS_OPEN = 'Show the odds';
export const ODDS_HIDE = 'Hide';
export const ODDS_SHIP_LABEL = 'Your best ship';
export const ODDS_PICK_SHIP = 'Pick your ship';
export const ODDS_NO_ESTIMATE = 'no estimate';
export const ODDS_T4_HEAD = 'Any T4';
export const ODDS_M_HEAD = 'M level';
export const ODDS_LOAD_SAVE = 'Load my save';

export const ODDS_PIECE_NAMES: Record<OddsPiece, string> = {
  necklace: 'Necklace',
  totem: 'Totem',
  cube: 'Cube',
  ankh: 'Ankh',
  gusset: 'Gusset',
  metronome: 'Metronome',
  compass: 'Compass',
  lunar: 'Lunar stones',
  tachyon: 'Tachyon stones',
  quantum: 'Quantum stones',
};

export const ODDS_SHIP_NAMES: Record<string, string> = {
  chickenOne: 'Chicken One',
  chickenHeavy: 'Chicken Heavy',
  bcr: 'BCR',
  corvette: 'Corvette',
  defihent: 'Defihent',
  henerprise: 'Henerprise',
};

export const oddsStopHead = (stop: number): string => `After stop ${stop}`;

/** The collapsed row's second line: '3 days on Humility, odds for a Defihent'. */
export function oddsCollapsedLine(stayText: string, shipName: string | null): string {
  return shipName ? `${stayText} on Humility, odds with a ${shipName}` : `${stayText} on Humility`;
}

/** Under the ship choice. */
export function oddsShipNote(fromSave: boolean): string {
  return fromSave
    ? 'Picked from the biggest ship your save has launched. Change it if you can fly a bigger one.'
    : 'Pick the biggest ship you can fly. Load your save to have it picked for you.';
}

/** Which stay the numbers are for: 'Your stop is 3d 2h; the closest stay in the study is 2 days.' */
export function oddsStayLine(stopText: string, _stopDays: number, studiedDays: number, exact: boolean, beyond: 'short' | 'long' | null): string {
  const studied = `${studiedDays} ${studiedDays === 1 ? 'day' : 'days'}`;
  if (beyond === 'short') return `Your stop is ${stopText}, shorter than any in the study; these are for ${studied}.`;
  if (beyond === 'long') return `Your stop is ${stopText}, longer than any in the study; these are for ${studied}.`;
  return exact ? `Your stop is ${studied}.` : `Your stop is ${stopText}; the closest stay in the study is ${studied}.`;
}

/** The simulation's settings, from the file. */
export function oddsAssumptions(file: OddsFile): string[] {
  const a = file.assumptions;
  return [
    `A simulation of ${a.players} players for each setting, not a promise.`,
    `${a.checkInsPerDay} check-ins a day, crafting level ${a.craftingLevel}, a ${a.tank.startsWith('full') ? 'full fuel tank' : a.tank} at every stop.`,
    'Launches are spread over all ten kinds, Path crafts only, the piece furthest behind crafted first.',
    'M level: T4 Epic or better (Rare for the ankh); for stones, enough T4 for the full upgrade.',
    'Your ship is the same at every stop; a real player moves up as Humility pays.',
    'Ships still flying when you leave land at the next stop: not yet checked in the game.',
  ];
}

/** The cost of staying, per extra day, from the file's 8 Dec re-run; null without it. */
export function oddsCostLine(file: OddsFile): string | null {
  const row = file.cost && Object.values(file.cost)[0];
  if (!row || !row['2'] || !row['10']) return null;
  const days = 10 - 2;
  const num = (n: number) => String(Math.round(n * 100) / 100);
  const active = (row['10'][0] - row['2'][0]) / days;
  const away = (row['10'][1] - row['2'][1]) / days;
  const unit = (n: number) => `${num(n)} ${num(n) === '1' ? 'day' : 'days'}`;
  return `Each extra day on Humility costs about ${unit(active)} at the finish if you are active, about ${unit(away)} if you are away (8 Dec 2026 re-run).`;
}
