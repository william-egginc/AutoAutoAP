/**
 * THE SIMULATOR'S OWN RULES. Written from the game expert's note (RULES.md), not from the planner's
 * calculation code: only price and effect LISTS are shared (kit). Where the planner and the game differ, this follows the game.
 * Times are ms since 1970; rates are per second. No clock in here: every function is told the time.
 */
import { nextFlip, scheduled } from './events.js';

export const EGGS = ['curiosity', 'integrity', 'humility', 'resilience', 'kindness'];
export const FIRST_EGG_ID = 50;
const PLACE = { research: 0, hab: 1, artifact: 2, ship: 2, silo: 3, vehicle: 4 };
const HAB_NONE = 19;
const clone = x => structuredClone(x);
const sum = a => a.reduce((x, y) => x + y, 0);

export function makeRules(data, loot = () => null, random = Math.random) {
  const R = Object.fromEntries(data.researches.map(r => [r.id, r]));
  const common = data.researches.filter(r => r.type === 'common');
  const has = (r, c) => r.categories.split(',').includes(c);
  const lv = (s, id) => s.research[id] ?? 0;
  const ep = (s, id) => s.epic[id] ?? 0;
  const effect = (r, l) => (r.levels_compound === 'multiplicative' ? r.per_level ** Math.min(l, r.levels) : 1 + r.per_level * Math.min(l, r.levels));
  const product = (s, cat, skip = []) => common.filter(r => has(r, cat) && !skip.includes(r.id)).reduce((m, r) => m * effect(r, lv(s, r.id)), 1);
  const artById = Object.fromEntries(data.artifacts.map(a => [a.id, a]));
  const stoneById = Object.fromEntries(data.stones.map(a => [a.id, a]));
  const tierOf = spec => data.tiers.find(t => t.afxId === (spec?.name ?? 0) && t.level === (spec?.level ?? 0));

  /* ---- bonuses ---- */
  function artifactFactor(s, target) {
    let m = 1;
    for (const id of s.slots.slice(0, s.pro ? 4 : 2)) {
      const item = id && s.items.find(i => i.itemId === id);
      if (!item) continue;
      const t = tierOf(item.artifact.spec), a = t && artById[`${t.family}-${t.tier}-${item.artifact.spec.rarity ?? 0}`];
      if (a?.effectTarget === target) m *= 1 + a.effectDelta;
      for (const st of item.artifact.stones ?? []) {
        const q = tierOf(st), o = q && stoneById[`${q.family}-${q.tier}`];
        if (o?.effectTarget === target) m *= 1 + o.effectDelta;
      }
    }
    return m;
  }
  const colleg = (s, dim) => data.colleggtibles.filter(c => c.dimension === dim).reduce((m, c) => m * (s.colleg[c.id] >= 0 ? c.tierValues[s.colleg[c.id]] : 1), 1);
  const eventOn = (s, kind, ms) => (s.events[kind] === 'on' ? true : s.events[kind] === 'off' ? false : scheduled(kind, ms));
  const claimed = s => sum(s.claimed);
  const passed = eggs => { let n = 0; while (n < data.teBreakpoints.length && eggs >= data.teBreakpoints[n]) n++; return n; };
  const pending = s => s.delivered.map((d, i) => Math.max(0, passed(d) - s.claimed[i]));

  /* ---- rates ---- */
  function rates(s) {
    const te = 1.1 ** claimed(s);
    const habUni = ['hab_capacity1', 'microlux', 'grav_plating'].reduce((m, id) => m * effect(R[id], lv(s, id)), 1) * colleg(s, 'habCap') * artifactFactor(s, 'hab capacity');
    const portal = effect(R.wormhole_dampening, lv(s, 'wormhole_dampening'));
    const habSpace = s.habs.map(h => (h === null ? 0 : Math.ceil(data.habs[h].space * habUni * (h >= 17 ? portal : 1))));
    const perHab = common.filter(r => has(r, 'internal_hatchery_rate')).reduce((n, r) => n + r.per_level * lv(s, r.id), 0);
    const perMinute = perHab * 4 * te * (1 + 0.05 * ep(s, 'epic_internal_incubators')) * colleg(s, 'ihr') * artifactFactor(s, 'internal hatchery rate');
    const hatchOnline = Math.max(500, perMinute) / 60;
    const hatchAway = Math.max(500, perMinute * (1 + 0.1 * ep(s, 'int_hatch_calm'))) / 60;
    const layEach = (2 / 60) * product(s, 'egg_laying_rate') * (1 + 0.05 * ep(s, 'epic_egg_laying')) * colleg(s, 'elr') * artifactFactor(s, 'egg laying rate');
    const shipUni = product(s, 'shipping_capacity', ['hover_upgrades', 'hyper_portalling']) * (1 + 0.05 * ep(s, 'transportation_lobbyist')) * colleg(s, 'shippingCap') * artifactFactor(s, 'shipping rate');
    const hover = effect(R.hover_upgrades, lv(s, 'hover_upgrades')), loop = effect(R.hyper_portalling, lv(s, 'hyper_portalling'));
    const shipping = s.vehicles.reduce((n, v) => n + (v.id === null ? 0 : data.vehicles[v.id].perSecond * (v.id === 11 ? v.cars * loop : 1) * (v.id >= 9 ? hover : 1) * shipUni), 0);
    const eggValue = product(s, 'egg_value') * artifactFactor(s, 'egg value');
    const online = eggValue * te * colleg(s, 'earnings') * (s.doubler ? 2 : 1);
    const awayFactor = colleg(s, 'awayEarnings') * artifactFactor(s, 'away earnings') * (s.pro ? 1 : 0.5);
    return {
      habSpace, habTotal: sum(habSpace), hatchOnline, hatchAway, layEach, shipping, eggValue, perEggOnline: online, awayFactor,
      siloSeconds: s.silos * (60 + 6 * ep(s, 'silo_capacity')) * 60,
      fleet: 4 + common.filter(r => has(r, 'fleet_size') && r.id !== 'micro_coupling').reduce((n, r) => n + lv(s, r.id), 0),
      train: 5 + lv(s, 'micro_coupling'),
      tank: data.tankSizes[Math.min(7, Math.max(0, s.tankLevel))],
    };
  }

  /* ---- time ---- */
  /** Run the farm for `secs` at steady rates; `perEgg` is what one delivered egg pays. Exact: split wherever a rate changes. */
  function run(s, secs, r, hatch, perEgg) {
    let left = secs, delivered = 0, laidAll = 0;
    for (let guard = 0; left > 1e-9 && guard < 20; guard++) {
      const share = s.filling ? s.share : 0;
      const room = share > 0 ? Math.min(s.limits[s.egg] * r.tank - s.fuel[s.egg], r.tank - sum(s.fuel)) : 0;
      const f = room > 1e-6 ? share : 0;
      const grow = s.pop < r.habTotal ? hatch : 0, avail = r.layEach * (1 - f);
      const cuts = [left];
      if (grow > 0) {
        cuts.push((r.habTotal - s.pop) / grow);
        if (avail > 0 && avail * s.pop < r.shipping) cuts.push((r.shipping / avail - s.pop) / grow);
      }
      if (f > 0 && r.layEach > 0) {
        const a = (f * r.layEach * grow) / 2, b = f * r.layEach * s.pop;
        cuts.push(a > 0 ? (-b + Math.sqrt(b * b + 4 * a * room)) / (2 * a) : b > 0 ? room / b : Infinity);
      }
      const dt = Math.max(1e-9, Math.min(...cuts.filter(x => x > 1e-9)));
      const laid = r.layEach * (s.pop + (grow * dt) / 2) * dt;
      const limited = avail * (s.pop + (grow * dt) / 2) >= r.shipping;
      const out = limited ? r.shipping * dt : laid * (1 - f);
      if (f > 0) s.fuel[s.egg] = Math.min(s.fuel[s.egg] + laid * f, s.fuel[s.egg] + room);
      s.pop = Math.min(r.habTotal, s.pop + grow * dt);
      delivered += out; laidAll += laid; left -= dt;
    }
    s.delivered[s.egg] += delivered;
    s.farmEggs += delivered;
    const cash = delivered * perEgg;
    s.cash += cash; s.cashEarned += cash;
    return { delivered, laid: laidAll, cash };
  }
  /** The app is open: earnings follow the 2x event as it starts and ends. */
  function advanceOpen(s, to) {
    const got = { delivered: 0, laid: 0, cash: 0 };
    while (s.at < to) {
      const end = s.events.boost === 'auto' ? Math.min(to, nextFlip('boost', s.at)) : to;
      const r = rates(s);
      const x = run(s, (end - s.at) / 1000, r, r.hatchOnline, r.perEggOnline * (eventOn(s, 'boost', s.at) ? 2 : 1));
      for (const k in got) got[k] += x[k];
      s.at = end;
    }
    return got;
  }
  /** Back after being closed: the silos cap it, and the event at check-in counts for the whole stretch. Under a minute away pays as if open. */
  function checkIn(s, now) {
    const away = Math.max(0, (now - s.at) / 1000), r = rates(s), secs = Math.min(away, r.siloSeconds), short = away < 60;
    const x = run(s, secs, r, short ? r.hatchOnline : r.hatchAway, r.perEggOnline * (short ? 1 : r.awayFactor) * (eventOn(s, 'boost', now) ? 2 : 1));
    s.at = Math.max(s.at, now);
    return { ...x, away, counted: secs, siloRanOut: away > r.siloSeconds };
  }

  /* ---- prices ---- */
  const price = {
    research: (s, id, ms, level = lv(s, id)) => (level >= R[id].levels ? Infinity
      : Math.ceil(R[id].virtue_prices[level] * (1 - 0.05 * ep(s, 'cheaper_research')) * colleg(s, 'researchCost') * artifactFactor(s, 'research cost') * (eventOn(s, 'sale', ms) ? 0.3 : 1))),
    hab: (s, id) => Math.floor(data.habs[id].cost[Math.min(3, s.habs.filter(h => h === id).length)] * (1 - 0.05 * ep(s, 'cheaper_contractors')) * colleg(s, 'habCost') * (s.events.habSale === 'on' ? 0.2 : 1)),
    vehicle: (s, id) => Math.floor(data.vehicles[id].cost[Math.min(16, s.vehicles.filter(v => v.id === id).length)] * (1 - 0.05 * ep(s, 'bust_unions')) * colleg(s, 'vehicleCost') * (s.events.vehicleSale === 'on' ? 0.25 : 1)),
    car: (s, cars) => Math.floor((data.trainCarCosts[cars] ?? Infinity) * (1 - 0.05 * ep(s, 'bust_unions')) * colleg(s, 'vehicleCost') * (s.events.vehicleSale === 'on' ? 0.25 : 1)),
    silo: s => (s.silos >= (s.pro ? 10 : 2) ? Infinity : 1e8 * s.silos ** (3 * s.silos + 15)),
    shift: s => { const b = s.soulEggs * (0.02 * (s.shifts / 120) ** 3 + 0.0001); return 1e11 + 0.6 * b + (0.4 * b) ** 0.9; },
  };
  const boughtUpTo = (s, tier) => common.filter(r => r.tier <= tier).reduce((n, r) => n + lv(s, r.id), 0);
  const tierOpen = (s, tier) => boughtUpTo(s, tier - 1) >= data.tierUnlock[tier - 1];
  const starsOf = (s, ship) => {
    const th = data.missions.find(m => m.ship === ship && m.duration !== 3).thresholds;
    let n = 0; while (n + 1 < th.length && (s.shipPoints[ship] ?? 0) + 1e-9 >= th[n + 1]) n++; return n;
  };

  /* ---- actions: each checks the game's rules, changes the state, and says what happened; a refusal throws ---- */
  const no = m => { throw Object.assign(new Error(m), { refused: true }); };
  const here = (s, what) => { if (s.strict && s.egg !== PLACE[what]) no(`Only on ${EGGS[PLACE[what]]}`); };
  const pay = (s, cost) => { if (s.freeBuys) return; if (cost > s.cash) no('Not enough cash'); s.cash -= cost; s.cashSpent += cost; };
  const refuseGrow = (s, before) => { const cap = rates(s).habTotal; if (s.pop > cap) { Object.assign(s, before); no('Chickens would not fit: this item is holding hab space in use'); } };

  const actions = {
    buyResearch(s, { id, n = 1 }, now) {
      here(s, 'research');
      const r = R[id]; if (!r || r.type !== 'common') no('No such research');
      if (!tierOpen(s, r.tier)) no(`Tier ${r.tier} is locked`);
      if (lv(s, id) >= r.levels) no('Already at the top level');
      let got = 0; const want = n === 'max' ? Infinity : n;
      while (got < want && lv(s, id) < r.levels) {
        const c = price.research(s, id, now);
        if (!s.freeBuys && c > s.cash) { if (!got) no('Not enough cash'); break; }
        pay(s, c); s.research[id] = lv(s, id) + 1; got++;
      }
      return `${r.name}: +${got}, now ${lv(s, id)} of ${r.levels}`;
    },
    /** Every affordable level, cheapest first (a quick way through a build-up). */
    buyCheapest(s, { n = Infinity, tier = 13 }, now) {
      here(s, 'research');
      let got = 0;
      while (got < n) {
        const next = common.filter(r => r.tier <= tier && lv(s, r.id) < r.levels && tierOpen(s, r.tier)).map(r => ({ id: r.id, c: price.research(s, r.id, now) })).sort((a, b) => a.c - b.c)[0];
        if (!next || (!s.freeBuys && next.c > s.cash)) break;
        pay(s, next.c); s.research[next.id] = lv(s, next.id) + 1; got++;
      }
      if (!got) no('Nothing affordable');
      return `Bought ${got} research levels, cheapest first`;
    },
    buyHab(s, { slot, id }) {
      here(s, 'hab');
      if (!(slot >= 0 && slot < 4)) no('No such lot');
      const cur = s.habs[slot];
      if (id === 'max') {
        let best = null;
        for (let h = 18; h > (cur ?? -1); h--) if (s.freeBuys || price.hab(s, h) <= s.cash) { best = h; break; }
        if (best === null) no('Nothing better is affordable'); id = best;
      }
      if (!(id >= 0 && id <= 18) || (cur !== null && id <= cur)) no('That is not an upgrade');
      pay(s, price.hab(s, id)); s.habs[slot] = id;
      return `Lot ${slot + 1}: ${data.habs[id].name}`;
    },
    buyVehicle(s, { slot, id }) {
      here(s, 'vehicle');
      const r = rates(s); while (s.vehicles.length < r.fleet) s.vehicles.push({ id: null, cars: 1 });
      if (!(slot >= 0 && slot < r.fleet)) no('No such spot in the depot');
      const cur = s.vehicles[slot].id;
      if (id === 'max') {
        let best = null;
        for (let v = 11; v > (cur ?? -1); v--) if (s.freeBuys || price.vehicle(s, v) <= s.cash) { best = v; break; }
        if (best === null) no('Nothing better is affordable'); id = best;
      }
      if (!(id >= 0 && id <= 11) || (cur !== null && id <= cur)) no('That is not an upgrade');
      pay(s, price.vehicle(s, id)); s.vehicles[slot] = { id, cars: 1 };
      return `Spot ${slot + 1}: ${data.vehicles[id].name}`;
    },
    buyCar(s, { slot, n = 1 }) {
      here(s, 'vehicle');
      const v = s.vehicles[slot]; if (v?.id !== 11) no('Not a train');
      const max = rates(s).train; if (v.cars >= max) no(`The train is at its longest (${max})`);
      let got = 0;
      while (v.cars < max && got < (n === 'max' ? 99 : n)) { const c = price.car(s, v.cars); if (!s.freeBuys && c > s.cash) { if (!got) no('Not enough cash'); break; } pay(s, c); v.cars++; got++; }
      return `Spot ${slot + 1}: ${v.cars} cars`;
    },
    buySilo(s) { here(s, 'silo'); const c = price.silo(s); if (c === Infinity) no('No more silos'); pay(s, c); s.silos++; return `${s.silos} silos`; },
    shift(s, { egg }) {
      const e = EGGS.indexOf(egg); if (e < 0) no('No such egg'); if (e === s.egg) no('Already on that egg');
      const c = price.shift(s); if (c > s.soulEggs) no('Not enough Soul Eggs');
      s.soulEggs -= c; s.shifts++; s.egg = e; s.pop = 0; s.cash = 0; s.cashEarned = 0; s.cashSpent = 0;
      return `Shifted to ${egg}`;
    },
    prestige(s, { egg = 'curiosity' }) {
      const e = EGGS.indexOf(egg); if (e < 0) no('No such egg');
      const p = pending(s), got = sum(p); s.claimed = s.claimed.map((c, i) => c + p[i]);
      Object.assign(s, { egg: e, pop: 0, cash: 0, cashEarned: 0, cashSpent: 0, farmEggs: 0, research: {}, habs: [0, null, null, null], vehicles: [{ id: 0, cars: 1 }], silos: 1 });
      return `Prestiged: ${got} Truth Eggs claimed, ${claimed(s)} in all`;
    },
    equip(s, { slot, itemId }) {
      here(s, 'artifact');
      if (!(slot >= 0 && slot < (s.pro ? 4 : 2))) no('No such slot');
      const before = { slots: [...s.slots] };
      if (itemId) {
        const item = s.items.find(i => i.itemId === itemId); if (!item) no('Not in the inventory');
        const fam = tierOf(item.artifact.spec)?.family;
        s.slots.forEach((id, i) => { const o = id && s.items.find(x => x.itemId === id); if (i !== slot && o && tierOf(o.artifact.spec)?.family === fam) no('Only one of each kind'); });
      }
      s.slots[slot] = itemId || null; refuseGrow(s, before);
      return itemId ? 'Equipped' : 'Slot emptied';
    },
    setTank(s, { filling, share, limits, level }) {
      if (filling !== undefined) s.filling = !!filling;
      if (share !== undefined) s.share = Math.min(1, Math.max(0, +share));
      if (limits) s.limits = s.limits.map((x, i) => (limits[i] === undefined ? x : Math.min(1, Math.max(0, +limits[i]))));
      if (level !== undefined) s.tankLevel = Math.min(7, Math.max(0, level | 0));
      return 'Fuel tank set';
    },
    launch(s, { ship, duration, target = 10000 }, now) {
      here(s, 'ship');
      const m = data.missions.find(x => x.ship === ship && x.duration === duration); if (!m) no('No such ship');
      if (s.missions.length >= (s.pro ? 3 : 1)) no('Every ship slot is in use');
      const fuel = m.fuels.map(f => ({ e: f.egg - FIRST_EGG_ID, amount: f.amount }));
      for (const f of fuel) if (f.e !== 2 && s.fuel[f.e] < f.amount) no(`Not enough ${EGGS[f.e]} in the tank`);
      const need = fuel.find(f => f.e === 2)?.amount ?? 0, r = rates(s), lay = r.layEach * s.pop;
      if (need > 0 && lay <= 0) no('No chickens laying Humility eggs for the fuel');
      const wait = need > 0 ? need / lay : 0;
      if (wait > 86400) no('This farm lays too slowly to fuel that ship within a day');
      pay(s, m.gems); for (const f of fuel) if (f.e !== 2) s.fuel[f.e] -= f.amount;
      const stars = starsOf(s, ship), secs = m.seconds * (m.ftl ? 1 - 0.01 * ep(s, 'afx_mission_time') : 1);
      const at = now + wait * 1000;
      s.missions.push({ key: `sim-${ship}-${duration}-${Math.round(at)}-${s.missions.length}`, ship, duration, stars, target, launched: at, lands: at + secs * 1000,
        seconds: secs, capacity: Math.floor((m.capacity + m.capacityBump * stars) * (1 + 0.05 * ep(s, 'afx_mission_capacity')) * (s.events.capacity === 'on' ? 2 : 1)) });
      s.shipPoints[ship] = (s.shipPoints[ship] ?? 0) + [1, 1.4, 1.8, 0][duration];
      return `${m.shipName}, ${m.durationName} launched`;
    },
    collect(s, { key }, now) {
      here(s, 'ship');
      const done = s.missions.filter(m => (key ? m.key === key : m.lands <= now)); if (!done.length || done.some(m => m.lands > now)) no('Nothing has landed');
      const found = {};
      for (const m of done) {
        for (const d of roll(m)) { addItem(s, d); const t = tierOf(d), n = t ? `${t.name} T${t.tier}${['', ' rare', ' epic', ' legendary'][d.rarity]}` : 'item'; found[n] = (found[n] ?? 0) + 1; }
        s.missions.splice(s.missions.indexOf(m), 1);
      }
      s.lastLoot = found;
      return `${done.length} ship${done.length > 1 ? 's' : ''} collected, ${sum(Object.values(found))} items`;
    },
    /* ---- edits: not in the game, for setting up a test ---- */
    edit(s, x) {
      for (const k of ['pop', 'cash', 'silos', 'soulEggs', 'shifts', 'tankLevel']) if (x[k] !== undefined) s[k] = Math.max(0, +x[k]);
      for (const k of ['pro', 'doubler', 'strict', 'freeBuys']) if (x[k] !== undefined) s[k] = !!x[k];
      if (x.claimed) for (const [i, v] of Object.entries(x.claimed)) { s.claimed[i] = Math.min(98, Math.max(0, v | 0)); s.delivered[i] = Math.max(s.delivered[i], s.claimed[i] ? data.teBreakpoints[s.claimed[i] - 1] : 0); }
      if (x.delivered) for (const [i, v] of Object.entries(x.delivered)) s.delivered[i] = Math.max(0, +v);
      if (x.fuel) for (const [i, v] of Object.entries(x.fuel)) s.fuel[i] = Math.max(0, +v);
      if (x.epic) for (const [id, v] of Object.entries(x.epic)) if (R[id]?.type === 'epic') s.epic[id] = Math.min(R[id].levels, Math.max(0, v | 0));
      if (x.research) for (const [id, v] of Object.entries(x.research)) if (R[id]?.type === 'common') s.research[id] = Math.min(R[id].levels, Math.max(0, v | 0));
      if (x.events) for (const [k, v] of Object.entries(x.events)) if (k in s.events && ['auto', 'on', 'off'].includes(v)) s.events[k] = v;
      s.pop = Math.min(s.pop, rates(s).habTotal);
      return 'Changed';
    },
    addArtifact(s, { id, stones = [] }) {
      const a = artById[id]; if (!a) no('No such artifact');
      const spec = (fam, tier, rarity) => { const t = data.tiers.find(x => x.family === fam && x.tier === tier); return { name: t.afxId, level: t.level, rarity, egg: 1000 }; };
      const st = stones.slice(0, a.slots).map(q => stoneById[q] ?? no('No such stone')).map(o => spec(o.familyId, o.tier, 0));
      const item = addItem(s, spec(a.familyId, a.tier, a.rarity), st);
      return Object.assign(new String(`Added ${a.label}`), { itemId: item.itemId });
    },
    removeItem(s, { itemId }) { if (s.slots.includes(itemId)) no('Unequip it first'); s.items = s.items.filter(i => i.itemId !== itemId); return 'Removed'; },
  };
  function addItem(s, spec, stones = []) {
    const same = !stones.length && !spec.rarity && s.items.find(i => !(i.artifact.stones?.length) && !(i.artifact.spec.rarity) && i.artifact.spec.name === spec.name && (i.artifact.spec.level ?? 0) === spec.level && !s.slots.includes(i.itemId));
    if (same) { same.quantity = (same.quantity ?? 1) + 1; return same; }
    const item = { itemId: Math.max(0, ...s.items.map(i => i.itemId ?? 0)) + 1, artifact: { spec, ...(stones.length ? { stones } : {}) }, quantity: 1, serverId: '' };
    s.items.push(item); return item;
  }
  /** What a ship brings: each item drawn from the drop counts players recorded for that ship, length, star level and target. */
  function roll(m) {
    const table = loot(m.ship, m.duration, m.stars, m.target); if (!table) return [];
    const bag = table.items.flatMap(i => i.counts.map((c, rarity) => ({ c, spec: { name: i.afxId, level: i.afxLevel, rarity, egg: 1000 } }))).filter(x => x.c > 0);
    const total = sum(bag.map(x => x.c)), out = [];
    for (let k = 0; k < m.capacity; k++) { let x = random() * total; out.push({ ...(bag.find(b => (x -= b.c) < 0) ?? bag.at(-1)).spec }); }
    return out;
  }
  return { data, R, common, rates, price, run, advanceOpen, checkIn, actions, pending, passed, claimed, tierOpen, boughtUpTo, starsOf, eventOn, colleg, artifactFactor, tierOf, artById, stoneById, clone, HAB_NONE };
}
