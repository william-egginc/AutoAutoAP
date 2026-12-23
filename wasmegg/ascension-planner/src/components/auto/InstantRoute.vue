<!--
  The instant answer: the fastest route from a precomputed table (search/precomputedTable.ts,
  search/routeFinder.ts) instead of a search. Allan's idea (1 Oct 2026): every fresh ascension a maxed
  account can make, simulated once per start TE and Pacific hour of the week, so a route is arithmetic.
  It looks at every checkpoint at every TE and every number of ascensions, in about a second.

  What it is exactly and what it adjusts for:
    - each ascension's time comes from the simulator's own build, and the waits after it are the
      simulator's own arithmetic, so a route priced here matches the simulator to the second when the
      account matches the table's (scripts/precompute.ts --verify);
    - the first ascension is the player's own: continue current ascension from their save when the
      continue rule takes it, otherwise a fresh build moved onto their real egg counts;
    - other gear: the table's account is maxed (perfect delivery, Clothed TE bonus 128.71); with no
      table of this simulator built on the player's gear, the maxed table is moved to it (instant answer
      v2, the form G: search/instantGear.ts): the whole Clothed-TE gap (earnings set, colleggtibles,
      lab) as a row shift, delivery at the player's own rate.
  With "Works inside my hours", each prestige waits for the player's hours and the wait is priced
  (routeFinder.ts `hours`); with held shifts on, the shifts inside each ascension wait for them too, as
  the simulator holds them (instant answer v2: a version 2 table's held tails, `instantTail`).
  What it leaves out: playing hours (or, with that box, only the shifts' hours), time off and dated
  milestones (said beside the result), and the
  history of how a player reached each TE (shown to barely matter on the board). The searches under the
  answer (Fast, Exact, Custom) price routes with the full simulator; this card only points to their result
  (wireframes/price-route-v2, Jordan 23 Oct 2026: nothing prices it here, the instant numbers never change by themselves).
-->
<template>
  <!-- On a phone the green box is the card (Jordan, 12 Nov 2026 pm; phone proposal item a): the outer card's border,
       background and padding from sm up only, so the box's text gets 42 px more width at 390. -->
  <section v-if="!noTable" class="sm:rounded-2xl sm:border border-emerald-200 sm:bg-white sm:p-4 space-y-3">
    <!-- Said to a screen reader (lib/liveStatus.ts): "Working out the instant answer", then "Instant Answer ready". -->
    <p class="sr-only" role="status" aria-live="polite" data-testid="instant-live">{{ instantLive }}</p>
    <div class="flex flex-wrap items-baseline justify-between gap-2">
      <h3 class="text-title font-bold text-slate-900">
        Instant Answer
        <span
          v-if="own"
          class="ml-1 px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-800 label"
          >your gear</span
        >
      </h3>
      <!-- The saved answer (the card clean-up, Jordan 12 Nov 2026): one line beside the heading, its sentence behind the
           "?" word for word (lib/instantCardWords.ts), Work it out again beside it (44 px on a phone). -->
      <p v-if="savedAt" class="flex flex-wrap items-center gap-x-2 text-small text-slate-600" data-testid="saved-answer">
        <span>{{ savedAnswerLabel(showNear(savedAt / 1000)) }}</span
        >{{ ' '
        }}<CardHelp>{{ savedFromSentence({ when: show(savedAt / 1000), planStart: answerStart ? show(answerStart) : null }) }}</CardHelp
        >{{ ' '
        }}<button
          type="button"
          class="inline-flex items-center min-h-[44px] sm:min-h-0 font-bold text-body text-emerald-800 underline hover:text-emerald-900 rounded focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
          @click="pressRun(true, 'again')"
        >
          {{ WORK_IT_OUT_AGAIN }}
        </button>
      </p>
      <span v-if="ms !== null && !moreTo" class="ml-auto inline-flex items-center gap-x-2 text-small text-slate-600">every route checked in {{ (ms / 1000).toFixed(1) }} s</span>
    </div>
    <!-- Work it out again's warning, right under the heading row it sits in. -->
    <InstantRunWarning
      v-if="warnHere(confirming, 'again')"
      at="again"
      @go="confirmRun(false)"
      @remember="confirmRun(true)"
      @cancel="confirming = null"
    />
    <!-- THE POINTER (lib/searchPointer.ts): a Fast, Exact or Custom result for this goal on this save, at the top,
         whether the instant answer is here, still working or missing. The only thing on this card a search changes. -->
    <InstantPointer v-if="pointer" :pointer="pointer" @see="seeResult" />
    <!-- Only when the answer really is the plain maxed one: with the form G (an own table refused as stale, G used)
         the one amber box under the answer says so instead (GearCaveat.vue `gearShift`). -->
    <p
      v-if="ownChanged && !shiftedTable"
      class="rounded-lg bg-amber-50 border border-amber-200 px-3 py-2 text-body text-amber-900"
      data-testid="instant-own-changed"
    >
      Your gear changed since your instant answer was made ({{ ownChanged }}), so this answer uses the instant answer
      for fully maxed gear instead.
    </p>

    <!-- Waiting for the save (search/startProvenance.ts): nothing is worked out from a restored draft or an
         account switch's quick load; an answer from before stays, labelled, until the new one. -->
    <p
      v-if="result && (resultFromBefore || store.startWait)"
      class="rounded-lg bg-amber-50 border border-amber-200 px-3 py-2 text-body font-bold text-amber-900"
      data-testid="instant-from-before"
    >
      {{ START_WAIT_LABEL }}
    </p>
    <!-- Cached answers first, then recheck (`staleAt`): the answer below is from before, until the fresh one is in.
         DRAFT words (Release 7 recalc, for the Words review): "(older version)" when an older build worked it out
         (`staleOlder`, lib/resultCode.ts). -->
    <p
      v-if="staleAt && result"
      class="rounded-lg bg-amber-50 border border-amber-200 px-3 py-1.5 text-small text-amber-900"
      role="status"
      data-testid="instant-stale"
    >
      From {{ show(staleAt / 1000) }}{{ staleOlder ? ' (older version)' : '' }}<template v-if="status === 'loading'">, checking<AnimatedDots /></template>
    </p>
    <p v-if="saveWaitText" class="text-body text-slate-600 flex items-center gap-2" data-testid="instant-wait-save">
      <span class="inline-block w-3 h-3 rounded-full border-2 border-emerald-500 border-t-transparent animate-spin" />
      <!-- search/startProvenance.ts keeps its "…" (a result-hash input): drawn as moving dots here (one flex item). -->
      <span><PendingText :text="saveWaitText" /></span>
    </p>
    <p
      v-else-if="atTarget && status !== 'loading'"
      class="rounded-lg bg-slate-50 border border-slate-200 px-3 py-2 text-body text-slate-600"
      data-testid="instant-at-target"
    >
      Your save is already at {{ Math.floor(store.currentTE) }} TE, at or past {{ target }} TE, so there is no route for
      the instant answer to find.{{ deadline || target >= 490 ? '' : ' Pick a higher target TE to plan further.' }}
    </p>
    <!-- Not once the run has failed (R8.1, 22 Nov 2026): an old-date answer kept after the failure leaves `deadlineStale` true, and the spinner hid the error. -->
    <p v-else-if="(status === 'loading' || deadlineStale) && status !== 'error'" class="text-body text-slate-600 flex items-center gap-2" data-testid="instant-loading">
      <span class="inline-block w-3 h-3 rounded-full border-2 border-emerald-500 border-t-transparent animate-spin" />
      <!-- The words, then the moving dots (spec-dots, 1 Nov 2026). -->
      <span><template v-if="deadlineStale && !loadingText">{{ DATE_CHANGED_WORKING }}<AnimatedDots /></template><template v-else>{{ loadingText }}<AnimatedDots v-if="loadingText" /></template></span>
    </p>
    <!-- Below the table's lowest TE: where the answer would be, what to do instead (NoInstantAnswer.vue). -->
    <NoInstantAnswer
      v-else-if="status === 'error' && below"
      :heading="noInstantHeading(below.from)"
      :sub="`Your TE now is ${below.te}.`"
      @by-date="emit('by-date')"
    >
      <template v-if="$slots['no-answer']" #default><slot name="no-answer" /></template>
    </NoInstantAnswer>
    <p
      v-else-if="status === 'error'"
      class="rounded-lg bg-amber-50 border border-amber-200 px-3 py-2 text-body text-amber-900"
      data-testid="instant-error"
    >
      {{ errorText }}
    </p>
    <!-- Never nothing (search/instantDeferral.ts idleLine): no answer, nothing loading or waited for, no error. -->
    <p
      v-else-if="!result && !waiting"
      class="text-body text-slate-600 flex flex-wrap items-center gap-2"
      data-testid="instant-idle"
    >
      <span
        v-if="idle.spin"
        class="inline-block w-3 h-3 rounded-full border-2 border-emerald-500 border-t-transparent animate-spin"
      />
      <!-- search/instantDeferral.ts keeps its "…" (a result-hash input): drawn as moving dots here. -->
      <span><PendingText :text="idle.text" /></span>
      <button
        v-if="idle.button"
        type="button"
        class="min-h-[44px] sm:min-h-0 font-bold text-body text-emerald-800 underline hover:text-emerald-900"
        data-testid="instant-idle-run"
        @click="pressRun(false, 'again')"
      >
        Work it out
      </button>
    </p>
    <InstantIntegrity v-if="status !== 'loading' && !atTarget" :state="integrity" />
    <!-- LOW-TE OPENING (auto/lowTeOpening.ts): search/instantIntegrity.ts lowTeOpeningNote. -->
    <p
      v-if="status !== 'loading' && !atTarget && lowTeNote && !below && !boxShown"
      class="rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-body text-sky-900"
      data-testid="instant-lowte"
    >
      {{ lowTeNote }}
    </p>

    <!-- A table from an older simulator (search/simVersion.ts): still shown, said so. -->
    <p
      v-if="status !== 'loading' && simNote"
      class="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-body text-amber-900"
      data-testid="instant-sim-version"
    >
      {{ simMismatchWords(simNote) }}
    </p>

    <p
      v-if="header?.fake"
      class="rounded-lg bg-rose-50 border border-rose-200 px-3 py-2 text-body font-bold text-rose-800"
    >
      Test instant answer: rows below what has been simulated are filled in from the nearest real ones, to try the page.
      These routes and dates are not real answers.
    </p>
    <p v-if="!confirming && runBusy && alongside" class="text-body text-slate-600" data-testid="instant-alongside">
      Running alongside your search: this uses more memory.
    </p>
    <p
      v-if="waiting"
      class="rounded-lg bg-amber-50 border border-amber-200 px-3 py-2 text-body text-amber-900 flex flex-wrap items-center gap-x-3"
      data-testid="instant-waits"
    >
      <span>{{ whileWaiting(!!result).text }}</span>
      <button
        type="button"
        class="font-bold text-body text-amber-900 underline"
        @click="pressRun(false, 'anyway')"
      >
        Work it out anyway
      </button>
    </p>
    <InstantRunWarning
      v-if="warnHere(confirming, 'anyway')"
      at="anyway"
      @go="confirmRun(false)"
      @remember="confirmRun(true)"
      @cancel="confirming = null"
    />
    <!-- No routes while the integrity check holds them back (search/instantIntegrity.ts). -->
    <template v-if="!integrityHold">

      <!-- The filters (remembered in this browser): the routes and the headline come from what is left. Not drawn when
           everything in it has gone to the screen's targets (`empty:hidden`: a Teleport leaves only comments behind;
           phone proposal item b, 12 Nov 2026). -->
      <div v-if="result" class="space-y-1 empty:hidden">
        <!-- With a More on the screen (`moreTo`, the simpler default page, 9 Nov 2026): the line under the title and its
             Why? go into More (moreEl). -->
        <Teleport :to="moreEl ?? 'body'" :disabled="!moreEl">
        <!-- THE ONE LINE UNDER THE TITLE (spec-slimcard; wireframes/instant-slim-v1, Jordan 5 Nov 2026; DRAFT words in
             lib/instantWords.ts): in place of the estimate line in the box, "These are instant answers…" (lib/searchPointer.ts
             INSTANT_ONE_LINE, no longer drawn), "Each prestige waits for your awake hours…" and "Your no-prestige days are
             kept…", which sit behind its "Why? ›". The line itself is the summary, as AnswerCaveatLine's. -->
        <div v-if="boxShown && headerLine" class="text-small text-slate-600 max-w-prose" data-testid="instant-header">
          <details data-testid="instant-header-why">
            <summary class="list-none [&::-webkit-details-marker]:hidden cursor-pointer min-h-[44px] sm:min-h-0 py-2.5 sm:py-0">
              <span data-testid="instant-header-line">{{ headerLine }}</span
              >{{ ' '
              }}<span class="font-bold text-slate-600 underline decoration-dotted underline-offset-2 whitespace-nowrap">Why? ›</span>
            </summary>
            <ul class="mt-1 space-y-1 list-disc pl-4 text-slate-600">
              <li data-testid="instant-estimate-why">{{ INSTANT_ESTIMATE_LINE }}</li>
              <li v-if="useHours">Each prestige waits for your awake hours (the times shown include the wait).</li>
              <!-- No prestige on these days (search/noPrestige.ts): held in every route here, hours ticked or not. -->
              <li v-if="noPrestigeOn" data-testid="instant-no-prestige">
                Your no-prestige days are kept: a prestige that would land on one waits for the next allowed time, and
                the farm keeps laying while it waits, {{ siloWords }} (the times shown include the wait).
              </li>
            </ul>
          </details>
        </div>
        </Teleport>
        <!-- THE FILTERS UNDER THE FILTERS BUTTON (Jordan, 12 Nov 2026 pm: always shown just below Filters, not in More;
             Filters itself still opens Setup): the awake-hours tick, the ascensions range and its line, and Prefer fewer
             ascensions, one place each (`filtersTo`, the screen's target under the button; without one, More; without
             that, here). -->
        <Teleport :to="filtersHome ?? 'body'" :disabled="!filtersHome">
        <div class="space-y-1" data-testid="instant-filters">
        <div class="flex flex-wrap items-center gap-x-4 gap-y-1 text-body text-slate-600">
          <label v-if="hoursOn" class="flex items-center gap-2 cursor-pointer">
            <input
              :checked="filters.inHours"
              type="checkbox"
              class="rounded border-slate-300"
              data-testid="inside-hours"
              @change="setInsideHours(($event.target as HTMLInputElement).checked)"
            />
            Works inside my awake hours
          </label>
          <!-- The ascensions range (Jordan, 24 Oct 2026; was "At most N ascensions"): blank is no bound; an end set past
               the other moves the other along (search/instantFilters.ts `setBound`). Set on change, not each key. -->
          <span class="flex items-center gap-2" data-testid="instant-asc-range">
            Ascensions from
            <input
              :value="ascShown('min')"
              type="number"
              inputmode="numeric"
              min="1"
              :max="MAX_ASCENSIONS"
              placeholder="any"
              aria-label="Fewest ascensions (blank for any)"
              class="w-14 min-h-[44px] sm:min-h-0 rounded-lg border-slate-200 text-base sm:text-body py-0.5 px-2"
              data-testid="instant-min-ascensions"
              @input="ascDraft.min = ($event.target as HTMLInputElement).value"
              @change="setAscBound('min', $event)"
            />
            to
            <input
              :value="ascShown('max')"
              type="number"
              inputmode="numeric"
              min="1"
              :max="MAX_ASCENSIONS"
              placeholder="any"
              aria-label="Most ascensions (blank for any)"
              class="w-14 min-h-[44px] sm:min-h-0 rounded-lg border-slate-200 text-base sm:text-body py-0.5 px-2"
              data-testid="instant-max-ascensions"
              @input="ascDraft.max = ($event.target as HTMLInputElement).value"
              @change="setAscBound('max', $event)"
            />
          </span>
        </div>
        <p v-if="rangeText" class="text-body text-slate-600 max-w-prose" data-testid="instant-range-note">
          Only routes with {{ rangeText }} {{ rangeText.endsWith(' 1') ? 'ascension' : 'ascensions' }}: the box and the rows below leave the others out.
        </p>
        <!-- Prefer fewer ascensions (was above the table in More): the same control, its goal's margin (TE on By a date,
             time on Fastest), when there is more than one count to choose from. -->
        <PreferFewerControl
          v-if="deadline ? !!result.byDate && dateRows.length > 1 : !!boxLead"
          v-model="preferMargin"
          :goal="deadline ? 'date' : 'fastest'"
        />
        </div>
        </Teleport>
        <p v-if="useHours && openingNote === 'morning'" class="text-body text-slate-600 max-w-prose" data-testid="held-opening">
          A stop reached late in your day waits for the next morning to prestige: an ascension's first shifts come in
          its first hours, and started that late some would fall after your awake hours end, which the instant answer can't
          time.
        </p>
        <p v-else-if="useHours && openingNote === 'uncertain'" class="text-body text-amber-800 max-w-prose" data-testid="held-opening">
          Less certain with these awake hours: an ascension's first shifts take longer than your awake hours last, so some of them
          will wait for you in ways the instant answer can't time. A search below simulates them.
        </p>
        <p v-if="backgroundStatus === 'running'" class="text-body text-slate-600">
          Polishing the routes in the background<AnimatedDots />
        </p>
        <!-- The nearest-gear pricing says something on its own only without the box (its bound otherwise sits in
             the box's one caveat line): no "Pricing…" line that ends in nothing (UX review 26 Oct 2026, item 7). -->
        <p v-if="bracketStatus === 'running' && !boxShown" class="text-body text-slate-600 max-w-prose" data-testid="instant-bracket-running">
          Pricing your route on the instant answers for the closest stronger and weaker gear on this site<AnimatedDots />
        </p>
        <!-- With the answer's box on screen, the bound is in its one caveat line (AnswerCaveatLine, under "Why?"). -->
        <p v-else-if="bracketText && !boxShown" class="text-body text-slate-700">{{ bracketText }}</p>
      </div>

      <!-- THE INSTANT CARD (wireframes/price-route-v2, Jordan 23 Oct 2026): the green box and the counts list show the
           instant answer only, and never change by themselves (nothing on this card prices a route). A search below has
           its own result card; once it has one for this goal, the pointer line at the bottom points to it. -->
      <template v-if="result && deadline && !deadlineStale">
        <div class="rounded-xl bg-emerald-50 border border-emerald-200 px-3 sm:px-4 py-3 space-y-1" data-testid="instant-box">
          <div class="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span class="label text-emerald-700"
              >Highest TE by {{ deadlineLabelTime(deadline) }}</span
            >
            <!-- Q6: the box leads with the fewest ascensions inside the player's margin (search/preferFewer.ts). -->
            <span
              v-if="preferPicked"
              class="px-1.5 py-0.5 rounded bg-emerald-700 text-white label"
              data-testid="prefer-fewer-chip"
              >{{ preferCopy.chip }}</span
            >
          </div>
          <template v-if="result.byDate">
            <div class="flex flex-wrap items-baseline gap-x-3">
              <span class="text-headline font-black text-slate-900">{{ dateBoxOf(result.byDate).endTE }} TE</span>
              <!-- Tight under a day, or inside the gear caveat's window when it shows (lib/spareLine.ts). -->
              <span
                class="text-title font-bold"
                :class="dateSpare?.tight ? 'text-amber-700' : 'text-emerald-800'"
                data-testid="box-spare"
                >{{ dateSpare?.text }}</span
              >
              <span
                v-if="dateSpare?.tight"
                data-testid="box-tight"
                class="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 label"
                >{{ closeCall ? CLOSE_CALL_TAG : 'tight' }}</span
              >
            </div>
            <!-- The route worked out exactly in the background (R10 option C, 21 Nov 2026; ExactLine.vue). -->
            <ExactLine :state="exactView" :instant-end="dateBoxOf(result.byDate).end" :zone="zone" :goal="'date'" :two="twoShown" @start="exact.start()" @stop="exact.stop()" @toggle-faster="toggleFaster" />
            <!-- A close call (lib/closeCallWords.ts): not shown as reached; points to Custom, or to its confirmed TE. -->
            <p v-if="closeCall" class="text-body text-amber-800" data-testid="box-close-call">{{ closeCall }}</p>
            <!-- The prompt to check it: a Fast run for this goal (Jordan, 15 Nov 2026), for a close call only. -->
            <button
              v-if="closeCall && checkWithFast"
              type="button"
              class="inline-flex min-h-[44px] items-center rounded-lg border border-amber-300 bg-white px-4 text-body font-bold text-amber-900 hover:bg-amber-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-500"
              data-testid="box-check-fast"
              @click="emit('check-fast')"
            >
              {{ checkWithFastLabel(fastTime) }}
            </button>
            <p v-if="closeCall && checkWithFast" class="text-small text-slate-700" data-testid="box-check-fast-note">{{ CHECK_WITH_FAST_NOTE }}</p>
            <!-- The route and when it is reached, one line (the card clean-up, Jordan 12 Nov 2026; lib/instantCardWords.ts
                 routeReachedLine): a one-ascension route's chain is the TE above, so only "Reached …". -->
            <div class="tabular-nums text-body text-slate-800" data-testid="box-route">
              {{ routeReachedLine({ chain: dateBoxOf(result.byDate).chain, time: showNear(exactBox?.end ?? dateBoxOf(result.byDate).end) }) }}<template v-if="stepCaveat.note">{{ ' ' }}<span class="whitespace-nowrap">{{ '· ' }}<span class="text-small font-normal text-slate-600" data-testid="box-quick-estimate">{{ QUICK_ESTIMATE_MARKER }}</span>{{ ' ' }}<CardHelp>{{ stepCaveat.note }}{{ ' ' }}{{ INSTANT_NIGHT_BUY_TIP }}</CardHelp></span></template>
            </div>
            <!-- What the polish did for this route only, after a small tag (UX review 26 Oct 2026, item 3). -->
            <p v-if="boxGain" class="text-body text-emerald-800" data-testid="box-polished">
              <span class="mr-1 px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 label"
                >polished</span
              >{{ boxGain }}
            </p>
            <!-- ONE caveat line under the answer, the rest behind "Why? ›" (lib/answerCaveat.ts). -->
            <AnswerCaveatLine :caveat="headCaveat" :effect="gearEffect" />
            <PreferFewerNote :copy="preferCopy" goal="date" :showing-best="preferShowBest" @toggle="preferShowBest = !preferShowBest" />
            <!-- FIRST STEP (spec-slimcard, DRAFT words in lib/instantWords.ts): the part a player acts on today, from the
                 same legs as When each step happens below. Since 12 Nov 2026 pm (Jordan, phone proposal question 3) one
                 short sentence ("… sharp.", `firstStepShortText`) with today's whole sentence, its awake-hours clause
                 included, behind the card's "?" (CardHelp). The build-up-missing warning is drawn as before. -->
            <p
              v-if="firstStep"
              :class="firstStepWarn ? 'text-body text-amber-800' : 'text-body text-slate-800'"
              class="max-w-prose"
              data-testid="box-first-step"
            >
              <template v-if="firstStepWarn"
                ><b>{{ FIRST_STEP_BUILDUP_MISSING_LEAD }}</b>{{ ' ' }}{{ firstStepWarn }}</template
                ><template v-else><b>{{ firstStepShortLead }}</b>{{ ' ' }}{{ firstStepShortRest }}<template v-if="firstStepShortText !== stepCaveat.step">{{ ' ' }}<CardHelp>{{ FIRST_STEP_LABEL }}{{ ' ' }}{{ stepCaveat.step }}</CardHelp></template></template>
            </p>
            <InstantSteps :legs="dateBoxLegs" :zone="zone" :hours="stepHours" :sleep-hours="sleepHours" :no-prestige="stepDays" :held-shifts="store.deferShifts" />
            <!-- "Prestige by" is worked out on the route the box shows (Prefer fewer's pick too; Jordan, 26 Oct 2026). Its
                 own first prestige is timed by the hours only (search/prestigeBy.ts), so with no-prestige days set it is
                 not drawn (UX fluff review, 5 Nov 2026, item 5: "by Dec 24, 2026 at 2:00 am" with Dec 24 to 26 off). -->
            <PrestigeByLine
              v-if="prestigeFlag.enabled.value && !noPrestigeOn"
              :line="boxPrestige?.line ?? null"
              :status="prestigeStatus"
              mismatch=""
              :beta="prestigeFlag.beta"
              :hours-on="heldToHours"
              dated
            />
            <!-- HOOK: "First ascension: N egg shifts" and "One more TE" were here (they need the simulated first leg,
                 gone from the instant card since 23 Oct 2026). When the engine simulates the current ascension live
                 again, feed it to lib/searchPointer.ts `firstAscensionFromLiveLeg` and mount RouteExtras with what it
                 returns, under both boxes (this one and Fastest's below). -->
            <!-- Follow this route first, the one main button (the simpler default page, 9 Nov 2026), then Simulate. -->
            <div class="flex flex-wrap items-center gap-2 pt-1" data-testid="box-actions" @click.capture="freezeBox">
              <FollowButton v-if="boxFollowable" primary main :chain="dateBoxOf(result.byDate).chain" :goal-key="followGoal" from="answer" :stale="!!staleAt"
                :finish="dateBoxOf(result.byDate).end"
                :end-te="dateBoxOf(result.byDate).endTE"
                :plan-start="answerStart"
                :deadline="deadline"
              />
              <Tip :text="TIP_SIMULATE" name="Simulate this route" v-slot="{ describedby }">
                <button
                  :aria-describedby="describedby"
                  type="button"
                  :class="SECONDARY_BUTTON"
                  data-testid="box-simulate"
                  @click="openPlan(dateBoxOf(result.byDate).chain)"
                >
                  Simulate this route
                </button>
              </Tip>
            </div>
            <!-- A route followed for this date: this answer offered when it is better (lib/searchPlan.ts), as one line in
                 the Following bar under the card (`nowTo`; the card clean-up, Jordan 12 Nov 2026); here without one. -->
            <Teleport :to="nowEl ?? 'body'" :disabled="!nowEl">
              <BetterRoutePrompt
                v-if="!staleAt"
                line
                :class="nowEl ? '' : 'mt-2'"
                :goal-key="followGoal"
                goal="date"
                :deadline="deadline ?? null"
                :followed-finish="followedExactFinish"
                :candidate="boxCandidate(dateBoxOf(result.byDate))"
              />
            </Teleport>
          </template>
          <p v-else-if="result.outside?.date" class="text-body text-amber-800 max-w-prose" data-testid="instant-no-route">
            No route in this range: the nearest is {{ plural(result.outside.date.ascensions, 'ascension') }},
            {{ result.outside.date.endTE }} TE by {{ show(result.outside.date.end) }}
            ({{ result.outside.date.chain.join(' → ') }}).{{ ' ' }}
            <button
              type="button"
              class="inline-flex items-center min-h-[44px] sm:min-h-0 font-bold underline"
              data-testid="instant-range-widen"
              @click="widenTo(result.outside.date.ascensions)"
            >
              Include {{ result.outside.date.ascensions }}
            </button>
          </p>
          <p v-else class="text-body text-amber-800" data-testid="instant-no-route">
            No route gets above your TE by then{{ filtering ? ' with these filters' : '' }}.
          </p>
        </div>
        <!-- Every number of ascensions, instant numbers only, like Joo's table (spec-slimcard; UX fluff review 5 Nov 2026,
             item 11): one 44 px line per count (chevron, ascensions, highest TE, spare with its tight tag, the route),
             its head a real button (aria-expanded, aria-controls; Enter and Space as any button; a visible focus ring).
             Opened, it shows when it is reached and ONE Simulate / Follow pair (was a pair on every row: 12 buttons for
             6 counts). The box's row starts open, any row opens or closes on its own (lib/countRows.ts). On a phone the
             route wraps onto a second line inside the row; from md up it has its own column. The column names are for
             the eye (aria-hidden); each head says them to a screen reader itself. No rem min/max variant (Tailwind 3
             "mixed units" drops them all: countsPhone.spec.ts). -->
        <div v-if="result.byDate && dateRows.length > 1" class="space-y-1" data-testid="counts-card">
          <!-- The table folds (lib/panelFold.ts `countTable`); Prefer fewer stays outside. -->
          <PanelFold section="countTable" :title="`Every number of ascensions (${dateRows.length})`" summary-class="text-body text-slate-600">
          <div data-testid="counts-list">
            <!-- Once the box is exact only its route was worked out: the rows are the quick estimates, the lead one with its old number. -->
            <p v-if="exactDone" class="px-1 pb-1 text-small text-slate-600" data-testid="counts-exact-note">{{ EXACT_COUNTS_NOTE }}</p>
            <!-- Every row tight: the tag says nothing, so one line says it (UX sweep R9, M3; lib/countRowsWords.ts DRAFT). -->
            <p v-if="allRowsTight" class="px-1 pb-1 text-small text-amber-800" data-testid="counts-all-tight">{{ COUNTS_ALL_TIGHT }}</p>
            <div
              class="grid items-end gap-x-1.5 md:gap-x-2 px-1 pb-1 label whitespace-nowrap text-slate-600 grid-cols-[1.25rem_minmax(0,5.5rem)_minmax(0,5rem)_minmax(0,1fr)] md:grid-cols-[1.25rem_7rem_6rem_9rem_minmax(0,1fr)]"
              aria-hidden="true"
              data-testid="counts-head"
            >
              <span></span><span>Ascensions</span>{{ ' ' }}<span>Highest TE</span>{{ ' ' }}<span>Spare</span>{{ ' ' }}<span class="hidden md:block">Route</span>
            </div>
            <ul>
              <li v-for="r in dateRows" :key="r.legs.length" class="border-t border-slate-100" data-testid="counts-row">
                <button
                  type="button"
                  :id="`${countIds}-${r.legs.length}-head`"
                  :aria-expanded="countOpen(r) ? 'true' : 'false'"
                  :aria-controls="`${countIds}-${r.legs.length}`"
                  class="grid w-full min-h-[44px] items-center gap-x-1.5 md:gap-x-2 gap-y-0.5 px-1 py-1.5 text-left text-body rounded-md focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-emerald-600 grid-cols-[1.25rem_minmax(0,5.5rem)_minmax(0,5rem)_minmax(0,1fr)] md:grid-cols-[1.25rem_7rem_6rem_9rem_minmax(0,1fr)]"
                  :class="dateRowLit(r) ? 'bg-emerald-50' : 'hover:bg-slate-50'"
                  data-testid="counts-row-head"
                  @click="toggleCount(r)"
                >
                  <span class="text-slate-600 transition-transform" :class="countOpen(r) ? 'rotate-90' : ''" aria-hidden="true">›</span>
                  {{ ' ' }}
                  <span class="font-bold text-slate-800 tabular-nums"
                    >{{ r.legs.length }}<span class="sr-only">{{ ' ' }}{{ r.legs.length === 1 ? 'ascension' : 'ascensions' }},</span
                    ><span
                      v-if="datePickedRow(r)"
                      class="block text-small font-bold text-emerald-700"
                      :title="preferCopy.chip"
                      data-testid="prefer-fewer-row"
                      >shown above</span
                    ></span
                  >
                  {{ ' ' }}
                  <span class="font-bold text-slate-800 tabular-nums whitespace-nowrap" data-testid="counts-te"
                    >{{ lastEndTE(r) }} TE<span class="sr-only">,</span></span
                  >
                  {{ ' ' }}
                  <span class="font-bold tabular-nums" :class="rowTight(r) ? 'text-amber-700' : 'text-emerald-800'" :title="days(deadline - r.end)"
                    ><span>{{ tableGap(deadline - r.end) }}</span><span class="sr-only">{{ ' ' }}spare</span
                    ><template v-if="rowTight(r) && !allRowsTight"
                      >{{ ' ' }}<span class="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 label" data-testid="counts-tight">tight</span></template
                    ></span
                  >
                  {{ ' ' }}
                  <span
                    class="col-start-2 col-end-[-1] min-w-0 break-words tabular-nums text-small text-slate-600 md:col-start-auto md:col-end-auto md:text-body md:text-slate-800"
                    data-testid="counts-route"
                    ><span class="sr-only">route{{ ' ' }}</span>{{ r.chain.join(' → ') }}</span
                  >
                </button>
                <div
                  v-show="countOpen(r)"
                  :id="`${countIds}-${r.legs.length}`"
                  class="pl-8 pr-1 pb-2.5 space-y-1"
                  data-testid="counts-row-panel"
                >
                  <template v-if="countOpen(r)">
                    <p class="text-small text-slate-600 tabular-nums">Reached {{ show(r.end) }}</p>
                    <div class="flex flex-wrap items-center gap-2 pt-1">
                      <FollowButton v-if="rowFollowable(r)" primary :chain="r.chain" :goal-key="followGoal" from="count" :route-label="r.chain.join(' ')" :stale="!!staleAt"
                        :finish="r.end"
                        :end-te="r.legs[r.legs.length - 1]?.endTE ?? null"
                        :plan-start="answerStart"
                        :deadline="deadline"
                      />
                      <Tip :text="TIP_SIMULATE" name="Simulate this route" v-slot="{ describedby }">
                        <button
                          :aria-describedby="describedby"
                          type="button"
                          :class="SECONDARY_BUTTON"
                          :aria-label="`Simulate ${r.chain.join(' ')}`"
                          @click="openPlan(r.chain)"
                        >
                          Simulate this route
                        </button>
                      </Tip>
                    </div>
                  </template>
                </div>
              </li>
            </ul>
          </div>
          </PanelFold>
          <!-- Near the target (within 25 TE of your TE): rows of many tiny ascensions can be priced a little fast (game
               expert, 13 Nov 2026; chainSearch.ts isNearTarget). Plain text, no live region. DRAFT words. -->
          <p v-if="nearTarget" class="text-small text-slate-600" data-testid="counts-near-note">{{ TARGET_TE_WORDS.nearRows }}</p>
          <p v-if="moreTo" class="text-small text-slate-600" data-testid="counts-row-hint">{{ ROW_HINT }}</p>
        </div>
        <!-- The maxed-gear what-if stays in More (its line: "maxed gear"). -->
        <Teleport :to="moreEl ?? 'body'" :disabled="!moreEl">
          <MaxedWhatIf
            v-if="whatIf && result.byDate && dateRows.length > 1"
            v-bind="whatIf"
            @result="onWhatIf"
            :table-url="TABLE_URL"
            :zone="zone"
            :final="target"
            :max-ascensions="MAX_ASCENSIONS"
            :at-most="filters.maxAscensions"
            :at-least="filters.minAscensions"
            :deadline="deadline"
          />
        </Teleport>
      </template>

      <template v-if="result && !deadline">
        <div v-if="boxLead" class="rounded-xl bg-emerald-50 border border-emerald-200 px-3 sm:px-4 py-3 space-y-1" data-testid="instant-box">
          <div class="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span class="label text-emerald-700"><template v-if="preferPicked">Your route to {{ store.finalTE }} TE</template><template v-else>Fastest to {{ store.finalTE }} TE</template></span>
            <!-- Q6: the box leads with the fewest ascensions inside the player's margin (search/preferFewer.ts). -->
            <span
              v-if="preferPicked"
              class="px-1.5 py-0.5 rounded bg-emerald-700 text-white label"
              data-testid="prefer-fewer-chip"
              >{{ preferCopy.chip }}</span
            >
          </div>
          <div class="flex flex-wrap items-baseline gap-x-3">
            <span class="text-headline font-black text-slate-900">{{ showFinish(exactBox?.end ?? boxLead.end) }}</span>
          </div>
          <div class="text-small font-bold text-emerald-800">
            in {{ headlineGap(boxLead.seconds + (exactBox ? exactBox.end - boxLead.end : 0)) }} · {{ plural(boxLead.legs.length, 'ascension') }}<template v-if="stepCaveat.note">{{ ' ' }}<span class="whitespace-nowrap">{{ '· ' }}<span class="text-small font-normal text-slate-600" data-testid="box-quick-estimate">{{ QUICK_ESTIMATE_MARKER }}</span>{{ ' ' }}<CardHelp>{{ stepCaveat.note }}{{ ' ' }}{{ INSTANT_NIGHT_BUY_TIP }}</CardHelp></span></template>
          </div>
          <!-- The route worked out exactly in the background (R10 option C, 21 Nov 2026; ExactLine.vue). -->
          <ExactLine :state="exactView" :instant-end="boxLead.end" :zone="zone" :goal="'fastest'" :two="twoShown" @start="exact.start()" @stop="exact.stop()" @toggle-faster="toggleFaster" />
          <!-- What the polish did for this route only, after a small tag (UX review 26 Oct 2026, item 3). -->
          <p v-if="boxGain" class="text-body text-emerald-800" data-testid="box-polished">
            <span class="mr-1 px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 label"
              >polished</span
            >{{ boxGain }}
          </p>
          <!-- ONE caveat line under the answer, the rest behind "Why? ›" (lib/answerCaveat.ts). -->
          <AnswerCaveatLine :caveat="headCaveat" :effect="gearEffect" />
          <div class="tabular-nums text-body font-bold text-slate-800">{{ boxLead.chain.join(' → ') }}</div>
          <PreferFewerNote :copy="preferCopy" goal="fastest" :showing-best="preferShowBest" @toggle="preferShowBest = !preferShowBest" />
          <!-- First step, as in By a date's box. -->
          <p
            v-if="firstStep"
            :class="firstStepWarn ? 'text-body text-amber-800' : 'text-body text-slate-800'"
            class="max-w-prose"
            data-testid="box-first-step"
          >
            <template v-if="firstStepWarn"
              ><b>{{ FIRST_STEP_BUILDUP_MISSING_LEAD }}</b>{{ ' ' }}{{ firstStepWarn }}</template
              ><template v-else><b>{{ firstStepShortLead }}</b>{{ ' ' }}{{ firstStepShortRest }}<template v-if="firstStepShortText !== stepCaveat.step">{{ ' ' }}<CardHelp>{{ FIRST_STEP_LABEL }}{{ ' ' }}{{ stepCaveat.step }}</CardHelp></template></template>
          </p>
          <InstantSteps :legs="boxLead.legs" :zone="zone" :hours="stepHours" :sleep-hours="sleepHours" :no-prestige="stepDays" :held-shifts="store.deferShifts" />
          <!-- "Prestige by" is worked out on the route the box shows (Prefer fewer's pick too; Jordan, 26 Oct 2026); not
               drawn with no-prestige days set, as under By a date's box. -->
          <PrestigeByLine
            v-if="prestigeFlag.enabled.value && !noPrestigeOn"
            :line="boxPrestige?.line ?? null"
            :status="prestigeStatus"
            mismatch=""
            :beta="prestigeFlag.beta"
            :hours-on="heldToHours"
          />
          <!-- HOOK: First ascension / One more TE (see the By a date box above, lib/searchPointer.ts
               `firstAscensionFromLiveLeg`). -->
          <!-- Follow this route first, the one main button (the simpler default page, 9 Nov 2026), then Simulate. -->
          <div class="flex flex-wrap items-center gap-2 pt-1" data-testid="box-actions" @click.capture="freezeBox">
            <FollowButton primary main :chain="boxLead.chain" :goal-key="followGoal" from="answer" :stale="!!staleAt"
              :finish="boxLead.end"
              :end-te="boxLead.chain[boxLead.chain.length - 1]"
              :plan-start="answerStart"
            />
            <Tip :text="TIP_SIMULATE" name="Simulate this route" v-slot="{ describedby }">
              <button
                :aria-describedby="describedby"
                type="button"
                :class="SECONDARY_BUTTON"
                data-testid="box-simulate"
                @click="openPlan(boxLead.chain)"
              >
                Simulate this route
              </button>
            </Tip>
          </div>
          <!-- A route followed for this race: this answer offered when it is better (lib/searchPlan.ts), as one line in the
               Following bar, as By a date's. -->
          <Teleport :to="nowEl ?? 'body'" :disabled="!nowEl">
            <BetterRoutePrompt
              v-if="!staleAt"
              line
              :class="nowEl ? '' : 'mt-2'"
              :goal-key="followGoal"
              goal="fastest"
              :deadline="null"
              :followed-finish="followedExactFinish"
              :candidate="boxCandidate({ chain: boxLead.chain, end: boxLead.end, endTE: boxLead.chain[boxLead.chain.length - 1] })"
            />
          </Teleport>
        </div>
        <p v-else-if="result.outside?.fastest" class="text-body text-amber-800 max-w-prose" data-testid="instant-no-route">
          No route in this range: the nearest is {{ plural(result.outside.fastest.ascensions, 'ascension') }}, reaching
          {{ store.finalTE }} on {{ showFinish(result.outside.fastest.end) }} ({{ result.outside.fastest.chain.join(' → ') }}).{{
            ' '
          }}
          <button
            type="button"
            class="inline-flex items-center min-h-[44px] sm:min-h-0 font-bold underline"
            data-testid="instant-range-widen"
            @click="widenTo(result.outside.fastest.ascensions)"
          >
            Include {{ result.outside.fastest.ascensions }}
          </button>
        </p>
        <p v-else class="text-body text-amber-800" data-testid="instant-no-route">
          No route reaches {{ store.finalTE }} from here in the instant answer{{
            filtering ? ' with these filters' : ''
          }}.
        </p>
        <!-- Every number of ascensions, instant numbers only: rows that open on tap, as By a date's above. -->
        <div v-if="boxLead" class="space-y-1" data-testid="counts-card">
          <!-- The table and Show more fold (lib/panelFold.ts `countTable`); Prefer fewer stays outside. -->
          <PanelFold section="countTable" :title="`Every number of ascensions (${shownRows.length})`" summary-class="text-body text-slate-600">
          <div data-testid="counts-list">
            <!-- Once the box is exact only its route was worked out: the rows are the quick estimates, the lead one with its old number. -->
            <p v-if="exactDone" class="px-1 pb-1 text-small text-slate-600" data-testid="counts-exact-note">{{ EXACT_COUNTS_NOTE }}</p>
            <!-- Every row tight: the tag says nothing, so one line says it (UX sweep R9, M3; lib/countRowsWords.ts DRAFT). -->
            <p v-if="allRowsTight" class="px-1 pb-1 text-small text-amber-800" data-testid="counts-all-tight">{{ COUNTS_ALL_TIGHT }}</p>
            <div
              class="grid items-end gap-x-2 px-1 pb-1 whitespace-nowrap label text-slate-600 grid-cols-[1.25rem_minmax(0,5.5rem)_minmax(0,1fr)_minmax(0,1fr)] md:grid-cols-[1.25rem_7rem_9rem_9rem_minmax(0,1fr)]"
              aria-hidden="true"
              data-testid="counts-head"
            >
              <span></span><span>Ascensions</span>{{ ' ' }}<span>Reaches {{ store.finalTE }}</span>{{ ' ' }}<span>Behind</span>{{ ' ' }}<span class="hidden md:block">Route</span>
            </div>
            <ul>
              <li v-for="r in shownRows" :key="r.legs.length" class="border-t border-slate-100" data-testid="counts-row">
                <button
                  type="button"
                  :id="`${countIds}-${r.legs.length}-head`"
                  :aria-expanded="countOpen(r) ? 'true' : 'false'"
                  :aria-controls="`${countIds}-${r.legs.length}`"
                  class="grid w-full min-h-[44px] items-center gap-x-2 gap-y-0.5 px-1 py-1.5 text-left text-body rounded-md focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-emerald-600 grid-cols-[1.25rem_minmax(0,5.5rem)_minmax(0,1fr)_minmax(0,1fr)] md:grid-cols-[1.25rem_7rem_9rem_9rem_minmax(0,1fr)]"
                  :class="r === boxLead ? 'bg-emerald-50' : 'hover:bg-slate-50'"
                  data-testid="counts-row-head"
                  @click="toggleCount(r)"
                >
                  <span class="text-slate-600 transition-transform" :class="countOpen(r) ? 'rotate-90' : ''" aria-hidden="true">›</span>
                  {{ ' ' }}
                  <span class="font-bold text-slate-800 tabular-nums"
                    >{{ r.legs.length }}<span class="sr-only">{{ ' ' }}{{ r.legs.length === 1 ? 'ascension' : 'ascensions' }}, reaches {{ store.finalTE }}</span
                    ><span
                      v-if="preferPicked && r === boxLead"
                      class="block text-small font-bold text-emerald-700"
                      :title="preferCopy.chip"
                      data-testid="prefer-fewer-row"
                      >shown above</span
                    ></span
                  >
                  {{ ' ' }}
                  <span class="font-bold text-slate-800 tabular-nums">{{ showFinish(r.end) }}<span class="sr-only">,</span></span>
                  {{ ' ' }}
                  <span class="text-slate-600 tabular-nums"
                    ><span class="whitespace-nowrap" :title="behindExact(r)">{{ behind(r) }}</span
                    ><span v-if="behind(r) !== 'fastest'" class="sr-only">{{ ' ' }}behind</span
                    ><span
                      v-if="nearTie(r)"
                      class="block whitespace-normal text-small"
                      :class="nearTie(r)!.kind === 'fewer' ? 'font-bold text-emerald-700' : 'text-slate-600'"
                      :data-testid="`near-tie-${nearTie(r)!.kind}`"
                      >{{ nearTie(r)!.text }}</span
                    ></span
                  >
                  {{ ' ' }}
                  <span
                    class="col-start-2 col-end-[-1] min-w-0 break-words tabular-nums text-small text-slate-600 md:col-start-auto md:col-end-auto md:text-body md:text-slate-800"
                    data-testid="counts-route"
                    ><span class="sr-only">route{{ ' ' }}</span>{{ r.chain.join(' → ') }}</span
                  >
                </button>
                <div
                  v-show="countOpen(r)"
                  :id="`${countIds}-${r.legs.length}`"
                  class="pl-8 pr-1 pb-2.5"
                  data-testid="counts-row-panel"
                >
                  <div v-if="countOpen(r)" class="flex flex-wrap items-center gap-2 pt-1">
                    <FollowButton v-if="r.chain.length" primary :chain="r.chain" :goal-key="followGoal" from="count" :route-label="r.chain.join(' ')" :stale="!!staleAt"
                      :finish="r.end"
                      :end-te="r.chain[r.chain.length - 1]"
                      :plan-start="answerStart"
                    />
                    <Tip :text="TIP_SIMULATE" name="Simulate this route" v-slot="{ describedby }">
                      <button
                        :aria-describedby="describedby"
                        type="button"
                        :class="SECONDARY_BUTTON"
                        :aria-label="`Simulate ${r.chain.join(' ')}`"
                        @click="openPlan(r.chain)"
                      >
                        Simulate this route
                      </button>
                    </Tip>
                  </div>
                </div>
              </li>
            </ul>
          </div>
          <!-- Counts past the best + 1 add stops that no longer help (routeFinder.ts USEFUL_STOP_MAX). -->
          <button
            v-if="hiddenCounts || showMoreCounts"
            type="button"
            class="inline-flex items-center min-h-[44px] sm:min-h-0 mt-1 text-body font-bold text-slate-600 underline hover:text-emerald-800"
            data-testid="instant-more-counts"
            @click="showMoreCounts = !showMoreCounts"
          >
            {{ showMoreCounts ? 'Show fewer ascension counts' : `Show more ascension counts (${hiddenCounts})` }}
          </button>
          <p v-else-if="moreDontHelp" class="mt-1 text-small text-slate-600" data-testid="instant-more-dont-help">
            More ascensions don't help past ~{{ USEFUL_STOP_NOTE }} TE: a build there already lays at its full rate, so an
            extra stop only adds a prestige.
          </p>
          </PanelFold>
          <!-- Near the target (within 25 TE of your TE): rows of many tiny ascensions can be priced a little fast (game
               expert, 13 Nov 2026; chainSearch.ts isNearTarget). Plain text, no live region. DRAFT words. -->
          <p v-if="nearTarget" class="text-small text-slate-600" data-testid="counts-near-note">{{ TARGET_TE_WORDS.nearRows }}</p>
          <p v-if="moreTo" class="text-small text-slate-600" data-testid="counts-row-hint">{{ ROW_HINT }}</p>
        </div>
        <!-- The maxed-gear what-if stays in More (its line: "maxed gear"). -->
        <Teleport :to="moreEl ?? 'body'" :disabled="!moreEl">
          <MaxedWhatIf
            v-if="whatIf && boxLead"
            v-bind="whatIf"
            @result="onWhatIf"
            :table-url="TABLE_URL"
            :zone="zone"
            :final="target"
            :max-ascensions="MAX_ASCENSIONS"
            :at-most="filters.maxAscensions"
            :at-least="filters.minAscensions"
          />
        </Teleport>
      </template>

      <!-- What the answer above does not account for, on both screens, where it says more than the one line. -->
      <template v-if="result">
        <!-- The gear caveat and "may be optimistic for your gear", one amber box (GearCaveat.vue), when no answer box
             carries it in its caveat line. -->
        <GearCaveat
          :gear-shift="maxedShifted"
          :below-reach="belowReach"
          :gear-differs="gearDiffers"
          :optimistic="optimistic"
          :bonus-short="bonusShort"
          :delivery-scale="deliveryScale"
          :full-research-te="FULL_RESEARCH_TE"
          v-if="!boxShown"
        />
        <p
          v-if="leftOut.length"
          class="text-body text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2"
        >
          Not in the instant answer's routes: your {{ leftOut.join(', ') }}. Fast, Exact and Custom include them.
        </p>

        <!-- Folded (lib/panelFold.ts `howWorkedOut`). With a More on the screen it sits at More's foot (moreHowEl), with
             the timing that was in the heading row. -->
        <Teleport :to="moreHowEl ?? 'body'" :disabled="!moreHowEl">
        <PanelFold section="howWorkedOut" title="How this is worked out" testid="instant-how" class="text-body text-slate-600" summary-class="text-slate-600">
          <p v-if="moreTo && ms !== null" class="mt-1 text-small" data-testid="instant-how-timing">every route checked in {{ (ms / 1000).toFixed(1) }} s</p>
          <!-- By a date's own explainer (it was a fold under the screen's title, "How Highest TE by a date works", until the
               simpler page, 9 Nov 2026), word for word. -->
          <p v-if="moreTo && deadline" class="mt-1 leading-relaxed" data-testid="by-date-how-text">
            Fast and Exact pick the early stops for you: the instant answer's route for each number of ascensions and a few
            TE either side of each stop. In Custom you set the early stops and it tries every route in them. Either way the
            last stop is found to the exact TE. Like any run, it uses the route start, awake hours, time off and computer
            settings in Setup.
          </p>
          <p class="mt-1 leading-relaxed">
            Every ascension {{ own ? 'your account can make, with the gear your save has now,' : 'a maxed account can make' }}
            was simulated ahead of time, from every TE at every hour of the week, so
            {{
              deadline
                ? 'finding the highest TE you can reach by the date is arithmetic'
                : 'finding your fastest route is arithmetic'
            }}: it tries every stop at every TE, with any number of ascensions. Ascend at the times shown: each fresh
            ascension starts on the hour (inside the weekly Research Sale, at once when that ends sooner).
          </p>
          <p v-if="gearTable" class="mt-1 leading-relaxed">
            This instant answer was built on gear exactly like yours (the same artifacts and stones, so the same
            earnings and delivery sets, with epic research and colleggtibles maxed), so its ascensions match the full
            simulator for you<template v-if="(header?.gearTo ?? 489) < 489">
              up to TE {{ header?.gearTo }}; above that it uses the instant answer for fully maxed gear at your own
              delivery rate</template
            >.
          </p>
          <p v-else-if="own" class="mt-1 leading-relaxed">
            This instant answer was built on your own account: your earnings and delivery sets, epic research and
            colleggtibles as your save has them now (Clothed TE {{ header?.cteBonus }}). Each of its ascensions is
            the simulator's own build, and the waiting after it is the simulator's own arithmetic, so a route here
            matches the full simulator on your account. Your first ascension is your own, simulated from your save the
            way Setup's first ascension says (Continue my build-up, Finish without buying, or Prestige now). If your
            gear changes, the page goes back to the instant answer for fully maxed gear until yours is made again.
          </p>
          <p v-else class="mt-1 leading-relaxed">
            The instant answer was built on a maxed account: perfect delivery set, Clothed TE
            {{ header?.cteBonus }}, all epic research and colleggtibles. Each of its ascensions is the simulator's own
            build, and the waiting after it is the simulator's own arithmetic, so on that account a route here matches
            the full simulator to the second. For you: your first ascension is your own, simulated from your save the
            way Setup's first ascension says (Continue my build-up, Finish without buying, or Prestige now); the
            waits run at your own peak delivery rate ({{ ((deliveryScale ?? 1) * 100).toFixed(1) }}% of the instant
            answer's: the best set your inventory can wear at full research), and each ascension is read from the row
            for its own TE. The weekly sale is at a fixed Pacific time, so the hour of the week is what matters.
          </p>
          <p class="mt-1 leading-relaxed">{{ simulateNote() }}</p>
          <p class="mt-1 leading-relaxed">
            How it was built and how closely it matches the full simulator:
            <a href="#/science/how" class="font-bold text-indigo-700 underline">{{ NAMES.science }} › {{ NAMES.how }}</a
            >.
          </p>
        </PanelFold>
        </Teleport>
      </template>
    </template>
  </section>
  <!-- The file couldn't be loaded (missing, a web page in its place, cut short, or stalled): say that, not "no
       instant answer for your TE" (only `below` says that), with Retry and what to do meanwhile; a file newer
       than this page: reload it (InstantUnloaded.vue). Every way `noTable` is set lands here. -->
  <section v-else class="rounded-2xl border border-emerald-200 bg-white p-4 space-y-3" data-testid="instant-no-table">
    <h3 class="text-title font-bold text-slate-900">Instant Answer</h3>
    <InstantPointer v-if="pointer" :pointer="pointer" @see="seeResult" />
    <InstantUnloaded :older="olderPage" @retry="run(true)" @by-date="emit('by-date')">
      <template v-if="$slots['no-answer']" #default><slot name="no-answer" /></template>
    </InstantUnloaded>
  </section>
  <!-- "Share this result" for that search result (search/instantRecord.ts), at the bottom of the search panel
       when the screen has one (`shareTo`). The Teleport itself lives as long as the card: only what is in it comes and
       goes. A deferred Teleport removed before it reached its target (an answer, or the integrity hold, changing within
       one update) throws in Vue 3.5 and stops the card's update half way (InstantGuard.spec.ts). Not deferred, and
       never to a selector: `shareEl` is the panel's element, looked up once the page is drawn and again as the line
       is about to show (composables/useShareTarget.ts); none found, and the line shows under the answer. A Teleport
       looks a selector up once, and a panel missing at that moment left it with no target, so the line showing
       later threw inside the card's update (ux29-c, 27 Oct 2026: InstantShareTarget.spec.ts). -->
  <Teleport v-if="instantUrl" :to="shareEl ?? 'body'" :disabled="!shareEl">
    <InstantShareCheck
      v-if="pointer && result && !noTable && !integrityHold && !staleAt"
      v-model:share-this="shareThis"
      v-model:keep-sharing="keepSharing"
      :status="shareText"
      :sent="shareNote?.result === 'sent'"
      :title="SHARE_WHAT"
    />
  </Teleport>
</template>

<script setup lang="ts">
import { SECONDARY_BUTTON } from './resultCardStyle';
import { cardTime, deadlineTime } from './instantCardTime';
import { calendarOf, formatClock, formatMoment } from '@/lib/clock';
import { headlineGap, plural, roundedGap } from '@/lib/format';
import { isTightSpare, spareLine } from '@/lib/spareLine';
import { COUNTS_ALL_TIGHT } from '@/lib/countRowsWords';
import { countRowOpen, toggleCountRow } from '@/lib/countRows';
import { computed, nextTick, onUnmounted, reactive, ref, shallowRef, useId, watch } from 'vue';
import { isNearTarget, useChainSearchStore } from '@/stores/chainSearch';
import { TARGET_TE_WORDS } from '@/lib/targetTeWords';
import { timeOffWindows, usableTimeOff } from '@/search/timeOff';
import { useInstantSummaryStore } from '@/stores/instantSummary';
import { useAutoPlannerStore } from '@/stores/autoPlanner';
import { dateStyle, showDateTime } from '@/lib/displayTime';
import { continueTailParams, farmLaying, saveSiloSeconds } from '@/search/leg';
import { cardDeliveryScale, readKept } from '@/search/instantScale';
import { getSimulationContext } from 'lib/planners/engine/adapter';
import type { SearchInputs, TimeOffWindow } from '@/search/types';
import {
  chooseInstantTable,
  GEAR_TABLE_TO,
  instantDays,
  instantFirstLegs,
  instantPricingOptions,
  type PlayerGear,
} from '@/search/instantCompute';
import { consentAgreed } from '@/composables/useConsent';
import { gearDetailOf } from '@/search/gearRecordSend';
import { listedTableNames } from '@/search/tableListing';
import { HUMILITY_MODE_INSTANT_OFF } from '@/lib/sendShipsWords';
import { noInstantHeading, type InstantState } from '@/search/autoWiden';
import {
  TABLE_LOAD_FAILED,
  TABLE_OLDER_PAGE,
  tableLoadFailed,
  tableNewerThanPage,
} from '@/search/tableFetch';
import InstantUnloaded from './InstantUnloaded.vue';
import { plainError } from '@/lib/plainError';
import { cteFromArtifacts } from 'lib/virtue';
import { equippedArtifactsToLibArtifacts } from 'lib/planners/artifacts/utils';
import {
  findRoutes,
  heldOpeningOf,
  type FirstLeg,
  type FoundRoutes,
  type PolishOptions,
  type Route,
} from '@/search/routeFinder';
import { instantTail } from '@/search/instantGear';
import {
  boundInput,
  boundsAfter,
  boundsText,
  describeBoxGain,
  filterBounds,
  polishGains,
  insideHoursFor,
  readFilters,
  readInsideHoursChoice,
  setBound,
  withinAscensions,
  writeFilters,
  writeInsideHoursChoice,
  type PolishGain,
} from '@/search/instantFilters';
import { filtersLine } from '@/lib/filtersLine';
import { availabilityKey, type Availability } from '@/search/availabilitySchedule';
import { describeColleggtibles } from '@/search/progression';
import { poolSize, RoutePool } from '@/search/routePool';
import { sleepWhenIdle } from '@/search/routePoolIdle';
import { MAXED_TABLE_FILE, coversTe, describeGear, isMaxed, pickBracket, type TableEntry } from '@/search/tableBracket';
import { isSafari, isSmallDevice, releaseRouteWorkers, SAFARI_ROUTE_WORKERS } from '@/search/device';
import {
  answerInputsKey,
  backgroundMayStart,
  idleLine,
  onArrival,
  pauseForRun,
  resumeAfterRun,
  warnHere,
  whileWaiting,
  type WarnAsk,
  type WarnAt,
} from '@/search/instantDeferral';
import InstantRunWarning from './InstantRunWarning.vue';
import GearCaveat from './GearCaveat.vue';
import AnimatedDots from './AnimatedDots.vue';
import { instantWait } from '@/lib/instantWait';
import PendingText from './PendingText.vue';
import AnswerCaveatLine from './AnswerCaveatLine.vue';
import PanelFold from './PanelFold.vue';
import { BELOW_REACH_EFFECT, GEAR_CAVEAT_DAYS, answerCaveat, gearCaveat, lowTeCaveat } from '@/lib/answerCaveat';
import { OPTIMISTIC_TEXT, gearReadsMaxed, optimisticForGear, type AnswerTable } from '@/lib/optimisticAnswer';
import InstantShareCheck from './InstantShareCheck.vue';
import PrestigeByLine from './PrestigeByLine.vue';
import { useStrongerStore } from '@/stores/stronger';
import { usePrestigeBy, recordsPrestigeBy } from '@/composables/usePrestigeBy';
import {
  candidatesOf,
  describeCutoff,
  findCutoff,
  HORIZON_HOURS,
  outcomeOf,
  prestigePlan,
  recordOfCutoff,
  startStateAt,
  type Cutoff,
  type PrestigeByRecord,
  type PrestigeLine,
} from '@/search/prestigeBy';
import InstantIntegrity from './InstantIntegrity.vue';
import { holdsRoutes, instantIntegrity, lowTeOpeningNote } from '@/search/instantIntegrity';
import FollowButton from '../FollowButton.vue';
import BetterRoutePrompt from '../BetterRoutePrompt.vue';
import { screenGoalKey } from '@/lib/follow';
import { finishesBefore } from '@/lib/eggDayRule';
import { isConstrained } from '@/search/availability';
import { nearTieOf, type NearTie } from '@/search/nearTie';
import {
  choosePreferFewer,
  firstStopOf,
  preferFewerCopy,
  readPreferFewer,
  rememberPreferFewer,
  type PreferChoice,
  type FirstStop,
  type PreferCopy,
  type PreferGoal,
  type PreferMargin,
  type PreferRow,
  type PreferSetting,
} from '@/search/preferFewer';
import PreferFewerControl from './PreferFewerControl.vue';
import PreferFewerNote from './PreferFewerNote.vue';
import { useIntegrityProbe } from '@/composables/useIntegrityProbe';
import { useInstantDuringSearch } from '@/composables/useInstantDuringSearch';
import {
  instantGoal,
  instantKey,
  instantSaveAt,
  instantSnapKey,
  latestSnapshotFor,
  patchSnapshot,
  readSnapshot,
  recallShown,
  rememberShown,
  writeSnapshot,
  type SnapMeta,
  type SnapWhatIf,
} from '@/search/instantSnapshot';
import { chainFilesOf, savedAnswerFits, tablesIdentity } from '@/search/instantTables';
import { instantSimulate, simulateRoute } from '@/search/simulateRoute';
import type { FirstAscension } from '@/search/firstAscension';
import InstantSteps from './InstantSteps.vue';
import { NAMES, simulateNote } from '@/lib/siteNav';
import Tip from '@/components/Tip.vue';
import { TIP_SIMULATE } from '@/lib/tipWords';
import NoInstantAnswer from './NoInstantAnswer.vue';
import { followedCount } from '@/lib/ascRange';
import {
  GEAR_RULE,
  deliveryKey,
  deliveryTableFile,
  earningsKey,
  earningsTableFile,
  gearStamp,
  gearTableFiles,
  legacyGearTableName,
  ownTableNames,
} from '@/search/tableGear';
import {
  compositeUrl,
  formGBelowReach,
  gearRowsOfUrl,
  parseCompositeUrl,
  parseDeliveryUrl,
  parseGearShiftUrl,
} from '@/search/precomputedTable';
import type { TableHeader } from '@/search/precomputedTable';
import { useInitialStateStore } from '@/stores/initialState';
import ExactLine from './ExactLine.vue';
import { EXACT_COUNTS_NOTE } from '@/lib/exactLineWords';
import { exactWanted, useInstantExact, type ExactRequest } from '@/composables/useInstantExact';
import { exactRouteFor, isSwapped, pressedChoice, type FasterChoice, preferKeepsFirst } from '@/lib/exactTwoRoute';
import { EXACT_HOURS, EXACT_PHONE_QUERY, exactDisabled, exactTriggerFor, instantExactKey } from '@/lib/exactOptions';
import { knownSiloSeconds, siloRunOutWords } from '@/lib/siloWords';
import { useFollowStore } from '@/stores/follow';
import { useAnswersStore } from '@/stores/answers';
import { entryKeyOf } from '@/lib/answersCloud';
import { autoFollowsGoal, instantAutoFollowOf } from '@/lib/followPolicy';
import { noteMyRuns } from '@/lib/myRunsShown';
import { ownerToken } from '@/search/owner';
import { appBuildId } from '@/search/submission';
import { savedTablePick, sendTablePick, tablePickUrlOf, setTableAnswered, withSetTableAnswered, type SavedTablePick } from '@/lib/tablePick';
import { tablePickAllowed } from '@/composables/useStudy';
import { SIM_VERSION, tableSimMismatch } from '@/search/simVersion';
import { simMismatchWords } from '@/lib/simMismatchWords';
import { resultCode, sameResultCode } from '@/lib/resultCode';
import { countsShown } from '@/search/instantCounts';
import { priceOnTable, type FirstLegsBase } from '@/search/priceOnTable';
import { pricingSetupKey, readPricing, recordPricing, snapPricing, type PricingRecord, type SnapPricing } from '@/lib/followEstimate';
import { MAX_BYTES as SNAP_MAX_BYTES } from '@/search/instantSnapshot';
import { relinkFound } from '@/search/relinkFound';
import MaxedWhatIf from './MaxedWhatIf.vue';
import { accountOf } from '@/search/runSaves';
import { countTEThresholdsPassed } from '@/lib/truthEggs';
import { describeAvailability } from '@/search/availabilitySchedule';
import { CTE_CLEARS, INTEGRITY_BLOCK_SECONDS, INTEGRITY_WARN_SECONDS } from '@/search/rules';
import {
  buildGapOf,
  exactLegs,
  firstLegOf,
  instantLegs,
  instantUrlOf,
  sendInstantRecordWhy,
  type InstantRecord,
  type InstantSendOutcome,
} from '@/search/instantRecord';
import { useInstantShare } from '@/composables/useInstantShare';
import {
  buildTimeMs,
  finishStartProvenance,
  pageOpenedMs,
  START_WAIT_LABEL,
  startWaitText,
} from '@/search/startProvenance';
import { accountHashNow } from '@/lib/accountHash';
import { selectSearchTab, type SearchTabScreen } from '@/lib/searchTab';
import { pointerOf } from '@/lib/searchPointer';
import { CHECK_WITH_FAST_NOTE, CLOSE_CALL_TAG, checkWithFastLabel, closeCallLine, isCloseCall, showCheckWithFast } from '@/lib/closeCallWords';
import {
  FIRST_STEP_BUILDUP_MISSING_LEAD,
  FIRST_STEP_LABEL,
  INSTANT_ESTIMATE_LINE,
  buildUpMissingRestOf,
  firstStepKind,
  firstStepLine,
  firstStepShort,
  splitStepLead,
  instantHeaderLine,
  noPrestigeDayCount,
} from '@/lib/instantWords';
import { INSTANT_NIGHT_BUY_NOTE, INSTANT_NIGHT_BUY_TIP } from '@/lib/nightBuyWords';
import { DATE_CHANGED_WORKING, QUICK_ESTIMATE_MARKER, WORK_IT_OUT_AGAIN, gearEffectLine, routeReachedLine, savedAnswerLabel, savedFromSentence } from '@/lib/instantCardWords';
import CardHelp from './CardHelp.vue';
import { nightBuyNoteShown } from '@/lib/nightBuyNote';
import { instantSteps } from '@/lib/instantSteps';
import { hoursWords } from '@/lib/pricedWith';
import { useUIStore } from '@/stores/ui';
import InstantPointer from './InstantPointer.vue';
import { bracketHeadline, bracketLine, type BracketLineInput } from '@/lib/bracketLine';
import { fromOtherSave, keptEntryOf, liveSearchResult, newerSearch, readSearch, recordKeptSearch, searchFitsSave, type SnapSearch } from '@/lib/searchPlan';
import { baselineOfSnapshot, recordBaseline } from '@/lib/instantBaseline';
import { instantLiveText } from '@/lib/liveStatus';
import { useShareTarget } from '@/composables/useShareTarget';
import { useTeleportTarget } from '@/composables/useTeleportTarget';
import { revealMore } from '@/composables/useMoreReveal';
import { instantMoreChanges } from '@/lib/moreChanges';
import { ROW_HINT } from '@/lib/layoutWords';

const props = defineProps<{
  /** Highest TE by a date: the unix second. Without it, the fastest route to the target. */
  deadline?: number;
  /** The zone the deadline was picked in (DeadlinePanel); when it is not the planner's, the box label names it (R10.4). */
  deadlineZone?: string;
  /** The Fast run's time on this computer ("~1h 5m"), for "Check this date with Fast"; absent when it is not known. */
  fastTime?: string;
  /** Where "Share this result" goes (a selector in the search panel, SearchPanel.vue `#search-share-…`); under
   *  this answer without one. */
  shareTo?: string;
  /** The screen's More (the simpler default page, 9 Nov 2026; layout/MoreFold.vue): the id of the element in it that
   *  takes the line under the title and its filters, Prefer fewer and Every number of ascensions, and the maxed-gear
   *  what-if; `<moreTo>-how` takes How this is worked out. Without one, all of it stays on this card, as before. */
  moreTo?: string;
  /** The Following bar's slot (layout/NowLine.vue `now-offer-<screen>`): the better-route line goes there. Without one
   *  it stays under the box's buttons. */
  nowTo?: string;
  /** The screen's slot just below its Filters button (Jordan, 12 Nov 2026 pm): the awake-hours tick, the ascensions
   *  range and Prefer fewer go there, always shown. Without one they go to More (`moreTo`), else stay on this card. */
  filtersTo?: string;
}>();
const emit = defineEmits<{
  /** By a date: the route for each number of ascensions, and the ascensions filter's upper and lower ends (null
   *  for none). */
  routes: [byCount: Record<number, number[]>, maxAscensions: number | null, minAscensions: number | null];
  /** Whether the answer is still being worked out, in, or settled with none (no instant answer for
   *  this TE, it failed, or it waits on a run), for By a date's Find (search/autoWiden.ts `awaitInstant`). */
  state: [state: InstantState];
  /** The instant answer's file couldn't be loaded (`noTable`): the section's folded line says so, not "none
   *  for your TE". */
  unloaded: [unloaded: boolean];
  /** Fastest, with no instant answer: open By a date for its quick estimate (NoInstantAnswer.vue). */
  'by-date': [];
  /** The values inside More that aren't at their default, said in its line (lib/moreChanges.ts). */
  'more-changes': [changes: string[]];
  /** What the Filters fold holds, in one line (lib/filtersLine.ts), for the screen's closed fold. */
  'filters-line': [line: string];
  /** A close call's "Check this with Fast": By a date starts a Fast run for this goal. */
  'check-fast': [];
}>();
/** By a date: hand the panel this answer's route for each number of ascensions, so its chain boxes can be
 *  suggested around them. */
function emitRoutes(found: { byDateByAscensions: (Route | null)[] }): void {
  const byCount: Record<number, number[]> = {};
  found.byDateByAscensions.forEach((r, k) => {
    if (r) byCount[k] = [...r.chain];
  });
  emit('routes', byCount, filters.value.maxAscensions, filters.value.minAscensions);
}
const store = useChainSearchStore();
const planner = useAutoPlannerStore();
const ui = useUIStore();
// Up here with the other stores: searchFound (ownerMatches) reads it while the setup runs (its spec: InstantRoute.initialState).
const initialState = useInitialStateStore();

/** The maxed table under its version 2 name (tableBracket.ts MAXED_TABLE_FILE): `.gz` first, then the plain file
 *  (search/tableFetch.ts). Older pages keep reading the version 1 `table.bin`. */
const TABLE_URL = `${import.meta.env.BASE_URL}precompute/${MAXED_TABLE_FILE}`;

/** The table the answer came from: the player's own (search/tableGear.ts) or the maxed one. */
const tableUrl = ref(TABLE_URL);
/** Built on this player's gear (their own table, or a board gear combination's exactly like theirs):
 *  no adjustment, and none of the maxed table's caveats. */
const own = computed(() => tableUrl.value !== TABLE_URL && !shiftedTable.value);
/** INSTANT ANSWER V2: the maxed table moved to the player's gear (search/instantGear.ts, the form G), or a delivery
 *  set's table moved to it (23 Nov 2026): either is already at the player's delivery, with the form G's caveats. */
const shiftedTable = computed(() => !!parseGearShiftUrl(tableUrl.value) || !!parseDeliveryUrl(tableUrl.value));
/** The form G is below its reach at the player's TE (search/precomputedTable.ts formGBelowReach; review 15 Nov 2026,
 *  T2): the answer is a close call whatever its spare, and the caveat says it is likely later than shown. */
const belowReach = computed(() => {
  const s = parseGearShiftUrl(tableUrl.value) ?? parseDeliveryUrl(tableUrl.value)?.low;
  return !!s && !!header.value && formGBelowReach({ from: header.value.from, gearShift: s }, Math.floor(store.currentTE));
});
/** A gear combination's table below GEAR_TABLE_TO, the maxed one from it; or a delivery set's table below its last TE,
 *  the maxed one from it (recorded as 'gear': the collector takes only own / gear / maxed). */
const gearTable = computed(() => !!parseCompositeUrl(tableUrl.value) || !!parseDeliveryUrl(tableUrl.value));
/** The maxed table moved to the player's gear (the form G) alone: the gear caveat says so (QA R10, 25 Nov 2026: a delivery
 *  set's or the nearest table's answer is not "the fully maxed one adjusted"). */
const maxedShifted = computed(() => !!parseGearShiftUrl(tableUrl.value));
/** What changed since the player's own table was made, when it no longer fits their save. */
const ownChanged = ref('');

/** Where the player's own table would be: a slow hash of their id (search/tableGear.ts), worked
 *  out once per id; the id never leaves the page. Its `.v2` name, then the plain one (tableGear.ts
 *  ownTableNames: older pages refuse a version 2 file under the plain name). None without a save. */
let ownName: { id: string; names: Promise<string[]> } | null = null;
function ownNames(id: string): Promise<string[]> {
  if (ownName?.id !== id) ownName = { id, names: ownTableNames(id) };
  return ownName.names;
}
async function ownTableUrls(): Promise<string[]> {
  const id = (store.collectInputs().context.rawBackup as { eiUserId?: string } | undefined)?.eiUserId;
  if (!id) return [];
  return (await ownNames(id)).map(n => `${import.meta.env.BASE_URL}precompute/${n}`);
}

const status = ref<'idle' | 'loading' | 'error' | 'done'>('idle');
/** This site has no usable table: only the no-instant-answer card is shown (NoInstantAnswer.vue). */
const noTable = ref(false);
/** With `noTable`: the file is a newer version than this page reads (tableFetch.ts `tableNewerThanPage`). */
const olderPage = ref(false);
/** The route starts below the table's lowest TE (`from`, the table header's): no instant answer for it. */
const below = ref<{ from: number; te: number } | null>(null);
/** The loading line's words; the template draws the moving dots after them (spec-dots, 1 Nov 2026), never a typed "…". */
const loadingText = ref('');
const errorText = ref('');
const result = ref<FoundRoutes | null>(null);
/**
 * The date `result` was worked out for (By a date; null: not a date answer, or not known yet). A new date picked leaves
 * the old answer in `result` until the run for it is in, and the card draws "Highest TE by <new date>" with the old
 * TE and a spare counted from the new date (QA, 13 Nov 2026: "-235d to spare"). While the two differ the answer is not
 * drawn at all (`deadlineStale`), only the working line.
 */
const answerDeadline = ref<number | null>(null);
const deadlineStale = computed(
  () => !!props.deadline && !!result.value && answerDeadline.value !== null && answerDeadline.value !== props.deadline
);
/**
 * BUILD-UP MISSING (search/instantFirstLegs.ts BuildUpFlags; 6 Nov 2026, Jordan's phone: "prestige now and reach 220"
 * mid build-up, when continuing reached it 4 days 19 h sooner): the answer in `result` was worked out with the
 * setting building up and a farm in the save, but the build-up could not be worked out (the store's worker failed), so
 * its first ascension is only fresh or continue. Such an answer is shown but never kept: no snapshot, no answer
 * offered online, no pricing record for My Runs (`saveSnapshot`, `run`), and one that somehow carries the flag is not
 * put back (search/instantTables.ts `savedAnswerFits`), so a reload or the next visit works it out again. A fresh
 * or continue First step says so instead of "prestige now" or "continue your current ascension" (`firstStep`,
 * lib/instantWords.ts FIRST_STEP_BUILDUP_MISSING, FIRST_STEP_BUILDUP_MISSING_CONTINUE).
 */
const answerBuildUpMissing = ref(false);
/** The instant answer's state, for the screen reader's status line. */
const instantLive = computed(() => instantLiveText(status.value, !!result.value));
const header = ref<TableHeader | null>(null);
const ms = ref<number | null>(null);
/** The background polish (the user, 6 Oct): running, and what it improved. */
const backgroundStatus = ref<'idle' | 'running' | 'done'>('idle');
const gains = ref<PolishGain[]>([]);
/** What the polish did for the route the box shows ('' when it improved other counts only: instantFilters.ts
 *  `describeBoxGain`, UX review 26 Oct 2026, item 3). */
const boxGain = computed(() => {
  const r = result.value;
  if (!r) return '';
  const k = props.deadline ? (r.byDate ? dateBoxOf(r.byDate).chain.length : 0) : (boxLead.value?.legs.length ?? 0);
  return k ? describeBoxGain(gains.value, k, !!props.deadline) : '';
});

/** The player's earnings set's Clothed TE bonus (read from the save the planner loaded). A reading that throws keeps
 *  the last good one (search/instantScale.ts `readKept`): never the reason the card can't be drawn. */
const lastBonus = { value: 0 };
const bonus = computed(() =>
  readKept(
    () => {
      const inv = store.readInventory();
      return inv.earnings ? cteFromArtifacts(equippedArtifactsToLibArtifacts(inv.earnings)) : 0;
    },
    lastBonus,
    err => console.warn('instant answer: the earnings set could not be read', err)
  )
);

/** The player's peak delivery rate against the table's (search/leg.ts `instantDeliveryScale`). Null
 *  until the table's header is in. From the save alone (search/instantScale.ts): not the whole setup, so a day off,
 *  a no-prestige day or the hours changing no longer re-run it inside the card's update, and a reading that throws
 *  keeps the last good one. */
const lastScale = { value: null as number | null };
const deliveryScale = computed<number | null>(() =>
  readKept(
    () => cardDeliveryScale(own.value, header.value, getSimulationContext),
    lastScale,
    err => console.warn('instant answer: the delivery scale could not be read', err)
  )
);

/** The TE routes are found to: the planner's target, or for a date every TE up to the last. */
const target = computed(() => (props.deadline ? 490 : store.finalTE));
/** Near the target: the note under Every number of ascensions (the same rule on By a date, whose target is 490). */
const nearTarget = computed(() => isNearTarget(target.value, store.currentTE));
/** The save is already at or past the target: nothing to find, said plainly instead of nothing. */
const atTarget = computed(() => {
  const te = Math.floor(store.currentTE);
  return te > 0 && te >= target.value;
});

/**
 * The rows shown (the user, 2 Oct). Fastest route: 1-10 ascensions, and up to the best plus two when
 * the best is 9 or 10. By a date: from 1 up to the best plus two, the low counts kept even when far
 * behind. "The best" is the exact-checked lead once it is in, the table's until then; the finder looks
 * as far as MAX_ASCENSIONS so those rows exist.
 */
const MAX_ASCENSIONS = 12;
/** The stronger polish (routeFinder.ts `PolishOptions`): three of the finder's routes per count, the
 *  first two stops searched eight TE either way together, then the local search. On the bench
 *  (scripts/precompute.ts --prune-bench --wide 8 --candidates 3) it cut the finder's misses of over an
 *  hour from 7 to 5 of 1,408 and was never worse; ~0.5 s a count in the browser, so it runs after
 *  the answer is shown. */
const STRONG_POLISH = { wide: 8, candidates: 3 };

/**
 * After the answer is shown: the stronger polish on one worker, a row's route swapped in only where
 * it is better (`polishGains`: sooner, or By a date a higher TE or more to spare), then the "Prestige
 * by" line on the answer as it now stands.
 */
async function polishInBackground(
  id: number,
  p: RoutePool,
  url: string,
  options: PolishOptions,
  raw: FoundRoutes,
  shown: FoundRoutes
): Promise<boolean> {
  backgroundStatus.value = 'running';
  polishCut = false;
  gains.value = [];
  // On Safari the polish and "Prestige by" after it run on two route workers (SAFARI MEMORY below); the first answer
  // had them all (`run` gives them back).
  if (SAFARI) p.limitWorkers(SAFARI_ROUTE_WORKERS);
  try {
    const t = performance.now();
    const strong = await p.polish(url, { ...options, ...STRONG_POLISH }, JSON.parse(JSON.stringify(raw)));
    if (id !== runs) return false;
    if (import.meta.env.DEV) console.info(`instant answer: background polish ${Math.round(performance.now() - t)} ms`);
    const better = withinAscensions({ ...raw, ...strong }, filterBounds(filters.value));
    const g = polishGains(shown, better, !!props.deadline);
    if (g.length) {
      polishSwap = true;
      result.value = better;
      if (props.deadline) emitRoutes(better);
    }
    gains.value = g;
  } catch {
    if (id !== runs) return false;
    // A search started and cut it off (`pauseWorkForRun`): it starts again when the search ends.
    if (polishCut) {
      polishCut = false;
      backgroundStatus.value = 'idle';
      return false;
    }
    // Otherwise the first answer stands.
  }
  backgroundStatus.value = 'done';
  void runPrestigeBy(id, p, url);
  // Saved now (the nearest tables, if any, save it again when they are in).
  saveSnapshot(id);
  return true;
}
/** The background polish was cut off by a search starting, not by a failure. */
let polishCut = false;

/**
 * PRESTIGE BY (experimental; search/prestigeBy.ts, composables/usePrestigeBy.ts): once the answer is
 * in, how long its next prestige can wait before the answer gets worse, worked out on the route
 * workers (the estimate profile, then 2-4 route finder lookups), and said in one line under it.
 */
/** A worked-out line, and the route it is for (the box's, `key` of its stops). */
interface PrestigeResult {
  line: PrestigeLine;
  cutoff: Cutoff;
  record: PrestigeByRecord;
  route: string;
}
const prestigeFlag = usePrestigeBy();
const prestige = ref<PrestigeResult | null>(null);
/**
 * Each answer's lines by the route they were worked out on (`PrestigeResult.route`), so going back to a route the box
 * showed before puts its line back without working it out again. A new answer (or the polish's) starts afresh.
 */
const prestigeCache = new WeakMap<FoundRoutes, Map<string, PrestigeResult>>();
function cachePrestige(found: FoundRoutes, p: PrestigeResult): void {
  let m = prestigeCache.get(found);
  if (!m) prestigeCache.set(found, (m = new Map()));
  m.set(p.route, p);
}
const prestigeStatus = ref<'idle' | 'running' | 'done' | 'error'>('idle');
/** Bumped by each new answer (and a search starting), so a line for an older one is dropped. */
let prestigeRuns = 0;
/** Cut off by a search starting: worked out again when it ends. */
let prestigeLater = false;
/** The line's own promise, for a shared record to wait on (`recordOf`). */
let prestigeDone: Promise<void> | null = null;
/** What the answer was worked out from, for the line. */
let prestigeInputs: {
  id: number;
  url: string;
  firstLegs: FirstLeg[];
  scale: number;
  planStart: number;
  te: number;
  delivered: number[];
} | null = null;
/** How the waiting farm is counted: laying, for as long as the save's silos hold. */
const PRESTIGE_EGGS = 'silo' as const;
function runPrestigeBy(id: number, p: RoutePool, url: string): Promise<void> {
  prestigeDone = prestigeWork(id, p, url);
  return prestigeDone;
}
async function prestigeWork(id: number, p: RoutePool, url: string): Promise<void> {
  const ctx = prestigeInputs;
  const found = result.value;
  // `id`: the answer's run; the line is tied to its own counter too.
  // Not with no-prestige days: the line is hidden then (UX review 5 Nov), and its estimate would only reach the shared
  // record (code review round 2, 22 Nov 2026, R6.1).
  if (!prestigeFlag.enabled.value || noPrestigeOn.value || !ctx || ctx.id !== id || !found) return;
  const pid = ++prestigeRuns;
  const mode = props.deadline ? ('date' as const) : ('fastest' as const);
  // The route the box shows (Jordan, 26 Oct 2026): Prefer fewer's pick when it made one, else the best, as before.
  // (The pick, not a faster route the exact check switched the box to: that one has no prestige line, its box hides it.)
  const shown = pickRoute.value;
  const picked = preferPicked.value ? shown : null;
  const routeKey = shown ? key(shown.chain) : '';
  prestigeRoute = routeKey;
  const inputs = store.collectInputs();
  let farm: ReturnType<typeof farmLaying>;
  try {
    farm = farmLaying(inputs, ctx.planStart);
  } catch {
    farm = null;
  }
  const plan = prestigePlan({
    mode,
    found,
    firstLegs: ctx.firstLegs,
    planStart: ctx.planStart,
    startTE: ctx.te,
    saveDelivered: ctx.delivered,
    farm,
    siloSeconds: saveSiloSeconds(inputs),
    eggs: PRESTIGE_EGGS,
    boxRoute: picked,
  });
  // The ascensions range counts the player's own first ascension too. With Prefer fewer's pick in the box, the lookups
  // look no further than its count (a later prestige that keeps it only on a longer route would undo the pick).
  const bounds = filterBounds(filters.value);
  const capped = picked
    ? { ...bounds, max: bounds.max === null ? picked.legs.length : Math.min(bounds.max, picked.legs.length) }
    : bounds;
  const boundsLater = boundsAfter(capped, plan && !plan.fresh ? 1 : 0);
  if (!plan || (boundsLater.max !== null && boundsLater.max < 1)) {
    prestige.value = null;
    prestigeStatus.value = 'idle';
    return;
  }
  prestigeStatus.value = 'running';
  prestige.value = null;
  const hours =
    useHours.value && store.availability ? (JSON.parse(JSON.stringify(store.availability)) as Availability) : null;
  const deadline = props.deadline;
  const req = {
    mode,
    prestigeAt: plan.prestigeAt,
    startTE: plan.startTE,
    delivered: plan.delivered,
    laying: plan.laying,
    final: target.value,
    ...(deadline ? { deadline } : {}),
    deliveryScale: ctx.scale,
    candidates: plan.candidates,
    hours: HORIZON_HOURS,
    ...(hours ? { playHours: hours } : {}),
    // Held as the answer and the lookups below are (`instantTail`), so the estimate and the lookups price alike.
    tail: instantTail(hours, store.deferShifts, gearRowsOfUrl(url), daysOf(inputs)),
  };
  const stale = () => pid !== prestigeRuns;
  const t0 = performance.now();
  try {
    const cut = await findCutoff({
      mode,
      keep: plan.keep,
      hours: HORIZON_HOURS,
      profile: async (extra, from) => {
        if (stale()) throw new Error('superseded');
        return p.prestigeEstimate(url, { ...req, from, candidates: [...req.candidates, ...extra] });
      },
      exact: async h => {
        if (stale()) throw new Error('superseded');
        const s = startStateAt(req, h);
        const base = {
          startTE: s.startTE,
          start: s.start,
          startDelivered: s.delivered,
          deliveryScale: ctx.scale,
          ...(deadline ? { deadline } : {}),
          ...(hours ? { hours } : {}),
          ...instantTail(hours, store.deferShifts, gearRowsOfUrl(url), daysOf(inputs)),
        };
        const f = await findRoutes({
          ...base,
          table: () => null,
          final: target.value,
          maxAscensions: MAX_ASCENSIONS,
          expand: (items, settings) => p.expand(url, items, settings),
        });
        if (stale()) throw new Error('superseded');
        const polished = await p.polish(url, base, JSON.parse(JSON.stringify(f)));
        const both = withinAscensions({ ...f, ...polished }, boundsLater);
        return { outcome: outcomeOf(both, mode, s.startTE), chains: candidatesOf(both, mode, true, false) };
      },
    });
    if (stale()) return;
    const line = describeCutoff(cut, {
      mode,
      prestigeAt: plan.prestigeAt,
      fresh: plan.fresh,
      firstStop: plan.firstStop,
      now: Math.floor(Date.now() / 1000),
      ...(deadline ? { deadline } : {}),
      final: target.value,
      // The full time, minutes too ("Feb 23, 2027, 7:00 PM"; Jordan, 12 Nov 2026: never the hour alone).
      show: (unix: number) => showDateTime(unix, zone.value),
    });
    prestige.value = { line, cutoff: cut, record: recordOfCutoff(cut, line, plan, PRESTIGE_EGGS), route: routeKey };
    cachePrestige(found, prestige.value);
    prestigeStatus.value = 'done';
    if (import.meta.env.DEV)
      console.info(`instant answer: prestige by ${Math.round(performance.now() - t0)} ms, ${cut.lookups} lookups`);
    saveSnapshot(runs);
  } catch {
    // Superseded, cut off by a search, or a failure: no line (the answer stands as it is).
    // Saved all the same (R8.6, ui-instantroute-7): saveSnapshot waits while the line is 'running', and nothing else may follow.
    if (pid === prestigeRuns) {
      prestigeStatus.value = 'error';
      saveSnapshot(runs);
    }
  }
}
/** The route the line running now (or last run) is for (`PrestigeResult.route`). */
let prestigeRoute = '';
/** The line shown: only the one for the route the box shows. */
const boxPrestige = computed(() => {
  const p = prestige.value;
  return p && boxRoute.value && p.route === key(boxRoute.value.chain) ? p : null;
});
// The box ticked in Your setup with an answer on screen: worked out now.
watch(
  () => prestigeFlag.enabled.value,
  on => {
    if (on && result.value && status.value === 'done' && !prestige.value && prestigeStatus.value !== 'running') {
      const ctx = prestigeInputs;
      if (ctx && (!runBusy.value || runsAlongside())) void runPrestigeBy(ctx.id, getPool(), ctx.url);
    }
  }
);

/**
 * NEAREST TABLES ABOVE AND BELOW (search/tableBracket.ts): for a player with no table of their own
 * gear, the route found again on the nearest deployed table for stronger gear and the nearest for
 * weaker, each at its own gear, on two workers of their own (so the player's table stays loaded),
 * after everything else has started. Their date likely falls between the two.
 */
interface BracketSide {
  entry: TableEntry;
  /** Fastest: when the target is reached. By a date: the highest TE by then (0: none). */
  end: number | null;
  te: number;
}
const bracket = ref<{ above: BracketSide | null; below: BracketSide | null } | null>(null);
const bracketStatus = ref<'idle' | 'running' | 'done'>('idle');
/** The bracket's own run number, bumped by each `run` (not by "Check again", which leaves it running). */
let bracketRuns = 0;
/** The bracket's workers while it runs, so a search starting can stop them (`pauseWorkForRun`). */
let bracketPool: RoutePool | null = null;
/** What the running bracket was asked, to start it again after a search. */
let bracketArgs: { legs: FirstLegsBase; hours: Availability | null } | null = null;
/** The bracket, held back until the search running now ends. */
let bracketLater: (() => void) | null = null;

/** No prestige on these days for the instant answer (routeFinder.ts `TailOptions.noPrestige`, with the save's silo
 *  seconds for the laying while one holds a prestige), from the inputs; null without them. */
function daysOf(inputs: SearchInputs): { noPrestige: TimeOffWindow[]; siloSeconds: number } | null {
  return instantDays(inputs);
}
/** The days the answer on screen was worked out with (`daysOf`), for its maxed what-if and bracket. */
let answerDays: ReturnType<typeof daysOf> = null;

/** "What if you had maxed gear?" (MaxedWhatIf.vue): the last answer's first-legs request and hours,
 *  its own answer, and whether the player is on the maxed table at maxed gear already. */
const whatIfInputs = shallowRef<{ legs: FirstLegsBase; hours: Availability | null } | null>(null);
const whatIf = computed(() => {
  const r = result.value;
  const w = whatIfInputs.value;
  if (!r || !w) return null;
  const mine = props.deadline ? r.byDate : r.best;
  return {
    legs: w.legs,
    hours: w.hours,
    // Held as the answer was, so "maxed" and "yours" are priced alike (23 Oct 2026).
    tail: instantTail(w.hours, store.deferShifts, undefined, answerDays),
    mine: { end: mine?.end ?? null, te: mine ? lastEndTE(mine) : 0 },
    // Check exactly's answer was named beside it until 23 Oct 2026; the instant card is instant only now.
    exact: null,
    alreadyMaxed:
      !own.value && !gearTable.value && deliveryScale.value !== null && isMaxed({ bonus: bonus.value, k: deliveryScale.value }),
  };
});
async function runBracket(bid: number, legs: FirstLegsBase, hours: Availability | null): Promise<void> {
  if (bid !== bracketRuns || own.value || gearTable.value || deliveryScale.value === null) return;
  // Two more route workers, each loading a table: not while a search runs, unless the player chose.
  if (!backgroundMayStart({ runBusy: runBusy.value, alongside: runsAlongside() })) {
    bracketLater = () => void runBracket(bid, legs, hours);
    return;
  }
  // On Safari, not beside the "Prestige by" line's route workers: two more tables and sweep caches on top of
  // theirs (SAFARI MEMORY below). It starts when the line is done.
  if (SAFARI && prestigeStatus.value === 'running') {
    afterPrestige = () => void runBracket(bid, legs, hours);
    return;
  }
  bracketArgs = { legs, hours };
  const player = { bonus: bonus.value, k: deliveryScale.value };
  if (isMaxed(player)) return;
  let entries: TableEntry[];
  try {
    const res = await fetch(`${import.meta.env.BASE_URL}precompute/tables.json`, { cache: 'no-cache' });
    if (!res.ok || /text\/html/.test(res.headers.get('content-type') ?? '')) return;
    // Only tables of this simulator: an older one's price is not comparable with the answer on screen (23 Oct 2026).
    entries = ((await res.json()) as TableEntry[]).filter(e => coversTe(e, legs.startTE) && !tableSimMismatch(e));
  } catch {
    return;
  }
  const { above, below } = pickBracket(entries, player);
  if (!above && !below) return;
  bracketStatus.value = 'running';
  const t0 = performance.now();
  const pool = new RoutePool(
    2,
    () => new Worker(new URL('../../workers/routeFinder.worker.ts', import.meta.url), { type: 'module' })
  );
  bracketPool = pool;
  const side = async (entry: TableEntry | null): Promise<BracketSide | null> => {
    if (!entry) return null;
    const url =
      entry.file === MAXED_TABLE_FILE
        ? TABLE_URL
        : compositeUrl(`${import.meta.env.BASE_URL}precompute/${entry.file}`, TABLE_URL, GEAR_TABLE_TO, entry.k);
    const r = await priceOnTable(pool, url, {
      legs,
      final: target.value,
      maxAscensions: MAX_ASCENSIONS,
      atMost: filters.value.maxAscensions,
      atLeast: filters.value.minAscensions,
      ...(props.deadline ? { deadline: props.deadline } : {}),
      hours,
      // Held as the answer on screen was (`instantTail`), so the two are priced alike.
      tail: instantTail(hours, store.deferShifts, undefined, answerDays),
    });
    return { entry, end: r.end, te: r.te };
  };
  try {
    const a = await side(above);
    if (bid !== bracketRuns) return;
    const b = await side(below);
    if (bid !== bracketRuns) return;
    bracket.value = { above: a, below: b };
    if (import.meta.env.DEV)
      console.info(
        `instant answer: nearest tables ${Math.round(performance.now() - t0)} ms (${[above?.file, below?.file].join(', ')})`
      );
  } catch {
    // No bracket: the answer stands on its own.
  } finally {
    pool.terminate();
    if (bracketPool === pool) bracketPool = null;
    if (bid === bracketRuns) {
      bracketStatus.value = 'done';
      // The current run's number, not the one this started under: "Check again" bumps `runs` without
      // superseding the bracket, and the snapshot is waiting on it.
      saveSnapshot(runs);
    }
  }
}
/** The bracket's two ends against the answer on screen (lib/bracketLine.ts): never sooner than a maxed answer,
 *  never contradicting one on the player's gear (the form G); '' when nothing true is left to say. */
const bracketInput = computed<BracketLineInput | null>(() => {
  const b = bracket.value;
  if (!b?.above?.end) return null;
  const name = (s: BracketSide) =>
    s.entry.file === MAXED_TABLE_FILE ? 'the instant answer for fully maxed gear' : describeGear(s.entry);
  const side = (s: BracketSide | null) => (s ? { end: s.end, te: s.te, name: name(s) } : null);
  const r = result.value;
  const mine = props.deadline ? r?.byDate : r?.best;
  return {
    goal: props.deadline ? 'date' : 'fastest',
    answer: {
      basis: shiftedTable.value ? 'yours' : 'maxed',
      end: mine?.end ?? null,
      te: mine?.legs.length ? mine.legs[mine.legs.length - 1].endTE : 0,
    },
    hi: side(b.above),
    lo: side(b.below?.end ? b.below : null),
    show,
  };
});
const bracketText = computed(() => (bracketInput.value ? bracketLine(bracketInput.value) : ''));

/** No prestige on these days set in Your setup (the answer holds every prestige past them: `daysOf`). */
const noPrestigeOn = computed(() => usableTimeOff(store.noPrestige).length > 0);
/** "Works inside my hours" (only with "Let me pick my hours") and the ascensions "From … to …". */
const filters = ref(readFilters());
watch(filters, f => writeFilters(f), { deep: true });
/** What is being typed in the range boxes, until it is committed on change (17 Nov 2026): while an answer is worked out the card
 *  re-renders every few hundred ms, and a box bound only to the saved filter was put back to it before the change event. */
const ascDraft = reactive<{ min: string | null; max: string | null }>({ min: null, max: null });
function ascShown(end: 'min' | 'max'): string | number {
  return ascDraft[end] ?? (end === 'min' ? filters.value.minAscensions : filters.value.maxAscensions) ?? '';
}
/** One end of the ascensions range as typed (blank: no bound); the other end moves along when passed. */
function setAscBound(end: 'min' | 'max', e: Event): void {
  const el = e.target as HTMLInputElement;
  ascDraft[end] = null;
  const b = setBound(filterBounds(filters.value), end, boundInput(el.value, MAX_ASCENSIONS));
  filters.value = { ...filters.value, minAscensions: b.min, maxAscensions: b.max };
  // What was typed may have been clamped (or the value kept): the box shows what is in effect.
  el.value = String((end === 'min' ? b.min : b.max) ?? '');
}
/** "Include N" under "No route in this range": the range widened just enough to take in `n`. */
function widenTo(n: number): void {
  const f = filters.value;
  filters.value = {
    ...f,
    minAscensions: f.minAscensions !== null && n < f.minAscensions ? n : f.minAscensions,
    maxAscensions: f.maxAscensions !== null && n > f.maxAscensions ? n : f.maxAscensions,
  };
}
/** The range in words ("3 to 5"), '' without one. */
const rangeText = computed(() => boundsText(filterBounds(filters.value)));
const hoursOn = computed(() => store.scheduleEnabled && !!store.availability);
const useHours = computed(() => hoursOn.value && filters.value.inHours);
/** The held opening on the route shown (routeFinder.ts `heldOpeningOf`): a prestige that waits for a start where the
 *  ascension's first shifts fit inside the hours ('morning'), or none fits ('uncertain': less certain). */
const openingNote = computed(() =>
  heldOpeningOf((props.deadline ? result.value?.byDate : result.value?.best) ?? null)
);
/** What "When each step happens" (InstantSteps.vue) reads: the hours the answer was held to (none when "Works inside my awake hours"
 *  is unticked: the answer waits for nothing, R8.5, ui-instantroute-5), the no-prestige days as windows. */
const stepHours = computed(() => (useHours.value && hoursLimited.value ? store.availability : null));
/** The player's own hours for the "R1 comes after your hours end" line, whether or not the answer was held to them. */
const sleepHours = computed(() => (hoursLimited.value ? store.availability : null));
const stepDays = computed(() => timeOffWindows(usableTimeOff(store.noPrestige), zone.value));
/** Playing hours that limit when a prestige can be made (not any hour): the "prestige at the time shown" note, on the
 *  Prestige by line and under each box (lib/hoursNote.ts). */
const hoursLimited = computed(() => hoursOn.value && isConstrained(store.availability));
/** The answer was held to the player's hours: the tick is on and the hours limit something (the notes about the held times, R8.5). */
const heldToHours = computed(() => useHours.value && hoursLimited.value);
/**
 * THE SLIM CARD (spec-slimcard; wireframes/instant-slim-v1; DRAFT words in lib/instantWords.ts). The one line under the
 * title: an estimate, and the awake hours (when the answer keeps them) and the no-prestige days it keeps.
 */
const headerLine = computed(() =>
  instantHeaderLine({
    hours: useHours.value && hoursLimited.value ? hoursWords(store.availability).replace(/^awake hours /, '') : null,
    noPrestigeDays: noPrestigeOn.value ? noPrestigeDayCount(store.noPrestige) : 0,
  })
);
/** "Dec 22, 2026 at 8:11 PM" (ISO when the player picked it, as the rest of the card). */
function showAt(unix: number): string {
  return dateStyle.value === 'iso' ? show(unix) : formatMoment(unix * 1000, { zone: zone.value, at: true }) || show(unix);
}
/**
 * First step in the green box, after its name (FIRST_STEP_LABEL, drawn bold): the box's route's first ascension and the
 * prestige after it, from the same lines as When each step happens (lib/instantSteps.ts), with the awake-hours clause
 * when the hours limit the prestiges. '' with no route in the box.
 */
const firstStep = computed(() => {
  const legs = props.deadline ? dateBoxLegs.value : (boxLead.value?.legs ?? null);
  const [a, b] = instantSteps(legs, stepHours.value, stepDays.value);
  if (!a || !legs?.length) return '';
  const kind = firstStepKind(legs[0].label);
  const day = (t: number) => calendarOf(t * 1000, zone.value)?.ymd ?? '';
  const line = firstStepLine({
    kind,
    start: kind === 'fresh' && !a.now ? showAt(a.prestigeAt) : null,
    stopTE: a.stopTE,
    reached: showAt(a.reachedAt),
    prestigeDate: b ? showAt(b.prestigeAt) : null,
    prestigeTime: b && dateStyle.value !== 'iso' ? formatClock(b.prestigeAt * 1000, zone.value) || null : null,
    sameDay: !!b && day(a.reachedAt) !== '' && day(a.reachedAt) === day(b.prestigeAt),
    hours: heldToHours.value,
    buildUpMissing: answerBuildUpMissing.value,
  });
  return line.slice(FIRST_STEP_LABEL.length + 1);
});
/**
 * First step's short form on the card (Jordan, 12 Nov 2026 pm, phone proposal question 3; Words' lib/instantWords.ts
 * firstStepShort): one sentence, "sharp" when the hours limit it; `firstStep` above, today's whole sentence, sits behind
 * its "?". The prestige always with its date (`sameDay: false`), without this year's year (./instantCardTime.ts); no
 * reached time, so a one-ascension First step has no "(time)".
 */
const firstStepShortText = computed(() => {
  const legs = props.deadline ? dateBoxLegs.value : (boxLead.value?.legs ?? null);
  const [a, b] = instantSteps(legs, stepHours.value, stepDays.value);
  if (!a || !legs?.length) return '';
  const kind = firstStepKind(legs[0].label);
  const near = (t: number) => cardTime(t, zone.value, { at: true });
  const { short } = firstStepShort({
    kind,
    start: kind === 'fresh' && !a.now ? near(a.prestigeAt) : null,
    stopTE: a.stopTE,
    reached: near(a.reachedAt),
    prestigeDate: b ? near(b.prestigeAt) : null,
    prestigeTime: null,
    sameDay: false,
    hours: heldToHours.value,
    buildUpMissing: answerBuildUpMissing.value,
  });
  return short;
});
/** The card's prestige line split into its bold lead and the rest (lib/instantWords.ts `splitStepLead`). */
const firstStepShortLead = computed(() => splitStepLead(firstStepShortText.value).lead);
const firstStepShortRest = computed(() => splitStepLead(firstStepShortText.value).rest);
/** First step is a build-up-could-not-be-worked-out line (a fresh start or, spec-buildupmissing-continue, the ascension
 *  you are in): its part after the bold lead, drawn amber (spec-buildupmissing-words); '' otherwise. */
const firstStepWarn = computed(() => buildUpMissingRestOf(firstStep.value));
/** The legs First step reads: the box's route's. */
const firstLegs = computed(() => (props.deadline ? dateBoxLegs.value : (boxLead.value?.legs ?? null)));
/**
 * The night-buy note under First step (spec-nightbuynote; INSTANT_NIGHT_BUY_NOTE): the first ascension continues the
 * build-up and the awake hours limit the answer (`hoursLimited`, as First step's hours clause), so the build-up's research
 * buys may fall outside them. Never for a fresh start, the ascension you are in continued, or the warning line.
 */
const nightBuyNote = computed(() =>
  !!firstStep.value &&
  !firstStepWarn.value &&
  nightBuyNoteShown(heldToHours.value ? store.availability : null, firstStepKind(firstLegs.value?.[0]?.label) === 'buildup')
);
/** First step as it is, its awake-hours clause kept, and the night-buy note for the "quick estimate ?" marker on the
 *  box's time line (the card clean-up, Jordan 12 Nov 2026). The note's show rule is `nightBuyNote`'s, unchanged. */
const stepCaveat = computed(() => ({ step: firstStep.value, note: nightBuyNote.value ? INSTANT_NIGHT_BUY_NOTE : null }));
/**
 * "Works inside my hours" ticked by default whenever playing hours are set (search/instantFilters.ts
 * `defaultInsideHours`; Jordan, 22 Oct 2026). The player's own tick or untick is remembered and wins: never ticked
 * again by itself once unticked. No hours: as before.
 */
const insideHoursChoice = ref(readInsideHoursChoice());
watch(
  () => [hoursOn.value, isConstrained(store.availability)] as const,
  ([on, constrained]) => {
    const want = insideHoursFor(on, constrained, insideHoursChoice.value, filters.value.inHours);
    if (want !== filters.value.inHours) filters.value = { ...filters.value, inHours: want };
  },
  { immediate: true }
);
function setInsideHours(on: boolean): void {
  insideHoursChoice.value = on ? 'on' : 'off';
  writeInsideHoursChoice(insideHoursChoice.value);
  filters.value = { ...filters.value, inHours: on };
}
const filtering = computed(
  () => useHours.value || filters.value.maxAscensions !== null || filters.value.minAscensions !== null
);
function fastestRowsOf(found: NonNullable<typeof result.value>): Route[] {
  const top = Math.max(10, (found.best?.legs.length ?? 0) + 2);
  return found.byAscensions.filter((r, k): r is Route => !!r && k <= top);
}
const rows = computed(() => (result.value ? fastestRowsOf(result.value) : []));
/** The per-count table shows counts up to one past the best, the rest behind a toggle: past that, more
 *  ascensions only add stops that no longer help. */
const showMoreCounts = ref(false);
const counts = computed(() => countsShown(rows.value, result.value?.best, null));
const shownRows = computed(() => (showMoreCounts.value ? rows.value : counts.value.shown));
const hiddenCounts = computed(() => counts.value.hidden);
/** No route at all past the best + 1: the finder left them out (USEFUL_STOP_MAX), so say why. */
const moreDontHelp = computed(
  () => !!result.value?.best && !rows.value.some(r => r.legs.length > counts.value.limit)
);
/** The TE the note names: where builds reach their full laying rate (measured 338; the cap is 360). */
const USEFUL_STOP_NOTE = 340;

/** Setup the instant answer does not model, named so nobody reads it as accounted for. Playing hours and no-prestige
 *  days are in the one line under the title (`headerLine`), so only these are named here. */
const leftOut = computed(() => {
  const out: string[] = [];
  if (store.timeOff.length) out.push('time off');
  if (store.milestones.length) out.push('dates to hit');
  return out;
});

/** How far the player's earnings set is from the table's Clothed TE bonus. */
const bonusShort = computed(() => (header.value ? header.value.cteBonus - bonus.value : 0));

/** Which instant answer the card read: the player's own, a gear combination's, or the maxed one scaled. */
const answerTable = computed<AnswerTable>(() => (gearTable.value ? 'gear' : own.value ? 'own' : 'maxed'));
/** "May be optimistic for your gear": the maxed answer scaled to a delivery rate under 95%, a gear combination's too
 *  when the route starts above its own rows (lib/optimisticAnswer.ts). */
const optimistic = computed(() => {
  // A gear combination's answer above its own rows: the maxed one at the composite's scale (the one applied).
  const comp = parseCompositeUrl(tableUrl.value);
  if (comp) return optimisticForGear('gear', comp.scale, gearReadsMaxed(store.currentTE, header.value?.gearTo, comp.split));
  // The form G is at the player's own delivery (measured within about 2%, a little pessimistic).
  if (shiftedTable.value) return optimisticForGear('maxed', 1);
  return optimisticForGear(answerTable.value, deliveryScale.value);
});

/**
 * The start TE from which the table's builds hold for any gear: the build reaches full research, so
 * the delivery adjustment is exact and the earnings set stops mattering. Measured on the board's legs
 * priced the site's way (the collector analyst, 1 Oct): from 340 every account is exact (median
 * 0.00%, 90th percentile at most 0.02%, 168k legs). At 300-339 accounts that earn less than the
 * table's (a smaller bonus or weaker delivery: a build earns eggs shipped times egg value) need one
 * more sale week on many legs (7-57% of identical legs, by account). At 245-251 the earnings set
 * costs ~0.3% of leg time per Clothed TE point and delivery gear on incomplete research is off by
 * 1-2.6% either way.
 */
const FULL_RESEARCH_TE = 340;

/** The player's gear is not the table's account's, and the route starts where that shows. Not with the
 *  form G: it takes the earnings set and the delivery gear off (instant answer v2). */
const gearDiffers = computed(
  () =>
    !own.value &&
    !shiftedTable.value &&
    Math.floor(store.currentTE) < FULL_RESEARCH_TE &&
    (bonusShort.value > 0.05 || Math.abs((deliveryScale.value ?? 1) - 1) > 0.005)
);

/** What the player's epic research and colleggtibles are short of the table's (all maxed), said
 *  plainly; empty when nothing is, or nothing could be read. For the instant answer record only: the
 *  note that said it was dropped with instant answer v2 (the form G takes both off). */
const progressionShort = computed(() => {
  if (own.value) return '';
  const { epicResearch, colleggtibles } = store.progression();
  const out: string[] = [];
  if (epicResearch && !epicResearch.maxed)
    out.push(`${epicResearch.atMax} of ${epicResearch.total} epic research at max`);
  if (colleggtibles && !colleggtibles.maxed) out.push(`colleggtibles ${describeColleggtibles(colleggtibles)}`);
  return out.join(' and ');
});

let pool: RoutePool | null = null;
/** A phone or a small machine (search/device.ts): two route workers, no background polish or nearest
 *  tables, and the exact check only when asked. */
const small = isSmallDevice();
function getPool(): RoutePool {
  if (!pool) {
    pool = new RoutePool(
      small ? Math.min(2, poolSize()) : poolSize(),
      () => new Worker(new URL('../../workers/routeFinder.worker.ts', import.meta.url), { type: 'module' })
    );
    // On every browser the idle workers are let go after a while (search/routePoolIdle.ts); the next ask spawns them. Started
    // once, with the pool: it used to start on every call and the earlier listeners were never removed (review Q3, 15 Nov 2026).
    stopIdleSleep = sleepWhenIdle(pool);
  }
  return pool;
}
let stopIdleSleep: (() => void) | null = null;
// The loading line is also shown near the page's top on a phone (components/InstantWaitLine.vue).
watch(
  [status, loadingText, deadlineStale],
  () => {
    instantWait.text = status.value === 'loading' && !deadlineStale.value ? loadingText.value : '';
  },
  { immediate: true }
);
onUnmounted(() => {
  instantWait.text = '';
});
onUnmounted(() => {
  stopIdleSleep?.();
  pool?.terminate();
});
// In-flight work stops with the card (R8.7, ui-instantroute-8): a polish cut by the unmount is not saved as the final answer, and
// the bracket spawns no workers after it. A second hook: the first one's body is pinned (InstantRoute.idleSleep.spec.ts).
onUnmounted(() => {
  ++runs;
  ++bracketRuns;
  ++prestigeRuns;
  if (prestigeTimer) clearTimeout(prestigeTimer);
  prestigeTimer = null;
});
// A chain search (Smart search, Full sweep, By a date) gets the route workers' memory: each holds a
// decoded table, and the browser's heap is shared with every chain worker. The pool sleeps once it
// is idle and the instant answer is not mid-run (never cutting off a request: until then this
// waits); the next request wakes it, reloading the table.
watch(
  () =>
    (store.isRunning || store.deadlineRunning || store.resultSending) &&
    status.value !== 'loading' &&
    backgroundStatus.value !== 'running' &&
    prestigeStatus.value !== 'running',
  free => {
    if (free) pool?.sleep();
  }
);

/** A chain search or By a date run has the cores and the memory. */
// ...and a finished run sending its result: its CSV is built in the memory the run just freed.
const runBusy = computed(() => store.isRunning || store.deadlineRunning || store.resultSending);
/** The panel is holding off working routes out because of a run (shows the line and its button). */
const waiting = ref(false);
/** The polish and exact check, held back to when the run ends. */
let afterRun: (() => void) | null = null;
watch(runBusy, (busy, wasBusy) => {
  if (busy && !wasBusy) pauseWorkForRun();
  if (resumeAfterRun({ wasBusy, busy, waiting: waiting.value })) {
    void run();
    return;
  }
  if (!busy && wasBusy && prestigeLater) {
    prestigeLater = false;
    if (result.value && prestigeInputs) void runPrestigeBy(prestigeInputs.id, getPool(), prestigeInputs.url);
  }
  if (!busy && wasBusy && bracketLater) {
    const go = bracketLater;
    bracketLater = null;
    go();
  }
  if (!busy && wasBusy && afterRun) {
    const go = afterRun;
    afterRun = null;
    go();
  }
});

/** Remembered "let the instant answer run during a search" (also a box in Your setup). */
const instantDuringSearch = useInstantDuringSearch();
/** The warning is open for this press: which button asked ("again" forces, the waits line goes ahead). */
const confirming = ref<WarnAsk | null>(null);
/** The last run started alongside a search, so the short memory note shows while it
 *  is still going. */
const alongside = ref(false);
/** The player chose to run the instant answer alongside the search (search/instantDeferral.ts). */
function runsAlongside(): boolean {
  return instantDuringSearch.value || alongside.value;
}

/**
 * A search just started: the instant answer's own work in flight waits for it to end (the nearest
 * gear tables, the background polish), unless the player chose to run alongside. Each starts again
 * when the search ends, from what is held here.
 */
function pauseWorkForRun(): void {
  const pause = pauseForRun({
    wasBusy: false,
    busy: true,
    alongside: runsAlongside(),
    running: {
      exact: false,
      bracket: bracketStatus.value === 'running',
      // The route finding itself (status 'loading') shares the pool and is never cut off.
      polish: backgroundStatus.value === 'running' && status.value !== 'loading',
    },
  });
  if (pause.bracket) {
    const args = bracketArgs;
    const bid = ++bracketRuns;
    bracketPool?.terminate();
    bracketPool = null;
    bracketStatus.value = 'idle';
    if (args) bracketLater = () => void runBracket(bid, args.legs, args.hours);
  }
  if (pause.polish) {
    polishCut = true;
    pool?.interrupt();
  }
  // The experimental "Prestige by" line stops too, and is worked out again when the search ends.
  if (prestigeStatus.value === 'running' && status.value !== 'loading' && !runsAlongside()) {
    ++prestigeRuns;
    prestigeStatus.value = 'idle';
    prestigeLater = true;
    pool?.interrupt();
  }
}

/**
 * The buttons' press. With no search running it runs at once, as before. During a search it asks
 * first (memory), unless the player chose not to be asked.
 */
function pressRun(force: boolean, at: WarnAt): void {
  if (!runBusy.value || instantDuringSearch.value) {
    confirming.value = null;
    goRun(force);
    return;
  }
  confirming.value = { force, at };
}
/** "Run it anyway" (once) or "Don't ask again, just warn me" (and remember). */
function confirmRun(remember: boolean): void {
  const ask = confirming.value;
  confirming.value = null;
  if (!ask) return;
  if (remember) instantDuringSearch.value = true;
  goRun(ask.force);
}
function goRun(force: boolean): void {
  alongside.value = runBusy.value;
  void run(force, true);
}
// The warning is about a search that is running: when it ends there is nothing left to warn about.
watch(runBusy, busy => {
  if (!busy) {
    confirming.value = null;
    alongside.value = false;
  }
});

/** A thrown message as a player may see it: the loader's own wording says "table", which players never see. */
function playerFacing(message: string): string {
  if (/table/i.test(message)) return 'the instant answer could not be read';
  // Never raw exception text (lib/plainError.ts).
  return plainError(new Error(message), 'something went wrong');
}

/** Each run's number: a run that has been superseded (the save or the date changed) is dropped. */
let runs = 0;

/**
 * The table's header, the player's first ascension and then the search itself, here on the page,
 * with each step's arithmetic split across the workers (search/routePool.ts).
 */
async function run(force = false, goAhead = false): Promise<void> {
  // Never on a restored draft or a half-set-up account (`waitForSave`): it runs again once the save is set up.
  if (store.startWait) return;
  const te = Math.floor(store.currentTE);
  if (!(te > 0)) return;
  if (!(target.value > te)) {
    // Already at or past the target (atTarget says so): drop any answer for an earlier save or target.
    ++runs;
    ++bracketRuns;
    result.value = null;
    staleAt.value = null;
    staleOlder.value = false;
    status.value = 'idle';
    return;
  }
  // "Next TE, then leave" (SearchInputs.humilityStay): the instant answers' tables model the route without a stay, so there is none while it is on;
  // the page's exact search answers it (lib/sendShipsWords.ts HUMILITY_MODE_INSTANT_OFF says so on the card). Dropped as at the target.
  if (store.humilityStay || store.humilityShipsOn) {
    ++runs;
    ++bracketRuns;
    result.value = null;
    staleAt.value = null;
    staleOlder.value = false;
    status.value = 'idle';
    return;
  }
  const id = ++runs;
  // The date this run answers (a date picked while it works must not label its answer).
  const askedDeadline = props.deadline ?? null;
  const bid = ++bracketRuns;
  whatIfResult.value = null;
  keptSearch.value = null;
  // The same save, setup and filters as when it was last worked out: show that answer, in full, and
  // skip the work. (The route start is not in this key, as it is a new minute on every visit: the note says which
  // start the saved dates are for. The "|0" is the retired at-once box, off: snapshots saved before keep loading.)
  snapKey = instantSnapKey(cacheKey());
  savedAt.value = null;
  waiting.value = false;
  afterRun = null;
  afterPrestige = null;
  // A "Prestige by" line for the last answer stops asking the route workers.
  ++prestigeRuns;
  prestigeLater = false;
  prestigeInputs = null;
  if (prestigeStatus.value === 'running') prestigeStatus.value = 'idle';
  // The tables there are now (tables.json, a few KB; search/instantTables.ts): a saved answer made from others is
  // worked out again, and this answer is saved with them. A short wait, shown as loading (`tablesWait`).
  tablesWait.value = true;
  // A saved answer names the chain it was read from too: one of those files rebuilt or removed works it out again.
  const tablesNow = await currentTables(chainFilesOf(readSnapshot<InstantSnapshot>(snapKey)?.tableUrl)).finally(() => (tablesWait.value = false));
  if (id !== runs) return;
  runTables = tablesNow;
  // The old saved answer stays until a new one is saved over it (saveSnapshot): a forced run that is
  // stopped, superseded or fails must not leave the player with nothing.
  // One whose gear note an older gear rule gave is not shown again (search/instantSnapshot.ts), nor one made from
  // other tables than there are now.
  const saved = !force && savedAnswerFits(readSnapshot<InstantSnapshot>(snapKey), GEAR_RULE, tablesNow);
  // Pressing "Work it out again" is the go-ahead: it must not drop to "waits" while a search runs.
  const what = onArrival({ runBusy: runBusy.value, hasSaved: saved, goAhead: goAhead || force });
  if (what === 'restore' && restoreSnapshot(tablesNow)) return;
  if (what === 'wait' || (what === 'restore' && runBusy.value && !goAhead)) {
    // A search has the memory: no route workers until it ends or the player says go ahead. The
    // answer on screen stays, as the previous one (search/instantDeferral.ts whileWaiting); a panel
    // opened again with none shows the one it had when it closed, if it is for the same key.
    if (!result.value) {
      const prev = recallShown<InstantSnapshot>(snapKey);
      if (prev && savedAnswerFits(prev, GEAR_RULE, tablesNow)) applySnapshot(prev);
      // Else the last one kept for this goal, marked as from before (`showStale`), rather than nothing.
      else showStale(id);
    }
    waiting.value = true;
    savedAt.value = null;
    if (whileWaiting(!!result.value).keepAnswer) {
      // The whole answer is worked out again when the search ends (resumeAfterRun), and so is whatever the
      // superseded run had going (its awaits see a newer run number and stop).
      if (status.value === 'loading') status.value = 'done';
      if (backgroundStatus.value === 'running') backgroundStatus.value = 'idle';
      if (bracketStatus.value === 'running') bracketStatus.value = 'idle';
      return;
    }
    status.value = 'idle';
    backgroundStatus.value = 'idle';
    bracketStatus.value = 'idle';
    result.value = null;
    return;
  }
  // Never a blank while it is worked out (Jordan, 27 Oct 2026): the answer on screen stays, marked, or the last one
  // kept for this goal is shown at once (`showStale`), until the fresh one replaces it.
  showStale(id);
  status.value = 'loading';
  noTable.value = false;
  below.value = null;
  backgroundStatus.value = 'idle';
  gains.value = [];
  bracket.value = null;
  bracketStatus.value = 'idle';
  loadingText.value = header.value
    ? 'Working out every route'
    : 'Loading the instant answer (a few MB, once) and working out every route';
  try {
    const p = getPool();
    // The first answer on every route worker again (Safari keeps two for the polish after it); once idle.
    if (SAFARI) p.limitWorkers(p.size);
    // The player's own table when there is one built on the gear their save has now; else a gear table, the form G or
    // the maxed one (search/instantCompute.ts `chooseInstantTable`, the same choice My Runs makes).
    stampHash.value = '';
    deliveryUsed.value = '';
    playerDelivery.value = '';
    keptGear.value = null;
    answerPick = null;
    const choice = await chooseInstantTable({
      pool: p,
      maxedUrl: TABLE_URL,
      base: `${import.meta.env.BASE_URL}precompute/`,
      ownTableUrls,
      inputs: () => store.collectInputs(),
      earnings: () => store.readInventory().earnings,
      // Only the own and gear names tables.json lists are asked for (search/tableListing.ts).
      listed: async () => listedTableNames(await readTablesJson()),
      te,
    });
    const { url, header: h, mismatch, gearShifted } = choice;
    // A superseded run writes nothing: its table and gear would go into the newer answer's record (29 Nov 2026 review).
    if (id !== runs) return;
    stampHash.value = choice.stampHash;
    // The maxed table came from a stale cached file (not the one its entry describes): shown, never saved (6 Dec 2026).
    answerStaleTable.value = !!choice.stale;
    deliveryUsed.value = choice.deliveryKey ?? '';
    playerDelivery.value = choice.playerDeliveryKey ?? '';
    // No table when one of the sets answered (exact or nearest) is not what the record says (lib/tablePick.ts).
    keptGear.value = withSetTableAnswered(choice.playerGear ?? null, url);
    header.value = h;
    tableUrl.value = url;
    // This answer is saved with the chain it was read from named in its identity (a rebuilt or removed link makes it stale).
    runTables = (await currentTables(chainFilesOf(url))) ?? runTables;
    if (id !== runs) return;
    ownChanged.value = mismatch;
    // Every TE from the player's up is needed, and the table starts where virtue players are.
    if (te < h.from) {
      result.value = null;
      staleAt.value = null;
      staleOlder.value = false;
      status.value = 'error';
      below.value = { from: h.from, te };
      errorText.value = `The instant answer starts at TE ${h.from} and your route starts at ${te}, so there is no instant answer yet. The searches below work as always.`;
      return;
    }
    // Which table answered, anonymously and once a day (lib/tablePick.ts; the Setup tick `shareTableUse`). Not awaited.
    // Only once there is an answer to show: under the table's first row there is none (29 Nov 2026 review). What it
    // said is kept with the answer (`answerPick`), so a saved answer put back is counted too (restoreSnapshot).
    answerPick = {
      kind: deliveryUsed.value ? 'delivery' : setTableAnswered(url) ? 'nearest' : answerTable.value,
      answered: deliveryUsed.value,
      delivery: playerDelivery.value,
      ...(typeof keptGear.value?.noTable === 'boolean' ? { noTable: keptGear.value.noTable } : {}),
    };
    sendTablePick(
      {
        kind: deliveryUsed.value ? 'delivery' : setTableAnswered(url) ? 'nearest' : answerTable.value,
        answered: deliveryUsed.value,
        delivery: playerDelivery.value,
        noTable: keptGear.value?.noTable,
        te,
        build: appBuildId(),
      },
      // A No thanks or an untick with no account on screen stays off too (useStudy.ts tablePickAllowed).
      { url: tablePickUrlOf(store.submitUrl), enabled: tablePickAllowed }
    );
    const inputs = store.collectInputs();
    // The form G is at the player's delivery already.
    const scale = gearShifted ? 1 : (deliveryScale.value ?? 1);
    const t0 = performance.now();
    // A plain copy: it goes to the workers.
    const hours =
      useHours.value && store.availability ? (JSON.parse(JSON.stringify(store.availability)) as Availability) : null;
    // The first ascension to every stop, held for the hours and the no-prestige days (search/instantCompute.ts
    // `instantFirstLegs`, the same request My Runs makes).
    const legs = await instantFirstLegs({
      pool: p,
      url,
      header: h,
      inputs,
      te,
      final: target.value,
      scale,
      hours,
      deferShifts: store.deferShifts,
      liveFresh: (t: number, at: number) => {
        loadingText.value = 'Working out your one ascension to the target (your TE is past the top of the instant answer)';
        return store.liveFreshBuilds(t, at);
      },
      buildUpTails: () => {
        loadingText.value = 'Working out your build-up from your farm as it is';
        return store.buildUpTails();
      },
      alive: () => id === runs,
    });
    if (!legs) return;
    if (id !== runs) return;
    const { legsRequest, tail, firstLegs } = legs;
    const missing = legsRequest.buildUpMissing === true;
    answerDays = legs.days;
    prestigeInputs = { id, url, firstLegs, scale, planStart: inputs.planStart, te, delivered: legsRequest.delivered };
    whatIfInputs.value = { legs: legsRequest, hours };
    const found = await findRoutes({
      table: () => null,
      startTE: te,
      start: inputs.planStart,
      final: target.value,
      maxAscensions: MAX_ASCENSIONS,
      firstLegs,
      deliveryScale: scale,
      ...(props.deadline ? { deadline: props.deadline } : {}),
      ...(hours ? { hours } : {}),
      ...tail,
      onProgress: (done, of) => {
        if (id === runs) loadingText.value = `Working out every route: ${done} of ${of} ascension counts done`;
      },
      expand: (items, settings) => p.expand(url, items, settings),
    });
    if (id !== runs) return;
    // Each answer moved a stop or two on the table where that ends sooner: the search can prune a
    // route whose later, better-aligned start makes it faster (routeFinder.ts `polishFound`).
    const polishOptions: PolishOptions = instantPricingOptions({
      te,
      start: inputs.planStart,
      firstLegs,
      scale,
      ...(props.deadline ? { deadline: props.deadline } : {}),
      hours,
      tail,
    });
    const polished = await p.polish(url, polishOptions, JSON.parse(JSON.stringify(found)));
    if (id !== runs) return;
    answerPricing = snapPricing(polishOptions, target.value);
    // A build-up that failed is never kept (`answerBuildUpMissing`): My Runs would price only fresh and continue.
    if (!missing) keepPricing();
    const raw = { ...found, ...polished };
    const answer = withinAscensions(raw, filterBounds(filters.value));
    answerDeadline.value = askedDeadline;
    answerBuildUpMissing.value = missing;
    result.value = answer;
    staleAt.value = null;
    staleOlder.value = false;
    staleOther = false;
    // What the two-route check re-runs the first legs from (`runAltPass`); the last answer's alternative goes with it.
    altInputs.value = { id, p, url, h, inputs, te, scale, hours };
    altAnswer.value = null;
    altStatus.value = 'idle';
    // The last answer's "Prestige by" line goes with it.
    prestige.value = null;
    prestigeStatus.value = 'idle';
    answerStart.value = inputs.planStart;
    answerFirst.value = inputs.firstAscension ?? null;
    ms.value = performance.now() - t0;
    status.value = 'done';
    if (props.deadline) emitRoutes(answer);
    if (small) {
      // No background polish on a small device: the line (when it is on) straight after the answer.
      if (!runBusy.value) void runPrestigeBy(id, p, url);
      saveSnapshot(id);
      return;
    }
    const polish = (): void =>
      void polishInBackground(id, p, url, polishOptions, raw, answer).then(done => {
        if (done) return runBracket(bid, legsRequest, hours);
        // Cut off by a search starting (`pauseWorkForRun`): again when it ends.
        if (id === runs && runBusy.value)
          afterRun = () => {
            if (id === runs) polish();
          };
      });
    // A search started meanwhile (or this was worked out anyway during one): the polish waits for it to end.
    if (runBusy.value) {
      afterRun = () => {
        if (id === runs) polish();
      };
      return;
    }
    polish();
  } catch (err) {
    if (id !== runs) return;
    const message = err instanceof Error ? err.message : String(err);
    status.value = 'error';
    dropStale();
    // No usable table on this site (missing, a web page in its place, or cut short): only the card
    // saying so (NoInstantAnswer.vue), and every search works exactly as without it.
    noTable.value = tableLoadFailed(message);
    olderPage.value = noTable.value && tableNewerThanPage(message);
    errorText.value = noTable.value
      ? olderPage.value
        ? TABLE_OLDER_PAGE
        : TABLE_LOAD_FAILED
      : `The instant answer couldn't run: ${playerFacing(message)}`;
  }
}

/**
 * THE INTEGRITY CHECK (search/instantIntegrity.ts): the same probe every Start uses, run here too so
 * the instant answer never shows routes for an account that stalls for a week or more on its first
 * Integrity shift. Routes are held back while it runs and for good when it blocks; past an hour they
 * show with a note that their times include the wait.
 */
useIntegrityProbe(() => useInitialStateStore().playerId);
const integrity = computed(() =>
  instantIntegrity(
    store.integrityWait,
    store.integrityChecking,
    store.integrityBlocked ? store.cteParts() : null,
    own.value
  )
);
const integrityHold = computed(() => holdsRoutes(integrity.value));
// LOW-TE OPENING (auto/lowTeOpening.ts)
const lowTeNote = computed(() => lowTeOpeningNote(store.integrityLowTe));
/** Why the table's cells may not be this simulator's (search/simVersion.ts), or null. */
const simNote = computed(() => tableSimMismatch(header.value));


/** A By a date route as the box and the counts list read it: its stops, the TE it ends at and when. */
interface DatePick {
  chain: number[];
  endTE: number;
  end: number;
  /** Its first stop, for Prefer fewer's quick-first-stop rule (search/preferFewer.ts `firstStopOf`). */
  first: FirstStop | null;
}
/** A route's last TE; 0 for one without legs (a saved answer read back without them), never a throw while drawing. */
function lastEndTE(r: Route): number {
  return r.legs?.[r.legs.length - 1]?.endTE ?? 0;
}
const tableDate = (r: Route): DatePick => ({
  chain: r.chain ?? [],
  endTE: lastEndTE(r),
  end: r.end,
  first: firstStopOf(r.legs, r.chain),
});
const spareOf = (d: DatePick) => exactBox.value?.spare ?? (props.deadline ?? 0) - d.end;
/** The box's "to spare" and whether it is tight: under a day, or inside the gear caveat's window when the form G's
 *  caveat shows ("Up to about 5 days later than shown", lib/spareLine.ts; Jordan, 26 Oct 2026). */
const dateSpare = computed(() => {
  const b = result.value?.byDate;
  // An exact route that misses the date has no spare to show: the exact line says it misses (ExactLine.vue).
  if (exactBox.value && exactBox.value.spare !== null && exactBox.value.spare < 0) return null;
  return b ? spareLine(spareOf(dateBoxOf(b)), shiftedTable.value) : null;
});
/** Offer "Check this with Fast" under a close call: none running, no Custom result already settling it. */
const checkWithFast = computed(() => {
  const f = searchFound.value;
  return showCheckWithFast({ closeCall: !!closeCall.value, found: f ? { level: f.level, endTE: f.endTE } : null, running: runBusy.value });
});
/** The close-call line under a By a date answer with under about 2 days to spare (lib/closeCallWords.ts), or null. */
const closeCall = computed(() => {
  const b = result.value?.byDate;
  if (!b || !isCloseCall(spareOf(dateBoxOf(b)), shiftedTable.value, hoursLimited.value, belowReach.value)) return null;
  const f = searchFound.value;
  return closeCallLine({ te: dateBoxOf(b).endTE, found: f ? { level: f.level, endTE: f.endTE } : null });
});
/** The rows By a date shows: the table's best number of ascensions and up to two either side. */
function dateRowsOf(found: NonNullable<typeof result.value>): Route[] {
  const best = found.byDate;
  if (!best) return [];
  const top = best.legs.length + 2;
  const shown = found.byDateByAscensions.filter((r, k): r is Route => !!r && k <= top);
  // (The overall route and its count's row are separate objects for the same route.)
  return [best, ...shown.filter(r => r.legs.length !== best.legs.length)];
}
const dateRows = computed(() =>
  result.value ? [...dateRowsOf(result.value)].sort((a, b) => a.legs.length - b.legs.length) : []
);

const key = (chain: readonly number[]) => chain.join(',');

/** The route start the answer was worked out from, for "Simulate this route" and the saved answer's note. */
const answerStart = ref(0);
/**
 * "Simulate this route" (a row's, or the answer's): this route in Classic, simulated on the player's save from the
 * start the answer was worked out from and with its time off; Classic scrolls to the plan and says where it came
 * from (search/simulateRoute.ts).
 */
function openPlan(chain: number[]): void {
  const { opts, note } = instantSimulate(routeOf(chain), { start: answerStart.value, firstAscension: answerFirst.value });
  simulateRoute(chain, props.deadline ? 'by-date' : 'fastest', opts);
  // A route whose A1 continues the build-up: Single run's dates run later, said on its banner (spec-slimcard; UX fluff
  // review 5 Nov 2026, item 7: the note under the box's buttons moved there).
  if (note && ui.planFromInstant) ui.planFromInstant = { ...ui.planFromInstant, note };
}
/** The first-ascension setting the answer on screen was priced under (null for a saved answer put back: not kept). */
const answerFirst = ref<FirstAscension | null>(null);
/** The answer's route with these stops, wherever it is shown (the boxes, the rows), for its legs. */
function routeOf(chain: readonly number[]): Route | null {
  const found = result.value;
  if (!found) return null;
  const want = key(chain);
  // The other route first (R8.4, ui-instantroute-4): its own legs win over a held-buys copy of the same chain.
  const all = [altRoute.value, found.best, found.byDate, ...dateRowsOf(found), ...fastestRowsOf(found)];
  return all.find((r): r is Route => !!r && key(r.chain) === want) ?? null;
}
/** "Follow this route": the goal My Runs' Right now follows it for (lib/follow.ts). */
const followGoal = computed(() => screenGoalKey(props.deadline, store.finalTE));
/** When the answer on screen was worked out (ms; a snapshot's own time when restored): a route followed before it is
 *  older, so a better answer is offered (BetterRoutePrompt.vue). */
const answerAt = ref(0);
/** The goal the answer on screen was worked out for (the target or date can change before the next answer lands). */
const answerGoal = ref('');
/**
 * The answer on screen once it is kept in this browser under its key (`saveSnapshot`, or put back by
 * `restoreSnapshot`): My Runs prices a route followed from the instant answer with this snapshot's own times, so the
 * answer becomes the follow only once kept (below). Before (24 Oct 2026), a By a date answer became the follow as soon
 * as the polish was done, while the snapshot waited for the nearest tables and the "Prestige by" line: leaving the
 * screen or starting a search then left Right now with "from the instant answer · not priced on this save yet".
 */
const keptAnswer = shallowRef<FoundRoutes | null>(null);
let restoredAt: number | null = null;
watch(result, r => {
  answerAt.value = r ? (restoredAt ?? Date.now()) : 0;
  answerGoal.value = r ? followGoal.value : '';
  restoredAt = null;
});
/** The instant answer as the prompt's new result. */
function instantCandidate(r: { chain: readonly number[]; end: number; endTE: number }) {
  return { chain: [...r.chain], end: r.end, endTE: r.endTE, at: answerAt.value, source: 'instant' as const, planStart: answerStart.value || null };
}
/**
 * THE OFFER ON EXACT FINISHES (orchestrator, 21 Nov 2026: that is the point of the two-route check). When the exact check covered the
 * followed route (by its stops) and the box's route, both finishes the offer compares are exact; otherwise both stay the quick
 * estimates, never one of each.
 */
const followedExactFinish = computed<{ end: number; endTE: number } | null>(() => {
  const d = exactDone.value;
  const f = follows.followed(followGoal.value);
  if (!d || !f || !exactBox.value) return null;
  const r = exactRouteFor(d, f.chain);
  return r ? { end: r.end, endTE: r.chain[r.chain.length - 1] ?? 0 } : null;
});
function boxCandidate(r: { chain: readonly number[]; end: number; endTE: number }) {
  const e = exactBox.value;
  const f = followedExactFinish.value;
  return instantCandidate(e && f ? { ...r, end: e.end } : r);
}
/** "Follow this route" only on a route in time (lib/eggDayRule.ts, 22 Oct 2026). */
const boxFollowable = computed(() => {
  const deadline = props.deadline;
  const found = result.value;
  if (!deadline || !found?.byDate) return true;
  return finishesBefore(dateBoxOf(found.byDate).end, deadline);
});
function rowFollowable(r: Route): boolean {
  return !props.deadline || finishesBefore(r.end, props.deadline);
}
/** A row whose gap to the fastest is under about a tenth of a day (Allan, 14 Oct). With MORE ascensions it is usually the
 *  same route with one ascension cut in two: one more prestige for no gain. With FEWER it is a good option, not a
 *  waste (carpetsage, Discord): one fewer prestige for a little time. */
const NEAR_TIE_SECONDS = 0.1 * 86400;
function nearTie(r: Route): NearTie | null {
  const t = result.value?.best;
  if (!t || r === t) return null;
  const gap = r.seconds - t.seconds;
  if (gap >= NEAR_TIE_SECONDS) return null;
  return nearTieOf(r.legs.length, t.legs.length, gap);
}
/** How far a row is behind the fastest, on the instant answer, rounded for the table ("+17 h", "+9 years"; UX review,
 *  25 Oct 2026). On a phone the stacked row has no header, so it adds "behind". */
function behind(r: Route): string {
  const t = result.value?.best;
  if (!t) return '';
  return r === t ? 'fastest' : '+' + roundedGap(r.seconds - t.seconds);
}
/** The same to the hundredth of a day, for the cell's tooltip. */
function behindExact(r: Route): string {
  const t = result.value?.best;
  return t && r !== t ? '+' + days(r.seconds - t.seconds) : '';
}
/**
 * Fastest route only: hand the searches this answer (chainSearch.ts `suggestedCount`/`suggestedRoute`
 * for their "the instant answer suggests N ascensions" notes, and `instantRoutes`, fastest first, for
 * Smart search's starting chain and the Full sweep's Suggest boxes).
 */
watch(result, () => {
  if (props.deadline || !result.value) return;
  const ordered = result.value.byAscensions.filter((r): r is Route => !!r).sort((a, b) => a.end - b.end);
  store.instantRoutes = ordered.map(r => [...r.chain]);
  store.suggestedRoute = ordered[0] ? [...ordered[0].chain] : null;
  store.suggestedCount = ordered[0] ? ordered[0].chain.length : null;
});

/** The route the box leads with: the instant answer's fastest. */
const lead = computed(() => result.value?.best ?? null);

/**
 * PREFER FEWER ASCENSIONS (Q6, Wolfcry1993; search/preferFewer.ts). The green box may lead with the route with the
 * fewest ascensions inside the player's margin of the best (Fastest: in time; By a date: in TE). ONLY the box:
 * `lead` and the date answer stay the best for everything else (the summary for the result cards, the searches'
 * suggestions, the share). Prestige by follows the box (`boxRoute`; Jordan, 26 Oct 2026). Right now follows the chosen route only through the box's own Follow this
 * route button. Remembered per browser, one value per screen; "Show the fastest instead ›" shows the best for now.
 * The numbers are the instant answer's (no shifts: none are said).
 * On by default (Jordan, 26 Oct 2026, item 7; preferFewer.ts PREFER_DEFAULTS): Fastest within 12 h, By a date (Egg
 * Day too) the same TE. Only the screen the player picks on is remembered, so the other keeps its default.
 */
const preferSetting = ref<PreferSetting>(readPreferFewer());
const preferGoal = computed<PreferGoal>(() => (props.deadline ? 'date' : 'fastest'));
const preferMargin = computed<PreferMargin>({
  get: () => preferSetting.value[preferGoal.value],
  set: m => {
    preferSetting.value = { ...preferSetting.value, [preferGoal.value]: m };
    rememberPreferFewer(preferGoal.value, m);
  },
});
/** What the closed Filters fold says it holds (lib/filtersLine.ts), told to the screen that owns the fold. */
watch(
  [hoursOn, filters, preferMargin],
  () =>
    emit(
      'filters-line',
      filtersLine({ inHours: hoursOn.value ? filters.value.inHours : null, bounds: filterBounds(filters.value), prefer: preferMargin.value })
    ),
  { immediate: true, deep: true }
);
const preferShowBest = ref(false);
watch(preferMargin, () => {
  preferShowBest.value = false;
});
/** Fastest's Prefer fewer pick from an answer: the box's own (`fastestChoice`), and the no-B answer's for the two-route check (`runAltPass`). */
function fastestChoiceOf(found: FoundRoutes): PreferChoice<Route> | null {
  const best = found.best;
  if (props.deadline || !best) return null;
  const rowOf = (r: Route): PreferRow<Route> => ({
    item: r,
    ascensions: r.legs.length,
    finish: r.end,
    shifts: null,
    first: firstStopOf(r.legs, r.chain),
  });
  const others = fastestRowsOf(found).filter(r => r !== best).map(rowOf);
  const top = rowOf(best);
  return choosePreferFewer('fastest', [top, ...others], preferMargin.value, top);
}
const fastestChoice = computed<PreferChoice<Route> | null>(() => (result.value ? fastestChoiceOf(result.value) : null));
/** By a date's Prefer fewer pick from an answer, the same two uses. */
function dateChoiceOf(found: FoundRoutes): PreferChoice<DatePick> | null {
  const deadline = props.deadline;
  if (!deadline || !found.byDate) return null;
  const best = tableDate(found.byDate);
  const rowOf = (d: DatePick): PreferRow<DatePick> => ({
    item: d,
    ascensions: d.chain.length,
    finish: d.end,
    endTE: d.endTE,
    spare: deadline - d.end,
    shifts: null,
    first: d.first,
  });
  const others = [...dateRowsOf(found)].sort((a, b) => a.legs.length - b.legs.length).map(tableDate).filter(d => key(d.chain) !== key(best.chain));
  const top = rowOf(best);
  return choosePreferFewer('date', [top, ...others.map(rowOf)], preferMargin.value, top);
}
const dateChoice = computed<PreferChoice<DatePick> | null>(() => (result.value ? dateChoiceOf(result.value) : null));
const preferChoice = computed<PreferChoice<unknown> | null>(() => (props.deadline ? dateChoice.value : fastestChoice.value));
const preferCopy = computed<PreferCopy>(() =>
  preferFewerCopy<unknown>(preferChoice.value, preferGoal.value, preferMargin.value, show)
);
/**
 * The count this screen's default ascension range follows (lib/ascRange.ts; Jordan, 22 Oct 2026): the route the
 * box leads with under Prefer fewer (the setting, not "Show the fastest instead", which is for now), else the
 * best. Fastest's Limits box and By a date's Nearby routes read it (chainSearch.ts `rangeCount`).
 */
watch(
  () => followedCount(preferChoice.value),
  n => {
    store.rangeCount = { ...store.rangeCount, [preferGoal.value]: n };
  },
  { immediate: true }
);
/** The box leads with another route than the best now. */
const preferPicked = computed(() => preferChoice.value?.state === 'fewer' && !preferShowBest.value);
/** Fastest: the route the player's settings pick (Prefer fewer's, or the best): what the exact check is asked about. */
const pickLead = computed<Route | null>(() =>
  preferPicked.value && fastestChoice.value ? fastestChoice.value.chosen.item : lead.value
);
/** Fastest: the route the box shows: the pick, or the faster route the exact check found (two routes, `swapped`). */
const boxLead = computed<Route | null>(() =>
  swapped.value && altRoute.value ? altRoute.value : pickLead.value
);
/** The answer's green box is on screen (either goal): its caveats then sit in its one line (AnswerCaveatLine), not
 *  in their own boxes around it (Jordan, 25 Oct 2026; the UX review's item 3). */
const boxShown = computed(
  () => !integrityHold.value && !!result.value && (props.deadline ? !!result.value.byDate : !!boxLead.value)
);
/** The one line under the answer and its "Why?" list (lib/answerCaveat.ts: gear, then the bound, then the low-TE
 *  opening), each in the words it had on its own. */
const headCaveat = computed(() =>
  exactDone.value
    ? null
    : answerCaveat([
    gearCaveat(
      {
        gearShift: maxedShifted.value,
        belowReach: belowReach.value,
        gearDiffers: gearDiffers.value,
        optimistic: optimistic.value,
        bonusShort: bonusShort.value,
        deliveryScale: deliveryScale.value,
        fullResearchTe: FULL_RESEARCH_TE,
      },
      OPTIMISTIC_TEXT
    ),
    bracketText.value && bracketInput.value
      ? { kind: 'bound', text: bracketText.value, line: bracketHeadline(bracketInput.value) }
      : null,
    lowTeCaveat(lowTeNote.value),
  ])
);
/** The gear warning cut to its effect on the card (Jordan, 12 Nov 2026): only for the gear shift (the form G), which
 *  leads the caveats whenever it shows; its line and the Why list go behind the "?" (AnswerCaveatLine `effect`). */
const gearEffect = computed(() =>
  maxedShifted.value && headCaveat.value ? (belowReach.value ? BELOW_REACH_EFFECT : gearEffectLine(GEAR_CAVEAT_DAYS)) : null
);
/** By a date: the answer the box shows (the instant answer's best, or the one Prefer fewer picked). */
function datePickOf(fallback: Route): DatePick {
  if (preferPicked.value && dateChoice.value) return dateChoice.value.chosen.item;
  return tableDate(fallback);
}
/** The same, or the faster route the exact check found (two routes, `swapped`). */
function dateBoxOf(fallback: Route): DatePick {
  return swapped.value && altRoute.value ? tableDate(altRoute.value) : datePickOf(fallback);
}
/** The legs of the route the By a date box shows (the box's own route, or the one Prefer fewer chose). */
const dateBoxLegs = computed(() => {
  const found = result.value;
  if (!found?.byDate) return [];
  const want = key(dateBoxOf(found.byDate).chain);
  const same = [found.byDate, ...dateRowsOf(found), ...(altRoute.value ? [altRoute.value] : [])].find(r => key(r.chain) === want);
  return same?.legs ?? [];
});
/** The route the box shows, either goal (Prefer fewer's pick or the best): the "Prestige by" line is worked out on it. */
const pickRoute = computed<Route | null>(() => {
  const found = result.value;
  if (!found) return null;
  if (!props.deadline) return pickLead.value;
  if (!found.byDate) return null;
  const want = key(datePickOf(found.byDate).chain);
  return [found.byDate, ...dateRowsOf(found)].find(r => key(r.chain) === want) ?? null;
});
/** The route on screen: the pick, or the faster one (two routes). */
const boxRoute = computed<Route | null>(() => (swapped.value && altRoute.value ? altRoute.value : pickRoute.value));
/**
 * THE ROUTE WORKED OUT EXACTLY (R10 option C, 21 Nov 2026; composables/useInstantExact.ts, lib/exactOptions.ts). Only for the route the box
 * shows, once the answer has settled (not while its background polish runs: the lead route can still change), and only with hours that
 * want it. The inputs are built once, in the run, never here. A phone gets a button, a desktop starts on its own.
 */
/**
 * TWO ROUTES (Jordan, 21 Nov 2026, "go with your picks", option 1(a); lib/exactTwoRoute.ts). The held buys can change which route
 * the settings pick: the pick without them (the no-B pass, `runAltPass`) goes to the exact check as `alt`, and when it really ends
 * sooner the box switches to it by itself, with "Show the first route instead", never after Follow or Simulate was pressed on the box.
 * The pass runs once the answer settles and only when the exact check is wanted; the exact check waits for it, so it starts once.
 */
const altInputs = shallowRef<{
  id: number;
  p: RoutePool;
  url: string;
  h: TableHeader;
  inputs: ReturnType<typeof store.collectInputs>;
  te: number;
  scale: number;
  hours: Availability | null;
} | null>(null);
const altAnswer = shallowRef<FoundRoutes | null>(null);
/** The answer the pass was for (its result, or a failure of it: no second route). */
const altFor = shallowRef<FoundRoutes | null>(null);
const altStatus = ref<'idle' | 'running' | 'done'>('idle');
let altRuns = 0;
const altWanted = computed<FoundRoutes | null>(() => {
  if (exactDisabled() || !boxShown.value || backgroundStatus.value === 'running' || status.value !== 'done') return null;
  if (!useHours.value || !exactWanted(store.availability, store.deferShifts, EXACT_HOURS)) return null;
  return altInputs.value && altInputs.value.id === runs ? result.value : null;
});
watch(
  altWanted,
  found => {
    if (found && altFor.value !== found && !(altStatus.value === 'running')) void runAltPass(found);
  },
  { immediate: true }
);
/** The pick without the held buys: the first legs again with `heldBuys: false`, then find, polish and Prefer fewer's pick (the same margin). */
async function runAltPass(found: FoundRoutes): Promise<void> {
  const ctx = altInputs.value;
  if (!ctx) return;
  const my = ++altRuns;
  altStatus.value = 'running';
  altAnswer.value = null;
  const alive = (): boolean => my === altRuns && ctx.id === runs;
  try {
    const legs = await instantFirstLegs({
      pool: ctx.p,
      url: ctx.url,
      header: ctx.h,
      inputs: ctx.inputs,
      te: ctx.te,
      final: target.value,
      scale: ctx.scale,
      hours: ctx.hours,
      deferShifts: store.deferShifts,
      liveFresh: (t: number, at: number) => store.liveFreshBuilds(t, at),
      buildUpTails: () => store.buildUpTails(),
      alive,
      tailExtra: { heldBuys: false },
    });
    if (!legs || !alive()) return;
    const tail = legs.tail;
    const foundB = await findRoutes({
      table: () => null,
      startTE: ctx.te,
      start: ctx.inputs.planStart,
      final: target.value,
      maxAscensions: MAX_ASCENSIONS,
      firstLegs: legs.firstLegs,
      deliveryScale: ctx.scale,
      ...(props.deadline ? { deadline: props.deadline } : {}),
      ...(ctx.hours ? { hours: ctx.hours } : {}),
      ...tail,
      expand: (items, settings) => ctx.p.expand(ctx.url, items, settings),
    });
    if (!alive()) return;
    const polishOptions: PolishOptions = instantPricingOptions({
      te: ctx.te,
      start: ctx.inputs.planStart,
      firstLegs: legs.firstLegs,
      scale: ctx.scale,
      ...(props.deadline ? { deadline: props.deadline } : {}),
      hours: ctx.hours,
      tail,
    });
    const polished = await ctx.p.polish(ctx.url, polishOptions, JSON.parse(JSON.stringify(foundB)));
    if (!alive()) return;
    altAnswer.value = withinAscensions({ ...foundB, ...polished }, filterBounds(filters.value));
  } catch {
    altAnswer.value = null; // no second route: the exact check runs for the pick alone
  } finally {
    if (my === altRuns) {
      altFor.value = found;
      altStatus.value = 'done';
    }
  }
}
/** The route the pick without the held buys makes, by the same Prefer fewer rules and margin; null when it is the same stops. */
const altRoute = computed<Route | null>(() => {
  const a = altAnswer.value;
  if (!a || altFor.value !== result.value) return null;
  let r: Route | null = null;
  if (!props.deadline) {
    const ch = fastestChoiceOf(a);
    r = ch && ch.state === 'fewer' && !preferShowBest.value ? ch.chosen.item : a.best;
  } else if (a.byDate) {
    const ch = dateChoiceOf(a);
    const want = ch && ch.state === 'fewer' && !preferShowBest.value ? key(ch.chosen.item.chain) : key(a.byDate.chain);
    r = [a.byDate, ...dateRowsOf(a)].find(x => key(x.chain) === want) ?? null;
  }
  const mine = pickRoute.value;
  return r && mine && key(r.chain) !== key(mine.chain) ? r : null;
});
const exactIsPhone = typeof window !== 'undefined' && !!window.matchMedia?.(EXACT_PHONE_QUERY).matches;
const exactTrigger = ref<'auto' | 'manual'>(exactTriggerFor(exactIsPhone));
const exactRequest = computed<ExactRequest | null>(() => {
  if (exactDisabled() || !boxShown.value || backgroundStatus.value === 'running') return null;
  if (!useHours.value || !exactWanted(store.availability, store.deferShifts, EXACT_HOURS)) return null;
  // The other route is worked out first (a saved answer has none to work out: it goes on as it is).
  if (altStatus.value === 'running' || (altInputs.value && altFor.value !== result.value)) return null;
  // The answer's own start and first-ascension setting (code review 22 Nov 2026, math-exact-1): a saved answer put back
  // days later is simulated from the start it was priced from, not today's, or the "exact" finish is another start's.
  // A stale answer (the fresh one is being worked out) or one with no start kept is not checked.
  if (staleAt.value !== null || status.value !== 'done' || !answerStart.value) return null;
  const start = answerStart.value;
  const first = answerFirst.value;
  const r = pickRoute.value;
  if (!r) return null;
  const alt = altRoute.value?.chain ?? null;
  const backup = initialState.rawBackup as { approxTime?: number } | null;
  return {
    key: instantExactKey({
      rawBackup: initialState.rawBackup,
      backupTime: backup?.approxTime,
      chain: r.chain,
      hours: store.availability,
      deferShifts: store.deferShifts,
      firstAscension: String(store.firstAscension),
      deadline: props.deadline ?? null,
      planStart: start,
      alt,
      timeOff: timeOffWindows(store.timeOff, zone.value),
      noPrestige: timeOffWindows(store.noPrestige, zone.value),
      siloTrick: !!store.siloTrick,
      humilityStay: store.humilityStay,
    }),
    chain: r.chain,
    alt,
    deadline: props.deadline ?? null,
    inputs: () => ({
      ...store.collectInputs(),
      planStart: start,
      firstAscension: first ?? store.firstAscensionFor(start),
      milestones: [],
    }),
  };
});
const exact = useInstantExact(exactRequest, runBusy, exactTrigger);
/** The exact result, only when it is for the route on screen (a stale key shows nothing). */
const exactDone = computed(() => {
  const s = exact.state.value;
  return s && s.status === 'done' && s.key === exactRequest.value?.key ? s : null;
});
/** The state for the line, the same rule: another route's state is not this one's. */
const exactShown = computed(() => {
  const s = exact.state.value;
  return s && s.key === exactRequest.value?.key ? s : null;
});

/** The background polish's own swap of the answer (`polishInBackground`): not a new answer for the box's reset. */
let polishSwap = false;
/** Which route the box shows when two were worked out: nothing asked yet, the first route back, or the faster one. */
const fasterChoice = ref<FasterChoice>('auto');
/** Follow or Simulate was pressed on the box: it never switches by itself after that. */
const boxPressed = ref(false);
/**
 * The exact check's `faster`, with Prefer fewer's margin (code review 22 Nov 2026, math-exact-6): in Fastest a faster
 * route with more ascensions inside the margin does not take the box, as it would not have in the pick.
 */
const fasterNow = computed<0 | 1 | null>(() => {
  const d = exactDone.value;
  if (!d) return null;
  if (d.faster !== 1 || props.deadline) return d.faster;
  const [own, alt] = d.routes;
  if (!own || !alt) return d.faster;
  return preferKeepsFirst({
    margin: preferMargin.value,
    showBest: preferShowBest.value,
    own: { ascensions: own.legs.length, end: own.end },
    alt: { ascensions: alt.legs.length, end: alt.end },
  })
    ? 0
    : 1;
});
const swapped = computed(
  () => !!altRoute.value && isSwapped({ faster: fasterNow.value, choice: fasterChoice.value, pressed: boxPressed.value })
);
/** The exact numbers of the route on screen (by its stops): the first route's or the faster one's. */
const exactBox = computed(() => {
  const d = exactDone.value;
  const r = boxRoute.value;
  return d && r ? exactRouteFor(d, r.chain) : null;
});
/** The state the exact line draws: done carries the numbers of the route on screen. */
const exactView = computed(() => {
  const s = exactShown.value;
  const b = exactBox.value;
  return s && s.status === 'done' && b ? { ...s, end: b.end, legs: b.legs, spare: b.spare } : s;
});
/** The two-route line: switched (with its undo), switched back by the player, or only offered (Follow or Simulate came first). */
const twoShown = computed<'swapped' | 'undone' | 'offered' | null>(() => {
  const d = exactDone.value;
  if (!d || fasterNow.value !== 1 || !altRoute.value) return null;
  return swapped.value ? 'swapped' : boxPressed.value ? 'offered' : 'undone';
});
function toggleFaster(): void {
  fasterChoice.value = swapped.value ? 'first' : 'faster';
}
/** A click in the box's actions (Follow this route, Simulate this route): the box stays as it is from now on. */
function freezeBox(): void {
  boxPressed.value = true;
  fasterChoice.value = pressedChoice(swapped.value);
}
// A new answer, or another pick: the box starts again on its own. Not the background polish's better numbers for the
// same pick (code review 22 Nov 2026, math-exact-5): Follow or Simulate pressed meanwhile keeps the box as it was.
watch(
  [result, () => (pickRoute.value ? key(pickRoute.value.chain) : null)],
  ([, k], [, before]) => {
    const fromPolish = polishSwap;
    polishSwap = false;
    if (fromPolish && k === before) return;
    fasterChoice.value = 'auto';
    boxPressed.value = false;
  }
);

/**
 * THE BOX'S ROUTE CHANGED (Prefer fewer's pick, "Show the fastest instead", or the margin): its line again, from this
 * answer's lines when it had one, else worked out after a short wait (a few clicks on the chips run it once), for
 * the route in the box only. A saved answer put back can't work one out (its inputs aren't kept): no line then.
 */
const PRESTIGE_DEBOUNCE_MS = 400;
let prestigeTimer: ReturnType<typeof setTimeout> | null = null;
watch(
  () => (pickRoute.value ? key(pickRoute.value.chain) : null),
  k => {
    if (prestigeTimer) clearTimeout(prestigeTimer);
    prestigeTimer = null;
    const found = result.value;
    if (!k || !found || !prestigeFlag.enabled.value || prestige.value?.route === k) return;
    const hit = prestigeCache.get(found)?.get(k);
    if (hit) {
      ++prestigeRuns;
      prestige.value = hit;
      prestigeStatus.value = 'done';
      return;
    }
    // Being worked out for this route already (the polish's own run, say).
    if (prestigeStatus.value === 'running' && prestigeRoute === k) return;
    const ctx = prestigeInputs;
    if (!ctx || status.value !== 'done' || backgroundStatus.value === 'running') {
      if (!ctx && prestigeStatus.value !== 'running') prestigeStatus.value = 'idle';
      return;
    }
    if (runBusy.value && !runsAlongside()) {
      prestigeStatus.value = 'idle';
      prestigeLater = true;
      return;
    }
    // Shown as working while it waits; an older route's run is dropped when this one starts.
    prestigeStatus.value = 'running';
    prestigeTimer = setTimeout(() => {
      prestigeTimer = null;
      if (ctx === prestigeInputs && result.value === found) void runPrestigeBy(ctx.id, getPool(), ctx.url);
    }, PRESTIGE_DEBOUNCE_MS);
  }
);
/** By a date's counts row lit as the box's. */
function dateRowLit(r: Route): boolean {
  const found = result.value;
  return !!found?.byDate && key(r.chain) === key(dateBoxOf(found.byDate).chain);
}
function datePickedRow(r: Route): boolean {
  return preferPicked.value && dateRowLit(r);
}
/**
 * EVERY NUMBER OF ASCENSIONS, ROWS THAT OPEN ON TAP (spec-slimcard, lib/countRows.ts): the rows the player tapped
 * (count -> open); a row never tapped is open when it is the box's. Afresh with each new answer.
 */
const openCounts = ref(new Map<number, boolean>());
watch(result, () => {
  openCounts.value = new Map();
});
/** The box's row: By a date's lit row, Fastest's lead. */
function countLit(r: Route): boolean {
  return props.deadline ? dateRowLit(r) : r === boxLead.value;
}
/** With a More (the simpler default page, 9 Nov 2026) no row starts open: the box's own row repeated the box's Follow
 *  this route and Simulate this route right under them. It is still lit, and opens on a tap as any row. */
function countStartsOpen(r: Route): boolean {
  return props.moreTo ? false : countLit(r);
}
function countOpen(r: Route): boolean {
  return countRowOpen(openCounts.value, r.legs.length, countStartsOpen(r));
}
function toggleCount(r: Route): void {
  openCounts.value = toggleCountRow(openCounts.value, r.legs.length, countStartsOpen(r));
}
/** The rows' ids (a head's aria-controls names its panel), unique on the page. */
const countIds = `counts-${useId()}`;
/** A row's tight tag: under a day to spare, or inside the gear caveat's window (lib/spareLine.ts, as the box's). */
const allRowsTight = computed(() => dateRows.value.length > 1 && dateRows.value.every(rowTight));
function rowTight(r: Route): boolean {
  return !!props.deadline && isTightSpare(props.deadline - r.end, shiftedTable.value);
}

/**
 * THE FIRST ANSWER BECOMES THE FOLLOW (lib/followPolicy.ts AUTO_FOLLOW_FIRST, Jordan 24 Oct 2026): with nothing ever
 * followed for this goal, the route the box leads with (as shown: Prefer fewer honoured; By a date only one in time)
 * becomes the followed route and is saved online once, for Fastest to 490 and Egg Day 2027 only (stores/follow.ts `autoFollow`, which waits for the account's
 * saved routes to be read). Once the answer is finished: worked out and polished, not one kept on screen while a
 * search has the workers, and kept in this browser (`keptAnswer`), so My Runs has its times for any goal (Egg Day,
 * another date, a race target). With a route followed, the box's BetterRoutePrompt asks instead.
 */
const follows = useFollowStore();
watch(
  () => {
    const found = result.value;
    if (!found || status.value !== 'done' || waiting.value || backgroundStatus.value === 'running') return null;
    // Only an answer kept under its key (`keptAnswer`): My Runs shows the followed route's times from it.
    if (keptAnswer.value !== found) return null;
    const goalKey = followGoal.value;
    // Only Fastest to 490 and Egg Day 2027 follow on their own; every other goal waits for a Follow press.
    if (!autoFollowsGoal(goalKey) || answerGoal.value !== goalKey || !follows.autoReady) return null;
    const route = props.deadline
      ? found.byDate
        ? dateBoxOf(found.byDate)
        : null
      : boxLead.value
        ? { chain: boxLead.value.chain, end: boxLead.value.end, endTE: boxLead.value.chain[boxLead.value.chain.length - 1] }
        : null;
    const a = instantAutoFollowOf({
      route,
      at: answerAt.value,
      planStart: answerStart.value,
      deadline: props.deadline ?? null,
      inTime: boxFollowable.value,
      followed: !!follows.followed(goalKey),
      goneAt: follows.goneAt(goalKey),
    });
    return a ? { goalKey, a } : null;
  },
  next => {
    if (next) void follows.autoFollow(next.goalKey, next.a);
  },
  { immediate: true }
);

/**
 * Fastest route only: a read-only summary of the route the box leads with, for the result cards
 * beside it ("The instant answer has a route with 7 ascensions that may finish sooner",
 * lib/longerRouteHint.ts), on the instant answer.
 */
const instantSummary = useInstantSummaryStore();
watch(
  () => {
    const r = lead.value;
    if (props.deadline || !r || status.value === 'loading') return null;
    return { chain: [...r.chain], seconds: r.seconds, exact: false };
  },
  s => {
    instantSummary.fastest = s;
  },
  { immediate: true }
);
// The lead route, kept for By a date's default box count (stores/stronger.ts `instant`).
const strongerStore = useStrongerStore();

/**
 * SAFARI MEMORY (22 Oct 2026: By a date with hours on reloaded the tab twice in Safari, "using significant memory").
 * On Safari the route workers keep half the sweeps (search/sweepCache.ts), the background polish and "Prestige by" run
 * on two of them (`limitWorkers`), and the nearest tables above and below wait for the "Prestige by" line, so their two
 * extra route workers never run beside it; the answer's own route workers are let go before they start (24 Oct 2026). (Check exactly and Light, which this also waited for, are gone since
 * 23 Oct 2026.)
 */
/** Safari, read once (search/device.ts). */
const SAFARI = isSafari();
/** The nearest tables, held on Safari until the "Prestige by" line is done (`runBracket`). */
let afterPrestige: (() => void) | null = null;
// On Safari the answer's own route workers are let go once the polish and "Prestige by" are done (search/device.ts
// `releaseRouteWorkers`), before the nearest tables start theirs: one step at a time, answer, polish, Prestige by,
// nearest tables, each with only its own workers alive. Declared before the watch below that starts the nearest
// tables, so the workers are gone first.
watch(
  () =>
    releaseRouteWorkers({
      safari: SAFARI,
      answer: status.value,
      polish: backgroundStatus.value,
      prestige: prestigeStatus.value,
    }),
  free => {
    if (free) pool?.sleep();
  }
);
watch(
  () => prestigeStatus.value === 'running',
  running => {
    if (running || !afterPrestige) return;
    const go = afterPrestige;
    afterPrestige = null;
    go();
  }
);

watch(
  () => {
    if (!result.value || status.value === 'loading') return null;
    if (props.deadline) {
      if (!result.value.byDate) return null;
      const d = tableDate(result.value.byDate);
      return { chain: [...d.chain], end: d.end, endTE: d.endTE, spare: props.deadline - d.end, exact: false };
    }
    const r = lead.value;
    if (!r) return null;
    return { chain: [...r.chain], end: r.end, endTE: store.finalTE, exact: false };
  },
  v => {
    strongerStore.instant[props.deadline ? 'date' : 'fastest'] = v;
  },
  { immediate: true }
);
onUnmounted(() => (strongerStore.instant[props.deadline ? 'date' : 'fastest'] = null));

// Every route listed, the lead first, for "When should I start?" (StartTimeCard.vue).
watch(
  () => {
    if (props.deadline || status.value === 'loading' || !lead.value) return [];
    const out = [lead.value.chain, ...rows.value.map(r => r.chain)];
    return out.filter((c, i) => out.findIndex(o => o.join(',') === c.join(',')) === i).map(c => [...c]);
  },
  list => {
    if (props.deadline) return;
    instantSummary.listed = list;
    if (list.length) instantSummary.lastListed = { finalTE: store.finalTE, routes: list };
  },
  { immediate: true }
);
onUnmounted(() => {
  if (!props.deadline) {
    instantSummary.fastest = null;
    instantSummary.listed = [];
  }
});

/**
 * The key the whole answer is saved under (search/instantSnapshot.ts `instantKey`, shared with My Runs since 17 Oct
 * 2026: the same hash as before, so answers saved in players' browsers keep matching). Valid only for the same thing
 * asked of the same account: the player, the mode (target, or the date), the TE and every egg's count (a new save
 * moves them), the inventory and epic research, and the setup (playing hours, time off, dates to hit, the continue
 * rule, the filters) and the save's own time (6 Nov 2026: research bought moves no TE or egg). Not the route start: the saved answer's note says which start its dates are for.
 */
function cacheKey(): string | null {
  const inputs = store.collectInputs();
  const raw = inputs.context.rawBackup as
    | { eiUserId?: string; approxTime?: number; settings?: { lastBackupTime?: number } }
    | undefined;
  if (!raw?.eiUserId) return null;
  const inv = store.readInventory();
  return instantKey({
    saveAt: instantSaveAt(raw),
    playerId: raw.eiUserId,
    deadline: props.deadline,
    finalTE: store.finalTE,
    currentTE: store.currentTE,
    eggsDelivered: inputs.baseState.eggsDelivered,
    artifacts: inv.artifacts,
    stones: inv.stones,
    epic: inputs.context.epicResearchLevels,
    availability: store.availability,
    timeOff: store.timeOff,
    noPrestige: store.noPrestige,
    milestones: store.milestones,
    firstAscension: inputs.firstAscension,
    useHours: useHours.value,
    maxAscensions: filters.value.maxAscensions,
    minAscensions: filters.value.minAscensions,
    siloTrick: store.siloTrick,
    holdShifts: !!store.deferShifts,
    humilityStay: store.humilityStay,
  });
}
/**
 * THE WHOLE ANSWER, saved when everything has finished (the background polish, the "Prestige by" line and
 * the nearest-tables line) and put back as it was on the next visit with the same key
 * (search/instantSnapshot.ts). It restores the same fields the computation sets, so everything that
 * reads them works unchanged: the searches' seeds (`instantRoutes`, `suggestedRoute`,
 * `suggestedCount`, by the watch below), By a date's box fill (`routes` emit) and Simulate this route.
 *
 * `exact`, `dateExact` and `dateExactByK` were Check exactly's (gone since 23 Oct 2026): written empty, so My Runs
 * reads every new snapshot as the instant answer's; an older snapshot's are never shown here.
 */
interface InstantSnapshot {
  v: 1;
  at: number;
  result: FoundRoutes;
  header: TableHeader | null;
  tableUrl: string;
  ownChanged: string;
  /** The gear rule `ownChanged` was worked out under (tableGear.ts GEAR_RULE); absent before it was kept. */
  gearRule?: number;
  ms: number | null;
  exact: Record<string, unknown>;
  dateExact: unknown;
  dateExactByK: Record<number, unknown>;
  answerStart: number;
  exactMs: number | null;
  gains: PolishGain[];
  bracket: { above: BracketSide | null; below: BracketSide | null } | null;
  /** The experimental "Prestige by" line, when it was worked out, with the route the box showed (`route`; absent
   *  before 26 Oct 2026, when it was always the best: such a line is not put back). */
  prestige?: PrestigeResult | null;
  /** Which account, goal and save it is for (17 Oct 2026, for My Runs; absent before). */
  meta?: SnapMeta;
  /** "What if you had maxed gear?", once worked out for this answer (MaxedWhatIf `result`). */
  whatIf?: SnapWhatIf | null;
  /** The last Fast, Exact or Custom result for this goal and save (lib/searchPlan.ts): My Runs' Right now follows it
   *  when it is better than the instant answer (23 Oct 2026). */
  search?: SnapSearch | null;
  /** The tables the page could read for this player when it was worked out (search/instantTables.ts
   *  `tablesIdentity`): put back only while they are the same. Absent before 24 Oct 2026; null when tables.json
   *  couldn't be read. */
  tables?: string | null;
  /** What its routes were priced with (lib/followEstimate.ts): My Runs' Right now prices a followed route on them.
   *  Absent before 24 Oct 2026, or null when too big to keep. */
  pricing?: SnapPricing | null;
  /** The code that worked it out (lib/resultCode.ts, Release 7): put back only under the same (search/instantTables.ts
   *  `savedAnswerFits`). Absent before Release 7: worked out again once. */
  rc?: string;
  /** The build-up could not be worked out (`answerBuildUpMissing`): never saved (`saveSnapshot`), only remembered for a
   *  panel opened again, and never put back (search/instantTables.ts `savedAnswerFits`). Absent otherwise. */
  buildUpMissing?: boolean;
  /** What the answer's which-table ping said (lib/tablePick.ts SavedTablePick): a saved answer put back is counted with
   *  it (restoreSnapshot). Absent before 29 Nov 2026: such an answer sends nothing when put back. */
  tablePick?: SavedTablePick | null;
}
let snapKey: string | null = null;
/** What the answer on screen's which-table ping said (`InstantSnapshot.tablePick`), kept with its snapshot. */
let answerPick: SavedTablePick | null = null;
/** The answer on screen's pricing inputs (`InstantSnapshot.pricing`), kept with its snapshot. */
let answerPricing: SnapPricing | null = null;
/** The same inputs kept at once for My Runs, by account, save and setup (lib/followEstimate.ts `recordPricing`): the
 *  snapshot is only written when everything has finished, and My Runs prices a followed route of any goal with them. */
function keepPricing(): void {
  const r = pricingRecordNow();
  if (r) recordPricing(r);
}
/** The pricing record for the answer on screen (`keepPricing`; saved online with it, `offerCloud`), or null. */
function pricingRecordNow(): PricingRecord | null {
  const m = snapMeta();
  if (!answerPricing || !m) return null;
  return {
    account: m.account,
    backupTime: m.backupTime,
    setup: pricingSetupKey({
      availability: store.availability,
      timeOff: store.timeOff,
      noPrestige: store.noPrestige,
      useHours: useHours.value,
      firstAscension: store.collectInputs().firstAscension,
      zone: zone.value,
      deferShifts: store.deferShifts,
      target: store.finalTE,
      siloTrick: !!store.siloTrick,
      humilityStay: store.humilityStay,
    }),
    url: tableUrl.value,
    tableTo: header.value?.to ?? null,
    at: Date.now(),
    pricing: answerPricing,
  };
}
/** The tables there were when this run started (`tablesIdentity`), saved with its answer. */
let runTables: string | null = null;
/** Reading tables.json before a saved answer is put back: loading, for the card's line and By a date's Find. */
const tablesWait = ref(false);
/** tables.json, read again at most once a minute (the cache revalidated); null when it can't be read in 5 s. */
let tablesJson: { at: number; entries: Promise<TableEntry[] | null> } | null = null;
function readTablesJson(): Promise<TableEntry[] | null> {
  if (tablesJson && Date.now() - tablesJson.at < 60_000) return tablesJson.entries;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 5000);
  const entries = fetch(`${import.meta.env.BASE_URL}precompute/tables.json`, { cache: 'no-cache', signal: ctrl.signal })
    .then(async res =>
      !res.ok || /text\/html/.test(res.headers.get('content-type') ?? '') ? null : ((await res.json()) as TableEntry[])
    )
    .then(e => (Array.isArray(e) ? e : null))
    .catch(() => null)
    .finally(() => clearTimeout(timer));
  tablesJson = { at: Date.now(), entries };
  return entries;
}
/** The identity of the tables this player's instant answer could read now: their own, their gear's (by every name
 *  the page tries) and the maxed one (search/instantTables.ts). Null when it can't be told. */
async function currentTables(chain: readonly string[] = []): Promise<string | null> {
  try {
    const entries = await readTablesJson();
    if (!entries) return null;
    const names: string[] = [];
    const id = (store.collectInputs().context.rawBackup as { eiUserId?: string } | undefined)?.eiUserId;
    if (id) names.push(...(await ownNames(id)));
    const k3 = entries.find(e => e.file === MAXED_TABLE_FILE)?.k3 as TableHeader['k3'] | undefined;
    const stamp = k3 ? gearStamp(store.collectInputs(), store.readInventory().earnings, k3.research) : null;
    if (stamp) names.push(...(await gearTableFiles(stamp)));
    // A delivery set's table (23 Nov 2026): a saved answer is worked out again when it comes or changes.
    const dKey = deliveryKey(stamp?.deliveryFull);
    if (dKey) names.push(await deliveryTableFile(dKey));
    // The table built on their earnings set (5 Dec 2026): a saved answer is worked out again when it comes or changes.
    const eKey = earningsKey(stamp?.earnings);
    if (eKey) names.push(await earningsTableFile(eKey));
    // The files of the chain the answer is read from (6 Dec 2026: the nearest table can be any of the listed delivery tables).
    names.push(...chain);
    names.push(MAXED_TABLE_FILE);
    return tablesIdentity(entries, names);
  } catch {
    return null;
  }
}
/** When the answer on screen was saved, while it is a saved one (not worked out in this visit). */
const savedAt = ref<number | null>(null);
/** The table the answer was made from is not the file its tables.json entry describes (`InstantTableChoice.stale`). */
const answerStaleTable = ref(false);
function saveSnapshot(id: number): void {
  if (id !== runs || !snapKey || !result.value || status.value !== 'done') return;
  if (answerStaleTable.value) return;
  if (backgroundStatus.value === 'running' || bracketStatus.value === 'running') return;
  if (prestigeStatus.value === 'running') return;
  // A build-up that could not be worked out is never kept, here or online (`answerBuildUpMissing`): the next visit
  // works the answer out again.
  if (answerBuildUpMissing.value) return;
  const snap = currentSnapshot();
  if (snap && writeSnapshot(snapKey, snap)) {
    keptAnswer.value = result.value;
    noteMyRuns();
    offerCloud(snap);
  }
  // The player's instant baseline for this goal and save (lib/instantBaseline.ts): My Runs compares each run with it.
  const base = snap ? baselineOfSnapshot(snap) : null;
  if (base) recordBaseline(base);
}
/**
 * THE ANSWER SAVED ONLINE (stores/answers.ts, lib/answersCloud.ts; Jordan, 27 Oct 2026): a fresh answer, once kept in
 * this browser, with its pricing record, so a new browser shows it at once (`showStale`). Debounced, skipped when the
 * same one is already online, never while a search runs; never a stale answer. Also one put back from this browser's
 * own copy (`restoreSnapshot`), once (27 Oct 2026: answers kept before the cloud build were only ever put back, never
 * worked out again, so they never reached the cloud and another browser had nothing to show). The ID never goes
 * (scrubbed before gzip; the key is the follow key).
 */
const answersCloud = useAnswersStore();
/** This browser's entry key for the answer being worked out (its goal, save, Setup and tables), or null. */
function cloudEntryKey(): string | null {
  const m = snapMeta();
  return m && snapKey ? entryKeyOf({ goal: m.goal, backupTime: m.backupTime, snapKey, tables: runTables }) : null;
}
function offerCloud(snap: InstantSnapshot): void {
  const m = snap.meta;
  if (!m || !snapKey) return;
  answersCloud.offer({ goal: m.goal, backupTime: m.backupTime, snapKey, tables: runTables, at: snap.at, snap, pricing: pricingRecordNow() });
}
/** The answer on screen as a snapshot: plain copies, without the finder's spare routes (only for the
 *  polish). Null with no answer. */
function currentSnapshot(): InstantSnapshot | null {
  if (!result.value) return null;
  const slim: FoundRoutes = { ...JSON.parse(JSON.stringify(result.value)) };
  delete slim.alternatives;
  delete slim.dateAlternatives;
  const snap = JSON.parse(
    JSON.stringify({
      v: 1,
      at: Date.now(),
      result: slim,
      header: header.value,
      tableUrl: tableUrl.value,
      ownChanged: ownChanged.value,
      gearRule: GEAR_RULE,
      ms: ms.value,
      exact: {},
      dateExact: null,
      dateExactByK: {},
      answerStart: answerStart.value,
      exactMs: null,
      gains: gains.value,
      bracket: bracket.value,
      prestige: prestige.value,
      meta: snapMeta(),
      whatIf: whatIfResult.value,
      // `keptSearch` holds only this save's (`applySnapshot`), and writeSnapshot drops one priced on another save (17 Nov 2026).
      search: newerSearch(keptSearch.value, thisSaveFound.value),
      tables: runTables,
      pricing: answerPricing,
      rc: resultCode(),
      tablePick: answerPick,
      ...(answerBuildUpMissing.value ? { buildUpMissing: true } : {}),
    })
  ) as InstantSnapshot;
  // Too big with the pricing inputs (lib/followEstimate.ts): kept without them rather than not at all.
  if (snap.pricing && JSON.stringify(snap).length > SNAP_MAX_BYTES) snap.pricing = null;
  return snap;
}
/** What My Runs reads to find this answer again from a newer save (search/instantSnapshot.ts SnapMeta). */
function snapMeta(): SnapMeta | undefined {
  const raw = initialState.rawBackup;
  const account = accountOf(raw);
  if (!account) return undefined;
  const earned = initialState.initialTeEarned;
  const delivered = initialState.initialEggsDelivered;
  const order = ['curiosity', 'integrity', 'humility', 'resilience', 'kindness'] as const;
  return {
    account,
    goal: instantGoal(props.deadline, store.finalTE),
    backupTime: initialState.lastBackupTime,
    teByEgg: order.map(e => Math.max(earned?.[e] ?? 0, countTEThresholdsPassed(delivered?.[e] ?? 0))),
    // The hours and time off: the key holds them, so these are this snapshot's.
    setup: {
      availability: store.availability ? JSON.parse(JSON.stringify(store.availability)) : null,
      timeOff: JSON.parse(JSON.stringify(store.timeOff)),
    },
  };
}
/** The maxed what-if worked out for the answer on screen (kept with its snapshot; cleared with a new answer). */
const whatIfResult = ref<SnapWhatIf | null>(null);
function onWhatIf(r: SnapWhatIf): void {
  whatIfResult.value = r;
  // Already saved (the usual case: the line is opened after everything finished): kept with it. Not saved yet:
  // it goes in with the answer (`currentSnapshot`).
  patchSnapshot(snapKey, { whatIf: r });
}
// The answer on screen when the panel closes, for a panel opened again during a search (run's wait).
onUnmounted(() => {
  if (status.value === 'done' && snapKey) rememberShown(snapKey, currentSnapshot());
});
function restoreSnapshot(tablesNow: string | null): boolean {
  const s = readSnapshot<InstantSnapshot>(snapKey);
  if (!s || s.v !== 1 || !s.result || !s.header || !savedAnswerFits(s, GEAR_RULE, tablesNow)) return false;
  // A saved answer put back is an answer shown (29 Nov 2026 review): counted with the fields it was saved with, once a
  // day per combination as any. One saved before they were kept sends nothing. Never on the stale or cloud path.
  const pick = savedTablePick(s.tablePick);
  if (pick) sendTablePick({ ...pick, te: Math.floor(store.currentTE), build: appBuildId() }, { url: tablePickUrlOf(store.submitUrl), enabled: tablePickAllowed });
  applySnapshot(s);
  keptAnswer.value = result.value;
  offerCloud(s);
  return true;
}
/**
 * CACHED ANSWERS FIRST, THEN RECHECK (Jordan, 27 Oct 2026: "answers recalculating with nothing shown"). When the answer
 * is about to be worked out (a setup or save change, new tables or rules, a reload after a day): the answer on screen
 * stays, marked "From <time>, checking…" (`staleAt`); with none, the last one kept in this browser for this goal (its
 * own key's even when it no longer fits, else the newest of this account and goal: search/instantSnapshot.ts
 * `latestSnapshotFor`) is drawn at once, marked the same. A stale answer is never kept, priced for My Runs, followed on
 * its own, shared or sent to By a date's search; Follow and Share wait for the fresh one. None at all (the first
 * ever): the loading line as before.
 */
const staleAt = ref<number | null>(null);
/** The stale answer on screen was worked out by an older build (its `rc`, lib/resultCode.ts): said so. */
const staleOlder = ref(false);
/** The stale answer on screen is another key's (not the answer on screen before this run). */
let staleOther = false;
function showStale(id: number): void {
  if (result.value) {
    staleAt.value = answerAt.value || Date.now();
    return;
  }
  staleOther = false;
  const m = snapMeta();
  const got = latestSnapshotFor<InstantSnapshot>({ key: snapKey, account: m?.account, goal: instantGoal(props.deadline, store.finalTE) });
  const s = got?.value;
  if (!s) {
    // Nothing kept in this browser (a new browser, a private window): the account's answer saved online, if it comes
    // in while this one is still being worked out (stores/answers.ts; quiet when there is none).
    // Any run of the same goal still working shows it (27 Oct 2026: Setup arriving from /prefs starts another run while
    // the read is in flight; the first one's answer was dropped as another run's). Asked with this browser's own entry
    // key and save, so an exact match wins (lib/answersCloud.ts `pickEntry`).
    const goal = instantGoal(props.deadline, store.finalTE);
    void answersCloud.fallbackFor({ goal, e: cloudEntryKey(), backupTime: m?.backupTime }).then(c => {
      if (!c) return;
      if (result.value || status.value !== 'loading' || instantGoal(props.deadline, store.finalTE) !== goal) return;
      applySnapshot(c.snap as InstantSnapshot, true);
      staleOther = true;
    });
    return;
  }
  if (s.v !== 1 || !s.result || !s.header || id !== runs) return;
  applySnapshot(s, true);
  staleOther = true;
}
/** The settings the answer on screen was worked out under (its saved key, `snapKey`). */
let answerUnder: string | null = null;
watch(
  result,
  () => {
    answerUnder = snapKey;
  },
  { flush: 'sync' }
);
/** The work failed: an answer of another key goes (it is not this setup's: a saved one, or the one on screen from before a change); one of these settings stays. */
function dropStale(): void {
  // The mark goes only with the answer (R8.3, ui-instantroute-3): one kept after a failed rework is still the old goal's.
  if ((staleAt.value !== null && staleOther) || (result.value !== null && answerUnder !== snapKey)) {
    result.value = null;
    staleAt.value = null;
    staleOlder.value = false;
  }
  staleOther = false;
}
function applySnapshot(s: InstantSnapshot, stale = false): void {
  header.value = s.header;
  tableUrl.value = s.tableUrl;
  ownChanged.value = s.ownChanged;
  restoredAt = typeof s.at === 'number' ? s.at : null;
  result.value = relinkFound(s.result);
  altInputs.value = null; // a saved answer has no inputs to work the other route from
  answerDeadline.value = props.deadline ?? null;
  answerBuildUpMissing.value = s.buildUpMissing === true;
  // An older saved answer may lack a field: drawn from defaults, never a throw while drawing (InstantGuard.ts).
  ms.value = typeof s.ms === 'number' ? s.ms : null;
  answerStart.value = typeof s.answerStart === 'number' ? s.answerStart : 0;
  answerFirst.value = null; // not kept with it (round 2, ui-instantroute-2): never the last run's; the key holds the setting
  gains.value = Array.isArray(s.gains) ? s.gains : [];
  bracket.value = s.bracket ?? null;
  // Only a line that says which route it was for (26 Oct 2026); shown while that route is in the box (`boxPrestige`).
  prestige.value = s.prestige && typeof s.prestige.route === 'string' ? s.prestige : null;
  if (prestige.value) cachePrestige(s.result, prestige.value);
  whatIfResult.value = s.whatIf ?? null;
  // Another save's snapshot put back as the stale answer (or a result priced on another save) is not this save's result
  // (17 Nov 2026): it would be written into this save's own snapshot.
  const kept = readSearch(s.search);
  keptSearch.value =
    kept && searchFitsSave({ backupAt: s.meta?.backupTime }, initialState.lastBackupTime) && searchFitsSave(kept, initialState.lastBackupTime) && searchFitsSave(kept, s.meta?.backupTime)
      ? kept
      : null;
  answerPricing = stale ? null : readPricing(s.pricing);
  // A saved answer put back feeds My Runs too (it is for this key: this save and setup); a stale one never.
  if (!stale) keepPricing();
  // A stale answer is only drawn: the run that is working the fresh one out keeps its own states.
  // A restored answer has none of the last run's inputs (R8.2, ui-instantroute-6): the what-if would compare the wrong starts.
  // Not on the stale path: a fresh run may be working while a cached answer is drawn.
  if (!stale) {
    whatIfInputs.value = null;
    answerDays = null;
    stampHash.value = '';
    deliveryUsed.value = '';
    playerDelivery.value = '';
    keptGear.value = null;
    answerPick = savedTablePick(s.tablePick);
  }
  if (!stale) {
    prestigeStatus.value = prestige.value ? 'done' : 'idle';
    bracketStatus.value = 'done';
    backgroundStatus.value = 'done';
    status.value = 'done';
  }
  noTable.value = false;
  below.value = null;
  savedAt.value = stale ? null : s.at;
  staleAt.value = stale ? s.at : null;
  staleOlder.value = stale && !sameResultCode(s.rc);
  if (props.deadline && !stale) emitRoutes(s.result);
}

// Again whenever what it depends on changes (a new save, a new route start, another target).
let timer: ReturnType<typeof setTimeout> | null = null;
/** A run is due once the inputs settle (`timer`): the answer on screen is for the inputs before. */
const runDue = ref(false);
/** The answer on screen was worked out before the save now loading was set up (`waitForSave` below). */
const resultFromBefore = ref(false);
watch(
  () =>
    answerInputsKey([
      Math.floor(store.currentTE),
      store.planStart,
      target.value,
      props.deadline,
      store.firstAscension,
      bonus.value,
      useHours.value ? availabilityKey(store.availability) : '',
      // Held shifts, the no-prestige days and the silo trick move the answer too (code review 22 Nov 2026, math-fast-3).
      useHours.value ? !!store.deferShifts : '',
      JSON.stringify(usableTimeOff(store.noPrestige).map(w => [w.from, w.to])),
      !!store.siloTrick,
      store.humilityStay,
      filters.value.maxAscensions,
      filters.value.minAscensions,
      // Your setup, remembered per account, still loading (stores/chainSearch.ts `loadSetupFor`): wait for
      // it, so a reload doesn't work the answer out on the defaults first.
      store.setupLoaded,
      // The save for the account on screen not set up yet (search/startProvenance.ts): wait, and run again
      // the moment it is.
      store.startWait,
    ]),
  () => {
    if (timer) clearTimeout(timer);
    if (store.startWait) {
      waitForSave();
      return;
    }
    if (!store.setupLoaded) return;
    // (Your setup still loading reads as loading by itself: `instantState`.)
    runDue.value = true;
    timer = setTimeout(() => {
      runDue.value = false;
      void run();
    }, 300);
  },
  { immediate: true }
);
onUnmounted(() => timer && clearTimeout(timer));

/**
 * WAITING FOR THE SAVE (22 Oct 2026, Allan's "36 h faster"). On a fresh load the stores hold the Manual
 * planner's restored draft, and after an account switch the claimed-only TE, until the save is set up the
 * Auto Planner's way; an answer worked out then is for a different start (235 TE against 234, another
 * route). So nothing is worked out until `store.startWait` clears (the watch above runs it then), and
 * whatever was in flight is dropped. An answer already on screen stays, labelled `START_WAIT_LABEL`, until
 * the new one replaces it.
 */
function waitForSave(): void {
  runDue.value = false;
  ++runs;
  ++bracketRuns;
  ++prestigeRuns;
  prestigeLater = false;
  afterRun = null;
  afterPrestige = null;
  if (backgroundStatus.value === 'running') backgroundStatus.value = 'idle';
  if (bracketStatus.value === 'running') bracketStatus.value = 'idle';
  if (prestigeStatus.value === 'running') prestigeStatus.value = 'idle';
  if (status.value === 'loading') status.value = result.value ? 'done' : 'idle';
  if (result.value) resultFromBefore.value = true;
}
// A new answer (or none) replaces the one from before; a saved answer put back is for the save now loaded.
watch(result, () => {
  if (!store.startWait) resultFromBefore.value = false;
});
/** The waiting line ('' when not waiting). */
const saveWaitText = computed(() => startWaitText(store.startWait));
/** The card's line when it would otherwise show nothing (search/instantDeferral.ts `idleLine`). */
const idle = computed(() =>
  store.humilityStay || store.humilityShipsOn
    ? { text: HUMILITY_MODE_INSTANT_OFF, spin: false, button: false }
    : idleLine({ due: runDue.value || tablesWait.value, setupLoaded: store.setupLoaded, te: Math.floor(store.currentTE) })
);

/** By a date: the answer still being worked out (or about to be, or Your setup still loading), in with a
 *  route, or settled with none, for the panel's Find (`state` event). */
const instantState = computed<InstantState>(() => {
  if (runDue.value || tablesWait.value || !store.setupLoaded || store.startWait || status.value === 'loading') return 'loading';
  return status.value === 'done' && result.value ? 'answer' : 'none';
});
watch(instantState, s => emit('state', s), { immediate: true });
watch(noTable, u => emit('unloaded', u));

const zone = computed(() => planner.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone);
function show(unix: number): string {
  return showDateTime(unix, zone.value);
}
/** A Fastest route's finish in the box, the counts table and the outside-your-limits line: the date alone
 *  when it is over a year away ("Jun 7, 2032"), since an instant answer years out is not good to the minute. */
/** The card's times without this year's year ("Nov 18, 2:46 PM"; another year keeps it; ./instantCardTime.ts): the saved
 *  line, By a date's Reached time (QA t241, 12 Nov 2026: at 390 px the long form pushed Work it out again and "· quick
 *  estimate ?" onto rows of their own) and the box label (Jordan, 12 Nov 2026 pm). ISO as `show`. The sentence behind a
 *  "?" keeps the full date. */
function showNear(unix: number): string {
  return cardTime(unix, zone.value);
}
function deadlineLabelTime(unix: number): string {
  return deadlineTime(unix, zone.value, props.deadlineZone);
}
function showFinish(unix: number): string {
  return showDateTime(unix, zone.value, undefined, { dateOnlyWhenFar: true });
}
function days(seconds: number): string {
  return (seconds / 86400).toFixed(2) + ' days';
}
/** A table cell's gap, rounded (lib/format.ts `roundedGap`); a negative one keeps its sign. */
function tableGap(seconds: number): string {
  return (seconds < 0 ? '−' : '') + roundedGap(seconds);
}

/**
 * THE SEARCH RESULT FOR THIS GOAL (Jordan, 23 Oct 2026): a finished Fast, Exact or Custom result for the same goal,
 * on this save and account (lib/searchPlan.ts `liveSearchResult`, the rule My Runs' Right now reads too). The instant
 * card only points to it (`pointer`); "Share this result" sends it with the instant answer (below). Fastest: the
 * chain search's best once it stops (its kind and effort say the level); By a date: the date search's result for this
 * deadline, started from the TE the save has now. A running search's best so far is not a result yet. It is kept in
 * the snapshot (`search`) for My Runs.
 */
type SearchFound = SnapSearch;
/** The result kept with the snapshot on screen (a restored one's), until a newer one is found. */
const keptSearch = ref<SnapSearch | null>(null);
/** A result tagged for another account than the one loaded is not this save's. Unknown on either side: it is. */
function ownerMatches(owner: string): boolean {
  const me = initialState.playerId ? accountHashNow(initialState.playerId) : '';
  return !owner || !me || owner === me;
}
const searchFound = computed<SearchFound | null>(() =>
  liveSearchResult({
    goal: props.deadline ? 'date' : 'fastest',
    deadline: props.deadline ?? null,
    target: store.finalTE,
    currentTE: store.currentTE,
    ownerOk: ownerMatches,
    fastest: {
      running: store.isRunning,
      bestDays: store.bestDays,
      bestChain: store.bestChain,
      bestLegs: store.bestLegs,
      planStart: store.planStartUsed || store.planStart,
      custom: store.runKindUsed === 'full',
      effort: store.runSettingsUsed?.effort,
      at: store.chainResultAt,
      owner: store.chainResultOwner,
      saveAt: store.chainRunSaveAt,
    },
    date: { running: store.deadlineRunning, result: store.deadlineResult, owner: store.deadlineResultOwner },
  })
);
/** The result was priced on another save of this account than the one loaded (a newer save at the same TE, 17 Nov 2026). */
const searchFromOtherSave = computed(() => fromOtherSave(searchFound.value, initialState.lastBackupTime));
/** The result when it is this save's (the snapshot keeps only that). */
const thisSaveFound = computed<SearchFound | null>(() => (searchFromOtherSave.value ? null : searchFound.value));
// Kept with the snapshot as it lands, so My Runs' Right now finds it (the snapshot is saved before a search ends),
// and kept beyond the snapshot's day for this save (lib/searchPlan.ts `recordKeptSearch`). A result priced on ANOTHER
// save (17 Nov 2026) is kept under that save's own time (`keptEntryOf`) and never patches this save's snapshot: the
// pointer still shows it, saying whose it is.
watch(searchFound, f => {
  if (!f) return;
  const meta = snapMeta();
  if (meta && recordKeptSearch(keptEntryOf(meta, f)))
    noteMyRuns();
  if (fromOtherSave(f, meta?.backupTime ?? initialState.lastBackupTime)) return;
  if (status.value !== 'done' || !snapKey) return;
  if (keptSearch.value && keptSearch.value.at >= f.at) return;
  keptSearch.value = f;
  patchSnapshot(snapKey, { search: JSON.parse(JSON.stringify(f)) });
});
/** "Fast found 312 TE on your account." (lib/searchPointer.ts), or null; another save's says whose it is. */
const pointer = computed(() =>
  pointerOf(
    props.deadline ? 'date' : 'fastest',
    searchFound.value,
    show,
    searchFromOtherSave.value ? searchFound.value?.backupAt : null
  )
);
/** Where "Share this result" goes: the search panel's element (`shareTo`), looked up after mount and again each time
 *  the line is about to show; null (the line under the answer) when the panel isn't on the page. The same condition
 *  as the line's own `v-if` in the template. */
const shareShown = computed(
  () => !!(pointer.value && result.value && !noTable.value && !integrityHold.value && !staleAt.value)
);
const shareEl = useShareTarget(() => props.shareTo, shareShown);
/** Where the More parts go (`moreTo`), looked up as the share line's target is (composables/useTeleportTarget.ts):
 *  after mount and each time an answer is in; none found, and they stay on this card. */
const moreEl = useTeleportTarget(() => (props.moreTo ? `#${props.moreTo}` : undefined), () => !!result.value);
/** The Following bar's slot for the better-route line (`nowTo`, layout/NowLine.vue): looked up as More's. */
const nowEl = useTeleportTarget(() => (props.nowTo ? `#${props.nowTo}` : undefined), () => !!result.value);
const moreHowEl = useTeleportTarget(() => (props.moreTo ? `#${props.moreTo}-how` : undefined), () => !!result.value);
/** The Filters slot (`filtersTo`), looked up as More's. */
const filtersEl = useTeleportTarget(() => (props.filtersTo ? `#${props.filtersTo}` : undefined), () => !!result.value);
/** Where the filters go: the Filters slot, else More, else (null) this card. */
const filtersHome = computed(() => filtersEl.value ?? moreEl.value);
/** More's line names these when they aren't at their default (lib/moreChanges.ts), only while they are in More: under
 *  the Filters button they are always in sight, so More's line names none (Jordan, 12 Nov 2026 pm). */
watch(
  () =>
    [
      !!filtersEl.value,
      instantMoreChanges({
        goal: preferGoal.value,
        margin: preferMargin.value,
        minAscensions: filters.value?.minAscensions ?? null,
        maxAscensions: filters.value?.maxAscensions ?? null,
        hoursOn: !!hoursOn.value,
        inHours: filters.value?.inHours ?? true,
      }),
    ] as const,
  ([, c]) => emit('more-changes', filtersEl.value ? [] : c),
  { immediate: true }
);
/** "See it ↓": the part of the search panel that holds the result, shown, then scrolled to its result card. */
function seeResult(): void {
  const f = searchFound.value;
  if (!f) return;
  const screen: SearchTabScreen = props.deadline ? 'by-date' : 'fastest';
  const tab = f.level === 'Custom' ? 'exhaustive' : 'nearby';
  revealMore(screen);
  selectSearchTab(screen, tab);
  void nextTick(() => {
    const panel = document.getElementById(`search-panel-${screen}-${tab}`);
    const card = panel?.querySelector('[data-result-card]') ?? panel;
    card?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });
}

/**
 * "SHARE THIS RESULT" (opt-in; search/instantRecord.ts). Was "Share this check", sent when Check exactly finished; since
 * 23 Oct 2026 it sends the search result above (Fast, Exact or Custom) beside the instant answer for the same goal, to
 * the collector, privately (never the player id, never on the board): `exact` is the search's best route, leg by leg,
 * `exactFrom` which search found it, and the rows are the instant answer's only. "Share my search results" (the
 * account's `keepSharingChecks` consent, the same setting as Your setup › Sharing) ticks it for every result found
 * in this visit; a result opened from before is sent only when ticked by hand. At most one per save, mode and target an
 * hour, and never the same one twice.
 */
const share = useInstantShare();
/** "Share my search results": the account's consent itself (composables/useConsent.ts). */
const keepSharing = share.on;
/** How long a farm waiting out a no-prestige day lays (lib/siloWords.ts): until its silos run out, about how long with the save's. */
const siloWords = computed(() =>
  siloRunOutWords(knownSiloSeconds(initialState.currentFarmState, initialState.epicResearchLevels?.['silo_capacity']))
);
const instantUrl = instantUrlOf(store.submitUrl);
const SHARE_WHAT =
  "Sends this search result's route and times, the instant answer's for the same goal, your TE and Clothed TE, a summary " +
  'of your gear, your plan start, timezone, save time and settings, where your save was loaded from (its claimed and ' +
  'pending TE, eggs and a short code for the save), which table answered, your delivery and earnings artifacts with ' +
  'the stones set in them (only once you have agreed to those), with an anonymous code for your account. Never your spare stones, player ID or your save; ' +
  'never shown on the Leaderboard.';
/** The gear stamp's hash (the 24 hex of `legacyGearTableName`), worked out with the instant answer. */
const stampHash = ref('');
/** The delivery set whose table answered (search/instantCompute.ts `deliveryKey`), '' otherwise; and the player's own
 *  delivery set whether or not a table has it (`playerDeliveryKey`: Jordan, 24 Nov 2026, to see which are wanted).
 *  Sent with the record only after the gear-detail consent (`shareGearDetail`; search/gearRecordSend.ts). */
const deliveryUsed = ref('');
const playerDelivery = ref('');
/** The player's gear as the record says it (search/instantCompute.ts `playerGear`: sets, slotted stones, no
 *  delivery table), sent only after the gear-detail consent (`shareGearDetail`, 24 Nov 2026). */
const keptGear = ref<PlayerGear | null>(null);
/** Share the result on screen. Ticked for a result found in this visit with "Share my search results" on. */
const shareThis = ref(false);
/** What the last share did, for the line beside the boxes. */
const shareNote = ref<(InstantSendOutcome & { at: number }) | null>(null);
/** The result `shareThis` and `shareNote` are about, and the one last sent (or tried). */
const resultKey = computed(() => {
  const f = searchFound.value;
  return f ? `${f.level}|${f.at}|${key(f.chain)}` : '';
});
let shownKey = '';
let sentKey = '';
/** Found in this visit (a run that ended here), not a result opened from before. */
const freshResult = (): boolean => (searchFound.value?.at ?? 0) >= (pageOpenedMs() ?? 0);
watch(
  resultKey,
  k => {
    if (k === shownKey) return;
    shownKey = k;
    shareNote.value = null;
    shareThis.value = !!k && share.on.value && freshResult();
  },
  { immediate: true }
);
// "Share my search results" ticked: this result goes too (if found in this visit). Withdrawn: nor does this one.
watch(
  () => share.on.value,
  v => {
    shareThis.value = v && freshResult();
  }
);
watch(
  () => [shareThis.value, resultKey.value, status.value, staleAt.value !== null] as const,
  ([on, k, st, stale]) => {
    // Never with a stale answer on screen (cached answers first): the fresh one goes.
    if (on && k && st === 'done' && !stale && k !== sentKey) void shareResult(k);
  },
  { immediate: true }
);

/** "11:02 am", in the plan's timezone. */
function clock(ms: number): string {
  return formatClock(ms, zone.value) || formatClock(ms);
}

const shareText = computed(() => {
  const n = shareNote.value;
  if (!n) return '';
  if (n.result === 'sent') return `Shared ${clock(n.at)}`;
  switch (n.why) {
    case 'same':
      return 'Already shared.';
    case 'hourly':
      return `Couldn't share: one result per save and goal an hour${n.nextAt ? `; try after ${clock(n.nextAt)}` : ''}.`;
    case 'server':
      return `Couldn't share: the server said no${n.status ? ` (${n.status})` : ''}.`;
    case 'network':
      return "Couldn't share: no connection to the server.";
    case 'too-big':
      return "Couldn't share: this result is too big to send.";
    default:
      return "Couldn't share this result.";
  }
});

const round = (x: number, d: number) => Number(x.toFixed(d)) + 0;

/** The record for the instant answer on screen and the search result `f`; null with no instant answer. */
function buildRecord(f: SearchFound): InstantRecord | null {
  const found = result.value;
  if (!found) return null;
  const deadline = props.deadline;
  const pick = deadline ? found.byDate : found.best;
  if (!pick) return null;
  const inputs = store.collectInputs();
  const planStart = f.planStart || answerStart.value || inputs.planStart;
  const backupTime = (initialState.rawBackup as { approxTime?: number } | null)?.approxTime;
  const endTE = (r: Route) => round(r.legs[r.legs.length - 1].endTE, 2);
  const exLegs = f.legs;
  const parts = store.cteParts();
  const wait = store.integrityWait;
  let contPeak: number | null = null;
  try {
    contPeak = continueTailParams(inputs, planStart)?.peakELR ?? null;
  } catch {
    contPeak = null;
  }
  const b = bracket.value;
  const side = (x: BracketSide | null) =>
    x
      ? {
          gear: `${x.entry.file} ${x.entry.bonus.toFixed(1)}/${x.entry.k.toFixed(3)}`.slice(0, 120),
          end: x.end ? Math.round(x.end) : null,
          te: x.te,
        }
      : null;
  const spareH = (end: number) => round(((deadline ?? 0) - end) / 3600, 2);
  const rowsOut = (deadline ? dateRows.value : rows.value).map(r => ({
    n: r.legs.length,
    chain: [...r.chain],
    iEnd: Math.round(r.end),
    ...(deadline ? { iTE: endTE(r) } : {}),
  }));
  const gap = buildGapOf(contPeak, exLegs);
  const build = appBuildId();
  // Where the save on screen was loaded from, with the tab's age now (search/startProvenance.ts).
  const start = finishStartProvenance(store.startProvenanceNow(), {
    now: Date.now(),
    builtAt: buildTimeMs(),
    openedAt: pageOpenedMs(),
  });
  return {
    v: 1,
    ...(build ? { build } : {}),
    simVersion: SIM_VERSION,
    mode: deadline ? 'date' : 'fastest',
    ...(deadline ? { deadline: Math.round(deadline) } : { target: store.finalTE }),
    planStart: Math.round(planStart),
    timezone: zone.value,
    ...(start ? { start } : {}),
    ...(backupTime
      ? { backupTime: Math.round(backupTime), backupAgeHours: round((planStart - backupTime) / 3600, 1) }
      : {}),
    currentTE: Math.floor(store.currentTE),
    ...(initialState.rawBackup ? { backupTE: round(store.backupTE, 2) } : {}),
    ...(parts ? { clothedTE: round(parts.total, 2) } : {}),
    gear: {
      ...gearDetailOf(
        { answer: answerTable.value, deliveryUsed: deliveryUsed.value, kept: keptGear.value },
        consentAgreed('shareGearDetail')
      ),
      ...(stampHash.value ? { stamp: stampHash.value } : {}),
      ...(ownChanged.value ? { ownChanged: ownChanged.value.slice(0, 80) } : {}),
      earningsShort: round(bonusShort.value, 2),
      ...(deliveryScale.value !== null ? { deliveryScale: round(deliveryScale.value, 4) } : {}),
      adjusted: gearDiffers.value,
      progressionShort: !!progressionShort.value,
      ...(header.value ? { tableFrom: header.value.from, tableSim: header.value.simVersion ?? null } : {}),
      ...(header.value?.gearTo ? { gearTo: header.value.gearTo } : {}),
      ...(b ? { bracket: { above: side(b.above), below: side(b.below) } } : {}),
    },
    stall: {
      ...(parts ? { cte: round(parts.total, 2), belowLine: parts.total < CTE_CLEARS } : {}),
      clears: CTE_CLEARS,
      integrityHours: wait === null ? null : round(wait / 3600, 2),
      notice:
        wait === null
          ? 'unknown'
          : wait > INTEGRITY_BLOCK_SECONDS
            ? 'blocked'
            : wait > INTEGRITY_WARN_SECONDS
              ? 'stalls'
              : 'none',
    },
    settings: {
      firstAscension: store.firstAscension,
      maxAscensions: filters.value.maxAscensions,
      minAscensions: filters.value.minAscensions,
      inHours: useHours.value,
      window: store.scheduleEnabled && store.availability ? describeAvailability(store.availability) : null,
      holdShifts: !!store.deferShifts,
      timeOff: store.timeOff.length,
      milestones: store.milestones.length,
      small,
    },
    instant: {
      chain: [...pick.chain],
      end: Math.round(pick.end),
      endTE: endTE(pick),
      ...(deadline ? { spareHours: spareH(pick.end) } : {}),
      legs: instantLegs(pick),
    },
    rows: rowsOut,
    exact: {
      chain: [...f.chain],
      end: Math.round(f.end),
      endTE: round(exLegs.length ? exLegs[exLegs.length - 1].endTE : f.endTE, 2),
      ...(deadline ? { spareHours: spareH(f.end) } : {}),
      ...firstLegOf(exLegs),
      legs: exactLegs(exLegs),
    },
    exactFrom: f.level === 'Fast' ? 'fast' : f.level === 'Exact' ? 'exact' : 'custom',
    ...(gap ? { buildGap: gap } : {}),
  };
}

function shareStorage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

/** The record with the gear stamp worked out for a saved answer put back (none was worked out with it). */
async function recordOf(f: SearchFound): Promise<InstantRecord | null> {
  const record = buildRecord(f);
  if (!record) return null;
  // A saved answer put back has no stamp worked out: the maxed instant answer's research gives the same one.
  if (!record.gear.stamp && record.gear.answer === 'maxed' && header.value?.k3) {
    try {
      const stamp = gearStamp(store.collectInputs(), store.readInventory().earnings, header.value.k3.research);
      if (stamp) record.gear.stamp = (await legacyGearTableName(stamp)).replace(/^gear-|\.bin$/g, '');
    } catch {
      /* sent without it */
    }
  }
  return record;
}

/**
 * The record with the "Prestige by" prediction added, when the player turned the line on and chose to
 * keep it in shared results (only shared results get here). A line still being worked out is waited for,
 * up to a minute.
 */
async function withPrestigeBy(record: InstantRecord): Promise<InstantRecord> {
  const flag = { enabled: prestigeFlag.enabled.value, record: prestigeFlag.record.value };
  if (!recordsPrestigeBy(flag, true)) return record;
  if (prestigeStatus.value === 'running' && prestigeDone)
    await Promise.race([prestigeDone, new Promise(r => setTimeout(r, 60000))]);
  // What is SENT keeps its meaning (26 Oct 2026): the line worked out on the answer's own best (fastest / highest TE),
  // never the one for Prefer fewer's pick; nothing when only the pick's line was worked out.
  const found = result.value;
  const best = found ? (props.deadline ? found.byDate : found.best) : null;
  const sent = found && best ? (prestigeCache.get(found)?.get(key(best.chain)) ?? null) : null;
  return sent ? { ...record, prestigeBy: sent.record } : record;
}

/** Send the result `k` (the one on screen) with the instant answer. Never throws; tried once per result. */
async function shareResult(k: string): Promise<void> {
  const f = searchFound.value;
  if (!instantUrl || store.startWait || !f || resultKey.value !== k) return;
  sentKey = k;
  const record = await recordOf(f);
  if (!record || resultKey.value !== k) return;
  const partition = await store.accountPartition();
  const owner = partition ? ownerToken(partition) : null;
  const out = await sendInstantRecordWhy({
    url: instantUrl,
    owner,
    partition,
    record: await withPrestigeBy(record),
    storage: shareStorage(),
  });
  if (resultKey.value !== k) return;
  shareNote.value = { ...out, at: Date.now() };
}
</script>

