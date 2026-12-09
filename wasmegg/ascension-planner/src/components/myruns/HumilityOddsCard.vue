<!--
  My runs' Humility odds card (Jordan, 9 Dec 2026: "add it to the site so that it pulls their artifacts and can make
  recommendations", scope (a)). At the Humility stop of the ascension being followed (lib/humilityStop.ts), collapsed, beside the
  rockets row (RunsRockets.vue). A tap loads study A's lookup (lib/humilityOdds.ts `loadOdds`, by import(): nothing is fetched
  before) and shows what a typical player holds after 1, 2 and 6 stops of this length, for the player's best ship. The planner does
  not compute what a stop earns, so the ship is the player's choice, prefilled from the biggest ship the save has launched. The words
  are a DRAFT for Words and Jordan (lib/humilityOddsWords.ts).
-->
<template>
  <section v-if="stop && initialStateStore.proPermit && humilityOddsOn" class="rounded-lg border border-amber-200 bg-amber-50/40" data-testid="humility-odds">
    <button
      type="button"
      class="w-full flex items-center justify-between gap-3 px-3 py-2.5 text-left min-h-[44px]"
      :aria-expanded="open"
      data-testid="humility-odds-toggle"
      @click="open = !open"
    >
      <span>
        <span class="label text-amber-700">{{ ODDS_TITLE }}</span>
        <span class="block text-small text-gray-600 mt-0.5">{{ collapsedLine }}</span>
      </span>
      <span
        class="flex-shrink-0 px-2 py-1 text-small font-bold rounded-md border"
        :class="open ? 'border-gray-300 bg-white text-gray-600' : 'border-amber-600 bg-amber-600 text-white'"
      >
        {{ open ? ODDS_HIDE : ODDS_OPEN }}
      </span>
    </button>

    <div v-if="open" class="border-t border-amber-100 p-3 space-y-3">
      <template v-if="file">
        <div class="flex flex-wrap items-center gap-2">
          <label for="humility-odds-ship" class="text-small font-bold text-gray-700">{{ ODDS_SHIP_LABEL }}</label>
          <select
            id="humility-odds-ship"
            v-model="shipModel"
            class="rounded-md border border-gray-300 bg-white px-2 py-1 text-small min-h-[36px]"
            data-testid="humility-odds-ship"
          >
            <option v-if="!ship" value="">{{ ODDS_PICK_SHIP }}</option>
            <option v-for="s in ODDS_SHIPS" :key="s" :value="s">{{ ODDS_SHIP_NAMES[s] }}</option>
          </select>
          <button
            v-if="!optimizer.player && !chosen"
            type="button"
            class="text-small font-bold text-blue-600 hover:text-blue-700 disabled:opacity-50"
            :disabled="optimizer.saveLoading"
            @click="optimizer.loadSave()"
          >
            {{ ODDS_LOAD_SAVE }}
          </button>
        </div>
        <p class="text-small text-gray-600">{{ oddsShipNote(fromSave) }}</p>
        <HumilityOddsBody :file="file" :ship="ship" :stay-days="stayDays" />
      </template>
      <p v-else-if="loadError" class="text-small text-red-600">{{ loadError }}</p>
      <p v-else role="status" class="flex items-center gap-2 text-small text-gray-600">
        <InlineSpinner />
        Loading the odds<AnimatedDots />
      </p>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, ref, shallowRef, watch } from 'vue';

import InlineSpinner from 'ui/components/planners/InlineSpinner.vue';

import AnimatedDots from '@/components/auto/AnimatedDots.vue';
import HumilityOddsBody from './HumilityOddsBody.vue';
import { formatDuration } from '@/lib/format';
import { humilityOddsOn } from '@/lib/humilityOddsSetting';
import { highestShip, loadOdds, ODDS_SHIPS, type OddsFile, type OddsShip } from '@/lib/humilityOdds';
import {
  ODDS_HIDE,
  ODDS_LOAD_SAVE,
  ODDS_OPEN,
  ODDS_PICK_SHIP,
  ODDS_SHIP_LABEL,
  ODDS_SHIP_NAMES,
  ODDS_TITLE,
  oddsCollapsedLine,
  oddsShipNote,
} from '@/lib/humilityOddsWords';
import type { HumilityStop } from '@/lib/humilityStop';
import { plainError } from '@/lib/plainError';
import { useHumilityOptimizerStore } from '@/stores/humilityOptimizer';
import { useInitialStateStore } from '@/stores/initialState';

const props = defineProps<{
  /** The Humility stop of the ascension being followed (useNowPage `humilityStop`); null: nothing to show. */
  stop: HumilityStop | null;
  zone: string;
}>();

const optimizer = useHumilityOptimizerStore();
const initialStateStore = useInitialStateStore();

const open = ref(false);
const file = shallowRef<OddsFile | null>(null);
const loadError = ref('');
// Loaded on the first open, kept for the session; nothing is fetched before.
watch(
  open,
  async o => {
    if (!o || file.value) return;
    loadError.value = '';
    try {
      file.value = await loadOdds();
    } catch (err) {
      loadError.value = plainError(err, "Couldn't load the odds. Try again.");
    }
  },
  { immediate: true }
);

// The player's own pick, else the biggest ship the save has launched.
const chosen = ref<OddsShip | null>(null);
const fromSaveShip = computed(() => highestShip(optimizer.player?.shipsConfig?.shipVisibility));
const ship = computed<OddsShip | null>(() => chosen.value ?? fromSaveShip.value);
const fromSave = computed(() => chosen.value === null && fromSaveShip.value !== null);
const shipModel = computed<string>({
  get: () => ship.value ?? '',
  set: v => {
    chosen.value = (ODDS_SHIPS as readonly string[]).includes(v) ? (v as OddsShip) : null;
  },
});

const stayDays = computed(() => (props.stop ? props.stop.lengthSeconds / 86400 : 0));
const collapsedLine = computed(() =>
  oddsCollapsedLine(`${props.stop?.approximate ? 'About ' : ''}${formatDuration(props.stop?.lengthSeconds ?? 0)}`, ship.value ? ODDS_SHIP_NAMES[ship.value] : null)
);
</script>
