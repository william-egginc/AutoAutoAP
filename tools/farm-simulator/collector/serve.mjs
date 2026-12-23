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
import { AsyncLocalStorage } from 'node:async_hooks';
import { pathToFileURL } from 'node:url';

const BASE = +(process.env.SIM_BASE ?? 4601), PORT = BASE + 2, HOME = new URL('..', import.meta.url).pathname, DATA = process.env.SIM_DATA ?? HOME + 'data/', CLOCK = `http://127.0.0.1:${BASE}/clock`;
mkdirSync(DATA, { recursive: true });
const FILE = DATA + 'collector.sqlite'; if (process.argv.includes('--reset')) for (const x of ['', '-wal', '-shm']) rmSync(FILE + x, { force: true });

/* ---- the clock: this process's Date is the simulator's ---- */
const Real = Date, realNow = Date.now.bind(Date), realFetch = globalThis.fetch;
let c = null;
let last = 0;
const simNow = () => (c ? (last = Math.floor(c.base + (realNow() - c.realBase) * c.speed)) : last); // the clock stopped answering mid-request: hold the last time
let wipe = () => {};
/** Read the clock. When it has gone BACK (an older save or a checkpoint), what the collector keeps is from the future: empty it, and say so. */
const pull = async () => { const r = await realFetch(CLOCK, { signal: AbortSignal.timeout(2000) }), n = await r.json(), before = last; c = n; if (before && simNow() < before - 60e3) wipe(before); };
await pull().catch(() => { console.error('Start the game first (node server/sim.mjs): the clock at ' + CLOCK + ' is not answering.'); process.exit(1); });
globalThis.Date = new Proxy(Real, { construct: (t, a, n) => Reflect.construct(t, a.length ? a : [simNow()], n), apply: () => new Real(simNow()).toString(), get: (t, k) => (k === 'now' ? simNow : Reflect.get(t, k)) });
globalThis.fetch = async u => { throw new Error('The local collector makes no calls out: ' + new URL(typeof u === 'string' ? u : u.url).host); };

/* ---- D1 and KV ---- */
const db = new DatabaseSync(FILE); db.exec('PRAGMA journal_mode=WAL; CREATE TABLE IF NOT EXISTS _done (f TEXT PRIMARY KEY); CREATE TABLE IF NOT EXISTS _kv (k TEXT PRIMARY KEY, v BLOB, m TEXT, x INTEGER); CREATE TABLE IF NOT EXISTS _seen (id INTEGER PRIMARY KEY CHECK (id = 1), at INTEGER);');
/** The last simulated time this database was used at, so a restart notices a clock that went back meanwhile. */
const stamp = () => db.prepare('INSERT INTO _seen VALUES (1, ?) ON CONFLICT(id) DO UPDATE SET at = excluded.at').run(simNow());
for (const f of readdirSync(CODE + '/migrations').filter(f => f.endsWith('.sql')).sort()) if (!db.prepare('SELECT 1 FROM _done WHERE f=?').get(f)) { db.exec(readFileSync(`${CODE}/migrations/${f}`, 'utf8')); db.prepare('INSERT INTO _done VALUES (?)').run(f); }
/** As D1: undefined is refused, not quietly stored as null. */
const val = a => a.map(v => { if (v === undefined) throw new Error("D1_TYPE_ERROR: Type 'undefined' not supported for value 'undefined'"); return typeof v === 'boolean' ? +v : v instanceof ArrayBuffer ? new Uint8Array(v) : v; });
const reads = sql => /^\s*(select|with|pragma)\b/i.test(sql) && !/\b(insert|update|delete)\b/i.test(sql);
const allNow = (sql, a) => ({ results: db.prepare(sql).all(...val(a)).map(r => ({ ...r })), success: true, meta: { changes: 0 } });
const runNow = (sql, a) => { if (reads(sql)) return allNow(sql, a); const r = db.prepare(sql).run(...val(a)); return { results: [], success: true, meta: { changes: Number(r.changes), last_row_id: Number(r.lastInsertRowid) } }; };
const statement = (sql, args = []) => ({ sql, args,
  bind: (...a) => statement(sql, a),
  async first(col) { const row = db.prepare(sql).get(...val(args)); return row ? (col ? row[col] : { ...row }) : null; },
  async all() { return /\breturning\b/i.test(sql) || reads(sql) ? allNow(sql, args) : runNow(sql, args); },
  async run() { return runNow(sql, args); },
});
/** One transaction, start to end without a pause, so no other request can land inside it. */
const D1 = { prepare: sql => statement(sql), async batch(list) { db.exec('BEGIN'); try { const out = list.map(s => (/\breturning\b/i.test(s.sql) ? allNow(s.sql, s.args) : runNow(s.sql, s.args))); db.exec('COMMIT'); return out; } catch (e) { db.exec('ROLLBACK'); throw e; } } };
wipe = before => { for (const t of db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name NOT IN ('_done', '_seen')").all()) db.exec(`DELETE FROM "${t.name}"`); edge.clear(); wrote.clear(); cronAt = Math.floor(simNow() / 300e3); console.log(`The clock went back from ${new Real(before).toLocaleString('en-US')} to ${new Real(simNow()).toLocaleString('en-US')}: collector emptied`); };
const bytes = async v => (typeof v === 'string' ? Buffer.from(v) : v instanceof ReadableStream ? Buffer.from(await new Response(v).arrayBuffer()) : Buffer.from(v instanceof ArrayBuffer ? v : v.buffer ? new Uint8Array(v.buffer, v.byteOffset, v.byteLength) : v));
const shape = (v, type) => (type === 'json' ? JSON.parse(Buffer.from(v).toString()) : type === 'arrayBuffer' ? Uint8Array.from(v).buffer : type === 'stream' ? new Response(Buffer.from(v)).body : Buffer.from(v).toString());
/* Cloudflare's KV: one write a second to a key (then 429), and with SIM_KV_LAG=60 other requests keep seeing the old value that long. Off by default: a write is seen at once. */
const asked = new AsyncLocalStorage(), wrote = new Map(), LAG = +(process.env.SIM_KV_LAG ?? 0) * 1000; let kvDay = '', kvOps = 0, catchingUp = false;
const raw = k => db.prepare('SELECT v,m,x FROM _kv WHERE k=?').get(k);
const row = k => { const w = LAG && wrote.get(k), r = w && w.by !== asked.getStore() && realNow() < w.at + LAG ? w.old : raw(k); return !r || (r.x && r.x * 1000 <= simNow()) ? null : r; };
const wrote1 = k => { const day = new Date().toISOString().slice(0, 10); if (day !== kvDay) { kvDay = day; kvOps = 0; } if (++kvOps === 1001) console.log(`More than 1,000 KV writes on ${day}: the real free plan would refuse from here`); const w = wrote.get(k); if (w && !catchingUp && realNow() - w.at < 1000 && Math.abs(simNow() - w.sim) < 1000) throw new Error('KV PUT failed: 429 Too Many Requests'); if (wrote.size > 20000) wrote.clear(); wrote.set(k, { at: realNow(), sim: simNow(), by: asked.getStore(), old: raw(k) }); };
const kind = t => (typeof t === 'object' && t ? t.type : t);
const KV = {
  async get(k, t) { const r = row(k); return r ? shape(r.v, kind(t)) : null; },
  async getWithMetadata(k, t) { const r = row(k); return { value: r ? shape(r.v, kind(t)) : null, metadata: r?.m ? JSON.parse(r.m) : null }; },
  async put(k, v, o = {}) { if (o.metadata && JSON.stringify(o.metadata).length > 1024) throw new Error('KV PUT failed: 413 metadata over 1024 bytes'); if (o.expirationTtl !== undefined && !(o.expirationTtl >= 60)) throw new Error('KV PUT failed: 400 Invalid expiration_ttl: must be at least 60'); wrote1(k); const x = o.expiration ?? (o.expirationTtl ? Math.floor(simNow() / 1000) + o.expirationTtl : null); db.prepare('INSERT INTO _kv VALUES (?,?,?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v,m=excluded.m,x=excluded.x').run(k, await bytes(v), o.metadata ? JSON.stringify(o.metadata) : null, x); },
  async delete(k) { wrote1(k); db.prepare('DELETE FROM _kv WHERE k=?').run(k); },
  async list({ prefix = '', limit = 1000, cursor } = {}) {
    const rows = db.prepare('SELECT k,m,x FROM _kv WHERE k > ? AND substr(k,1,?) = ? AND (x IS NULL OR x > ?) ORDER BY k LIMIT ?').all(cursor ?? '', prefix.length, prefix, simNow() / 1000, limit + 1);
    const more = rows.length > limit, keep = rows.slice(0, limit);
    return { keys: keep.map(r => ({ name: r.k, ...(r.m ? { metadata: JSON.parse(r.m) } : {}), ...(r.x ? { expiration: r.x } : {}) })), list_complete: !more, ...(more ? { cursor: keep.at(-1).k } : {}) };
  },
};
/* ---- limits: Cloudflare's per-minute counters, on the simulator's clock ---- */
const limiter = (limit, period) => { const seen = new Map(); return { async limit({ key }) { if (process.env.SIM_NO_LIMITS === '1') return { success: true }; const w = Math.floor(simNow() / 1000 / period), k = `${key}|${w}`; if (seen.size > 5000) seen.clear(); const n = (seen.get(k) ?? 0) + 1; seen.set(k, n); return { success: n <= limit }; } }; };
/** The edge cache, on simulated time: an answer is served again until its max-age runs out. */
const edge = new Map(), addr = r => (typeof r === 'string' ? r : r.url), life = h => +(/s-maxage=(\d+)/.exec(h)?.[1] ?? /max-age=(\d+)/.exec(h)?.[1] ?? 0);
globalThis.caches = { default: {
  async match(r) { const e = edge.get(addr(r)); if (!e || e.until <= simNow()) { edge.delete(addr(r)); return undefined; } return new Response(e.body, { status: e.status, headers: e.headers }); },
  async put(r, a) { const secs = life(a.headers.get('cache-control') ?? ''), body = await a.arrayBuffer(); if (secs > 0) { if (edge.size > 500) edge.clear(); edge.set(addr(r), { until: simNow() + secs * 1000, body, status: a.status, headers: [...a.headers] }); } },
  async delete(r) { return edge.delete(addr(r)); },
} };

/* ---- made-up secrets, kept beside the database ---- */
const SECRET = DATA + 'collector-secrets.json'; if (!existsSync(SECRET)) { writeFileSync(SECRET, JSON.stringify({ salt: randomBytes(24).toString('hex'), upload: randomBytes(24).toString('hex') })); chmodSync(SECRET, 0o600); }
const secrets = JSON.parse(readFileSync(SECRET, 'utf8')), toml = readFileSync(CODE + '/wrangler.toml', 'utf8');
const vars = Object.fromEntries([...(toml.split(/^\[vars\]\s*$/m)[1]?.split(/^\[/m)[0] ?? '').matchAll(/^([A-Z_]+)\s*=\s*"([^"]*)"/gm)].map(m => [m[1], m[2]]));
const env = { ...vars, SUBMISSIONS: KV, WATCH: D1, ACCOUNT_KEY_SALT: secrets.salt, CSV_UPLOAD_KEY: secrets.upload };
for (const m of toml.matchAll(/^\[\[ratelimits\]\]\s*\nname = "([A-Z_]+)"[\s\S]*?limit = (\d+)[\s\S]*?period = (\d+)/gm)) env[m[1]] = limiter(+m[2], +m[3]);
const worker = (await import(pathToFileURL(CODE + '/worker.js').href)).default;

/* ---- the worker's cron (every 5 minutes) as simulated time passes, one run after another. After a long jump: every hourly slot (:00 cleans up, :30 sweeps) of the last week, then the last hour in full. ---- */
const waiting = new Set(), ctx = { waitUntil(p) { const q = Promise.resolve(p).catch(e => console.error('later work failed:', e.message)).finally(() => waiting.delete(q)); waiting.add(q); }, passThroughOnException() {} };
let cronAt = Math.floor(simNow() / 300e3), busy = false;
const cronRun = async slot => { await worker.scheduled?.({ scheduledTime: slot * 300e3, cron: '*/5 * * * *' }, env, ctx); while (waiting.size) await Promise.allSettled([...waiting]); };
async function crons() {
  if (busy) return; busy = true;
  try {
    const to = Math.floor(simNow() / 300e3); let from = cronAt; if (to <= from) { cronAt = to; return; }
    if (to - from > 12) { const week = Math.max(from + 1, to - 7 * 288); let n = 0; catchingUp = true; for (let k = week; k <= to - 12; k++) if (k % 6 === 0) { await cronRun(k); n++; } console.log(`Jumped ${to - from} cron runs: ran ${n} hourly ones and the last 12`); from = to - 12; }
        for (let k = from + 1; k <= to; k++) await cronRun(k); cronAt = to; stamp();
  } catch (e) { console.error('cron:', e.message); } finally { busy = false; catchingUp = false; }
}
{ const seen = db.prepare('SELECT at FROM _seen').get()?.at; if (seen && simNow() < seen - 60e3) wipe(seen); stamp(); }
setInterval(() => pull().then(async () => { stamp(); await crons(); }, () => { c = null; }), 1000);

const HOSTS = new Set([`127.0.0.1:${PORT}`, `localhost:${PORT}`]), ORIGINS = new Set([`http://127.0.0.1:${BASE + 1}`, `http://localhost:${BASE + 1}`]);
let counts = {};
/** Each browser its own made-up address, so two of them don't share one person's daily limits. A test can name one: x-sim-address: 7. */
const addressOf = req => { const n = +req.headers['x-sim-address']; if (n >= 1 && n <= 254) return `192.0.2.${n}`; let h = 0; for (const ch of req.headers['user-agent'] ?? '') h = (h * 31 + ch.charCodeAt(0)) % 253; return `192.0.2.${h + 1}`; };
createServer(async (req, res) => {
  const origin = req.headers.origin, cors = ORIGINS.has(origin) ? { 'access-control-allow-origin': origin } : {};
  if (!HOSTS.has(req.headers.host) || (origin && !ORIGINS.has(origin))) { res.writeHead(403); return res.end('local only'); }
  try { await pull(); } catch { c = null; res.writeHead(503, cors); return res.end('the simulator clock is not answering'); }
  try {
    if (req.url === '/__counts') { res.writeHead(200, { 'content-type': 'application/json' }); return res.end(JSON.stringify(counts)); }
    const parts = []; for await (const d of req) parts.push(d); const buf = Buffer.concat(parts);
    const headers = new Headers(); for (const [k, v] of Object.entries(req.headers)) if (typeof v === 'string' && k !== 'host') headers.set(k, v); headers.set('cf-connecting-ip', addressOf(req));
    const r = await asked.run(Symbol('request'), () => worker.fetch(new Request(`http://127.0.0.1:${PORT}${req.url}`, { method: req.method, headers, ...(['GET', 'HEAD'].includes(req.method) ? {} : { body: buf }) }), env, ctx));
    const key = `${req.method} ${new URL(req.url, 'http://x').pathname.split('/').slice(0, 2).join('/')} ${r.status}`; counts[key] = (counts[key] ?? 0) + 1;
    res.writeHead(r.status, Object.fromEntries(r.headers)); res.end(req.method === 'HEAD' ? undefined : Buffer.from(await r.arrayBuffer()));
  } catch (e) { console.error(req.method, req.url.split('?')[0], e); res.writeHead(500, cors); res.end('collector error'); }
}).listen(PORT, '127.0.0.1', () => console.log(`Local collector: http://127.0.0.1:${PORT}`));
