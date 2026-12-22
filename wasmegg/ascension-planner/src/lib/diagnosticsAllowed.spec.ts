import { afterEach, describe, expect, it, vi } from 'vitest';
import { diagnosticsAllowed } from './diagnosticsAllowed';

afterEach(() => vi.unstubAllGlobals());

describe('diagnostics are for the beta site only (Jordan, 22 Dec 2026)', () => {
  it.each(['egg-beta.williamstest.fyi', 'localhost', '127.0.0.1'])('on: %s', hostname => {
    vi.stubGlobal('location', { hostname });
    expect(diagnosticsAllowed()).toBe(true);
  });
  it.each([
    'egg.williamstest.fyi',
    'egg2.williamstest.fyi',
    'egg.alearningmind.org',
    'egg-beta.williamstest.fyi.example.com',
    '',
  ])('off: "%s"', hostname => {
    vi.stubGlobal('location', { hostname });
    expect(diagnosticsAllowed()).toBe(false);
  });
  it('off when the page cannot read its own address', () => {
    vi.stubGlobal('location', {
      get hostname(): string {
        throw new Error('blocked');
      },
    });
    expect(diagnosticsAllowed()).toBe(false);
  });
  it('no page at all (the command line, with its own --diagnostics): as asked there', () => {
    vi.stubGlobal('location', undefined);
    expect(diagnosticsAllowed()).toBe(true);
  });
});
