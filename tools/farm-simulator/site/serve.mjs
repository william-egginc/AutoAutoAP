/** THE LOCAL SITE, http://127.0.0.1:4602/ascension-planner/ : site-dist with the simulator's clock put in front of the page and every worker, and headers that block every
 *  address but our own. One exception: the game icons the site always loads, pictures only, from eggincassets.pages.dev. */
import { createServer } from 'node:http'; import { readFileSync, statSync } from 'node:fs'; import { extname, normalize, resolve, sep } from 'node:path'; import { TABLES } from '../paths.mjs'; import { createHash } from 'node:crypto';
const SIM = +(process.env.SIM_BASE ?? 4601), PORT = SIM + 1, HOME = resolve(new URL('..', import.meta.url).pathname), DIST = HOME + '/' + (process.env.SIM_DIST ?? 'site-dist'), BASE = '/ascension-planner/';
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.wasm': 'application/wasm', '.woff2': 'font/woff2', '.ico': 'image/x-icon', '.txt': 'text/plain', '.webmanifest': 'application/manifest+json' };
// The site is built for 4601 and 4603; a second copy on other ports has those addresses rewritten as it is served.
const ports = t => (SIM === 4601 ? t : t.replaceAll('http://127.0.0.1:4601', `http://127.0.0.1:${SIM}`).replaceAll('http://127.0.0.1:4603', `http://127.0.0.1:${SIM + 2}`));
const shim = ports(readFileSync(HOME + '/site/clock-shim.js', 'utf8')), OUR = `http://127.0.0.1:${SIM} http://127.0.0.1:${SIM + 2}`;
const HOSTS = new Set([`127.0.0.1:${PORT}`, `localhost:${PORT}`]), inside = (root, p) => { const f = resolve(root, '.' + normalize('/' + p)); return f === root || f.startsWith(root + sep) ? f : null; };
const csp = html => `default-src 'self'; script-src 'self' 'wasm-unsafe-eval' ${[...html.matchAll(/<script(\s[^>]*)?>([\s\S]*?)<\/script>/gi)].filter(m => !/\ssrc\s*=/i.test(m[1] ?? '') && m[2].trim()).map(m => `'sha256-${createHash('sha256').update(m[2]).digest('base64')}'`).join(' ')}; worker-src 'self'; connect-src 'self' ${OUR}; img-src 'self' data: blob: https://eggincassets.pages.dev; style-src 'self' 'unsafe-inline'; font-src 'self' data:; frame-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'`;
createServer((req, res) => {
  const send = (code, body, type = 'text/plain', extra = {}) => { res.writeHead(code, { 'content-type': type, 'cache-control': 'no-store', ...extra }); res.end(req.method === 'HEAD' ? undefined : body); };
  if (!HOSTS.has(req.headers.host)) return send(403, 'local only'); if (!['GET', 'HEAD'].includes(req.method)) return send(405, 'no');
  let p; try { p = decodeURIComponent(new URL(req.url, 'http://x').pathname); } catch { return send(400, 'bad address'); }
  if (p === '/' || p === BASE.slice(0, -1)) return send(302, '', 'text/plain', { location: BASE });
  if (p === '/__clock.js') return send(200, shim, 'text/javascript'); if (!p.startsWith(BASE)) return send(404, 'not found');
  const rel = p.slice(BASE.length) || 'index.html', table = rel.startsWith('precompute/'), f = table ? inside(TABLES, rel.slice(11)) : inside(DIST, rel);
  let st; try { st = f && statSync(f); } catch { st = null; } if (!st?.isFile()) return send(404, 'not found');
  const type = TYPES[extname(f)] ?? 'application/octet-stream';
  if (type.startsWith('text/html')) { const html = readFileSync(f, 'utf8').replace(/<script[^>]*gc\.zgo\.at[^>]*><\/script>/gi, '').replace(/<head([^>]*)>/i, '<head$1><script src="/__clock.js"></script>'); return send(200, html, type, { 'content-security-policy': csp(html), 'x-frame-options': 'SAMEORIGIN' }); }
  if (extname(f) === '.js' && /worker/i.test(f)) return send(200, shim + '\n' + ports(readFileSync(f, 'utf8')), type, { 'content-security-policy': `default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'self' ${OUR}` });
  if (extname(f) === '.js') return send(200, ports(readFileSync(f, 'utf8')), type);
  send(200, readFileSync(f), type);
}).listen(PORT, '127.0.0.1', () => console.log(`Local site: http://127.0.0.1:${PORT}${BASE}`));
