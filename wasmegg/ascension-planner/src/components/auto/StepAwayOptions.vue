<!--
  "Stepping away?": four opt-in helpers for long runs, beside the Find bar of all three searches
  (Smart search, Full sweep, By a date). All off until ticked; each tick is one of the account's consents
  (ConsentBox.vue, composables/useConsent.ts), remembered per account and folded once on. The rules are in
  search/stepAway.ts; the run side is composables/useStepAway.ts; the watcher is watch.html.
  "Watch this run from your phone" is search/watchLink.ts and composables/useWatchLink.ts, with its
  page at watch.html?k=<key> (src/watch/phone.ts) and its server half in collector/watch.js.

  This box also does option 1's job on a fresh load: when the last run here was started with it on and
  the page died mid-run (the black box's unfinished beat), it counts down and carries the run on by
  itself through the panel's own Carry on (`carry-on`).
-->
<template>
  <div class="rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-1 space-y-2 text-body text-slate-700">
    <div
      v-if="countdown > 0 && !countdownElsewhere"
      class="flex flex-wrap items-center gap-3 rounded-lg border border-amber-300 bg-amber-50 p-2 text-amber-900"
      role="status"
    >
      <span class="font-bold"
        >The last run stopped without finishing. Carrying on by itself in {{ countdown }} s, with fewer workers.</span
      >
      <button
        type="button"
        class="px-3 py-1 rounded-md border border-amber-400 text-body font-bold hover:bg-white"
        @click="cancel"
      >
        Cancel
      </button>
    </div>
    <p v-if="autoNote" class="font-bold text-amber-800">{{ autoNote }}</p>
    <!-- The phone link not updating (search/watchLink.ts `watchFailingNote`): outside the fold, so it's in sight
         while the run goes; gone once an update goes again. -->
    <p v-if="phoneFailing" class="font-bold text-amber-800" role="status" data-testid="watch-phone-failing">
      {{ phoneFailing }}
    </p>

    <!-- The four options, folded to one row (lib/panelFold.ts `steppingAway`) unless the player opens it, or Run
         started a run of this kind estimated at over an hour and the box isn't set up (composables/useStepAwayNudge.ts);
         the countdown above stays outside, so a crash's carry-on is always in sight. -->
    <PanelFold
      ref="fold"
      section="steppingAway"
      title="Stepping away?"
      hint="Crash recovery, phone watch, progress uploads"
      :running="running"
      :unfinished="canCarryOn || countdown > 0"
      :long-run="nudged"
      summary-class="text-small text-slate-600"
      @player-toggle="onFoldToggle"
    >
      <div class="space-y-2 pt-1">
        <!-- Each option is one of the account's consents (ConsentBox.vue, composables/useConsent.ts): remembered
             per account with "Remember my choice", folded to one line once on, and withdrawn at once. -->
        <ConsentBox
          v-model="carryOn"
          consent-id="carryOn"
          testid="carry-on"
          quick="both"
          input-class="border-slate-300 text-indigo-600"
          summary-class="text-slate-700"
        >
          <template #summary="{ agreed }"><span>Carry on by itself after a crash: {{ agreed ? 'on' : 'off' }}</span></template>
          <template #text>
            <span
              ><span class="font-bold">Carry on by itself after a crash.</span> If the browser closes this page mid-run, the
              next time it opens it carries on after a {{ COUNTDOWN_SECONDS }}-second countdown, with fewer workers.
              <span class="block text-slate-600">Doesn't slow the run.</span></span
            >
          </template>
        </ConsentBox>
        <ConsentBox
          :model-value="watchTab"
          consent-id="watchTab"
          testid="watch-tab"
          quick="both"
          input-class="border-slate-300 text-indigo-600"
          summary-class="text-slate-700"
          @update:model-value="onWatch"
        >
          <template #summary="{ agreed }"><span>Watch this run from a second tab: {{ agreed ? 'on' : 'off' }}</span></template>
          <template #text>
            <span
              ><span class="font-bold">Watch this run from a second tab and reopen it if it crashes.</span> Opens a small
              tab that reopens this page if the run goes quiet for 2 minutes (at most {{ MAX_REOPENS_PER_HOUR }} times an
              hour). Keep both tabs open.
              <span class="block text-slate-600"
                >Doesn't slow the run: the watcher is a tiny page that checks in about once a minute.</span
              ></span
            >
          </template>
          <template #aside>
            <div v-if="watchTab" class="pl-6 space-y-1.5">
              <p v-if="watcherOk" class="font-bold text-emerald-700" role="status">
                ✓ Watcher tab open and watching
                <span class="font-normal">(last checked {{ agoShort(watcherAge!) }} ago)</span>
              </p>
              <div
                v-else-if="popupBlocked"
                class="rounded-lg border border-amber-300 bg-amber-50 p-2 space-y-1 text-amber-900"
                role="status"
              >
                <p class="font-bold">
                  The watcher tab didn't open: {{ help.name || 'your browser' }} may have blocked it as a pop-up.
                </p>
                <p>
                  <template v-for="(part, i) in help.popups" :key="i"
                    ><template v-if="typeof part === 'string'">{{ part }}</template
                    ><template v-else
                      ><code class="rounded bg-white px-1 select-all">{{ part.code }}</code
                      ><button
                        type="button"
                        class="mx-1 rounded border border-amber-300 bg-white px-1 text-body font-bold hover:bg-amber-100"
                        @click="copy(part.code)"
                      >
                        {{ copied === part.code ? 'Copied' : 'Copy' }}
                      </button></template
                    ></template
                  >
                </p>
                <p>Then open it with the button below.</p>
              </div>
              <p v-else-if="confirmTimer">Opening the watcher tab<AnimatedDots /></p>
              <p v-else>The watcher tab isn't open.</p>
              <p class="flex flex-wrap items-center gap-x-3 gap-y-1">
                <a
                  :href="watcherHref"
                  target="_blank"
                  rel="noopener"
                  class="inline-block rounded-md border border-indigo-300 bg-white px-3 py-1 text-body font-bold text-indigo-700 hover:bg-indigo-50 hover:text-indigo-900"
                  @click="onWatcherLink"
                  @auxclick="onWatcherAux"
                  >Open the watcher tab</a
                >
                <span v-if="tip" class="text-small text-slate-600">{{ tip }}</span>
              </p>
              <p class="text-slate-600">
                <template v-for="(part, i) in [...help.keepAwake, ...(help.note ? [' ', ...help.note] : [])]" :key="i"
                  ><template v-if="typeof part === 'string'">{{ part }}</template
                  ><template v-else
                    ><code class="rounded bg-white px-1 select-all">{{ part.code }}</code
                    ><button
                      type="button"
                      class="mx-1 rounded border border-slate-300 bg-white px-1 text-body font-bold hover:bg-slate-100"
                      @click="copy(part.code)"
                    >
                      {{ copied === part.code ? 'Copied' : 'Copy' }}
                    </button></template
                  ></template
                >
              </p>
            </div>
          </template>
        </ConsentBox>
        <div data-testid="watch-phone">
          <ConsentBox
            v-model="phone"
            consent-id="watchPhone"
            testid="watch-phone-consent"
            quick="both"
            input-class="border-slate-300 text-indigo-600"
            summary-class="text-slate-700"
            :disabled="!phoneAvailable"
          >
            <template #summary="{ agreed }"
              ><span>Watch this run from your phone: {{
                agreed ? 'on (a private link, updated every 5 minutes)' : 'off'
              }}</span></template
            >
            <template #text>
              <span
                ><span class="font-bold">Watch this run from your phone.</span> Gives the run a private link that shows how
                it's going from anywhere. Every 5 minutes this tab sends its progress, time left and best so far, locked
                with a key that's only in the link: the server stores it but can't read it. Never your save, player ID or
                name.
                <span class="block text-slate-600">Doesn't slow the run.</span>
                <span v-if="!phoneAvailable" class="block text-slate-600"
                  >Needs a server for watch links, and this copy of the planner has none.</span
                ></span
              >
            </template>
            <template #aside>
              <div v-if="phone && phoneAvailable" class="pl-6 space-y-2" data-testid="watch-phone-box">
                <template v-if="phoneLink">
                  <p class="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <a
                      :href="phoneLink.url"
                      target="_blank"
                      rel="noopener"
                      class="break-all tabular-nums text-small text-indigo-700 underline hover:text-indigo-900"
                      data-testid="watch-phone-link"
                      >{{ phoneLink.url }}</a
                    >
                    <button
                      type="button"
                      class="rounded border border-slate-300 bg-white px-1 text-body font-bold hover:bg-slate-100"
                      @click="copy(phoneLink.url)"
                    >
                      {{ copied === phoneLink.url ? 'Copied' : 'Copy' }}
                    </button>
                  </p>
                  <div class="flex flex-wrap items-start gap-3">
                    <!-- eslint-disable vue/no-v-html -- an SVG the qrcode library drew from our own link -->
                    <div
                      v-if="qrSvg"
                      class="h-32 w-32 shrink-0 rounded border border-slate-200 bg-white p-1"
                      role="img"
                      aria-label="QR code of the link"
                      v-html="qrSvg"
                    ></div>
                    <!-- eslint-enable vue/no-v-html -->
                    <p class="max-w-xs">
                      Scan with your phone, then bookmark it or Add to Home Screen. You can close it on your phone: the link keeps
                      updating while the run goes.
                      <span class="block font-bold text-slate-800"
                        >Only someone with this link or QR code can see it; keep it private.</span
                      >
                    </p>
                  </div>
                  <p v-if="phoneLine" class="text-slate-600" role="status">{{ phoneLine }}<AnimatedDots v-if="phoneSending" /></p>
                </template>
                <p v-else class="text-slate-600">The link appears here when the run starts.</p>
                <label class="flex flex-wrap items-center gap-2">
                  <span class="font-bold">Label</span>
                  <input
                    v-model="phoneOptions.label"
                    type="text"
                    :maxlength="WATCH_LABEL_MAX"
                    placeholder="optional, e.g. big sweep"
                    class="w-48 rounded border-slate-300 px-1 py-0 text-body"
                  />
                  <span class="text-slate-600">Shown on the phone page. Leave it empty to send none.</span>
                </label>
                <label class="flex items-start gap-2">
                  <input
                    v-model="phoneOptions.ntfy"
                    type="checkbox"
                    class="mt-0.5 rounded border-slate-300 text-indigo-600"
                  />
                  <span
                    ><span class="font-bold">Also notify my phone</span> (through ntfy) when the run finishes or fails, and
                    if it stops reporting for 15 minutes.</span
                  >
                </label>
                <div v-if="phoneOptions.ntfy" class="pl-6 space-y-1">
                  <p class="flex flex-wrap items-center gap-2">
                    <span class="font-bold">ntfy topic</span>
                    <input
                      v-model.trim="phoneOptions.ntfyTopic"
                      type="text"
                      maxlength="64"
                      class="w-56 rounded border-slate-300 px-1 py-0 tabular-nums text-body"
                      aria-label="ntfy topic"
                    />
                    <button
                      type="button"
                      class="rounded border border-slate-300 bg-white px-1 text-body font-bold hover:bg-slate-100"
                      @click="copy(phoneOptions.ntfyTopic)"
                    >
                      {{ copied === phoneOptions.ntfyTopic ? 'Copied' : 'Copy' }}
                    </button>
                  </p>
                  <p v-if="!topicOk" class="font-bold text-amber-800">Letters, numbers, - and _ only.</p>
                  <p class="text-slate-600">
                    Install the free ntfy app and subscribe to this topic. Anyone who knows a topic can read it, so keep it
                    random.
                  </p>
                  <p>
                    Progress note every
                    <select
                      v-model.number="phoneOptions.ntfyEveryMin"
                      aria-label="How often to send a progress note"
                      class="mx-1 rounded border-slate-300 py-0 pl-1 pr-6 text-body font-bold"
                    >
                      <option :value="0">never</option>
                      <option :value="60">1 hour</option>
                      <option v-for="h in [2, 3, 4, 5, 6]" :key="h" :value="h * 60">{{ h }} hours</option>
                    </select>
                  </p>
                  <label class="flex items-start gap-2">
                    <input
                      v-model="phoneOptions.ntfyDetails"
                      type="checkbox"
                      class="mt-0.5 rounded border-slate-300 text-indigo-600"
                    />
                    <span
                      ><span class="font-bold">Include results in notifications</span> (TE, finish date, how far it got).
                      Off, they only say what happened. Anyone with the topic can read them.</span
                    >
                  </label>
                </div>
              </div>
            </template>
          </ConsentBox>
        </div>
        <!-- "Use fewer workers so the computer has room" was retired on 11 Oct 2026 (the user): the worker
             count starts at half the cores and is set in Setup, where a player's own count is remembered. -->
        <ConsentBox
          v-model="autoSend"
          consent-id="autoSend"
          testid="auto-send"
          quick="both"
          box-testid="auto-send-best"
          input-class="border-slate-300 text-indigo-600"
          summary-class="text-slate-700"
        >
          <template #summary="{ agreed }"
            ><span v-if="agreed"
              >Sending my progress every {{ everyLabel }} while a run goes (it still needs your OK to share, given in
              Before you send under Run)</span
            ><span v-else>Send my progress every {{ everyLabel }}: off</span></template
          >
          <template #text>
            <span
              ><span class="font-bold">Send my progress every</span>
              <select
                v-model.number="options.autoSendEveryMin"
                aria-label="How often to send my progress"
                class="mx-1 min-h-[44px] sm:min-h-0 rounded border-slate-300 py-0 pl-1 pr-6 text-body font-bold"
                data-testid="auto-send-every"
              >
                <option :value="60">1 hour</option>
                <option v-for="h in [2, 3, 4, 5, 6]" :key="h" :value="h * 60">{{ h }} hours</option>
              </select>
              <span class="font-bold">while this runs</span>
              {{ diagnosticsAllowed() ? '(best so far, the CSV so far, and diagnostics if ticked)' : '(best so far, the CSV so far)' }}
              <span class="block text-slate-600"
                >Puts your best on the leaderboard as an in-progress row, and saves the CSV of everything priced so far with
                it, so a crash loses less. Only when something new was priced since the last one. The CSV goes when "Send my
                CSV too" is ticked under Run{{ diagnosticsAllowed() ? ', diagnostics when "Also send diagnostics" is' : '' }}. The finished run replaces it
                all.</span
              ></span
            >
          </template>
          <template #aside>
            <span v-if="options.autoSendBest && !autoHere" class="block pl-6 text-slate-600"
              >It asks for your OK when a run starts, unless you start it with "Send the result to the Leaderboard" ticked.</span
            >
            <span
              v-if="autoLine"
              class="block pl-6 font-bold text-slate-800"
              role="status"
              data-testid="auto-send-line"
              >{{ autoLine }}</span
            >
          </template>
        </ConsentBox>
      </div>
    </PanelFold>
  </div>
</template>

<script lang="ts">
import type { RunKind } from '@/search/stepAway';
/** One automatic carry-on decision per page load and kind, however often the panel remounts. */
const decided = new Set<RunKind>();
/** A run whose last heartbeat came this soon after it started crashed before its first save point. */
const EARLY_CRASH_MS = 90_000;
</script>

<script setup lang="ts">
import AnimatedDots from '@/components/auto/AnimatedDots.vue';
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import { useChainSearchStore } from '@/stores/chainSearch';
import { hashID } from '@/lib/storage/db';
import ConsentBox from './ConsentBox.vue';
import PanelFold from './PanelFold.vue';
import { useConsent } from '@/composables/useConsent';
import { dismissStepAwayNudge, stepAwayNudge } from '@/composables/useStepAwayNudge';
import {
  agoShort,
  autoCarryOnVerdict,
  clock12,
  COUNTDOWN_SECONDS,
  MAX_REOPENS_PER_HOUR,
  readRunMark,
  WATCHER_CONFIRM_MS,
  WATCHER_SEEN_KEY,
} from '@/search/stepAway';
import { backgroundOpenTip, browserHelp, detectBrowser } from '@/lib/browserHelp';
import { activeWatch, watchLinkAvailable, watchOptions } from '@/composables/useWatchLink';
import { diagnosticsAllowed } from '@/lib/diagnosticsAllowed';
import { isNtfyTopic, newNtfyTopic, WATCH_LABEL_MAX, watchFailingNote } from '@/search/watchLink';
import {
  openWatcher,
  pingWatcher,
  stepAwayBeginCarryOn,
  stepAwayGiveUp,
  stepAwayOptions,
  watcherSeenAt,
  watcherUrl,
} from '@/composables/useStepAway';

const props = defineProps<{
  kind: RunKind;
  playerId: string;
  /** The panel has an unfinished run it can carry on right now (its save kept, nothing blocking). */
  canCarryOn: boolean;
  /** The panel shows the countdown (and its Cancel) in its own single offer to carry on, so this box
   *  doesn't draw a second one. It gets the seconds left through `countdown`. */
  countdownElsewhere?: boolean;
  /** A run of this panel's is going (lib/panelFold.ts; it no longer opens the options by itself since 28 Oct 2026). */
  running?: boolean;
}>();
const emit = defineEmits<{ 'carry-on': []; countdown: [seconds: number] }>();

const store = useChainSearchStore();
const options = stepAwayOptions;

// ------------------------------------------------------------------ opened by a long run

/** Run started a long run of this kind and the box isn't set up: open (composables/useStepAwayNudge.ts). */
const nudged = computed(() => stepAwayNudge.value === props.kind);
const fold = ref<InstanceType<typeof PanelFold> | null>(null);
// Opened as Run is pressed: brought into view, centred so the floating run bar doesn't cover it.
watch(nudged, on => {
  if (on) void fold.value?.show();
});
/** The player closed the box a long run opened: it stays closed for that run. */
function onFoldToggle(open: boolean): void {
  if (!open) dismissStepAwayNudge(props.kind);
}
/** The four ticks: the account's consents (composables/useConsent.ts); `options` follows them. */
const carryOn = useConsent('carryOn').agreed;
const watchTab = useConsent('watchTab').agreed;
const phone = useConsent('watchPhone').agreed;
const autoSend = useConsent('autoSend').agreed;
const everyLabel = computed(() => {
  const h = Math.round(options.value.autoSendEveryMin / 60);
  return h === 1 ? '1 hour' : `${h} hours`;
});

// ------------------------------------------------------------------ send my best so far

/** A run of this screen's kind is going and may send its best so far. */
const autoHere = computed(() => store.bestSoFar?.kind === (props.kind === 'deadline' ? 'deadline' : 'fastest'));
const autoLine = computed(() => (autoHere.value ? store.bestSoFarAutoLine : ''));

// ------------------------------------------------------------------ watch from your phone

const phoneOptions = watchOptions;
const phoneAvailable = watchLinkAvailable();
const phoneLink = computed(() => activeWatch.value);
const topicOk = computed(() => isNtfyTopic(phoneOptions.value.ntfyTopic));
// A random topic the first time notifications are ticked (or when the box was emptied).
watch(
  () => phoneOptions.value.ntfy,
  on => {
    if (on && !phoneOptions.value.ntfyTopic) phoneOptions.value.ntfyTopic = newNtfyTopic();
  },
  { immediate: true }
);
/** No update sent yet: "Sending the first update" gets the moving dots (spec-dots, 1 Nov 2026). */
const phoneSending = computed(() => phoneLine.value === 'Sending the first update');
const phoneLine = computed(() => {
  const a = phoneLink.value;
  if (!a) return '';
  if (a.status !== 'running')
    return a.status === 'finished'
      ? 'The run finished; the link says so.'
      : a.status === 'failed'
        ? 'The run stopped with an error; the link says so.'
        : 'The run stopped; the link says so.';
  if (a.lastError && (!a.lastOkAt || (a.lastTryAt ?? 0) > a.lastOkAt))
    return `Last update didn't go (${a.lastError}). It tries again in 5 minutes.`;
  return a.lastOkAt
    ? `Last update sent at ${clock12(a.lastOkAt)}. Next in about 5 minutes.`
    : 'Sending the first update';
});
/** Updates to the phone link failing in a row, for this panel's own run only. */
const phoneFailing = computed(() => {
  const a = phoneLink.value;
  return a && a.kind === props.kind ? watchFailingNote(a) : '';
});
/** The QR code, drawn here from the link (the qrcode library, loaded only when there is one). */
const qrSvg = ref('');
watch(
  () => phoneLink.value?.url,
  async url => {
    qrSvg.value = '';
    if (!url) return;
    try {
      const QR = await import('qrcode');
      const svg = await QR.toString(url, { type: 'svg', margin: 1, errorCorrectionLevel: 'M' });
      if (phoneLink.value?.url === url) qrSvg.value = svg;
    } catch {
      // no picture; the link and Copy still work
    }
  },
  { immediate: true }
);

// ------------------------------------------------------------------ the watcher tab

const popupBlocked = ref(false);
const watcherAge = ref<number | null>(null);
/** Waiting for a watcher just opened to check in (WATCHER_CONFIRM_MS). */
const confirmTimer = ref<ReturnType<typeof setTimeout> | null>(null);
const watcherOk = computed(() => watcherAge.value !== null && watcherAge.value < 3 * 60_000);
const browser = detectBrowser();
const help = browserHelp(browser.browser, typeof location === 'undefined' ? '' : location.host);
const tip = backgroundOpenTip(browser.os);
const watcherHref = watcherUrl();
const copied = ref('');
function copy(text: string): void {
  void navigator.clipboard?.writeText(text).then(
    () => {
      copied.value = text;
      setTimeout(() => copied.value === text && (copied.value = ''), 1500);
    },
    () => undefined
  );
}
function readWatcher(): void {
  const at = watcherSeenAt();
  watcherAge.value = at ? Math.max(0, Date.now() - at) : null;
}
/** A watcher tab was just asked for: it checks in as it loads (one already open answers the ping),
 *  or the browser blocked it. Opened with `noopener` (its own process), so there's no window handle
 *  to tell a block by. */
function awaitCheckIn(): void {
  const clickedAt = Date.now();
  popupBlocked.value = false;
  setTimeout(readWatcher, 1500);
  if (confirmTimer.value) clearTimeout(confirmTimer.value);
  confirmTimer.value = setTimeout(() => {
    confirmTimer.value = null;
    readWatcher();
    popupBlocked.value = watcherSeenAt() < clickedAt;
  }, WATCHER_CONFIRM_MS);
}
function openWatcherTab(): void {
  openWatcher();
  awaitCheckIn();
}
/** The link opens the tab itself (so ⌘/Ctrl-click or middle-click can put it in the background). */
function onWatcherLink(): void {
  pingWatcher();
  awaitCheckIn();
}
function onWatcherAux(e: MouseEvent): void {
  if (e.button === 1) onWatcherLink();
}
function onStorage(e: StorageEvent): void {
  if (e.key === WATCHER_SEEN_KEY) {
    readWatcher();
    if (watcherOk.value) popupBlocked.value = false;
  }
}
if (typeof window !== 'undefined') window.addEventListener('storage', onStorage);
function onWatch(on: boolean): void {
  watchTab.value = on;
  // Ticking is a click, so the browser lets the page open a tab now (and only now).
  if (on) openWatcherTab();
  else popupBlocked.value = false;
}
const watcherTimer = setInterval(readWatcher, 15_000);
readWatcher();

// ------------------------------------------------------------------ carry on by itself

const countdown = ref(0);
watch(countdown, n => emit('countdown', n));
/** Said when another tab is running the run this tab would carry on. */
const ELSEWHERE_NOTE = "The run is still going in another tab, so this tab won't start it again. You can close this tab.";
const autoNote = ref('');
// This tab starts its own run after saying another tab's run is going (QA 26 Oct): the note no longer fits.
watch(
  () => store.busy,
  busy => {
    if (busy && autoNote.value.startsWith(ELSEWHERE_NOTE)) autoNote.value = '';
  }
);
let account = '';
let lockHeld = false;
let goAt = 0;
let tickTimer: ReturnType<typeof setInterval> | null = null;
let giveUpTimer: ReturnType<typeof setTimeout> | null = null;
let stuckTimer: ReturnType<typeof setTimeout> | null = null;
let stopWatch: (() => void) | null = null;

async function runLockHeld(): Promise<boolean> {
  try {
    const locks = (navigator as Navigator & { locks?: LockManager }).locks;
    const state = await locks?.query();
    return !!state?.held?.some(l => l.name === 'ascension-planner:chain-search');
  } catch {
    return false;
  }
}

function settle(): void {
  decided.add(props.kind);
  stopWatch?.();
  stopWatch = null;
  if (giveUpTimer) clearTimeout(giveUpTimer);
  giveUpTimer = null;
}

function evaluate(final = false): void {
  if (decided.has(props.kind) || countdown.value > 0) return;
  // Something is loading or running: wait for it.
  if (store.busy && !final) return;
  const mark = readRunMark();
  if (lockHeld && mark?.status === 'running' && mark.kind === props.kind) {
    settle();
    autoNote.value = ELSEWHERE_NOTE;
    return;
  }
  const v = autoCarryOnVerdict({
    mark,
    kind: props.kind,
    account,
    now: Date.now(),
    crash: store.lastCrash?.last ?? null,
    lockHeld,
    canCarryOn: props.canCarryOn && !store.busy,
  });
  if (v.go) {
    settle();
    goAt = Date.now() + COUNTDOWN_SECONDS * 1000;
    countdown.value = COUNTDOWN_SECONDS;
    tickTimer = setInterval(tick, 500);
    return;
  }
  // Its unfinished run may still be loading; only the last look gives up on it.
  if ((v.why === 'cannot' || v.why === 'no-crash') && !final) return;
  settle();
  if (v.why === 'cannot') {
    stepAwayGiveUp('stuck');
    // Nothing to carry on from: a run first saves after its first batch, about a minute in.
    const early = !!mark && mark.beatAt - mark.startedAt < EARLY_CRASH_MS;
    autoNote.value = early
      ? "The last run can't carry on by itself: it crashed before its first save point, about a minute in. Press Run again."
      : "The last run can't carry on by itself, so it's waiting for you. See the unfinished run above.";
  } else if (v.why === 'guard') {
    stepAwayGiveUp('stuck');
    autoNote.value = `It stopped ${MAX_REOPENS_PER_HOUR} times in the last hour, so it won't carry on by itself again for now. Carry on by hand when you're ready.`;
  }
}

/** Stop the countdown without a word: the player started something here by hand. */
function quietCancel(): void {
  if (tickTimer) clearInterval(tickTimer);
  tickTimer = null;
  countdown.value = 0;
}

function tick(): void {
  // Find pressed (or anything else started) during the countdown: that run is the player's choice,
  // and go() would otherwise find its run lock and call it "another tab".
  if (store.busy) {
    quietCancel();
    return;
  }
  const left = Math.ceil((goAt - Date.now()) / 1000);
  if (left > 0) {
    countdown.value = left;
    return;
  }
  if (tickTimer) clearInterval(tickTimer);
  tickTimer = null;
  countdown.value = 0;
  void go();
}

async function go(): Promise<void> {
  // Started here by hand at the last moment: the player's own run, nothing to say.
  if (store.busy) return;
  if (await runLockHeld()) {
    if (store.busy) return;
    autoNote.value = ELSEWHERE_NOTE;
    return;
  }
  const startedBefore = Date.now();
  const n = stepAwayBeginCarryOn();
  autoNote.value = n ? `Carried on by itself with ${n} worker${n === 1 ? '' : 's'}.` : 'Carried on by itself.';
  emit('carry-on');
  // A carry-on that never got going (its save would not load, a setting refused): say so, and stand
  // the watcher down rather than have it reopen a page that cannot help.
  stuckTimer = setTimeout(() => {
    const m = readRunMark();
    if (!store.busy && (!m || m.startedAt < startedBefore)) {
      stepAwayGiveUp('stuck');
      autoNote.value = "It couldn't carry on by itself. Use Carry on from where it stopped when you're ready.";
    }
  }, 120_000);
}

function cancel(): void {
  if (tickTimer) clearInterval(tickTimer);
  tickTimer = null;
  countdown.value = 0;
  stepAwayGiveUp('stopped');
  autoNote.value = "Cancelled. It won't carry on by itself; carry on by hand whenever you like.";
}

defineExpose({ cancel });

onMounted(async () => {
  if (decided.has(props.kind)) return;
  const mark = readRunMark();
  // The common case, decided without hashing anything: the last run here wasn't set to carry on.
  // A run that failed with an error counts as a crash (search/stepAway.ts `autoCarryOnVerdict`).
  if (
    !mark ||
    !mark.autoCarryOn ||
    (mark.status !== 'running' && mark.status !== 'failed') ||
    mark.kind !== props.kind
  ) {
    decided.add(props.kind);
    return;
  }
  try {
    account = props.playerId ? await hashID(props.playerId) : '';
  } catch {
    account = '';
  }
  lockHeld = await runLockHeld();
  stopWatch = watch(
    () => [store.lastCrash, props.canCarryOn, store.busy],
    () => evaluate(),
    { immediate: true }
  );
  // The panel loads its unfinished run a moment after it appears; give it that long.
  giveUpTimer = setTimeout(() => evaluate(true), 20_000);
});

onUnmounted(() => {
  clearInterval(watcherTimer);
  if (confirmTimer.value) clearTimeout(confirmTimer.value);
  window.removeEventListener('storage', onStorage);
  stopWatch?.();
  if (giveUpTimer) clearTimeout(giveUpTimer);
  if (stuckTimer) clearTimeout(stuckTimer);
  if (tickTimer) {
    // Left mid-countdown (another screen): decide again if the panel comes back.
    clearInterval(tickTimer);
    countdown.value = 0;
    decided.delete(props.kind);
  }
});
</script>
