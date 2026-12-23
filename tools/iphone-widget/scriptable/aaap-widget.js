// Variables used by Scriptable.
// These must be at the very top of the file. Do not edit.
// icon-color: indigo; icon-glyph: calendar-check;

/*
 * AutoAutoAP home-screen widget (Jordan's own iPhone; 19 Dec 2026).
 * Shows what My Runs says is next for each account: Check in, Shift, Prestige.
 *
 *   SMALL widget : one account. Set the widget's Parameter to  Main  or  Alt  (one widget each; stack the two in a Smart Stack to swipe).
 *   MEDIUM widget: both accounts side by side (the Parameter is ignored).
 *
 * It holds the player ID of each account in the Keychain (Jordan's OK, 19 Dec 2026: other widgets already take the ID), never sends it anywhere, and only reads:
 * it works the widget's read code out from the ID (SHA-256, the same maths as the planner and the iOS app, pinned by one shared test vector) and does
 * GET /glance?t=<code>. The planner page sends the numbers while it is open (My Runs, switched on with ?widget=1), so a widget is only as fresh as the last time
 * that page was open: the footer says "as of". Times follow the phone's own format.
 */

// ---- Settings: LIVE (the collector's /glance is live since 19 Dec 2026). To test against the TEST collector, swap which of the two lines is commented. ----
const COLLECTOR = 'https://ascension-chain-collector.williamthe5thc.workers.dev'; // LIVE
// const COLLECTOR = 'https://ascension-chain-collector-test.williamthe5thc.workers.dev'; // TEST
const PLANNER_URL = 'https://egg-beta.williamstest.fyi/'; // what a tap opens
const KEYS = { Main: 'aaap-widget-id-main', Alt: 'aaap-widget-id-alt' }; // the player ID per account (Scriptable's Keychain)
const OLD_AFTER_S = 6 * 3600; // a snapshot older than this is "old" (amber)

// ---- The codes, worked out from the player ID (pure; pinned in src/lib/widgetScript.spec.ts with the planner's shared test vector) ----

const SHA_K = [
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
];

/** SHA-256 of a string as 32 bytes (the text is UTF-8 encoded first; here it is always ASCII). Scriptable has no hash of its own. */
function sha256(text) {
  const utf8 = unescape(encodeURIComponent(text));
  const bytes = [];
  for (let i = 0; i < utf8.length; i++) bytes.push(utf8.charCodeAt(i));
  const bitLen = bytes.length * 8;
  bytes.push(0x80);
  while (bytes.length % 64 !== 56) bytes.push(0);
  const hi = Math.floor(bitLen / 0x100000000);
  const lo = bitLen >>> 0;
  for (const v of [hi, lo]) bytes.push((v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255);
  const H = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
  const rotr = (x, n) => (x >>> n) | (x << (32 - n));
  const w = new Array(64);
  for (let off = 0; off < bytes.length; off += 64) {
    for (let i = 0; i < 16; i++) w[i] = ((bytes[off + 4 * i] << 24) | (bytes[off + 4 * i + 1] << 16) | (bytes[off + 4 * i + 2] << 8) | bytes[off + 4 * i + 3]) | 0;
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) | 0;
    }
    let [a, b, c, d, e, f, g, h] = H;
    for (let i = 0; i < 64; i++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const t1 = (h + S1 + ch + SHA_K[i] + w[i]) | 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const t2 = (S0 + maj) | 0;
      h = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0;
    }
    H[0] = (H[0] + a) | 0; H[1] = (H[1] + b) | 0; H[2] = (H[2] + c) | 0; H[3] = (H[3] + d) | 0;
    H[4] = (H[4] + e) | 0; H[5] = (H[5] + f) | 0; H[6] = (H[6] + g) | 0; H[7] = (H[7] + h) | 0;
  }
  const out = [];
  for (const v of H) out.push((v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255);
  return out;
}

const hex = bytes => bytes.map(b => (b < 16 ? '0' : '') + b.toString(16)).join('');
const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
/** The first 22 base64url characters of SHA-256 of a text (the collector's code shape). */
function code22(text) {
  const b = sha256(text);
  let out = '';
  for (let i = 0; i < b.length; i += 3) {
    const n = (b[i] << 16) | ((b[i + 1] || 0) << 8) | (b[i + 2] || 0);
    out += B64[(n >> 18) & 63] + B64[(n >> 12) & 63] + B64[(n >> 6) & 63] + B64[n & 63];
  }
  return out.slice(0, 22);
}

/** A player ID as typed or pasted: trimmed and upper-cased, and only if it is exactly "EI" and 16 digits. Null otherwise. */
function normalizedPlayerId(text) {
  const t = String(text === undefined || text === null ? '' : text).trim().toUpperCase();
  return /^EI[0-9]{16}$/.test(t) ? t : null;
}
/** k: lowercase hex SHA-256("aaap-follow-v1:" + the ID), as the planner's followKey. */
const accountKey = id => hex(sha256('aaap-follow-v1:' + String(id).trim().toUpperCase()));
const readCode = k => code22('aaap-glance-read-v1:' + k);
const writeCode = k => code22('aaap-glance-write-v1:' + k);
/** An ID shown masked: "EI", twelve dots, the last four digits. Never the full ID. */
const maskedPlayerId = id => 'EI' + '\u2022'.repeat(12) + String(id).slice(-4);

// ---- Words and times (pure; pinned in src/lib/widgetScript.spec.ts) ----

const pad = n => (n < 10 ? '0' + n : '' + n);
const sameDay = (a, b) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();

/**
 * A time with its day: "Today 3:08 PM", "Tomorrow 9:00 AM", another day this year "Dec 21, 3:15 PM", another year "Jan 3, 2028, 3:15 PM". The phone's own
 * formats. `dayWords` false leaves out "Today" and "Tomorrow" ("due 3:08 PM"); `yesterday` true adds "Yesterday" (the footer's "as of").
 */
function whenWords(atSec, nowSec, locale, dayWords, yesterday) {
  if (dayWords === undefined) dayWords = true;
  const d = new Date(atSec * 1000);
  const n = new Date(nowSec * 1000);
  const time = d.toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit' });
  if (sameDay(d, n)) return dayWords ? 'Today ' + time : time;
  if (dayWords && sameDay(d, new Date(n.getFullYear(), n.getMonth(), n.getDate() + 1))) return 'Tomorrow ' + time;
  if (yesterday && sameDay(d, new Date(n.getFullYear(), n.getMonth(), n.getDate() - 1))) return 'Yesterday ' + time;
  const opts = d.getFullYear() === n.getFullYear() ? { month: 'short', day: 'numeric' } : { month: 'short', day: 'numeric', year: 'numeric' };
  return d.toLocaleDateString(locale, opts) + ', ' + time;
}

/** "in 2 weeks 3 days", "in 2 days 5 hours", "in 5 hours 12 minutes", "in 33 minutes": the top two non-zero units; minutes the smallest, never below one. */
function countdownWords(seconds) {
  let rest = Math.max(1, Math.floor(seconds / 60));
  const parts = [];
  for (const [size, one, many] of [[10080, 'week', 'weeks'], [1440, 'day', 'days'], [60, 'hour', 'hours'], [1, 'minute', 'minutes']]) {
    const n = Math.floor(rest / size);
    rest %= size;
    if (n > 0) parts.push(n + ' ' + (n === 1 ? one : many));
    if (parts.length === 2) break;
  }
  return 'in ' + parts.join(' ');
}

/** The bar: p0 at the snapshot's time, linearly to full at the shift's time; never below p0, never past 1. */
function barFill(p0, snapAtSec, shiftAt, nowSec) {
  const start = Math.min(1, Math.max(0, p0));
  if (!(shiftAt > snapAtSec)) return nowSec >= shiftAt ? 1 : start;
  const f = Math.min(1, Math.max(0, (nowSec - snapAtSec) / (shiftAt - snapAtSec)));
  return start + (1 - start) * f;
}

/** The footer: "as of Today 2:25 PM" ("Yesterday ...", else a date), ", old" over 6 hours. */
function footerWords(snapAtMs, nowSec, locale) {
  const old = nowSec - Math.floor(snapAtMs / 1000) > OLD_AFTER_S;
  return { text: 'as of ' + whenWords(snapAtMs / 1000, nowSec, locale, true, true) + (old ? ', old' : ''), old };
}

/**
 * One account's column: { title, when, countdown, now, progress }, or null when the snapshot has no shift. Before the time: the day word, the
 * countdown and the bar (null without p0). From the time on: "Shift to Humility now" (bold) with "due 3:08 PM", no countdown, the bar full.
 */
function shiftView(v, nowSec, locale) {
  if (!v || typeof v.at !== 'number' || !v.shift || typeof v.shift.at !== 'number') return null;
  const s = v.shift;
  const base = s.egg ? 'Shift to ' + s.egg : 'Shift';
  const hasP0 = typeof v.p0 === 'number' && Number.isFinite(v.p0);
  if (s.at > nowSec) {
    return { title: base, when: whenWords(s.at, nowSec, locale), countdown: countdownWords(s.at - nowSec), now: false, progress: hasP0 ? barFill(v.p0, v.at / 1000, s.at, nowSec) : null };
  }
  return { title: base + ' now', when: 'due ' + whenWords(s.at, nowSec, locale, false), countdown: null, now: true, progress: hasP0 ? 1 : null };
}

/** The header: the nickname when the snapshot has a plain one (1-20 of A-Za-z0-9 space _ -, nothing ID-shaped, checked again here), else Main or Alt. */
function headerName(v, fallback) {
  const n = v && v.name;
  if (typeof n !== 'string' || n !== n.trim() || !/^[A-Za-z0-9 _-]{1,20}$/.test(n) || /EI\d{16}|\d{16}/i.test(n)) return fallback;
  return n;
}

/** The soonest moment after now when the picture changes by itself: the shift's time (it flips to "now"), the next minute in the last hour before it, else 15 minutes, or the next midnight. */
function nextChangeAt(v, nowSec) {
  const n = new Date(nowSec * 1000);
  const t = [new Date(n.getFullYear(), n.getMonth(), n.getDate() + 1).getTime() / 1000, nowSec + 900];
  if (v && v.shift && typeof v.shift.at === 'number' && v.shift.at > nowSec) {
    t.push(v.shift.at);
    if (v.shift.at - nowSec <= 3600) t.push(nowSec + 60);
  }
  return Math.min.apply(null, t);
}

const NO_DATA_WORDS = 'No data yet. Tap to open the planner.';
const NO_ID_WORDS = 'No player ID yet. Run the script in Scriptable to add one.';
const NO_SHIFT_WORDS = 'No shift ahead.';

if (typeof module !== 'undefined') module.exports = { sha256, accountKey, readCode, writeCode, normalizedPlayerId, maskedPlayerId, headerName, whenWords, countdownWords, barFill, footerWords, shiftView, nextChangeAt, NO_DATA_WORDS, NO_ID_WORDS, NO_SHIFT_WORDS, OLD_AFTER_S };

// ---- Scriptable side (runs only on the phone) ----
if (typeof Keychain !== 'undefined') (async () => {
  const GREY = Color.dynamic(new Color('#6B7280'), new Color('#9CA3AF'));
  const AMBER = Color.dynamic(new Color('#B45309'), new Color('#F59E0B'));
  const LABEL = Color.dynamic(new Color('#000000'), new Color('#FFFFFF'));

  const nowSec = () => Math.floor(Date.now() / 1000);
  const phoneLocale = () => Device.locale().replace('_', '-');

  const playerId = who => (Keychain.contains(KEYS[who]) ? normalizedPlayerId(Keychain.get(KEYS[who])) || '' : '');

  async function askIds() {
    for (const who of ['Main', 'Alt']) {
      const a = new Alert();
      a.title = who + ' player ID';
      a.message = 'Type or paste the player ID for the ' + who + ' account. It stays in this phone\u2019s Keychain and is never sent anywhere. Leave empty to keep what is saved.' + (playerId(who) ? ' Saved: ' + maskedPlayerId(playerId(who)) : '');
      a.addSecureTextField('EI and 16 digits', '');
      a.addAction('Save');
      a.addDestructiveAction('Remove');
      a.addCancelAction('Skip');
      const i = await a.present();
      if (i === 0) {
        const raw = a.textFieldValue(0).trim();
        const id = normalizedPlayerId(raw);
        if (id) Keychain.set(KEYS[who], id);
        else if (raw) {
          const e = new Alert();
          e.title = 'Not a player ID';
          e.message = 'It starts with EI and has 16 digits.';
          e.addAction('OK');
          await e.present();
        }
      }
      if (i === 1 && Keychain.contains(KEYS[who])) Keychain.remove(KEYS[who]);
    }
  }

  const cachePath = who => FileManager.local().joinPath(FileManager.local().documentsDirectory(), 'aaap-widget-' + who.toLowerCase() + '.json');

  async function load(who) {
    const id = playerId(who);
    if (!id) return { who, state: 'nocode' };
    const t = readCode(accountKey(id));
    try {
      const r = new Request(COLLECTOR + '/glance?t=' + encodeURIComponent(t));
      r.timeoutInterval = 15;
      const j = await r.loadJSON();
      if (r.response && r.response.statusCode === 200 && j && j.v) {
        FileManager.local().writeString(cachePath(who), JSON.stringify(j.v));
        return { who, state: 'ok', v: j.v };
      }
      if (r.response && r.response.statusCode === 404) return { who, state: 'nodata' };
    } catch (e) {
      // offline: fall through to the last good copy
    }
    try {
      const fm = FileManager.local();
      if (fm.fileExists(cachePath(who))) return { who, state: 'ok', v: JSON.parse(fm.readString(cachePath(who))) };
    } catch (e) {
      // none
    }
    return { who, state: 'nodata' };
  }

  function text(stack, s, size, bold, color) {
    const t = stack.addText(s);
    t.font = bold ? Font.boldSystemFont(size) : Font.systemFont(size);
    t.textColor = color || LABEL;
    t.lineLimit = 1;
    t.minimumScaleFactor = 0.6;
    return t;
  }

  /** The bar as an image: a grey track and a system-colour fill. */
  function barImage(value) {
    const dc = new DrawContext();
    dc.size = new Size(300, 14);
    dc.opaque = false;
    dc.respectScreenScale = true;
    dc.setFillColor(new Color('#9CA3AF', 0.35));
    dc.fillPath((() => { const p = new Path(); p.addRoundedRect(new Rect(0, 3, 300, 8), 4, 4); return p; })());
    dc.setFillColor(LABEL);
    dc.fillPath((() => { const p = new Path(); p.addRoundedRect(new Rect(0, 3, Math.max(8, 300 * Math.min(1, Math.max(0, value))), 8), 4, 4); return p; })());
    return dc.getImage();
  }

  /** One account's column (Jordan's layout): the account and the countdown, the title, when, the bar, the footer. */
  function column(stack, acct) {
    const loc = phoneLocale();
    const n = nowSec();
    const s = stack.addStack();
    s.layoutVertically();
    s.spacing = 3;
    const v = acct.state === 'ok' ? shiftView(acct.v, n, loc) : null;
    const head = s.addStack();
    head.centerAlignContent();
    text(head, acct.state === 'ok' ? headerName(acct.v, acct.who) : acct.who, 13, true);
    if (acct.state !== 'ok') {
      const t = text(s, acct.state === 'nocode' ? NO_ID_WORDS : NO_DATA_WORDS, 12, false, GREY);
      t.lineLimit = 3;
      return;
    }
    if (v && v.countdown) {
      head.addSpacer();
      text(head, v.countdown, 11, false, GREY);
    }
    if (v) {
      text(s, v.title, 15, true);
      text(s, v.when, 13, false, v.now ? GREY : LABEL);
      if (v.progress !== null) {
        const img = s.addImage(barImage(v.progress));
        img.imageSize = new Size(120, 6);
      }
    } else {
      const t = text(s, NO_SHIFT_WORDS, 12, false, GREY);
      t.lineLimit = 2;
    }
    s.addSpacer();
    const f = footerWords(acct.v.at, n, loc);
    text(s, f.text, 10, false, f.old ? AMBER : GREY);
  }

  /** Ask iOS to redraw at the next moment this account's picture changes (a time passes, midnight), if that is before the 15-minute default. */
  function soon(w, acct) {
    if (acct.state !== 'ok') return;
    const at = new Date((nextChangeAt(acct.v, nowSec()) + 1) * 1000);
    if (at > new Date() && at < w.refreshAfterDate) w.refreshAfterDate = at;
  }

  async function build() {
    const w = new ListWidget();
    w.url = PLANNER_URL;
    w.refreshAfterDate = new Date(Date.now() + 15 * 60 * 1000); // lowered below to the next moment a time passes
    w.setPadding(10, 12, 10, 12);
    if (config.widgetFamily === 'small' || (!config.widgetFamily && args.widgetParameter)) {
      const who = String(args.widgetParameter || 'Main').trim().toLowerCase() === 'alt' ? 'Alt' : 'Main';
      const a = await load(who);
      soon(w, a);
      column(w, a);
    } else {
      const row = w.addStack();
      row.spacing = 14;
      const both = await Promise.all([load('Main'), load('Alt')]);
      for (const a of both) {
        soon(w, a);
        const c = row.addStack();
        c.size = new Size(0, 0);
        column(c, a);
      }
    }
    return w;
  }

  if (config.runsInWidget) {
    Script.setWidget(await build());
  } else {
    const m = new Alert();
    m.title = 'AutoAutoAP widget';
    m.message = 'Main: ' + (playerId('Main') ? maskedPlayerId(playerId('Main')) : 'no player ID') + '. Alt: ' + (playerId('Alt') ? maskedPlayerId(playerId('Alt')) : 'no player ID') + '.';
    m.addAction('Set or remove player IDs');
    m.addAction('Preview small (Main)');
    m.addAction('Preview small (Alt)');
    m.addAction('Preview medium');
    m.addCancelAction('Close');
    const i = await m.present();
    if (i === 0) await askIds();
    if (i === 1 || i === 2) {
      args.widgetParameter = i === 1 ? 'Main' : 'Alt';
      config.widgetFamily = 'small';
      await (await build()).presentSmall();
    }
    if (i === 3) {
      config.widgetFamily = 'medium';
      await (await build()).presentMedium();
    }
  }
  Script.complete();
})();
