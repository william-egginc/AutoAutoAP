/**
 * The odds card's words (lib/humilityOddsWords.ts) are a DRAFT for Words, then Jordan (9 Dec 2026): nothing ships on them as they
 * are. This pins what can be pinned before that: they say what a simulation found and never tell a player what to craft, they
 * keep to the glossary, and every sentence is short.
 */
import { describe, expect, it } from 'vitest';
import data from './humilityOdds.data.json';
import type { OddsFile } from './humilityOdds';
import * as W from './humilityOddsWords';

const file = data as unknown as OddsFile;
const all = (): string[] => [
  W.ODDS_TITLE,
  W.ODDS_OPEN,
  W.ODDS_HIDE,
  W.ODDS_SHIP_LABEL,
  W.ODDS_PICK_SHIP,
  W.ODDS_NO_ESTIMATE,
  W.ODDS_T4_HEAD,
  W.ODDS_M_HEAD,
  W.ODDS_CELL_LEGEND,
  W.ODDS_LOAD_SAVE,
  ...W.oddsAssumptions(file),
  W.oddsCollapsedLine('3 days', 'Defihent'),
  W.oddsShipNote(true),
  W.oddsShipNote(false),
  W.oddsStayLine('3d 2h', 3, 2, false, null),
  W.oddsStayLine('3d 2h', 5, 5, true, null),
  W.oddsStayLine('4h', 0.5, 0.5, false, 'short'),
  W.oddsStayLine('3 weeks', 10, 10, false, 'long'),
  W.oddsCostLine(file) ?? '',
  ...Object.values(W.ODDS_PIECE_NAMES),
  ...[1, 2, 6].map(W.oddsStopHead),
];

describe('the draft', () => {
  it('says it is a draft, for the specs and the next reader: Words and Jordan have not seen it', () => {
    expect(W.HUMILITY_ODDS_DRAFT).toBe(true);
  });
  it('keeps to the glossary and to what a simulation can say: no "table", "chain", "leg", "Your plan", "this device"', () => {
    for (const s of all()) expect(s, s).not.toMatch(/\btables?\b|\bchains?\b|\blegs?\b|baseline|Your plan|this device|this computer/i);
  });
  it('never tells a player what to craft: no "you should", "craft the / a / your", "we recommend", "best to"', () => {
    for (const s of all()) expect(s, s).not.toMatch(/you should|you need to|craft (the|a|an|your|this)\b|we recommend|\brecommend|best to|make sure/i);
  });
  it('every sentence is under 170 characters', () => {
    for (const s of all()) expect(s.length, s).toBeLessThan(170);
  });
  it('names all ten pieces', () => {
    expect(Object.keys(W.ODDS_PIECE_NAMES).sort()).toEqual(['ankh', 'compass', 'cube', 'gusset', 'lunar', 'metronome', 'necklace', 'quantum', 'tachyon', 'totem']);
  });
  it('the assumptions state the simulation\'s settings from the file, not from memory', () => {
    const lines = W.oddsAssumptions(file).join(' ');
    expect(lines).toContain('300');
    expect(lines).toContain('3 times a day');
    expect(lines).toContain('level 30');
    expect(lines).toContain('full');
    expect(lines).toContain('are collected at the next stop');
  });
  it('the stay line says when it is the nearest studied stay and when the stop is beyond them', () => {
    expect(W.oddsStayLine('3d 2h', 3, 2, false, null)).toContain('closest');
    expect(W.oddsStayLine('5d', 5, 5, true, null)).not.toContain('closest');
    expect(W.oddsStayLine('4h', 0.5, 0.5, false, 'short')).toMatch(/shorter/);
    expect(W.oddsStayLine('3 weeks', 10, 10, false, 'long')).toMatch(/longer/);
  });
  it('Words pass (9 Dec 2026): plain words, no "study" or "re-run", the heads say what the cells hold, the ship is the player\'s choice', () => {
    for (const s of all()) expect(s, s).not.toMatch(/\bstudy\b|re-run|\btypically\b/i);
    expect(W.ODDS_TITLE).toBe('Artifact odds at a Humility stop');
    expect(W.ODDS_SHIP_LABEL).toBe('Best ship');
    expect(W.ODDS_T4_HEAD).toBe('Reaches T4');
    expect(W.ODDS_M_HEAD).toBe('Reaches M');
    // The line under the table (Words, 9 Dec 2026), a string of the words file, not of the component.
    expect(W.ODDS_CELL_LEGEND).toBe('Each cell: the share of simulated players who reach T4 / the share who reach M.');
    expect(W.oddsShipNote(true)).toContain('Your choice');
    expect(W.oddsShipNote(false)).toContain('Pick a ship');
    expect(W.oddsStayLine('3d 2h', 3, 2, false, null)).toBe('Your stop is 3d 2h. The closest length simulated is 2 days.');
    const lines = W.oddsAssumptions(file);
    expect(lines[0]).toBe('Each setting was simulated with 300 players. The numbers are shares of them, not promises.');
    expect(lines.join(' ')).toContain('M means T4 Epic or better');
    expect(lines[lines.length - 1]).toBe('Ships still flying when a player leaves Humility are collected at the next stop.');
    expect(lines.join(' ')).not.toContain('has not been checked');
    // The Experimental tick's words (Words, 9 Dec 2026).
    expect(W.ODDS_SETTING_TITLE).toBe('Artifact odds at a Humility stop');
    expect(W.ODDS_SETTING_HELP).toBe(
      'A card in My runs, next to Plan the rockets, with the chance of reaching T4 and M in each artifact at Humility stops, worked out from simulated players. Still being checked, so it can be wrong.'
    );
    expect(W.oddsCostLine(file)).toContain('separate simulation of whole ascensions');
  });
  it('the cost line is the 8 Dec re-run\'s, per extra day, and absent when the file has none', () => {
    const line = W.oddsCostLine(file)!;
    expect(line).toContain('0.45');
    expect(line).toContain('1 day');
    expect(W.oddsCostLine({ ...file, cost: undefined })).toBeNull();
  });
});
