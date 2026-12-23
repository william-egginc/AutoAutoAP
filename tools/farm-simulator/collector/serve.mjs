/**
 * THE LOCAL COLLECTOR, 127.0.0.1:4603: the real collector code (worker.js of the live version, read only), run in Node on the simulator's clock.
 * KV and D1 are stand-ins kept in one local database file (data/collector.sqlite). No calls out: fetch is refused inside this process.
 * Limits: real by default; SIM_NO_LIMITS=1 lifts the per-minute ones. `node collector/serve.mjs --reset` starts empty.
 */
import { createServer } from 'node:http';
import { readFileSync, readdirSync, rmSync, mkdirSync, existsSync, writeFileSync, chmodSync } from 'node:fs';
import { COLLECTOR as CODE } from '../paths.mjs';
import { randomBytes } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { pathToFileURL } from 'node:url';

const BASE = +(process.env.SIM_BASE ?? 4601), PORT = BASE + 2, HOME = new URL('..', import.meta.url).pathname, DATA = process.env.SIM_DATA ?? HOME + 'data/', CLOCK = `http://127.0.0.1:${BASE}/clock`;
mkdirSync(DATA, { recursive: true });
const FILE = DATA + 'collector.sqlite'; if (process.argv.includes('--reset')) for (const x of ['', '-wal', '-shm']) rmSync(FILE + x, { force: true });

/* ---- the clock: this process's Date is the simulator's ---- */
const Real = Date, realNow = Date.now.bind(Date), realFetch = globalThis.fetch;
let c = null;
const simNow = () => Math.floor(c.base + (realNow() - c.realBase) * c.speed);
const pull = async () => { const r = await realFetch(CLOCK, { signal: AbortSignal.timeout(2000) }); c = await r.json(); };
await pull().catch(() => { console.error('Start the game first (node server/sim.mjs): the clock at ' + CLOCK + ' is not answering.'); process.exit(1); });
globalThis.Date = new Proxy(Real, { construct: (t, a, n) => Reflect.construct(t, a.length ? a : [simNow()], n), apply: () => new Real(simNow()).toString(), get: (t, k) => (k === 'now' ? simNow : Reflect.get(t, k)) });
globalThis.fetch = async u => { throw new Error('The local collector makes no calls out: ' + new URL(typeof u === 'string' ? u : u.url).host); };

/* ---- D1 and KV ---- */
const db = new DatabaseSync(FILE); db.exec('PRAGMA journal_mode=WAL; CREATE TABLE IF NOT EXISTS _done (f TEXT PRIMARY KEY); CREATE TABLE IF NOT EXISTS _kv (k TEXT PRIMARY KEY, v BLOB, m TEXT, x INTEGER);');
for (const f of readdirSync(CODE + '/migrations').filter(f => f.endsWith('.sql')).sort()) if (!db.prepare('SELECT 1 FROM _done WHERE f=?').get(f)) { db.exec(readFileSync(`${CODE}/migrations/${f}`, 'utf8')); db.prepare('INSERT INTO _done VALUES (?)').run(f); }
const val = a => a.map(v => (v === undefined ? null : typeof v === 'boolean' ? +v : v instanceof ArrayBuffer ? new Uint8Array(v) : v));
const statement = (sql, args = []) => ({ sql,
  bind: (...a) => statement(sql, a),
  async first(col) { const row = db.prepare(sql).get(...val(args)); return row ? (col ? row[col] : { ...row }) : null; },
  async all() { return { results: db.prepare(sql).all(...val(args)).map(r => ({ ...r })), success: true, meta: {} }; },
  async run() { const r = db.prepare(sql).run(...val(args)); return { success: true, meta: { changes: Number(r.changes), last_row_id: Number(r.lastInsertRowid) } }; },
});
const D1 = { prepare: sql => statement(sql), async batch(list) { db.exec('BEGIN'); try { const out = []; for (const s of list) out.push(/^\s*(select|with)/i.test(s.sql ?? '') ? await s.all() : await s.run()); db.exec('COMMIT'); return out; } catch (e) { db.exec('ROLLBACK'); throw e; } } };
const bytes = async v => (typeof v === 'string' ? Buffer.from(v) : v instanceof ReadableStream ? Buffer.from(await new Response(v).arrayBuffer()) : Buffer.from(v instanceof ArrayBuffer ? v : v.buffer ? new Uint8Array(v.buffer, v.byteOffset, v.byteLength) : v));
const shape = (v, type) => (type === 'json' ? JSON.parse(Buffer.from(v).toString()) : type === 'arrayBuffer' ? Uint8Array.from(v).buffer : type === 'stream' ? new Response(Buffer.from(v)).body : Buffer.from(v).toString());
const row = k => { const r = db.prepare('SELECT v,m,x FROM _kv WHERE k=?').get(k); return !r || (r.x && r.x * 1000 <= simNow()) ? null : r; };
const kind = t => (typeof t === 'object' && t ? t.type : t);
const KV = {
  async get(k, t) { const r = row(k); return r ? shape(r.v, kind(t)) : null; },
  async getWithMetadata(k, t) { const r = row(k); return { value: r ? shape(r.v, kind(t)) : null, metadata: r?.m ? JSON.parse(r.m) : null }; },
  async put(k, v, o = {}) { const x = o.expiration ?? (o.expirationTtl ? Math.floor(simNow() / 1000) + o.expirationTtl : null); db.prepare('INSERT INTO _kv VALUES (?,?,?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v,m=excluded.m,x=excluded.x').run(k, await bytes(v), o.metadata ? JSON.stringify(o.metadata) : null, x); },
  async delete(k) { db.prepare('DELETE FROM _kv WHERE k=?').run(k); },
  async list({ prefix = '', limit = 1000, cursor } = {}) {
    const rows = db.prepare('SELECT k,m,x FROM _kv WHERE k > ? AND substr(k,1,?) = ? AND (x IS NULL OR x > ?) ORDER BY k LIMIT ?').all(cursor ?? '', prefix.length, prefix, simNow() / 1000, limit + 1);
    const more = rows.length > limit, keep = rows.slice(0, limit);
    return { keys: keep.map(r => ({ name: r.k, ...(r.m ? { metadata: JSON.parse(r.m) } : {}), ...(r.x ? { expiration: r.x } : {}) })), list_complete: !more, ...(more ? { cursor: keep.at(-1).k } : {}) };
  },
};
/* ---- limits: Cloudflare's per-minute counters, on the simulator's clock ---- */
const limiter = (limit, period) => { const seen = new Map(); return { async limit({ key }) { if (process.env.SIM_NO_LIMITS === '1') return { success: true }; const w = Math.floor(simNow() / 1000 / period), k = `${key}|${w}`; if (seen.size > 5000) seen.clear(); const n = (seen.get(k) ?? 0) + 1; seen.set(k, n); return { success: n <= limit }; } }; };
globalThis.caches = { default: { async match() { return undefined; }, async put() {}, async delete() { return false; } } };

/* ---- made-up secrets, kept beside the database ---- */
const SECRET = DATA + 'collector-secrets.json'; if (!existsSync(SECRET)) { writeFileSync(SECRET, JSON.stringify({ salt: randomBytes(24).toString('hex'), upload: randomBytes(24).toString('hex') })); chmodSync(SECRET, 0o600); }
const secrets = JSON.parse(readFileSync(SECRET, 'utf8')), toml = readFileSync(CODE + '/wrangler.toml', 'utf8');
const vars = Object.fromEntries([...(toml.split(/^\[vars\]\s*$/m)[1]?.split(/^\[/m)[0] ?? '').matchAll(/^([A-Z_]+)\s*=\s*"([^"]*)"/gm)].map(m => [m[1], m[2]]));
const env = { ...vars, SUBMISSIONS: KV, WATCH: D1, ACCOUNT_KEY_SALT: secrets.salt, CSV_UPLOAD_KEY: secrets.upload };
for (const m of toml.matchAll(/^\[\[ratelimits\]\]\s*\nname = "([A-Z_]+)"[\s\S]*?limit = (\d+)[\s\S]*?period = (\d+)/gm)) env[m[1]] = limiter(+m[2], +m[3]);
const worker = (await import(pathToFileURL(CODE + '/worker.js').href)).default;

/* ---- the worker's cron (every 5 minutes) as simulated time passes. A long jump runs the last 12 only, and says so. ---- */
const waiting = new Set(), ctx = { waitUntil(p) { const q = Promise.resolve(p).catch(e => console.error('later work failed:', e.message)).finally(() => waiting.delete(q)); waiting.add(q); }, passThroughOnException() {} };
let cronAt = Math.floor(simNow() / 300e3), busy = false;
async function crons() {
  if (busy) return; busy = true;
  try { const to = Math.floor(simNow() / 300e3); if (to < cronAt) cronAt = to; if (to - cronAt > 12) { console.log(`Jumped ${to - cronAt} cron runs; running the last 12`); cronAt = to - 12; } while (cronAt < to) { cronAt++; await worker.scheduled?.({ scheduledTime: cronAt * 300e3, cron: '*/5 * * * *' }, env, ctx); } } catch (e) { console.error('cron:', e.message); } finally { busy = false; }
}
setInterval(() => pull().then(crons, () => { c = null; }), 1000);

const HOSTS = new Set([`127.0.0.1:${PORT}`, `localhost:${PORT}`]), ORIGINS = new Set([`http://127.0.0.1:${BASE + 1}`, `http://localhost:${BASE + 1}`]);
let counts = {};
createServer(async (req, res) => {
  const origin = req.headers.origin, cors = ORIGINS.has(origin) ? { 'access-control-allow-origin': origin } : {};
  if (!HOSTS.has(req.headers.host) || (origin && !ORIGINS.has(origin))) { res.writeHead(403); return res.end('local only'); }
  try { await pull(); } catch { c = null; res.writeHead(503, cors); return res.end('the simulator clock is not answering'); }
  try {
    if (req.url === '/__counts') { res.writeHead(200, { 'content-type': 'application/json' }); return res.end(JSON.stringify(counts)); }
    const parts = []; for await (const d of req) parts.push(d); const buf = Buffer.concat(parts);
    const headers = new Headers(); for (const [k, v] of Object.entries(req.headers)) if (typeof v === 'string' && k !== 'host') headers.set(k, v); headers.set('cf-connecting-ip', '192.0.2.1');
    const r = await worker.fetch(new Request(`http://127.0.0.1:${PORT}${req.url}`, { method: req.method, headers, ...(['GET', 'HEAD'].includes(req.method) ? {} : { body: buf }) }), env, ctx);
    const key = `${req.method} ${new URL(req.url, 'http://x').pathname.split('/').slice(0, 2).join('/')} ${r.status}`; counts[key] = (counts[key] ?? 0) + 1;
    res.writeHead(r.status, Object.fromEntries(r.headers)); res.end(req.method === 'HEAD' ? undefined : Buffer.from(await r.arrayBuffer()));
  } catch (e) { console.error(req.method, req.url.split('?')[0], e); res.writeHead(500, cors); res.end('collector error'); }
}).listen(PORT, '127.0.0.1', () => console.log(`Local collector: http://127.0.0.1:${PORT}`));
