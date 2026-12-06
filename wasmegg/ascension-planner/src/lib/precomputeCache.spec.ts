/**
 * THE TABLE FILES REVALIDATE (6 Dec 2026, review of R10.12): the precompute .v2.bin/.gz were served with max-age=14400 (4 hours)
 * while tables.json is no-cache, so a table replaced IN PLACE with another from/to left a browser holding the old file under the
 * new tables.json entry for up to 4 hours (gear-c62371b5 from 150 to 120 in R10.12; next gear-a76a3ce7 and table-v2.bin).
 * `precomputeNoCache` sends `Cache-Control: no-cache` (revalidate by ETag: a 304 when unchanged) for the table files and the
 * lists, whatever the static file server put there. The long TTL itself may come from the host in front (Cloudflare's Browser
 * Cache TTL, 4 hours by default): that setting has to respect this header (notes/inbox).
 */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { isPrecomputeFile, precomputeNoCache } from './precomputeCache';

const BASE = '/ascension-planner/';

describe('isPrecomputeFile', () => {
  it.each([
    '/ascension-planner/precompute/gear-c62371b5aaaaaaaaaaaaaaaa.v2.bin',
    '/ascension-planner/precompute/gear-c62371b5aaaaaaaaaaaaaaaa.v2.bin.gz',
    '/ascension-planner/precompute/table-v2.bin',
    '/ascension-planner/precompute/table-v2.bin.gz',
    '/ascension-planner/precompute/acct-0123456789abcdef01234567.bin',
    '/ascension-planner/precompute/tables.json',
    '/ascension-planner/precompute/aliases.json',
    '/precompute/tables.json',
  ])('%s: revalidated', p => {
    expect(isPrecomputeFile(p, BASE)).toBe(true);
  });
  it.each([
    '/ascension-planner/assets/index-abc123.js',
    '/ascension-planner/index.html',
    '/ascension-planner/precompute/',
    '/ascension-planner/precompute/notes.txt',
    '/ascension-planner/other/table-v2.bin',
  ])('%s: left to the file server', p => {
    expect(isPrecomputeFile(p, BASE)).toBe(false);
  });
});

function serve(url: string, method = 'GET', given: Record<string, string> = { 'Cache-Control': 'public, max-age=14400', ETag: '"abc"', 'Content-Type': 'application/octet-stream' }) {
  const set: Record<string, string> = {};
  let sent: Record<string, string> | undefined;
  const res = {
    setHeader(k: string, v: string) {
      set[k.toLowerCase()] = v;
    },
    writeHead(_code: number, h?: Record<string, string>) {
      sent = h;
      return this;
    },
  };
  let passed = false;
  precomputeNoCache(BASE)({ url, method }, res as never, () => {
    passed = true;
  });
  res.writeHead(200, given);
  const final: Record<string, string> = { ...Object.fromEntries(Object.entries(sent ?? {}).map(([k, v]) => [k.toLowerCase(), v])) };
  return { passed, set, final };
}

describe('precomputeNoCache', () => {
  it('a table file: no-cache wins over the file server’s max-age, its ETag stays (a 304 when unchanged)', () => {
    const r = serve('/ascension-planner/precompute/gear-c62371b5aaaaaaaaaaaaaaaa.v2.bin.gz?x=1');
    expect(r.passed).toBe(true);
    expect(r.final['cache-control']).toBe('no-cache');
    expect(r.final['etag']).toBe('"abc"');
    expect(r.final['content-type']).toBe('application/octet-stream');
  });
  it('tables.json stays no-cache', () => {
    expect(serve('/ascension-planner/precompute/tables.json').final['cache-control']).toBe('no-cache');
  });
  it('a header set before writeHead is replaced too', () => {
    const r = serve('/ascension-planner/precompute/table-v2.bin', 'GET', {});
    expect(r.final['cache-control'] ?? r.set['cache-control']).toBe('no-cache');
  });
  it('HEAD too; other paths and methods untouched', () => {
    expect(serve('/ascension-planner/precompute/table-v2.bin', 'HEAD').final['cache-control']).toBe('no-cache');
    expect(serve('/ascension-planner/assets/index-abc123.js').final['cache-control']).toBe('public, max-age=14400');
    expect(serve('/ascension-planner/precompute/table-v2.bin', 'POST').final['cache-control']).toBe('public, max-age=14400');
  });
  it('the preview server uses it, before the file server', () => {
    const cfg = fs.readFileSync(path.join(__dirname, '../../vite.config.ts'), 'utf8');
    expect(cfg).toMatch(/precomputeNoCache\(/);
    expect(cfg).toMatch(/from '\.\/src\/lib\/precomputeCache'/);
  });
});
