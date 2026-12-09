/**
 * THE ODDS CARD'S WORDS (9 Dec 2026). A DRAFT: they go to Words, then Jordan, before anything ships; HUMILITY_ODDS_DRAFT stays true
 * until both have seen them. They say what the study found and never what to craft ("craft this" is advice Jordan has to OK
 * line by line). Words-only file: the result-code hash leaves it out (lib/resultCodeHash.ts `isWordingOnly`).
 */
import type { OddsFile, OddsPiece } from './humilityOdds';

export const HUMILITY_ODDS_DRAFT = true;

export const ODDS_TITLE = 'Artifact odds at a Humility stop';
export const ODDS_OPEN = 'Show the odds';
export const ODDS_HIDE = 'Hide';
export const ODDS_SHIP_LABEL = 'Best ship';
export const ODDS_PICK_SHIP = 'Pick your ship';
export const ODDS_NO_ESTIMATE = 'no estimate';
export const ODDS_T4_HEAD = 'Reaches T4';
export const ODDS_M_HEAD = 'Reaches M';
/** Under the table (Words, 9 Dec 2026). */
export const ODDS_CELL_LEGEND = 'Each cell: the share of simulated players who reach T4 / the share who reach M.';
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
    ? 'Filled in from the biggest ship your save has launched. Your choice: change it to see another ship.'
    : 'Pick a ship to see its odds. Load your save to have the biggest ship you have launched filled in.';
}

/** Which stay the numbers are for: 'Your stop is 3d 2h; the closest stay in the study is 2 days.' */
export function oddsStayLine(stopText: string, _stopDays: number, studiedDays: number, exact: boolean, beyond: 'short' | 'long' | null): string {
  const studied = `${studiedDays} ${studiedDays === 1 ? 'day' : 'days'}`;
  if (beyond === 'short') return `Your stop is ${stopText}, shorter than any length simulated. These numbers are for ${studied}.`;
  if (beyond === 'long') return `Your stop is ${stopText}, longer than any length simulated. These numbers are for ${studied}.`;
  return exact ? `Your stop is ${studied}.` : `Your stop is ${stopText}. The closest length simulated is ${studied}.`;
}

/** The simulation's settings, from the file. */
export function oddsAssumptions(file: OddsFile): string[] {
  const a = file.assumptions;
  return [
    `Each setting was simulated with ${a.players} players. The numbers are shares of them, not promises.`,
    `Players check in ${a.checkInsPerDay} times a day, have crafting level ${a.craftingLevel} and arrive with a ${a.tank.startsWith('full') ? 'full fuel tank' : a.tank} at every stop.`,
    'Launches are spread over all ten kinds of artifact. Only Path crafts are counted, and the piece furthest behind is crafted first.',
    'M means T4 Epic or better (T4 Rare for the ankh). For stones, M means enough T4 stones for the full upgrade.',
    'The same ship is used at every stop. In the game, players can move up to a bigger ship as Humility pays.',
    'Ships still flying when a player leaves Humility are collected at the next stop.',
  ];
}

/** The cost of staying, per extra day, from the file's 8 Dec simulation of whole ascensions; null without it. */
export function oddsCostLine(file: OddsFile): string | null {
  const row = file.cost && Object.values(file.cost)[0];
  if (!row || !row['2'] || !row['10']) return null;
  const days = 10 - 2;
  const num = (n: number) => String(Math.round(n * 100) / 100);
  const active = (row['10'][0] - row['2'][0]) / days;
  const away = (row['10'][1] - row['2'][1]) / days;
  const unit = (n: number) => `${num(n)} ${num(n) === '1' ? 'day' : 'days'}`;
  return `In a separate simulation of whole ascensions, each extra day on Humility delays the finish by about ${unit(active)} for an active player and about ${unit(away)} for one who is away.`;
}

/** The Experimental tick in Setup (Words, 9 Dec 2026), in the Prestige by style: a bold title, then the line. */
export const ODDS_SETTING_TITLE = 'Artifact odds at a Humility stop';
export const ODDS_SETTING_HELP =
  'A card in My runs, next to Plan the rockets, with the chance of reaching T4 and M in each artifact at Humility stops, worked out from simulated players. Still being checked, so it can be wrong.';
