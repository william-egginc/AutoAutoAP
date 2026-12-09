/**
 * The send-your-ships words (lib/sendShipsWords.ts), a DRAFT for Words, then Jordan (9 Dec 2026). Three strings: the tracker line, the
 * Setup row's label and its note. They say what the line is and that the time on it is an estimate; they do not tell the player what to
 * launch.
 */
import { describe, expect, it } from 'vitest';
import { HUMILITY_SHIPS_DRAFT, SEND_SHIPS_HELP, SEND_SHIPS_LABEL, sendShipsLine } from './sendShipsWords';

const all = [sendShipsLine(3), sendShipsLine(1), SEND_SHIPS_LABEL, SEND_SHIPS_HELP];

describe('the words', () => {
  it('are approved (Jordan, 9 Dec 2026), no longer a draft', () => {
    expect(HUMILITY_SHIPS_DRAFT).toBe(false);
  });
  it('the line says the launches, singular and plural', () => {
    expect(sendShipsLine(3)).toBe('send your ships (3 launches)');
    expect(sendShipsLine(1)).toBe('send your ships (1 launch)');
  });
  it('the note says the time is an estimate and that only the list changes', () => {
    expect(SEND_SHIPS_HELP).toMatch(/estimate/i);
    expect(SEND_SHIPS_HELP).toMatch(/never the route|not the route|only the list/i);
  });
  it('Words pass (9 Dec 2026): the label says what the row shows, the note says what it adds, that the time is an estimate, and that the route is untouched', () => {
    expect(SEND_SHIPS_LABEL).toBe('Show "send your ships" at Humility stops');
    expect(SEND_SHIPS_HELP).toBe('Adds a line at each Humility stop, and about 30 seconds to that check-in (an estimate, not measured). It changes the list only, never the route.');
  });
  it('keeps to the glossary, short, and without any advice on what to launch', () => {
    for (const s of all) {
      expect(s.length, s).toBeLessThan(170);
      expect(s, s).not.toMatch(/\btables?\b|\bchains?\b|\blegs?\b|Your plan|this device|this computer/i);
      expect(s, s).not.toMatch(/you should|best to|recommend|launch the|send the/i);
    }
  });
});
