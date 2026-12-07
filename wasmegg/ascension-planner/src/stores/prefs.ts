/**
 * YOUR CHOICES AND SETUP, SAVED ONLINE, per account (Jordan, 26 Oct 2026; lib/prefsCloud.ts, contract
 * aaap-tools/notes/prefs-contract.md). Modelled on stores/follow.ts.
 *
 *  - LOAD: once the save's account and the collector are known, GET /prefs?k=<the account's follow key> once (one read
 *    per account and collector a minute, shared). Each kind is applied only when the saved `at` is newer than this
 *    browser's (`localAt`), and only once this browser's own copy is in (the account's consents, its "Credit me as",
 *    Your setup's remembered hours). A consent saved as answered hides "Help improve the planner" here too. Applying
 *    writes nothing online: it runs under `applying`, and what it set becomes the value last synced.
 *  - WRITE: a real change of the player's (the study answer, a tick, the credit; awake hours and days, time off, no
 *    prestige days, the target, the time zone) is PUT once, 2 s after the last edit, for that kind only, stamped with
 *    the time of the change. Never on a load, never for a value applied from online, never for a value equal to the
 *    last synced one, never for a setup change made by code (a carried-on run's settings: `setupMuted`).
 *  - QUIET: 404 (an older collector: no cloud prefs here) and 503 stop every call for this page load; offline, 5xx,
 *    413 and 429 carry on locally. Never a banner, never a throw. A 429 pauses that kind's writes for its `retryAfter` and the
 *    value is sent again when the pause ends, with its own time, at most PREFS_RETRY_MAX (3) times in a row (6 Dec 2026, QA R10.14:
 *    a 429 used to drop the choice for the account while the page said "Thank you"); a newer change of the kind is sent instead,
 *    and a success starts the count again. Any other failure is not retried. A change this browser kept as pending (a 429 past
 *    the tries, a failed send; not one kept while Save online was off: decision a, 8 Nov 2026) is sent when the account loads, if it still matches the value now and the saved one is
 *    not newer (`resendKept`).
 *  - NEWER ONLINE (red team C4, 6 Nov 2026): a 409 says the collector holds a newer value of the kind (by `at`) and
 *    sends it; it is put in place as a load puts a newer saved value in place (`takeConsent`, `takeSetup`), nothing
 *    written back. A 400 for an `at` over 10 minutes ahead of the collector's clock is sent again once stamped now
 *    (lib/prefsCloud.ts `putPrefs`); refused again, it stays pending.
 *  - The ID: only `accountHash` and `prefsKey` take it (plus the "Credit me as" store, which keys its memory by it);
 *    the URL and the value hold only the key and the choices (lib/prefsCloud.ts refuses any value with an ID).
 *  - Not synced: the workers, the memory cap and the other "This computer" settings, hold shifts, first ascension.
 *    "Send my progress every N hours" (Stepping away?) is written to go with the Setup but stays OFF until the collector
 *    keeps it (lib/prefsCloud.ts `SYNC_PROGRESS_SENDS`).
 */
import { defineStore, getActivePinia } from 'pinia';
import { computed, onScopeDispose, ref, watch } from 'vue';
import { onPageLeave } from '@/lib/pageLeave';
import { useInitialStateStore } from '@/stores/initialState';
import { useChainSearchStore } from '@/stores/chainSearch';
import { useAutoPlannerStore } from '@/stores/autoPlanner';
import { useShareNameStore } from '@/stores/shareName';
import { accountHash } from '@/lib/accountHash';
import { cloudSubmitUrl, onlineFetch, saveOnlineOn } from '@/lib/saveOnline';
import { applySavedConsent, consentState } from '@/composables/useConsent';
import { stepAwayOptions } from '@/composables/useStepAway';
import { readAutoEveryMin } from '@/search/stepAway';
import { applySavedStudy, knownName, studyState } from '@/composables/useStudy';
import {
  CHOSEN_ONLY,
  SYNCED_CONSENTS,
  syncedChoice,
  SYNC_PROGRESS_SENDS,
  buildConsentValue,
  buildSetupValue,
  cloudIsNewer,
  consentFromCloud,
  getPrefs,
  isKnownZone,
  prefsKey,
  prefsSig,
  prefsUrlOf,
  putPrefs,
  readLocalAt,
  setupFromCloud,
  writeLocalAt,
  type CloudConsent,
  type CloudPrefValue,
  type CloudSetup,
  type ConsentNow,
  type PrefsFail,
  type PrefsFetch,
  type PrefsKind,
  type SetupNow,
  type SyncedConsent,
} from '@/lib/prefsCloud';
import type { StudyTicks } from '@/lib/study';

/** The wait after the last edit before a change is saved online. */
export const PREFS_DEBOUNCE_MS = 2000;
/** How many times in a row a 429'd write is sent again after its pause (a success or a change of the player's starts the count over). */
export const PREFS_RETRY_MAX = 3;
/** How long an account's own copy may take to come in before its saved choices are left for the next load. */
const LOCAL_WAIT_MS = 30_000;
const READ_TTL_MS = 60_000;

/** The study ticks behind the synced consents (useStudy.ts TICK_CONSENT, the other way). */
const STUDY_TICK: Partial<Record<SyncedConsent, keyof StudyTicks>> = {
  leaderboard: 'share',
  sendCsv: 'csv',
  diagnosticsDefault: 'diag',
  keepSharingChecks: 'checks',
};

/** How the last save of a kind went. */
export interface PrefsSave {
  state: 'saved' | 'failed' | 'waiting';
  why?: PrefsFail;
}

type SearchLike = {
  submitUrl?: string;
  scheduleEnabled: boolean;
  availableFrom: number;
  availableTo: number;
  availableDays: number[];
  blockedHours?: number[] | null;
  timeOff: { from: string; to: string }[];
  noPrestige: { from: string; to: string }[];
  finalTE: number;
  setupLoaded?: boolean;
  setupMuted?: () => boolean;
  isRunning?: boolean;
  applyOnlineSetup?: (p: Partial<SetupNow>) => boolean;
};

interface Pending {
  hash: string;
  key: string;
  url: string;
  value: CloudPrefValue;
  sig: string;
}

export const usePrefsStore = defineStore('prefs', () => {
  /** The loaded save's partition hash and its follow key ('' until worked out). */
  const partition = ref('');
  const cloudKey = ref('');
  /** 'none': this collector has no /prefs (404) or keeps nothing (503); nothing more is asked this page load. */
  const cloudStatus = ref<'idle' | 'loading' | 'ok' | 'none' | 'unreachable'>('idle');
  const saves = ref<Partial<Record<PrefsKind, PrefsSave>>>({});
  /** Each kind follows the player's changes for this account (its saved value read and applied, or none). */
  const ready = ref<Record<PrefsKind, boolean>>({ consent: false, setup: false });

  const idOf = () => ((useInitialStateStore().rawBackup as { eiUserId?: string } | null)?.eiUserId ?? '').trim();
  const searchStore = (): SearchLike | null => {
    try {
      const pinia = getActivePinia() as { state: { value: Record<string, unknown> } } | undefined;
      return pinia && 'chainSearch' in pinia.state.value ? (useChainSearchStore() as unknown as SearchLike) : null;
    } catch {
      return null;
    }
  };
  /** '' without a collector, and while Save online is off (lib/saveOnline.ts: nothing read, nothing written). */
  const prefsUrl = (): string => prefsUrlOf(cloudSubmitUrl(searchStore()?.submitUrl));
  const planner = () => {
    try {
      return useAutoPlannerStore();
    } catch {
      return null;
    }
  };
  const names = () => {
    try {
      return useShareNameStore();
    } catch {
      return null;
    }
  };

  /** Collectors that answered 404 or 503 on this page load: never asked again. */
  const missing = new Set<string>();
  /** Writes of a kind paused until (ms), after a 429. */
  const pausedUntil: Partial<Record<PrefsKind, number>> = {};
  /** The 429 retries made in a row for the value of a kind (PREFS_RETRY_MAX): reset by a success and by a change of the player's. */
  const retries: Partial<Record<PrefsKind, number>> = {};
  /** The value (its `prefsSig`) each kind last read, applied or saved for the account on screen: an edit that comes
   *  back to it writes nothing. */
  const synced: Record<PrefsKind, string> = { consent: '', setup: '' };
  const pending: Partial<Record<PrefsKind, Pending>> = {};
  const timers: Partial<Record<PrefsKind, ReturnType<typeof setTimeout>>> = {};
  /** Above zero while a saved value is being put in place: nothing it sets is a change. */
  let applying = 0;
  /** A change of the player's made before the kind was ready (its saved value still being read): saved once it is,
   *  when it is still the newer. */
  const missed: Record<PrefsKind, boolean> = { consent: false, setup: false };
  /** When the account on screen began loading: a synced consent chosen since was the player's, before it was ready. */
  let genStart = 0;
  /** Set by the load when such a change is newer than the saved value: the writing side saves it once ready. */
  let owedConsent = false;
  /** Moves on each account (or collector) switch: work for the last one stops. */
  let gen = 0;
  /** The account the current `ready` is for (its id, in memory only, to match the consent and name stores; never
   *  returned from the store). A ref, so the consent watch below starts following once it is set. */
  const readyIdRef = ref('');

  // ------------------------------------------------------------------------------ the app's values

  /** The consent of the account on screen, as it would be saved. */
  function consentNow(id: string, hash: string): ConsentNow {
    const rec = studyState.rec;
    const mine = rec.accounts[hash];
    let study: ConsentNow['study'] = null;
    if (mine === 'yes') study = 'yes';
    else if (mine === 'no' || mine === 'withdraw') study = 'no';
    else if (rec.answer === 'no' || rec.answer === 'withdrawn') study = 'no';
    const ticks: ConsentNow['ticks'] = {};
    for (const c of SYNCED_CONSENTS) {
      const r = consentState.records[c];
      // A remembered choice, or a no (a this-visit-only yes is never kept, here or online); the which-table tick only
      // once chosen (prefsCloud.ts `syncedChoice`).
      if (syncedChoice(c, r)) ticks[c] = r!.agreed;
    }
    const n = names();
    const anon = n?.anonymousFor(id);
    // "Credit me as" is the name the send goes under: the one typed, else the header's (useStudy.ts `knownName`), as
    // every Before you send shows it. Not picked yet (anonymous on every screen): no credit is saved.
    let name = '';
    try {
      name = anon === false ? knownName(id) : '';
    } catch {
      name = (n?.nameFor(id) ?? '').trim();
    }
    const credit: ConsentNow['credit'] = anon === true ? 'anonymous' : anon === false && name ? 'name' : null;
    return { study, answeredAt: study ? rec.at : 0, ticks, credit, nickname: credit === 'name' ? name : '' };
  }

  /** "Send my progress every": the tick as remembered for the account (a this-visit-only yes is never kept, here or
   *  online) and its interval. Undefined while `SYNC_PROGRESS_SENDS` is off. */
  function progressSendsNow(): SetupNow['progressSends'] {
    if (!SYNC_PROGRESS_SENDS.enabled) return undefined;
    const r = consentState.records.autoSend;
    return { on: !!r && r.agreed && r.remember, everyMin: stepAwayOptions.value.autoSendEveryMin };
  }

  function setupNow(): SetupNow | null {
    const s = searchStore();
    if (!s) return null;
    const progressSends = progressSendsNow();
    return {
      ...(progressSends ? { progressSends } : {}),
      scheduleEnabled: !!s.scheduleEnabled,
      fromHour: s.availableFrom,
      toHour: s.availableTo,
      days: [...(s.availableDays ?? [])],
      blocked: s.blockedHours ? [...s.blockedHours] : null,
      timeOff: (s.timeOff ?? []).map(w => ({ from: w.from, to: w.to })),
      noPrestige: (s.noPrestige ?? []).map(w => ({ from: w.from, to: w.to })),
      finalTE: s.finalTE,
      timezone: planner()?.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone,
    };
  }

  /** The value of a kind for the account on screen, stamped `at` (null: nothing to save, or refused). */
  function valueNow(kind: PrefsKind, at: number): CloudPrefValue | null {
    try {
      if (kind === 'consent') return readyIdRef.value && partition.value ? buildConsentValue(consentNow(readyIdRef.value, partition.value), at) : null;
      const s = setupNow();
      return s ? buildSetupValue(s, at) : null;
    } catch {
      return null;
    }
  }
  const sigNow = (kind: PrefsKind) => prefsSig(valueNow(kind, Date.now()));

  // ------------------------------------------------------------------------------ the local `at`

  /** This browser's `at` for the account's consent: the latest of the one kept with the last sync, its latest choice
   *  of the synced consents (a remembered one, or a no), and when the study was answered for it (0: nothing chosen
   *  here). A choice made since the last sync counts (Jordan, 26 Oct 2026: Yes to all pressed while the saved value
   *  was still being read was undone by that older value). */
  function localConsentAt(hash: string): number {
    let at = readLocalAt(hash, 'consent')?.at ?? 0;
    for (const c of SYNCED_CONSENTS) {
      const r = consentState.records[c];
      if (syncedChoice(c, r)) at = Math.max(at, r!.at);
    }
    const rec = studyState.rec;
    if (rec.answer !== null && (rec.answer !== 'yes' || rec.accounts[hash] !== undefined)) at = Math.max(at, rec.at);
    return at;
  }
  /** The same for the setup: never synced, when Your setup was last remembered for the account (0: never). */
  function localSetupAt(hash: string): number {
    const kept = readLocalAt(hash, 'setup');
    if (kept) return kept.at;
    const blob = (searchStore() as { setupRemembered?: { at?: number } | null } | null)?.setupRemembered;
    return typeof blob?.at === 'number' && Number.isFinite(blob.at) ? blob.at : 0;
  }

  // ------------------------------------------------------------------------------ applying

  function applyConsent(id: string, hash: string, v: CloudConsent): void {
    const c = consentFromCloud(v);
    applying++;
    try {
      for (const [k, agreed] of Object.entries(c.ticks) as [SyncedConsent, boolean][]) applySavedConsent(k, agreed, v.at);
      if (c.study) {
        const ticks: Partial<StudyTicks> = {};
        for (const [k, agreed] of Object.entries(c.ticks) as [SyncedConsent, boolean][]) {
          const t = STUDY_TICK[k];
          if (t) ticks[t] = agreed;
        }
        applySavedStudy(hash, c.study, c.answeredAt || v.at, ticks, c.credit === 'name' ? 'name' : c.credit === 'anonymous' ? 'anon' : undefined);
      }
      const n = names();
      if (n && c.credit === 'anonymous' && n.anonymousFor(id) !== true) n.setAnonymous(id, true);
      if (n && c.credit === 'name' && c.nickname) {
        if (n.anonymousFor(id) !== false) n.setAnonymous(id, false);
        if (n.nameFor(id) !== c.nickname) n.setName(id, c.nickname);
      }
    } finally {
      applying--;
    }
  }

  function applySetup(v: CloudSetup): void {
    const s = searchStore();
    if (!s) return;
    const { progressSends, ...p } = setupFromCloud(v);
    applying++;
    try {
      // Send my progress every (only while SYNC_PROGRESS_SENDS is on: off, `progressSends` is never read): the tick as a
      // remembered choice that sends nothing by itself, and the interval in this browser's Stepping away? options.
      if (progressSends && SYNC_PROGRESS_SENDS.enabled) {
        applySavedConsent('autoSend', progressSends.on, v.at);
        const every = readAutoEveryMin(progressSends.everyMin);
        if (stepAwayOptions.value.autoSendEveryMin !== every) stepAwayOptions.value = { ...stepAwayOptions.value, autoSendEveryMin: every };
      }
      // In one go (crash2, 26 Oct 2026: in a fresh browser this lands while the instant answer is up): checked, the
      // time zone first, muted field by field, then remembered in this browser once (chainSearch `applyOnlineSetup`).
      if (s.applyOnlineSetup) {
        s.applyOnlineSetup(p);
        return;
      }
      const pl = planner();
      if (p.timezone && pl && isKnownZone(p.timezone) && pl.timezone !== p.timezone) pl.timezone = p.timezone;
      if (p.scheduleEnabled !== undefined && s.scheduleEnabled !== p.scheduleEnabled) s.scheduleEnabled = p.scheduleEnabled;
      if (p.fromHour !== undefined && s.availableFrom !== p.fromHour) s.availableFrom = p.fromHour;
      if (p.toHour !== undefined && s.availableTo !== p.toHour) s.availableTo = p.toHour;
      if (p.days && JSON.stringify(p.days) !== JSON.stringify(s.availableDays)) s.availableDays = [...p.days];
      if (p.blocked !== undefined && JSON.stringify(p.blocked) !== JSON.stringify(s.blockedHours ?? null)) s.blockedHours = p.blocked ? [...p.blocked] : null;
      if (p.timeOff && JSON.stringify(p.timeOff) !== JSON.stringify(s.timeOff)) s.timeOff = p.timeOff;
      if (p.noPrestige && JSON.stringify(p.noPrestige) !== JSON.stringify(s.noPrestige)) s.noPrestige = p.noPrestige;
      if (p.finalTE !== undefined && s.finalTE !== p.finalTE) s.finalTE = p.finalTE;
    } finally {
      applying--;
    }
  }

  /**
   * This browser's consent is the newer and goes up whole, but a CHOSEN_ONLY consent it never chose (the default yes)
   * is left out of it: the saved choice of that one (another device's No) is carried over, applied here so it holds
   * here and goes back up with the rest (review of b74082d6e; a default never overwrites a chosen No). The merge rule
   * for the other choices is unchanged.
   */
  function carryChosenOnly(cloud: CloudConsent): void {
    const saved = consentFromCloud(cloud).ticks;
    applying++;
    try {
      for (const c of CHOSEN_ONLY) {
        const v = saved[c];
        if (typeof v === 'boolean' && !syncedChoice(c, consentState.records[c])) applySavedConsent(c, v, cloud.at);
      }
    } finally {
      applying--;
    }
  }

  /** A saved consent newer than this browser's, put in place: applied, the value last synced, kept with its `at`. */
  function takeConsent(id: string, hash: string, cloud: CloudConsent): void {
    applyConsent(id, hash, cloud);
    synced.consent = sigNow('consent');
    writeLocalAt(hash, 'consent', { at: cloud.at, sig: synced.consent });
  }

  /** The same for a saved Setup. */
  function takeSetup(hash: string, cloud: CloudSetup): void {
    applySetup(cloud);
    synced.setup = sigNow('setup');
    writeLocalAt(hash, 'setup', { at: cloud.at, sig: synced.setup });
  }

  /**
   * A 409's newer value of a kind (the collector's `latest`), put in place as a load puts a newer saved value in place
   * (`takeConsent`, `takeSetup`), nothing written back. Only for the account on screen once the kind is ready, while
   * the value sent (`sentAt`) is still this browser's latest of the kind (a change made since is newer: it goes up
   * and wins), when the saved value is newer by the load's own rule, and, for the Setup, not during a search (as a
   * load). Otherwise left: the next load reads it.
   */
  function takeNewer(kind: PrefsKind, hash: string, sentAt: number, v: CloudPrefValue): void {
    if (hash !== partition.value || !ready.value[kind] || pending[kind]) return;
    if (readLocalAt(hash, kind)?.at !== sentAt) return;
    if (kind === 'consent') {
      const id = readyIdRef.value;
      if (!id || !sameAccount(id, hash) || !cloudIsNewer(v.at, localConsentAt(hash))) return;
      takeConsent(id, hash, v as CloudConsent);
      return;
    }
    if (searchStore()?.isRunning || !cloudIsNewer(v.at, localSetupAt(hash))) return;
    takeSetup(hash, v as CloudSetup);
  }

  // ------------------------------------------------------------------------------ loading

  /** Resolves true once `cond` holds, false after `ms` or when the account changes. */
  function until(cond: () => boolean, g: number, ms = LOCAL_WAIT_MS): Promise<boolean> {
    if (cond()) return Promise.resolve(true);
    return new Promise(resolve => {
      let stop: (() => void) | null = null;
      const timer = setTimeout(() => finish(false), ms);
      function finish(v: boolean) {
        clearTimeout(timer);
        stop?.();
        resolve(v);
      }
      stop = watch(() => gen !== g || cond(), v => v && finish(gen === g && cond()));
    });
  }

  let lastRead: { sig: string; at: number; done: ReturnType<typeof getPrefs> } | null = null;
  /** One read per account and collector a minute: the one in flight is shared. */
  function readCloud(url: string, k: string): ReturnType<typeof getPrefs> {
    const sig = `${k}|${url}`;
    if (lastRead && lastRead.sig === sig && Date.now() - lastRead.at < READ_TTL_MS) return lastRead.done;
    const done = getPrefs(url, k).catch(() => ({ ok: false as const, why: 'offline' as const }));
    lastRead = { sig, at: Date.now(), done };
    return done;
  }

  const sameAccount = (id: string, hash: string) =>
    consentState.account === id && consentState.loaded && consentState.hash === hash;

  async function prepareConsent(id: string, hash: string, cloud: CloudConsent | undefined, g: number): Promise<void> {
    if (!(await until(() => sameAccount(id, hash), g))) return;
    try {
      await names()?.load(id);
    } catch {
      // the name stays as it is
    }
    if (g !== gen || !sameAccount(id, hash)) return;
    const rec = studyState.rec;
    const early =
      missed.consent ||
      SYNCED_CONSENTS.some(c => {
        const r = consentState.records[c];
        return syncedChoice(c, r) && r!.at >= genStart;
      }) ||
      (rec.accounts[hash] !== undefined && rec.at >= genStart);
    missed.consent = false;
    if (cloud && cloudIsNewer(cloud.at, localConsentAt(hash))) {
      takeConsent(id, hash, cloud);
      ready.value = { ...ready.value, consent: true };
      return;
    }
    if (cloud) carryChosenOnly(cloud);
    // Changed here while the saved value was read, and newer: what is online is that saved value (or nothing), so the
    // change goes up as soon as the kind is ready, as any change would (the writing side, below).
    synced.consent = early ? (cloud ? prefsSig(buildConsentValue(consentFromCloud(cloud), cloud.at)) : '') : sigNow('consent');
    owedConsent = early;
    ready.value = { ...ready.value, consent: true };
  }

  async function prepareSetup(id: string, hash: string, cloud: CloudSetup | undefined, g: number): Promise<void> {
    const loaded = () => {
      const s = searchStore();
      return !!s && s.setupLoaded !== false && sameAccount(id, hash);
    };
    if (!(await until(loaded, g))) return;
    if (g !== gen) return;
    const s = searchStore();
    if (cloud && !s?.isRunning) {
      const kept = readLocalAt(hash, 'setup');
      const here = sigNow('setup');
      // Newer online; or the same save as this browser's last, with this page not showing it (the time zone isn't kept
      // with Your setup in this browser; the target is since 13 Nov 2026, lib/setupMemory.ts).
      const take = cloudIsNewer(cloud.at, localSetupAt(hash)) || (!!kept && !kept.pending && kept.at === cloud.at && kept.sig !== here);
      if (take) takeSetup(hash, cloud);
      else synced.setup = here;
    } else synced.setup = sigNow('setup');
    ready.value = { ...ready.value, setup: true };
  }

  async function load(id: string, url: string, g: number): Promise<void> {
    const h = id ? await accountHash(id).catch(() => '') : '';
    const k = id ? await prefsKey(id).catch(() => '') : '';
    if (g !== gen) return;
    partition.value = h;
    cloudKey.value = k;
    readyIdRef.value = id;
    if (!h || !k || !url) {
      cloudStatus.value = 'idle';
      return;
    }
    if (missing.has(url)) {
      cloudStatus.value = 'none';
      return;
    }
    cloudStatus.value = 'loading';
    const got = await readCloud(url, k);
    if (g !== gen) return;
    if (!got.ok) {
      if (got.why === 'missing' || got.why === 'off') {
        missing.add(url);
        cloudStatus.value = 'none';
        return;
      }
      cloudStatus.value = 'unreachable';
    } else cloudStatus.value = 'ok';
    const cloud = got.ok ? got : null;
    await Promise.all([prepareConsent(id, h, cloud?.consent?.value, g), prepareSetup(id, h, cloud?.setup?.value, g)]);
    // Only when the saved value was read: a read that failed says nothing about whether a newer one is online.
    if (cloud) for (const kind of ['consent', 'setup'] as const) resendKept(kind, h, g);
  }

  // The account and the collector: hash, read once, apply, then follow the player's changes.
  watch(
    () => `${idOf()}|${prefsUrl()}`,
    sig => {
      // A change still waiting for the last account goes now, under its own key.
      for (const kind of ['consent', 'setup'] as const) void flush(kind);
      const g = ++gen;
      ready.value = { consent: false, setup: false };
      synced.consent = '';
      synced.setup = '';
      missed.consent = false;
      owedConsent = false;
      genStart = Date.now();
      readyIdRef.value = '';
      const id = sig.slice(0, sig.lastIndexOf('|'));
      const url = sig.slice(sig.lastIndexOf('|') + 1);
      // No collector (Save online off): the read kept for the minute is from before, so turning it on reads as a load.
      if (!url) lastRead = null;
      void load(id, url, g).catch(() => {
        if (g === gen) cloudStatus.value = 'idle';
      });
    },
    { immediate: true }
  );

  // ------------------------------------------------------------------------------ writing

  /** A change of the player's: saved online 2 s after the last one, unless it came back to the value last synced. */
  function changed(kind: PrefsKind): void {
    if (applying > 0) return;
    if (!saveOnlineOn()) {
      keepWhileOff(kind);
      return;
    }
    if (!ready.value[kind]) {
      if (kind === 'consent' && readyIdRef.value) missed.consent = true;
      return;
    }
    try {
      const url = prefsUrl();
      const hash = partition.value;
      const key = cloudKey.value;
      if (!url || !hash || !key || missing.has(url)) return;
      const value = valueNow(kind, Date.now());
      if (!value) return;
      const sig = prefsSig(value);
      if (timers[kind]) clearTimeout(timers[kind]);
      timers[kind] = undefined;
      if (sig === synced[kind]) {
        delete pending[kind];
        return;
      }
      pending[kind] = { hash, key, url, value, sig };
      retries[kind] = 0;
      timers[kind] = setTimeout(() => void flush(kind), PREFS_DEBOUNCE_MS);
    } catch {
      // quiet: this browser keeps it
    }
  }

  /**
   * Save online off (lib/saveOnline.ts): nothing is read, so the kind is never ready, but a change of the player's is
   * still kept here with its time (pending), as a change that couldn't be sent is: the load when it comes back on then
   * weighs it against what is saved online, and an older saved value doesn't undo it.
   */
  function keepWhileOff(kind: PrefsKind): void {
    try {
      const hash = partition.value;
      if (!hash || !readyIdRef.value) return;
      const at = Date.now();
      const value = valueNow(kind, at);
      if (value) writeLocalAt(hash, kind, { at, sig: prefsSig(value), pending: true, held: true });
    } catch {
      // quiet: this browser keeps the change itself
    }
  }

  /** Send `p` again in `ms`, unless the player has changed the kind since (its own pending goes then, and a timer is already set). */
  function rearm(kind: PrefsKind, p: Pending, ms: number): void {
    if (pending[kind] || timers[kind]) return;
    pending[kind] = p;
    timers[kind] = setTimeout(() => void flush(kind), Math.max(1000, ms));
  }

  /**
   * A change this browser kept as pending (it was never saved online: a 429 past its tries, offline, Save online off) is sent when
   * the account loads, with its own time, if the saved value is not newer (else the load put that one in place and the record is
   * no longer pending) and it still matches what the page holds now (else the player has changed it since and that change was or
   * will be sent as one).
   */
  function resendKept(kind: PrefsKind, hash: string, g: number): void {
    try {
      if (g !== gen || hash !== partition.value || !ready.value[kind] || pending[kind] || !saveOnlineOn()) return;
      const kept = readLocalAt(hash, kind);
      const url = prefsUrl();
      const key = cloudKey.value;
      // Not a change kept while Save online was off: that one goes up with the next change (decision a, 8 Nov 2026).
      if (!kept?.pending || kept.held || !url || !key || missing.has(url)) return;
      const value = valueNow(kind, kept.at);
      if (!value || prefsSig(value) !== kept.sig) return;
      pending[kind] = { hash, key, url, value, sig: kept.sig };
      retries[kind] = 0;
      timers[kind] = setTimeout(() => void flush(kind), PREFS_DEBOUNCE_MS);
    } catch {
      // quiet: it stays here
    }
  }

  /** `keepalive`: the page is being left, so the request must outlive it (lib/pageLeave.ts). */
  async function flush(kind: PrefsKind, keepalive = false): Promise<void> {
    if (timers[kind]) clearTimeout(timers[kind]);
    timers[kind] = undefined;
    const p = pending[kind];
    delete pending[kind];
    if (!p) return;
    try {
      // Another tab of this browser saved this very value already.
      const kept = readLocalAt(p.hash, kind);
      if (kept && kept.sig === p.sig && !kept.pending) {
        if (p.hash === partition.value) synced[kind] = p.sig;
        return;
      }
      if (p.hash === partition.value) synced[kind] = p.sig;
      writeLocalAt(p.hash, kind, { at: p.value.at, sig: p.sig, pending: true, ...(saveOnlineOn() ? {} : { held: true }) });
      // A change still waiting when Save online went off stays in this browser (lib/saveOnline.ts).
      if (missing.has(p.url) || !saveOnlineOn()) return;
      if ((pausedUntil[kind] ?? 0) > Date.now()) {
        saves.value = { ...saves.value, [kind]: { state: 'waiting', why: 'limit' } };
        // The pause ends with this value sent (not a try: nothing was asked).
        rearm(kind, p, (pausedUntil[kind] ?? 0) - Date.now() + 1000);
        return;
      }
      // Through the switch: Save online turned off during this PUT, its "ahead" resend never goes.
      const base = onlineFetch<PrefsFetch>();
      const f: PrefsFetch | null = keepalive && base ? (u, init) => base(u, { ...init, keepalive: true }) : base;
      const r = await putPrefs(p.url, p.key, kind, p.value, f);
      // Sent again stamped now (the collector refused an `at` over 10 minutes ahead of its clock): kept here with it.
      let at = p.value.at;
      if (r.resentAt !== undefined) {
        const was = readLocalAt(p.hash, kind);
        if (was && was.at === at) writeLocalAt(p.hash, kind, { ...was, at: r.resentAt });
        at = r.resentAt;
      }
      if (r.ok) {
        const now = readLocalAt(p.hash, kind);
        if (now && now.at === at) writeLocalAt(p.hash, kind, { at, sig: p.sig });
        retries[kind] = 0;
        saves.value = { ...saves.value, [kind]: { state: 'saved' } };
        return;
      }
      // 409: a newer value is saved online. Not a failure: put in place as a load would, nothing said.
      if (r.why === 'newer') {
        takeNewer(kind, p.hash, at, r.latest.value);
        saves.value = { ...saves.value, [kind]: { state: 'saved' } };
        return;
      }
      if (r.why === 'missing' || r.why === 'off') missing.add(p.url);
      if (r.why === 'limit') {
        const secs = Math.max(1, r.retryAfter ?? 60);
        pausedUntil[kind] = Date.now() + secs * 1000;
        if ((retries[kind] ?? 0) < PREFS_RETRY_MAX) {
          retries[kind] = (retries[kind] ?? 0) + 1;
          rearm(kind, p, secs * 1000 + 1000);
        }
      }
      saves.value = { ...saves.value, [kind]: { state: 'failed', why: r.why } };
    } catch {
      saves.value = { ...saves.value, [kind]: { state: 'failed', why: 'error' } };
    }
  }

  // Consent: the study answer, its ticks, the credit, as one value. `sync`: `applying` is read at the moment of the
  // change. Only for the account the consents are loaded for (a switch is not a change).
  watch(
    () => {
      try {
        const hash = partition.value;
        if (!readyIdRef.value || !hash || !sameAccount(readyIdRef.value, hash)) return '';
        return JSON.stringify(consentNow(readyIdRef.value, hash));
      } catch {
        return '';
      }
    },
    (now, was) => {
      if (now && was) changed('consent');
    },
    { flush: 'sync' }
  );

  // A change of the player's made while the account's saved value was read (the load says so): saved now it's ready.
  watch(
    () => ready.value.consent,
    r => {
      if (!r || !owedConsent) return;
      owedConsent = false;
      changed('consent');
    },
    { flush: 'sync' }
  );

  // Setup: awake hours and days, time off, no prestige days, the target, the time zone. A setup set by code (a run's
  // own settings for a carry-on) is muted in the chain-search store, and not a change here either.
  watch(
    () => {
      const s = searchStore();
      if (!s) return '';
      return JSON.stringify([
        s.scheduleEnabled,
        s.availableFrom,
        s.availableTo,
        s.availableDays,
        s.blockedHours ?? null,
        s.timeOff,
        s.noPrestige,
        s.finalTE,
        planner()?.timezone,
        progressSendsNow() ?? null,
      ]);
    },
    (now, was) => {
      const s = searchStore();
      if (!now || !was || !s || s.setupMuted?.() || s.setupLoaded === false) return;
      changed('setup');
    },
    { flush: 'sync' }
  );

  /** The kinds whose saved value is read and applied for the account on screen. */
  const following = computed(() => ready.value.consent && ready.value.setup);

  // What waits inside its 2 s debounce goes at once, with keepalive, when the page is left (QA finding d, 6 Dec 2026): a reload
  // right after a remembered Yes used to drop the write, and nothing sent it later.
  onScopeDispose(
    onPageLeave(() => {
      for (const kind of ['consent', 'setup'] as const) void flush(kind, true);
    })
  );
  return { partition, cloudKey, cloudStatus, saves, ready, following, flush };
});
