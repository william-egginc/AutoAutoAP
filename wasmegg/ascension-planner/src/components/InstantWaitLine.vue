<template>
  <p v-if="instantWait.text" class="sm:hidden mt-2 text-body text-slate-600 flex flex-wrap items-center gap-x-2 gap-y-1" data-testid="instant-wait-line">
    <span>{{ instantWait.text }}<AnimatedDots /></span>
    <button type="button" class="font-bold text-indigo-700 underline min-h-[44px] px-1" data-testid="instant-wait-jump" @click="jump">{{ JUMP_TO_ANSWER }}</button>
  </p>
</template>

<script setup lang="ts">
import AnimatedDots from '@/components/auto/AnimatedDots.vue';
import { instantWait, JUMP_TO_ANSWER } from '@/lib/instantWait';

/** Scroll to the answer's section (the screen's `data-region="answer"`). */
function jump(): void {
  document.querySelector('[data-region="answer"]')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
}
</script>
