/**
 * My runs' Humility odds card (Jordan, 9 Dec 2026, scope (a)): beside the rockets row, at the Humility stop of the ascension being
 * followed. Collapsed; opening it loads the study's lookup (lib/humilityOdds.ts) and shows, for the player's best ship and the
 * stop's length, the share of simulated players holding each piece after 1, 2 and 6 stops, with the study's assumptions. The words
 * are a DRAFT (lib/humilityOddsWords.ts).
 */
const storage: Record<string, string> = {};
Object.assign(globalThis, { window: { location: { pathname: '/' } }, localStorage: storage });

import { readFileSync } from 'node:fs';
import { createPinia } from 'pinia';
import { describe, expect, it } from 'vitest';
import { renderHtml, textOf } from '@/test/renderComponent';
import data from '@/lib/humilityOdds.data.json';
import type { OddsFile } from '@/lib/humilityOdds';
import HumilityOddsCard from './HumilityOddsCard.vue';
import HumilityOddsBody from './HumilityOddsBody.vue';
import { setHumilityOdds } from '@/lib/humilityOddsSetting';

const src = readFileSync(new URL('./HumilityOddsCard.vue', import.meta.url), 'utf8');
const body = readFileSync(new URL('./HumilityOddsBody.vue', import.meta.url), 'utf8');
const view = readFileSync(new URL('../MyRunsView.vue', import.meta.url), 'utf8');
const file = data as unknown as OddsFile;

const STOP = { arrival: Date.UTC(2027, 4, 14, 5, 4) / 1000, end: Date.UTC(2027, 4, 17, 5, 0) / 1000, lengthSeconds: 71 * 3600 + 56 * 60, current: false, approximate: false };
setHumilityOdds(true);
const draw = async (props: Record<string, unknown>) => textOf(await renderHtml(HumilityOddsCard, { zone: 'America/Denver', ...props }, {}, [createPinia()]));
const drawBody = async (props: Record<string, unknown>) => textOf(await renderHtml(HumilityOddsBody, { file, ...props }, {}, [createPinia()]));

describe('the card', () => {
  it('shows nothing without a stop', async () => {
    expect(await draw({ stop: null })).toBe('');
  });
  it('collapsed: its title, the stop\'s length, and a button to show the odds', async () => {
    const t = await draw({ stop: STOP });
    expect(t).toContain('Artifact odds at a Humility stop');
    expect(t).toContain('2d 23h');
    expect(t).toContain('Show the odds');
  });
  it('nothing is loaded until it is opened: the data file by import() on the first open, and the body is not drawn collapsed', async () => {
    expect(src).toMatch(/watch\(\s*open,[\s\S]*?loadOdds\(\)/);
    expect(src).not.toMatch(/humilityOdds\.data\.json/);
    const t = await draw({ stop: STOP });
    expect(t).not.toContain('After stop 2');
  });
  it('is for Pro Permit saves only, as the rockets row is', () => {
    expect(src).toContain('initialStateStore.proPermit');
  });
  it('picks the ship from the save\'s launches until the player chooses', () => {
    expect(src).toContain('highestShip(');
    expect(src).toMatch(/shipVisibility/);
    expect(src).toMatch(/chosen\.value \?\? /);
  });
  it('does not import from src/search, and the rows and words are the lib\'s, not its own', () => {
    expect(src).not.toMatch(/from '@\/search\//);
    expect(src).toContain("from '@/lib/humilityOddsWords'");
  });
});

describe('where it sits', () => {
  it('in Right now\'s rockets slot, after the rockets row, with the same stop', () => {
    expect(view).toMatch(/<template #rockets>[\s\S]*?<RunsRockets[^>]*\/>\s*(?:<!--[\s\S]*?-->\s*)?<HumilityOddsCard[^>]*:stop="page\.humilityStop\.value"/);
  });
});

describe('the body', () => {
  it('names the ship, the stay it is for, and each piece with its share at T4 and at the M level after each stop', async () => {
    const t = await drawBody({ ship: 'henerprise', stayDays: 5 });
    expect(t).toContain('Your stop is 5 days.');
    expect(t).toContain('After stop 1');
    expect(t).toContain('After stop 2');
    expect(t).toContain('After stop 6');
    expect(t).toContain('Necklace');
    expect(t).toContain('Quantum stones');
    // Henerprise, 5 d, stop 2 (the study's table): necklace 100% at T4, 65% at M.
    expect(t).toMatch(/Necklace[^A-Z]*100%[^A-Z]*65%/);
  });
  it('says the closest stay when the stop is not a studied one', async () => {
    const t = await drawBody({ ship: 'bcr', stayDays: 3 });
    expect(t).toContain('closest length simulated is 2 days');
  });
  it('states its assumptions, from the file', async () => {
    const t = await drawBody({ ship: 'bcr', stayDays: 5 });
    expect(t).toContain('300 players');
    expect(t).toContain('3 times a day');
    expect(t).toContain('are collected at the next stop');
    expect(t).not.toContain('has not been checked');
  });
  it('says the cost of staying, from the 8 Dec simulation of whole ascensions', async () => {
    expect(await drawBody({ ship: 'bcr', stayDays: 5 })).toContain('delays the finish by about 0.45 days for an active player');
  });
  it('a cell the file does not have reads "no estimate", never 0%', async () => {
    const holed = JSON.parse(JSON.stringify(file));
    delete holed.odds.bcr['5']['2'].totem;
    const t = await drawBody({ file: holed, ship: 'bcr', stayDays: 5 });
    expect(t).toMatch(/Totem[^A-Z]*no estimate/);
  });
  it('with no ship yet it asks for one, and shows no numbers', async () => {
    const t = await drawBody({ ship: null, stayDays: 5 });
    expect(t).toContain('Pick a ship to see its odds');
    expect(t).not.toContain('Necklace');
  });
  it('Chicken One shows 0% (the study: it stops at T3), not "no estimate"', async () => {
    const t = await drawBody({ ship: 'chickenOne', stayDays: 5 });
    expect(t).toMatch(/Necklace[^A-Z]*0%/);
    expect(t).not.toContain('no estimate');
  });
  it('the line under the table is the words file\'s, not a string of the component', async () => {
    expect(await drawBody({ ship: 'bcr', stayDays: 5 })).toContain('Each cell: the share of simulated players who reach T4 / the share who reach M.');
    expect(body).toContain('ODDS_CELL_LEGEND');
    expect(body).not.toMatch(/Each cell/);
  });
  it('is made of the draft words and the lib\'s rows, with no number of its own', () => {
    expect(body).toContain("from '@/lib/humilityOddsWords'");
    expect(body).toContain('oddsFor(');
    expect(body).not.toMatch(/[^a-zA-Z.\-]\d{2,3}%/);
  });
});

describe('the Experimental tick (Jordan, 9 Dec 2026: "an experimental box they have to check")', () => {
  it('the card is hidden until the tick is on, and shown when it is', async () => {
    setHumilityOdds(false);
    expect(await draw({ stop: STOP })).toBe('');
    setHumilityOdds(true);
    expect(await draw({ stop: STOP })).toContain('Artifact odds at a Humility stop');
  });
  it('the card reads the tick, and Setup\'s Experimental box holds it next to Prestige by', () => {
    expect(src).toContain('humilityOddsOn');
    const setup = readFileSync(new URL('../auto/YourSetup.vue', import.meta.url), 'utf8');
    const exp = setup.slice(setup.indexOf('data-testid="experimental"'));
    expect(exp.indexOf('data-testid="prestige-by-box"')).toBeGreaterThan(0);
    expect(exp).toMatch(/data-testid="humility-odds-box"/);
    expect(setup).toContain('ODDS_SETTING_TITLE');
  });
});

describe('the open card draws the body (QA, 9 Dec 2026: the body was never imported, so production showed an unknown element)', () => {
  it('the card imports the body it uses in its template', () => {
    expect(src).toContain('<HumilityOddsBody');
    expect(src).toMatch(/^import HumilityOddsBody from '\.\/HumilityOddsBody\.vue';$/m);
  });
  // The card's open state is internal and this repo has no DOM library, so a spec cannot click it open; componentImports.spec.ts reads every template
  // against its imports, which is what would have caught this, and the body is drawn on its own above with the file loaded.
});
