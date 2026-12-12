<!--
  THE HUMILITY STOPS DROPDOWN, ON MY RUNS (Jordan, 11 Dec 2026: "move the dropdown to the my runs ... instead of the settings"; the
  My runs design's note: a closed control that always shows the current choice, beside the build-up tracker). The same setting Setup
  had, no copy of it: the shared `humilityMode` ref and `setHumilityMode` (lib/sendShipsSetting.ts, key aap.humilityMode), so the
  tracker's "send your ships" line and the rockets card's stay card read it at once. This browser only; never a search input. The
  words are Words' approved ones (lib/sendShipsWords.ts); the options are whatever that list holds, so another one needs no change here.
-->
<template>
  <div class="rounded-xl border border-slate-200 px-3 py-2 min-w-0" data-testid="myruns-humility-mode">
    <label for="myruns-humility-mode-select" class="block text-body font-bold text-slate-800">{{ HUMILITY_MODE_LABEL }}</label>
    <select
      id="myruns-humility-mode-select"
      class="mt-1 min-h-[44px] w-full min-w-0 max-w-full sm:max-w-xs rounded-lg border border-slate-300 bg-white px-3 text-body"
      aria-describedby="myruns-humility-mode-help"
      :value="humilityMode"
      @change="setHumilityMode(($event.target as HTMLSelectElement).value as HumilityMode)"
    >
      <option v-for="(label, m) in HUMILITY_MODE_OPTIONS" :key="m" :value="m" :selected="m === humilityMode">{{ label }}</option>
    </select>
    <p id="myruns-humility-mode-help" class="mt-1 text-small text-slate-600 max-w-prose">{{ HUMILITY_MODE_HELP[humilityMode as keyof typeof HUMILITY_MODE_HELP] }}</p>
  </div>
</template>

<script setup lang="ts">
import { humilityMode, setHumilityMode, type HumilityMode } from '@/lib/sendShipsSetting';
import { HUMILITY_MODE_HELP, HUMILITY_MODE_LABEL, HUMILITY_MODE_OPTIONS } from '@/lib/sendShipsWords';
</script>
