/**
 * Whether the loaded save's gear has an instant answer of its own (search/tablePrefetch.ts
 * `gearCoverage`), for the Science tab's "Any other gear" card. Worked out the way the instant answer
 * looks its tables up (InstantRoute.vue, useTablePrefetch.ts): the table list, the save's own table
 * name and its gear's names. Only while `active()` is true (Science is open), once per save; null
 * until known or when the list can't be read.
 */
import { ref, watch, type Ref } from 'vue';
import { useChainSearchStore } from '@/stores/chainSearch';
import { useInitialStateStore } from '@/stores/initialState';
import { deliveryKey, deliveryTableFile, earningsKey, earningsTableFile, gearStamp, gearTableFiles, ownTableNames } from '@/search/tableGear';
import { gearCoverage, type GearCoverage } from '@/search/tablePrefetch';
import { MAXED_TABLE_FILE, type TableEntry } from '@/search/tableBracket';
import type { TableHeader } from '@/search/precomputedTable';

export function useGearCoverage(active: () => boolean): Ref<GearCoverage | null> {
  const store = useChainSearchStore();
  const initial = useInitialStateStore();
  const coverage = ref<GearCoverage | null>(null);
  let doneFor = '';

  /** `key`: the account, the save's time and the TE the card reads (see the watch): the answer is for that save. */
  async function run(id: string, key: string): Promise<void> {
    try {
      const res = await fetch(`${import.meta.env.BASE_URL}precompute/tables.json`, { cache: 'no-cache' });
      if (!res.ok || /text\/html/.test(res.headers.get('content-type') ?? '')) return;
      const entries = (await res.json()) as TableEntry[];
      const k3 = entries.find(e => e.file === MAXED_TABLE_FILE)?.k3 as TableHeader['k3'] | undefined;
      const stamp = k3 ? gearStamp(store.collectInputs(), store.readInventory().earnings, k3.research) : null;
      // Every name the instant answer tries: each `.v2` name, then the plain one (tableGear.ts).
      const gear = stamp ? await gearTableFiles(stamp) : [];
      // The table built on their delivery set, under its alias (QA batch 11, 24 Nov 2026).
      const dKey = deliveryKey(stamp?.deliveryFull);
      const delivery = dKey ? await deliveryTableFile(dKey) : null;
      // The table built on their earnings set, under its alias (Iron's low-artifact table, 5 Dec 2026).
      const eKey = earningsKey(stamp?.earnings);
      const earnings = eKey ? await earningsTableFile(eKey) : null;
      const own = await ownTableNames(id);
      const te = store.currentTE > 0 ? Math.floor(store.currentTE) : undefined;
      if (doneFor === key) coverage.value = gearCoverage(entries, own, gear, delivery, earnings, te);
    } catch {
      // Unknown: the card says nothing about the player's own gear.
    }
  }

  watch(
    () => {
      const raw = initial.rawBackup as { eiUserId?: string; approxTime?: number } | null;
      return [active(), raw?.eiUserId, Math.floor(raw?.approxTime ?? 0), Math.floor(store.currentTE)] as const;
    },
    ([on, id, approxTime]) => {
      if (!on || !id) return;
      // Per account AND save AND TE (review of d59e43f74, 6 Dec 2026): a newer save of the same account moves the TE across an
      // earnings table's from/to (Iron at 103 then 104) or changes the gear; keyed on the id alone the card kept the old answer.
      const key = `${id}|${Math.floor(store.currentTE)}|${approxTime}`;
      if (doneFor === key) return;
      doneFor = key;
      coverage.value = null;
      void run(id, key);
    },
    { immediate: true }
  );
  return coverage;
}
