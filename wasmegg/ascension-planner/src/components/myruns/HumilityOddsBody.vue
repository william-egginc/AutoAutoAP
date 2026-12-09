<!--
  The Humility odds, for a best ship and a stop's length (lib/humilityOdds.ts `oddsFor`): per piece, the share of simulated players
  holding it at T4 and at the M level after 1, 2 and 6 stops, the stay the numbers are for, the cost of staying, and the
  simulation's assumptions. Drawn only when the card (HumilityOddsCard.vue) is open and the lookup has loaded. The words are a DRAFT
  (lib/humilityOddsWords.ts). No number of its own: every figure is the lookup's.
-->
<template>
  <div class="space-y-3" data-testid="humility-odds-body">
    <p class="text-small text-gray-600">{{ stayLine }}</p>
    <template v-if="odds">
      <div class="overflow-x-auto">
        <table class="w-full text-small border-collapse">
          <thead>
            <tr class="text-left text-gray-600">
              <th class="py-1 pr-2 font-bold" scope="col"></th>
              <th v-for="s in file.stops" :key="s" class="py-1 px-2 font-bold" scope="col">{{ oddsStopHead(s) }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="row in odds.rows" :key="row.piece" class="border-t border-gray-200">
              <th class="py-1 pr-2 text-left font-normal" scope="row">{{ ODDS_PIECE_NAMES[row.piece] }}</th>
              <td v-for="s in row.stops" :key="s.stop" class="py-1 px-2 tabular-nums">
                <template v-if="s.t4 !== null && s.m !== null">{{ s.t4 }}% / {{ s.m }}%</template>
                <span v-else class="text-gray-500">{{ ODDS_NO_ESTIMATE }}</span>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <p class="text-small text-gray-600">Each cell: {{ ODDS_T4_HEAD }} / {{ ODDS_M_HEAD }}, as a share of the players simulated.</p>
    </template>
    <p v-else class="text-small text-gray-600">{{ oddsShipNote(false) }}</p>
    <p v-if="cost" class="text-small text-gray-600">{{ cost }}</p>
    <ul class="list-disc pl-5 text-small text-gray-600 space-y-0.5" data-testid="humility-odds-assumptions">
      <li v-for="line in oddsAssumptions(file)" :key="line">{{ line }}</li>
    </ul>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';

import { formatDuration } from '@/lib/format';
import { oddsFor, type OddsFile } from '@/lib/humilityOdds';
import {
  ODDS_M_HEAD,
  ODDS_NO_ESTIMATE,
  ODDS_PIECE_NAMES,
  ODDS_T4_HEAD,
  oddsAssumptions,
  oddsCostLine,
  oddsShipNote,
  oddsStayLine,
  oddsStopHead,
} from '@/lib/humilityOddsWords';

const props = defineProps<{
  file: OddsFile;
  /** A study ship ('henerprise'); null: not chosen yet. */
  ship: string | null;
  /** The stop's length, days. */
  stayDays: number;
}>();

const odds = computed(() => (props.ship ? oddsFor(props.file, props.ship, props.stayDays) : null));
const stayLine = computed(() => {
  const stopText = formatDuration(props.stayDays * 86400);
  const o = odds.value;
  const studied = o?.stay ?? props.file.stays[0];
  return oddsStayLine(stopText, props.stayDays, studied, o?.exact ?? false, o?.beyond ?? null);
});
const cost = computed(() => oddsCostLine(props.file));
</script>
