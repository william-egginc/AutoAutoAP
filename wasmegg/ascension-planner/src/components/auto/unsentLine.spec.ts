/**
 * THE SILENT NO-SEND (QA, 5 Dec 2026, notes/qa-iron-saxon-silent-nosend-2026-12-05.md step A; Jordan chose fix (a) with
 * wording a1): a run that started with sharing off finishes find-only, and nothing under Run said so (the kept result's
 * "wasn't sent" card was hidden for the result whose Share this result is on screen). Now that result is shown under Run
 * as one line, "This result wasn't sent to the Leaderboard, because sharing was off when you pressed Run.", with Send it
 * now (UnsentResults' own action and consent), in place of the hidden card: never two cards for one result. Run itself
 * behaves as before.
 */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { renderHtml, textOf } from '@/test/renderComponent';
import { useChainSearchStore } from '@/stores/chainSearch';
import type { Submission } from '@/search/submission';
import UnsentResults from './UnsentResults.vue';

const read = (f: string) => fs.readFileSync(path.resolve(__dirname, f), 'utf8');
const payload = { schema: 8, chain: [250, 313], finalTE: 313 } as unknown as Submission;
const LINE = "This result wasn't sent to the Leaderboard, because sharing was off when you pressed Run.";
const pending = (id: string, key: string, kind = 'fastest') =>
  ({ id, kind, key, label: `${id} TE in 77.11 days`, createdAt: Date.now(), payload, consent: null }) as never;
async function html(props: Record<string, unknown>, list: unknown[]) {
  const p = createPinia();
  setActivePinia(p);
  useChainSearchStore().pendingSends = list as never;
  return renderHtml(UnsentResults, { playerId: 'EI0000000000000000', kind: 'fastest', ...props }, {}, [p]);
}

describe('the line under Run after a run that started with sharing off', () => {
  it('shows the result named by lineKey as the a1 sentence, with Send it now', async () => {
    const h = await html({ lineKey: 'k1' }, [pending('190', 'k1')]);
    expect(textOf(h)).toContain(LINE);
    expect(textOf(h)).toContain('Send it now');
    expect(h).toContain('data-testid="send-unsent-190"');
  });
  it('is the one card for that result: no second copy of it, and exactly one container', async () => {
    const h = await html({ lineKey: 'k1' }, [pending('190', 'k1')]);
    expect(h.match(/data-testid="unsent-results"/g)).toHaveLength(1);
    expect(h.match(/data-testid="send-unsent-190"/g)).toHaveLength(1);
    expect(textOf(h).match(/wasn't sent to the Leaderboard/g)).toHaveLength(1);
    // The reload card's own sentence ("…Leaderboard: 190 TE in 77.11 days, from just now") is not drawn beside it.
    expect(textOf(h)).not.toContain('Leaderboard: 190 TE');
  });
  it('another kept result keeps its ordinary card, in the same container', async () => {
    const h = await html({ lineKey: 'k1' }, [pending('190', 'k1'), pending('240', 'k2')]);
    expect(h.match(/data-testid="unsent-results"/g)).toHaveLength(1);
    expect(textOf(h)).toContain(LINE);
    expect(textOf(h)).toContain("This result wasn't sent to the Leaderboard: 240 TE in 77.11 days");
  });
  it('without a lineKey, nothing changes: hideKey still leaves the on-screen result out, no line', async () => {
    const h = await html({ hideKey: 'k1' }, [pending('190', 'k1'), pending('240', 'k2')]);
    expect(textOf(h)).not.toContain('because sharing was off');
    expect(textOf(h)).not.toContain('190 TE');
    expect(textOf(h)).toContain('240 TE');
  });
  it('the line says nothing about "this device" (the thisDevice rule); the footer still says where it is kept', async () => {
    const t = textOf(await html({ lineKey: 'k1' }, [pending('190', 'k1')]));
    const line = t.slice(t.indexOf(LINE), t.indexOf(LINE) + LINE.length + 40);
    expect(line).not.toMatch(/this (device|phone|computer|tablet)/i);
    expect(t).not.toMatch(/this device/i);
  });
});

describe('Send it now on the line is UnsentResults’ own action', () => {
  const src = read('UnsentResults.vue');
  it('the button calls the same send(p), under the same test id and consent gate', () => {
    expect(src.match(/@click="send\(p\)"/g)).toHaveLength(1);
    expect(src.match(/:data-testid="`send-unsent-\$\{p\.id\}`"/g)).toHaveLength(1);
    expect(src).toMatch(/:disabled="sendingId !== null \|\| store\.busy \|\| !consentFor\(p\)"/);
  });
  it('the line is a variant of the row, not a second component (one send path, one consent box)', () => {
    expect(src).toMatch(/lineKey/);
    expect(src.match(/<ConsentBox/g)).toHaveLength(1);
  });
});

describe('who passes the key', () => {
  it('RunControls hands UnsentResults the line key and hides nothing for it', () => {
    const s = read('RunControls.vue');
    expect(s).toMatch(/<UnsentResults[^>]*:line-key="unsentLineKey"/);
    expect(s).toMatch(/<UnsentResults[^>]*:hide-key="unsentLineKey \? null : shareShownKey"/);
  });
  it('each panel passes it, only for a run that started with sharing off, and only for the result on screen', () => {
    for (const f of ['ChainSearchPanel.vue', 'InsanePanel.vue', 'DeadlinePanel.vue']) {
      const s = read(f);
      expect(s, f).toMatch(/:unsent-line-key="unsentLineKey"/);
      expect(s, f).toMatch(/const startedUnshared = ref\(false\)/);
      expect(s, f).toMatch(/const unsentLineKey = computed\(\(\) =>\s*startedUnshared\.value \? shareShownKey\.value : null/);
      // Set where the run starts, from the sharing in force then.
      expect(s, f).toMatch(/startedUnshared\.value = !(?:optIn|shareOptIn)\.value/);
    }
  });
  it('Run itself does not change: FindBar still opens Before you send for a ticked send with sharing off', () => {
    const s = read('FindBar.vue');
    expect(s).toMatch(/const needsTicks = computed\(\(\) => props\.showSubmit && ticked\.value && !optIn\.value\)/);
    expect(s).not.toMatch(/startedUnshared|unsentLineKey/);
  });
});
