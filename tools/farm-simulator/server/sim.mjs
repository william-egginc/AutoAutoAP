/**
 * THE GAME AND THE PRETEND GAME SERVER, 127.0.0.1:4601. Game page at /, the shared clock at /clock, the save at the address the site asks (POST /?url=.../ei/bot_first_contact),
 * and every button as a command: POST /api/act {"do":"buyResearch","id":"comfy_nests","n":"max"}. State is kept in data/ (never in git).
 */
import { createServer } from 'node:http';
import { readFileSync, writeFileSync, readdirSync, mkdirSync, existsSync, renameSync } from 'node:fs';
import { SAVES } from '../paths.mjs';
import { data, backupFromJson, decodeReply, encodeReply, requestedId, colleggtibleTiersOf } from '../build/kit.js';
import { makeRules } from '../core/farm.js';
import { stateFromSave, saveFromState, scrub } from '../core/save.js';
import { makeClock } from '../core/clock.js';
import { farmView } from './view.mjs';

const PORT = +(process.env.SIM_BASE ?? 4601), SITE = PORT + 1, HOME = new URL('..', import.meta.url).pathname, DATA = process.env.SIM_DATA ?? HOME + 'data/';
const FAKE_ID = 'EI1234567890123456', FAKE_NAME = 'SimTester';
mkdirSync(DATA + 'checkpoints', { recursive: true });
let lootTable = null;
const loot = (ship, dur, stars, target) => {
  lootTable ??= JSON.parse(readFileSync(HOME + 'build/loot.json', 'utf8'));
  for (let d = 0; d <= 8; d++) for (const l of [stars - d, stars + d]) { const t = lootTable[`${ship}-${dur}-${l}`], got = t?.[target] ?? t?.[10000]; if (got) return { items: got.map(x => ({ afxId: x[0], afxLevel: x[1], counts: x.slice(2) })) }; }
  return null;
};
const G = makeRules(data, loot);
const clock = makeClock();
let S = null, template = null, open = true, from = '', sync = { mode: 'always', fault: 'none' }, published = null, nextSave = 0, early = false, marks = 0, log = [], welcome = null;
const say = (t, who = 'you') => { log.unshift({ at: clock.now(), t: String(t), who }); log.length = Math.min(log.length, 200); };

const shipPointsOf = b => { const p = {}; for (const m of [...(b.artifactsDb?.missionArchive ?? []), ...(b.artifactsDb?.missionInfos ?? [])]) if (m.status === undefined || m.status >= 10) p[m.ship ?? 0] = (p[m.ship ?? 0] ?? 0) + ([1, 1.4, 1.8, 0][m.durationType ?? 0] ?? 0); return p; };
function loadBackup(raw, label) {
  const b = scrub(raw, FAKE_ID, FAKE_NAME), st = stateFromSave(b, { colleg: colleggtibleTiersOf(b), shipPointsOf });
  template = b; S = st; from = label; open = true; welcome = null; log = []; clock.set(S.at); publish(); nextSave = clock.now() + 30e3; persist(true); say(`Loaded ${label}`);
}
/* ---- running the farm up to now ---- */
function settle() { if (S && open && clock.now() > S.at) G.advanceOpen(S, clock.now()); }
function publish() { published = { at: S.at, save: saveFromState(template, S, G.rates(S)) }; }
function tick() {
  if (!S) return;
  settle();
  if (open && sync.mode === 'real' && clock.now() >= nextSave) { publish(); nextSave = clock.now() + (early ? 100e3 : 180e3); early = false; }
}
function setOpen(v, now = clock.now()) {
  if (!S || v === open) return;
  if (!v) { settle(); open = false; return say('Closed the game'); }
  welcome = G.checkIn(S, now); open = true; nextSave = now + 30e3; early = true; // measured: about 30 s after opening, 100 s later, then every 3 minutes
  say(`Opened the game after ${(welcome.away / 3600).toFixed(1)} h${welcome.siloRanOut ? ', the silos ran out' : ''}`);
}
let dirty = 0;
function persist(force) {
  if (!S || (!force && Date.now() - dirty < 5000)) return; dirty = Date.now();
  const tmp = DATA + 'state.tmp'; writeFileSync(tmp, JSON.stringify(pack())); renameSync(tmp, DATA + 'state.json');
}
const pack = () => ({ marks, S, template, open, from, sync, clock: clock.get(), now: clock.now(), log: log.slice(0, 60), published, nextSave });
function unpack(p) { ({ S, template, open, from, sync, log, published, nextSave } = p); marks = p.marks ?? 0; clock.speed(p.clock.speed > 1 ? 1 : p.clock.speed); clock.set(p.now); welcome = null; }

/* ---- what the game page shows ---- */
const view = () => (!S ? { loaded: false, clock: clock.get(), saves: saveList() }
  : farmView(G, S, { now: clock.now(), clock: clock.get(), open, sync, welcome, savedAt: published?.at, log, from, checkpoints: readdirSync(DATA + 'checkpoints').map(f => f.replace(/\.json$/, '')), saves: saveList() }));
const saveList = () => (existsSync(SAVES) ? readdirSync(SAVES).filter(f => /\.json$/.test(f)).sort().reverse() : []);
const catalog = () => ({ artifacts: data.artifacts.map(a => ({ id: a.id, label: a.label, effect: a.effect, slots: a.slots })), stones: data.stones.map(a => ({ id: a.id, label: a.label, effect: a.effect })) });

/* ---- commands ---- */
const refuse = m => { throw Object.assign(new Error(m), { refused: true }); };
const cmd = {
  act({ do: name, ...a }) {
    if (!S) refuse('Load a save first'); if (!Object.hasOwn(G.actions, name)) refuse(`No such action: ${name}`);
    if (!open && !['edit', 'addArtifact', 'removeItem'].includes(name)) refuse('The game is closed: open it first');
    settle(); const trial = structuredClone(S), said = G.actions[name](trial, a, clock.now()); S = trial; say(said);
    if (name === 'shift' || name === 'prestige') { if (sync.mode === 'real') { publish(); nextSave = clock.now() + 180e3; } }
    persist(true); return { said: String(said), ...(said?.itemId ? { itemId: said.itemId } : {}) };
  },
  app({ open: v }) { if (!S) refuse('Load a save first'); setOpen(!!v); persist(true); return { open, welcome }; },
  /** Jump: `how` "away" closes the game, moves the clock, and checks in; "open" plays through with the game open; "clock" moves only the clock (the game stays as it is). */
  warp({ hours = 0, to, how = 'away' }) {
    const t = to !== undefined ? +to : clock.now() + hours * 3600e3; if (!Number.isFinite(t) || Math.abs(t - clock.now()) > 5 * 366 * 86400e3) refuse('That jump is too far');
    if (t < clock.now()) refuse('Time only goes forward here. Load a checkpoint to go back');
    if (S && how === 'away') { setOpen(false); clock.set(t); setOpen(true, t); } else { if (S && how === 'clock') setOpen(false); clock.set(t); settle(); }
    if (S) persist(true); return { now: clock.now(), welcome };
  },
  speed({ speed }) { clock.speed(speed); return clock.get(); },
  sync({ mode, fault }) { if (mode) { if (!['always', 'real'].includes(mode)) refuse('always or real'); sync.mode = mode; if (S) { settle(); publish(); nextSave = clock.now() + 180e3; } } if (fault) { if (!['none', 'down', 'slow', 'unknown-player', 'garbage'].includes(fault)) refuse('no such fault'); sync.fault = fault; } return sync; },
  /** A numbered note in the log, to line a screen recording up with what happened. */
  mark({ text }) { if (!S) refuse('Load a save first'); marks++; say(`Mark ${marks}${text ? ': ' + String(text).slice(0, 300) : ''}`, 'mark'); persist(true); return { n: marks, mark: marks }; },
  saveNow() { if (!S) refuse('Load a save first'); if (!open) refuse('A closed game cannot save'); settle(); publish(); say('Saved to the pretend server'); return { savedAt: published.at }; },
  load({ file, text }) {
    let b; if (file) { if (!saveList().includes(file)) refuse('No such stored save'); b = backupFromJson(JSON.parse(readFileSync(SAVES + file, 'utf8'))); }
    else { const t = String(text ?? '').trim(); b = t.startsWith('{') ? (j => backupFromJson(j.backup ?? j.rawBackup ?? j))(JSON.parse(t)) : decodeReply(t); }
    if (!b) refuse('That is not a save I can read'); loadBackup(b, file ? file.replace(/\.json$/, '') : 'an uploaded save'); return { from };
  },
  checkpoint({ name, restore }) {
    const n = String(name ?? '').replace(/[^\w .-]/g, '').slice(0, 60).trim(); if (!n || n.startsWith('.')) refuse('Give it a name'); const f = DATA + 'checkpoints/' + n + '.json';
    if (restore) { if (!existsSync(f)) refuse('No such checkpoint'); unpack(JSON.parse(readFileSync(f, 'utf8'))); say(`Back to "${n}"`); persist(true); } else { if (!S) refuse('Load a save first'); settle(); writeFileSync(f, JSON.stringify(pack())); say(`Checkpoint "${n}"`); } return { name: n };
  },
};
/* ---- http ---- */
const body = req => new Promise((ok, bad) => { let s = '', n = 0; req.on('data', d => { n += d.length; if (n > 40e6) { bad(new Error('too big')); req.destroy(); } else s += d; }); req.on('end', () => ok(s)); req.on('error', bad); });
const HOSTS = new Set([`127.0.0.1:${PORT}`, `localhost:${PORT}`]), ORIGINS = new Set([`http://127.0.0.1:${SITE}`, `http://localhost:${SITE}`, `http://127.0.0.1:${PORT}`, `http://localhost:${PORT}`]);
const server = createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x'), origin = req.headers.origin;
  const out = (code, v, type = 'application/json') => { res.writeHead(code, { 'content-type': type, 'cache-control': 'no-store', ...(ORIGINS.has(origin) ? { 'access-control-allow-origin': origin, 'access-control-allow-headers': 'content-type', vary: 'origin' } : {}) }); res.end(typeof v === 'string' ? v : JSON.stringify(v)); };
  try {
    if (!HOSTS.has(req.headers.host) || (origin && !ORIGINS.has(origin))) return out(403, 'local only', 'text/plain');
    if (req.method === 'OPTIONS') return out(204, '');
    if (url.pathname === '/clock') return out(200, clock.get());
    if (url.searchParams.has('url')) {
      const text = await body(req), path = new URL(url.searchParams.get('url')).pathname;
      if (!path.endsWith('/ei/bot_first_contact')) return out(404, 'the pretend server only has saves', 'text/plain');
      if (sync.fault === 'down') return out(502, 'down', 'text/plain'); if (sync.fault === 'garbage') return out(200, 'not a save', 'text/plain');
      if (sync.fault === 'slow') await new Promise(r => setTimeout(r, 20000));
      if (!S) return out(404, 'no farm loaded', 'text/plain'); if (sync.fault === 'unknown-player') return out(404, 'not found', 'text/plain');
      if (sync.mode === 'always' && open) { settle(); publish(); }
      const id = requestedId(new URLSearchParams(text).get('data')?.replace(/ /g, '+') ?? ''); return out(200, encodeReply({ ...published.save, eiUserId: id || FAKE_ID }), 'text/plain');
    }
    if (url.pathname === '/api/state') { tick(); return out(200, view()); }
    if (url.pathname === '/api/phone.png') { const f = DATA + 'link-qr.png'; if (!existsSync(f)) return out(404, 'the phone link is off', 'text/plain'); res.writeHead(200, { 'content-type': 'image/png', 'cache-control': 'no-store' }); return res.end(readFileSync(f)); }
    if (url.pathname === '/api/catalog') return out(200, catalog());
    if (url.pathname === '/api/save.json') { if (!S) return out(404, {}); settle(); return out(200, saveFromState(template, S, G.rates(S))); }
    if (req.method === 'POST' && url.pathname.startsWith('/api/')) {
      const name = url.pathname.slice(5); if (!Object.hasOwn(cmd, name)) return out(404, { error: 'no such command' });
      if (!/^application\/json/.test(req.headers['content-type'] ?? '')) return out(415, { error: 'send JSON' });
      return out(200, { ok: true, ...cmd[name](JSON.parse((await body(req)) || '{}')) });
    }
    if (url.pathname === '/') return out(200, readFileSync(HOME + 'ui/index.html', 'utf8'), 'text/html; charset=utf-8');
    out(404, 'not found', 'text/plain');
  } catch (e) { if (!e.refused) console.error(e); out(e.refused ? 409 : 500, { ok: false, error: e.message }); }
});
if (existsSync(DATA + 'state.json')) try { unpack(JSON.parse(readFileSync(DATA + 'state.json', 'utf8'))); } catch (e) { console.error('Could not read the kept state, starting empty:', e.message); }
setInterval(() => { try { tick(); persist(); } catch (e) { console.error(e); } }, 1000);
server.listen(PORT, '127.0.0.1', () => console.log(`Game and pretend server: http://127.0.0.1:${PORT}`));
