/**
 * THE PAGE IS LEAVING (6 Dec 2026, QA finding (d) of 6ac8313ac): a change the stores keep for a debounce (prefs 2 s, the
 * typed starting TE 2 s, the tracker's ticks 10 s) was dropped when the page closed or reloaded inside it: no PUT, and nothing
 * retried it. `onPageLeave` calls its callbacks at `pagehide` and when the page becomes hidden (`visibilitychange`: iOS and the
 * mobile browsers do not always fire pagehide), so each store can send what waits, with keepalive, at once.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { onPageLeave, pageLeft } from './pageLeave';

class Target {
  handlers = new Map<string, (() => void)[]>();
  addEventListener(type: string, fn: () => void) {
    this.handlers.set(type, [...(this.handlers.get(type) ?? []), fn]);
  }
  fire(type: string) {
    for (const fn of this.handlers.get(type) ?? []) fn();
  }
}

afterEach(() => vi.unstubAllGlobals());

describe('onPageLeave', () => {
  it('calls back at pagehide and when the page becomes hidden, not when it becomes visible', () => {
    const win = new Target();
    const doc = Object.assign(new Target(), { visibilityState: 'visible' });
    vi.stubGlobal('window', win);
    vi.stubGlobal('document', doc);
    vi.resetModules();
    return import('./pageLeave').then(({ onPageLeave: on }) => {
      const cb = vi.fn();
      on(cb);
      win.fire('pagehide');
      expect(cb).toHaveBeenCalledTimes(1);
      doc.visibilityState = 'hidden';
      doc.fire('visibilitychange');
      expect(cb).toHaveBeenCalledTimes(2);
      doc.visibilityState = 'visible';
      doc.fire('visibilitychange');
      expect(cb).toHaveBeenCalledTimes(2);
    });
  });
  it('each callback once per leave, a removed one never, and a throwing one does not stop the others', () => {
    const a = vi.fn();
    const b = vi.fn(() => {
      throw new Error('boom');
    });
    const c = vi.fn();
    const off = onPageLeave(a);
    onPageLeave(b);
    onPageLeave(c);
    pageLeft();
    expect([a.mock.calls.length, b.mock.calls.length, c.mock.calls.length]).toEqual([1, 1, 1]);
    off();
    pageLeft();
    expect([a.mock.calls.length, b.mock.calls.length, c.mock.calls.length]).toEqual([1, 2, 2]);
  });
});
