/**
 * THE HUMILITY ODDS (Jordan, 9 Dec 2026, scope (a): the odds card in My runs). Study A's lookup (notes/humility-artifact-progression-
 * 2026-12-08.md; Tables' export notes/humility-odds-2026-12-09.json, schema 1): for each best ship, stay length and stop, the share
 * of 300 simulated players who hold each artifact piece at T4 (any rarity) and at the study's "M level" (T4 Epic or better; Rare
 * for the ankh; enough T4 stones for M). Pure: no Vue, no stores.
 *
 * WHAT IT IS NOT. A simulation with assumed check-ins (3 a day), crafting level 30 and a full tank at every stop
 * (`OddsFile.assumptions`, said on the card). The planner does not compute what a stop earns, so the player's best ship is their
 * choice, prefilled from the biggest ship the save has launched (`highestShip`).
 *
 * The data is imported on demand (`loadOdds`), never statically, and nothing under src/search, src/auto, src/engine,
 * src/calculations or src/workers may import this file: it is not part of the result-code hash (lib/resultCodeHash.ts), so a
 * change to the odds never makes anybody's kept answers be worked out again.
 */
import { Spaceship } from '@/lib/missions';

/** The six ships the study ran, smallest first. */
export const ODDS_SHIPS = ['chickenOne', 'chickenHeavy', 'bcr', 'corvette', 'defihent', 'henerprise'] as const;
export type OddsShip = (typeof ODDS_SHIPS)[number];

/** The ten pieces: seven artifacts and three stones. */
export const ODDS_PIECES = ['necklace', 'totem', 'cube', 'ankh', 'gusset', 'metronome', 'compass', 'lunar', 'tachyon', 'quantum'] as const;
export type OddsPiece = (typeof ODDS_PIECES)[number];

/** [share at T4 of any rarity, share at the M level], whole percentages. */
export type OddsCell = [number, number];

export interface OddsFile {
  schema: number;
  source: string;
  builtAt: string;
  assumptions: {
    players: number;
    checkInsPerDay: number;
    craftingLevel: number;
    homeCraftsCount: boolean;
    zeroG: number;
    ftl: number;
    tank: string;
    launches: string;
    craftOrder: string;
    shipStars?: number;
    inFlightShips?: string;
  };
  ships: string[];
  /** Days. */
  stays: number[];
  /** After this many stops. */
  stops: number[];
  pieces: string[];
  /** odds[ship][stay][stop][piece]. */
  odds: Record<string, Record<string, Record<string, Record<string, OddsCell | null>>>>;
  /** Days added at the finish against a 2-day stay, [active, away], by ship and stay. */
  cost?: Record<string, Record<string, [number, number]>>;
  costNote?: string;
  /** Median gem cost of one 5-day stop's launches, by ship. */
  gemsPerStop?: Record<string, number>;
  gemsNote?: string;
}

/**
 * The study ship a save's ship is. The study ran six; the ships between are read as the one below, so a player is never shown the
 * odds of a ship they cannot fly. The Henliner (ATREGGIES) is left out: it serves no purpose on the Path
 * (lib/mission-optimizer/player-data.ts), so it never lifts the default.
 */
export function shipFromSpaceship(s: Spaceship): OddsShip | null {
  switch (s) {
    case Spaceship.CHICKEN_ONE:
    case Spaceship.CHICKEN_NINE:
      return 'chickenOne';
    case Spaceship.CHICKEN_HEAVY:
      return 'chickenHeavy';
    case Spaceship.BCR:
    case Spaceship.MILLENIUM_CHICKEN:
      return 'bcr';
    case Spaceship.CORELLIHEN_CORVETTE:
    case Spaceship.GALEGGTICA:
      return 'corvette';
    case Spaceship.CHICKFIANT:
    case Spaceship.VOYEGGER:
      return 'defihent';
    case Spaceship.HENERPRISE:
      return 'henerprise';
    default:
      return null;
  }
}

/** The biggest ship the save has launched (`PlayerData.shipsConfig.shipVisibility`), as a study ship; null when there is nothing to read. */
export function highestShip(visible: Partial<Record<Spaceship, boolean>> | null | undefined): OddsShip | null {
  if (!visible) return null;
  let best = -1;
  for (const [k, on] of Object.entries(visible)) {
    if (!on) continue;
    const ship = shipFromSpaceship(Number(k) as Spaceship);
    if (ship) best = Math.max(best, ODDS_SHIPS.indexOf(ship));
  }
  return best < 0 ? null : ODDS_SHIPS[best];
}

export interface StayRead {
  /** The studied stay, days. */
  stay: number;
  /** The stop's own length is a studied one. */
  exact: boolean;
  /** The stop is shorter or longer than any studied. */
  beyond: 'short' | 'long' | null;
}

/** The studied stay nearest `days` on a ratio (a day matters more to a 2-day stop than to a 10-day one); ties go to the shorter. */
export function nearestStay(days: number, stays: readonly number[]): StayRead {
  const sorted = [...stays].sort((a, b) => a - b);
  const first = sorted[0];
  const last = sorted[sorted.length - 1];
  if (!(days > 0) || days < first) return { stay: first, exact: false, beyond: 'short' };
  if (days > last) return { stay: last, exact: false, beyond: 'long' };
  let best = first;
  let bestGap = Infinity;
  for (const s of sorted) {
    const gap = Math.abs(Math.log(days / s));
    if (gap < bestGap - 1e-12) {
      best = s;
      bestGap = gap;
    }
  }
  return { stay: best, exact: best === days, beyond: null };
}

export interface OddsRow {
  piece: OddsPiece;
  /** After each studied stop; null where the file has no cell (shown as "no estimate", never as 0%). */
  stops: { stop: number; t4: number | null; m: number | null }[];
}

/** The rows for a best ship and a stop of `stayDays`; null when the file has no such ship. */
export function oddsFor(file: OddsFile, ship: string, stayDays: number): (StayRead & { rows: OddsRow[] }) | null {
  const byStay = file.odds[ship];
  if (!byStay) return null;
  const read = nearestStay(stayDays, file.stays);
  const byStop = byStay[String(read.stay)];
  if (!byStop) return null;
  const rows: OddsRow[] = (file.pieces as OddsPiece[]).map(piece => ({
    piece,
    stops: file.stops.map(stop => {
      const cell = byStop[String(stop)]?.[piece] ?? null;
      return { stop, t4: cell ? cell[0] : null, m: cell ? cell[1] : null };
    }),
  }));
  return { ...read, rows };
}

/** The lookup, fetched on first use and kept. */
let loaded: Promise<OddsFile> | null = null;
export function loadOdds(): Promise<OddsFile> {
  if (!loaded) {
    loaded = import('./humilityOdds.data.json').then(m => (m.default ?? m) as unknown as OddsFile);
    loaded.catch(() => {
      loaded = null;
    });
  }
  return loaded;
}
