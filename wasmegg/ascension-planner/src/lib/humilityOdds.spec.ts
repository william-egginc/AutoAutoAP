/**
 * THE HUMILITY ODDS (Jordan, 9 Dec 2026: "add it to the site so that it pulls their artifacts and can make recommendations",
 * scope (a): the odds card). The lookup is study A's (notes/humility-artifact-progression-2026-12-08.md, Tables' export
 * notes/humility-odds-2026-12-09.json): per best ship, stay length and stop, the share of 300 simulated players holding each
 * piece at T4 and at the study's "M level". This pins the pure side: which study ship a save's ship is, which stay the
 * plan's stop is read as, the rows a card shows, and the lookup file itself. The card is in
 * components/myruns/HumilityOddsCard.spec.ts.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { Spaceship } from '@/lib/missions';
import data from './humilityOdds.data.json';
import {
  ODDS_PIECES,
  ODDS_SHIPS,
  highestShip,
  loadOdds,
  nearestStay,
  oddsFor,
  shipFromSpaceship,
  type OddsFile,
} from './humilityOdds';

const file = data as unknown as OddsFile;

describe('which study ship a save\'s ship is', () => {
  it('the study has six: Chicken One, Chicken Heavy, BCR, Corvette, Defihent, Henerprise', () => {
    expect([...ODDS_SHIPS]).toEqual(['chickenOne', 'chickenHeavy', 'bcr', 'corvette', 'defihent', 'henerprise']);
  });
  it('the ships between are read as the one below (the study\'s odds are for what the player can fly, so a lower row is the safe one)', () => {
    expect(shipFromSpaceship(Spaceship.CHICKEN_ONE)).toBe('chickenOne');
    expect(shipFromSpaceship(Spaceship.CHICKEN_NINE)).toBe('chickenOne');
    expect(shipFromSpaceship(Spaceship.CHICKEN_HEAVY)).toBe('chickenHeavy');
    expect(shipFromSpaceship(Spaceship.BCR)).toBe('bcr');
    expect(shipFromSpaceship(Spaceship.MILLENIUM_CHICKEN)).toBe('bcr');
    expect(shipFromSpaceship(Spaceship.CORELLIHEN_CORVETTE)).toBe('corvette');
    expect(shipFromSpaceship(Spaceship.GALEGGTICA)).toBe('corvette');
    expect(shipFromSpaceship(Spaceship.CHICKFIANT)).toBe('defihent');
    expect(shipFromSpaceship(Spaceship.VOYEGGER)).toBe('defihent');
    expect(shipFromSpaceship(Spaceship.HENERPRISE)).toBe('henerprise');
  });
  it('the Henliner is not on the list: it serves no purpose on the Path (lib/mission-optimizer/player-data.ts), so it never lifts the default', () => {
    expect(shipFromSpaceship(Spaceship.ATREGGIES)).toBeNull();
  });
});

describe('the highest ship the save has launched', () => {
  it('is the biggest in the save\'s visibility, as a study ship', () => {
    expect(highestShip({ [Spaceship.CHICKEN_ONE]: true, [Spaceship.CHICKEN_HEAVY]: true, [Spaceship.BCR]: true })).toBe('bcr');
    expect(highestShip({ [Spaceship.CHICKEN_ONE]: true, [Spaceship.CORELLIHEN_CORVETTE]: true, [Spaceship.GALEGGTICA]: true })).toBe('corvette');
  });
  it('ignores ships that are not launched, and the Henliner', () => {
    expect(highestShip({ [Spaceship.CHICKEN_ONE]: true, [Spaceship.HENERPRISE]: false, [Spaceship.ATREGGIES]: true })).toBe('chickenOne');
  });
  it('is null when there is nothing to read', () => {
    expect(highestShip({})).toBeNull();
    expect(highestShip(null)).toBeNull();
    expect(highestShip(undefined)).toBeNull();
  });
});

describe('the stay the plan\'s stop is read as', () => {
  const stays = [0.5, 2, 5, 10];
  it('is the studied stay nearest on a ratio (a 3-day stop is closer to 2 than to 5 only on a straight difference: 3/2 = 1.5, 5/3 = 1.67)', () => {
    expect(nearestStay(3, stays).stay).toBe(2);
    expect(nearestStay(3.5, stays).stay).toBe(5);
    expect(nearestStay(7, stays).stay).toBe(5);
    expect(nearestStay(8, stays).stay).toBe(10);
  });
  it('says when it is the stop\'s own length', () => {
    expect(nearestStay(5, stays)).toEqual({ stay: 5, exact: true, beyond: null });
    expect(nearestStay(3, stays).exact).toBe(false);
  });
  it('says when the stop is shorter or longer than any studied', () => {
    expect(nearestStay(0.2, stays)).toEqual({ stay: 0.5, exact: false, beyond: 'short' });
    expect(nearestStay(21, stays)).toEqual({ stay: 10, exact: false, beyond: 'long' });
  });
  it('a stop with no length (0, NaN) is read as the shortest, flagged', () => {
    expect(nearestStay(0, stays).beyond).toBe('short');
    expect(nearestStay(Number.NaN, stays).beyond).toBe('short');
  });
});

describe('the rows for a ship and a stay', () => {
  const tiny: OddsFile = {
    schema: 1,
    source: 'spec',
    builtAt: '2026-12-09T00:00:00Z',
    assumptions: { players: 300, checkInsPerDay: 3, craftingLevel: 30, homeCraftsCount: false, zeroG: 10, ftl: 60, tank: 'full', launches: 'all', craftOrder: 'x' },
    ships: ['bcr', 'henerprise'],
    stays: [2, 5],
    stops: [1, 2],
    pieces: ['necklace', 'totem'],
    odds: {
      bcr: { '2': { '1': { necklace: [10, 1], totem: [50, 5] }, '2': { necklace: [20, 2], totem: [60, 6] } }, '5': { '1': { necklace: [11, 1], totem: [51, 5] }, '2': { necklace: [21, 2], totem: [61, 6] } } },
      henerprise: { '2': { '1': { necklace: [90, 9], totem: [91, 9] }, '2': { necklace: [95, 9], totem: [96, 9] } }, '5': { '1': { necklace: [99, 90], totem: [99, 91] }, '2': { necklace: [100, 95], totem: [100, 96] } } },
    },
  } as unknown as OddsFile;
  it('one row per piece, with the share at T4 and at the M level after each stop', () => {
    const r = oddsFor(tiny, 'bcr', 5)!;
    expect(r.stay).toBe(5);
    expect(r.rows.map(x => x.piece)).toEqual(['necklace', 'totem']);
    expect(r.rows[0].stops).toEqual([{ stop: 1, t4: 11, m: 1 }, { stop: 2, t4: 21, m: 2 }]);
  });
  it('reads the nearest studied stay for a stop of another length', () => {
    expect(oddsFor(tiny, 'bcr', 3.6)!.stay).toBe(5);
    expect(oddsFor(tiny, 'bcr', 3)!.stay).toBe(2);
  });
  it('is null for a ship the file does not have, and for a missing cell, so the card says "no estimate" rather than 0%', () => {
    expect(oddsFor(tiny, 'chickenOne', 5)).toBeNull();
    const holed = JSON.parse(JSON.stringify(tiny));
    delete holed.odds.bcr['5']['2'].totem;
    expect(oddsFor(holed, 'bcr', 5)!.rows[1].stops[1]).toEqual({ stop: 2, t4: null, m: null });
  });
});

describe('the lookup file', () => {
  it('is the study\'s: schema 1, 300 simulated players, the stated assumptions', () => {
    expect(file.schema).toBe(1);
    expect(file.assumptions.players).toBe(300);
    expect(file.assumptions.checkInsPerDay).toBe(3);
    expect(file.assumptions.craftingLevel).toBe(30);
    expect(file.source).toContain('humility-artifact-progression-2026-12-08');
  });
  it('lists the six ships, the four stays, the three stops and the ten pieces the code reads', () => {
    expect(file.ships).toEqual([...ODDS_SHIPS]);
    expect(file.stays).toEqual([0.5, 2, 5, 10]);
    expect(file.stops).toEqual([1, 2, 6]);
    expect(file.pieces).toEqual([...ODDS_PIECES]);
  });
  it('has every cell, as whole percentages with the M level never above T4', () => {
    for (const s of file.ships)
      for (const st of file.stays)
        for (const stop of file.stops)
          for (const p of file.pieces) {
            const cell = file.odds[s]?.[String(st)]?.[String(stop)]?.[p];
            expect(cell, `${s} ${st} ${stop} ${p}`).toBeTruthy();
            const [t4, m] = cell!;
            expect(Number.isInteger(t4) && Number.isInteger(m)).toBe(true);
            expect(t4).toBeGreaterThanOrEqual(m);
            expect(m).toBeGreaterThanOrEqual(0);
            expect(t4).toBeLessThanOrEqual(100);
          }
  });
  it('matches the study\'s own table (a Henerprise owner, 5-day stops, after stop 2: necklace 65%, ankh 76%, compass 8%)', () => {
    const r = oddsFor(file, 'henerprise', 5)!;
    const at = (piece: string, stop: number) => r.rows.find(x => x.piece === piece)!.stops.find(x => x.stop === stop)!;
    expect(at('necklace', 2).m).toBe(65);
    expect(at('ankh', 2).m).toBe(76);
    expect(at('compass', 2).m).toBe(8);
    expect(at('totem', 2).m).toBe(40);
  });
  it('Chicken One reaches nothing: 0 everywhere (the study: it stops at T3, no titanium)', () => {
    const r = oddsFor(file, 'chickenOne', 5)!;
    for (const row of r.rows) for (const s of row.stops) expect([s.t4, s.m]).toEqual([0, 0]);
  });
  it('is not a placeholder', () => {
    expect((file as unknown as { placeholder?: boolean }).placeholder).toBeUndefined();
    expect(Object.keys(file.odds).length).toBe(6);
  });
});

describe('it is loaded when asked for, and kept out of the answer code', () => {
  it('loadOdds gives the file', async () => {
    const f = await loadOdds();
    expect(f.schema).toBe(1);
    expect(f.pieces.length).toBe(10);
  });
  it('nothing in the pages\'s static imports reaches the file: only humilityOdds.ts imports it, and by import()', () => {
    const src = readFileSync(new URL('./humilityOdds.ts', import.meta.url), 'utf8');
    expect(src).toMatch(/import\('\.\/humilityOdds\.data\.json'\)/);
    expect(src).not.toMatch(/^import .*humilityOdds\.data\.json/m);
  });
  it('no file the result-code hash covers (src/search, src/auto, src/engine, src/calculations, src/workers) imports the odds', () => {
    const root = new URL('..', import.meta.url).pathname;
    const walk = (dir: string): string[] =>
      readdirSync(dir).flatMap(n => {
        const p = join(dir, n);
        return statSync(p).isDirectory() ? walk(p) : p.endsWith('.ts') && !p.endsWith('.spec.ts') ? [p] : [];
      });
    for (const d of ['search', 'auto', 'engine', 'calculations', 'workers'])
      for (const f of walk(join(root, d))) expect(readFileSync(f, 'utf8'), f).not.toMatch(/humilityOdds/);
  });
});
