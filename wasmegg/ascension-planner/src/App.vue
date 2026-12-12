<template>
  <!-- With the floating Setup pill (SetupDock.vue: fixed 1rem from the bottom right, 56 px tall on a phone with its
       44 px buttons, about 45 px from sm up, about 65 px in two rows from xl) the page ends 6rem plus the phone's safe area lower, so its last lines
       scroll clear of the pill instead of under it (Jordan, 21 Oct 2026). On Manual below md the notes and stats
       bubbles (FloatingNotes.vue, FloatingStats.vue: fixed 7rem up, about 70 px tall) sit over the page's sides, so
       it ends 12rem lower there: anything, the Help improve the planner ticks too, scrolls clear of them. On My Runs
       the pill is the full one-row pill (up to 27rem wide from xl) and the page keeps its full width: the pill floats
       over the bottom right like any floating button, draggable, and this bottom room lets the last lines clear it. -->
  <div
    :class="[
      'min-h-screen bg-gray-100 transition-all duration-300',
      setupDockShown
        ? ''
        : manualShown
          ? isFooterCollapsed
            ? 'pb-48 md:pb-8'
            : 'pb-48 md:pb-24'
          : plannerTab === 'automatic' || isFooterCollapsed
            ? 'pb-8'
            : 'pb-24',
    ]"
    :style="setupDockShown ? { paddingBottom: pageRoom } : undefined"
  >
    <!-- From sm to 1279 px the Setup pill is the 48 px round gear at the right edge (SetupDock.vue): the page keeps a right margin for it
         (4.5 rem), so no content lies under it (Jordan, 17 Nov 2026). -->
    <div class="max-w-6xl mx-auto p-4" :class="setupDockShown ? 'sm:max-[1279px]:pr-[4.5rem]' : ''">
      <CustomEggWatcher v-if="isDev" />

      <!-- A tab left open through a deploy keeps running the old code; see useNewVersion. Suppressed while the egg-beta
           timed reload shows (same place on screen, and it says the same thing with a time): suppressed, not hidden, so the
           full-screen box cannot lock the page behind it (rel-ui-2, 22 Nov 2026). -->
      <NewVersionBanner
        page-url="./"
        entry="index"
        note="save your results first; a running search stops at the reload"
        class="mb-4"
        :suppressed="eggBetaActive"
      />
      <!-- A planned update (version.json `reloadPlanned`), on every page, not only one running a long search (R8.1, 18 Nov 2026). -->
      <PlannedUpdateNotice />
      <!-- EGG-BETA ONLY (lib/eggBetaReload.ts): compiled in only when the build had AAP_EGG_BETA_RELOAD_AT, and then
           shown only on the egg-beta host. -->
      <component
        :is="EggBetaReloadBanner"
        v-if="EggBetaReloadBanner"
        :busy="eggBetaBusy"
        @active="(a: boolean) => (eggBetaActive = a)"
      />
      <!-- Site storage blocked (lib/storageGuard.ts): the page runs on memory, so say nothing will be kept. -->
      <p
        v-if="storageIsBlocked"
        class="mb-4 mx-4 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-center text-body text-amber-800"
        role="status"
        data-testid="storage-blocked"
      >
        This browser is blocking site storage, so your settings and plans won’t be remembered after you leave.
      </p>
      <!-- A storage write failed (full or refused; lib/storageWrites.ts): what was just set may not survive a reload. -->
      <p
        v-if="storageWontSave"
        class="mb-4 mx-4 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-center text-body text-amber-800"
        role="status"
        data-testid="storage-write-failed"
      >
        {{ STORAGE_WRITE_FAILED_WORDS }}
      </p>
      <!-- A save with a hab, vehicle or research level newer than this planner's data (lib/saveGuard.ts). -->
      <p
        v-if="initialStateStore.saveNote"
        class="mb-4 mx-4 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-center text-body text-amber-800"
        role="status"
        data-testid="save-note"
      >
        {{ initialStateStore.saveNote }}
      </p>
      <!-- A blocked account says so the moment its save loads, not after the form is filled in. -->
      <IntegrityAlert />
      <!-- Starting a box above 100,000 routes asks first (search/bigBox.ts): one dialog for every start. -->
      <BigBoxConfirm />

      <!-- The header, in three parts that always sit in this order (the user, 14 Oct): the title, backup and Player ID (folds
           away), the site tabs and the chevron (never fold), then what folds on Manual: the plan library and the action
           cards. The tabs are never inside a folding part (Allan, 14 Oct). -->
      <div
        class="rounded-2xl border transition-all duration-500"
        :class="
          isHeaderCollapsed
            ? 'border-transparent'
            : 'bg-white/95 backdrop-blur-xl border-slate-100 shadow-sm'
        "
      >
        <div
          class="grid transition-all duration-500 ease-in-out"
          :class="isHeaderCollapsed ? 'grid-rows-[0fr] opacity-0' : 'grid-rows-[1fr] opacity-100'"
        >
          <div class="overflow-hidden" :inert="isHeaderCollapsed">
            <!-- The page's h1 until a screen shows its own title (`screenHasH1`); then the same words, not a heading. -->
            <component :is="screenHasH1 ? 'p' : 'h1'" class="mx-4 mt-8 mb-2 text-center heading-xl text-gradient">
              {{ pageTitle }}
            </component>
            <!-- First visit (no account, nothing asked; lib/siteNav.ts firstVisitShows): what the planner does, in two lines. -->
            <div v-if="firstVisit" class="mx-auto mb-3 max-w-xl px-4 space-y-1 text-center text-body text-slate-700" data-testid="first-visit-intro">
              <p>{{ FIRST_VISIT_WORDS.what }}</p>
              <p>{{ FIRST_VISIT_WORDS.id }}</p>
            </div>
            <!-- No name line here (UX fluff review 2, H3): the ID box just under shows the same name. The backup time
                 on Manual only (H4): the other screens say the save's age in their save-age box and Setup. -->
            <div
              v-if="manualShown && initialStateStore.hasData && lastBackupFormatted"
              class="text-center text-slate-600 label mb-4 -mt-1"
            >
              Player Backup From: {{ lastBackupFormatted }}
            </div>

            <!-- The shared form, keyed so a refused or failed load puts a fresh, editable one back (resetIdBox), with a
                 lower-case "ei" upper-cased before it reads the box: the capture listeners fall through to its <form>
                 and run before its own (lib/playerIdEntry.ts; R7 red team 4). -->
            <the-player-id-form
              :key="idFormKey"
              :player-id="playerId"
              load-on-paste
              @input.capture="idInputUpperCase"
              @paste.capture="onIdPaste"
              @submit="submitPlayerId"
            />
          </div>
        </div>
      </div>

      <!-- Errors at the top, under the player ID box, where the player is looking (it used to sit below the three
           big cards, about 1,250 px down on a phone); scrolled into view when it appears (`pageErrorEl`). -->
      <div
        v-if="error"
        ref="pageErrorEl"
        class="mx-4 text-center py-4 text-red-600"
        role="alert"
        data-testid="page-error"
      >
        {{ error }}
        <button
          v-if="loadRetry && loadRetry.message === error && !loading"
          type="button"
          class="ml-2 min-h-[44px] px-3 rounded-lg border border-red-300 bg-white text-body font-bold text-red-700 hover:bg-red-50"
          data-testid="page-error-retry"
          @click="submitPlayerId(loadRetry.id)"
        >
          Try again
        </button>
      </div>

      <!-- Or a save file, with no account (spec-savescrub): the instant answer works from it; the line over Fastest and
           RunSaveNotice say what is off without an account. Outside the folding header, under the error line. -->
      <div v-if="!playerId" class="mx-4 mt-3 flex justify-center" data-testid="no-account-save-file">
        <SaveFileBar player-id="" :compact="firstVisit" @loaded="onNoAccountSave" />
      </div>
      <!-- First visit: the Manual Planner one tap away (an address, so a reload or a shared link keeps it open), instead
           of its empty cards and actions under the ID box. -->
      <p v-if="firstVisit" class="mx-4 mt-3 text-center text-body text-slate-700" data-testid="first-visit-manual-line">
        {{ FIRST_VISIT_WORDS.manualLead }}{{ ' ' }}<a
          href="#/manual"
          class="inline-flex items-center min-h-[44px] px-1 underline decoration-dotted underline-offset-2 text-indigo-700 hover:text-indigo-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 rounded"
          data-testid="first-visit-manual"
          >{{ FIRST_VISIT_WORDS.manualLink }}</a
        >
      </p>

      <!-- Home and the site menu at the tab row's left end (above it below lg), in place of the dark top bar (H1, Jordan 13 Nov
           2026: the tabs replace the header; layout/SiteHomeMenu.vue). Shown without an account too: the tabs are not. -->
      <div class="mt-4 flex flex-col gap-2 lg:flex-row lg:items-start" data-testid="site-row">
        <SiteHomeMenu />
        <SiteTabs
          v-if="playerId"
          class="min-w-0 flex-1"
          :tabs="topTabs"
          :current="currentTopTab"
          @select="selectSection"
        />
      </div>

      <!-- The chevron: one fixed place, just under the tabs (it used to jump between above and below the Auto Planner).
           Gone from Fastest, By a date and My Runs since the simpler page (Jordan, 9 Nov 2026, Q6): the save line takes
           its place there, and Setup's Change player opens the ID box. It stays on the Manual Planner (it folds Joo's plan
           library and action cards), Single run, the Leaderboard and Science. -->
      <div v-if="playerId && !saveLineShown" class="flex justify-center mt-2" data-testid="header-toggle">
        <button
          class="bg-white/95 backdrop-blur-xl border border-slate-100 px-4 py-1 rounded-lg shadow-sm text-slate-600 hover:text-slate-800 transition-colors flex items-center gap-1.5 text-body font-bold h-11 sm:h-7 cursor-pointer"
          :aria-label="isHeaderCollapsed ? 'Open the top menu' : 'Close the top menu'"
          :aria-expanded="!isHeaderCollapsed"
          @click="toggleHeader"
        >
          <svg
            class="w-3.5 h-3.5 transition-transform duration-300"
            :class="{ 'rotate-180': isHeaderCollapsed }"
            fill="none"
            stroke="currentColor"
            viewBox="0 0 24 24"
          >
            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M5 15l7-7 7 7" />
          </svg>
        </button>
      </div>
      <!-- Region 1 of the layout contract (the simpler page): whose save, its age and Load latest save. -->
      <SaveLine v-if="saveLineShown" />
      <!-- The save strip and the silo line are inside the target card, top right (FastestRoute.vue, DeadlinePanel.vue; Jordan, 14 Nov 2026). -->

      <!-- The screen itself (the UX review of 25 Oct 2026): one main landmark from here to the footer, and each screen's title
           is its h1 (Manual's just below; the others' in their own components). -->
      <main id="main-content">
      <!-- A running search's progress, said to a screen reader at most every 10 s and at its end. -->
      <RunAnnouncer />
      <h1 v-if="plannerTab === 'manual' && playerId" class="sr-only">
        {{ NAMES.manual }}
      </h1>
      <!-- Help improve the planner (Q13, 21 Oct 2026): just under the tab row and its chevron (Jordan, 21 Oct: tabs
           first), above every tab's own content, at the page level so it is the same place on every tab. Once an
           account is in and only with a collector. Inline, never over NewVersionBanner's fixed bar. Gone once answered. -->
      <!-- One line since 14 Nov 2026 (Jordan: "Help improve the planner? Yes / No / Later", opening the full form), and at the
           top of every tab again, Chain Finder included: the first thing people see. -->
      <StudyBox v-if="playerId && chainSearchStore.submitUrl" class="mt-3" />
      <InstantWaitLine />

      <!-- What folds on Manual: the plan library and the action cards (nothing folds on the other screens). -->
      <div
        v-if="manualShown"
        class="mt-2 rounded-2xl border transition-all duration-500"
        :class="
          isHeaderCollapsed
            ? 'border-transparent'
            : 'bg-white/95 backdrop-blur-xl border-slate-100 shadow-sm'
        "
      >
        <div
          class="grid transition-all duration-500 ease-in-out"
          :class="isHeaderCollapsed ? 'grid-rows-[0fr] opacity-0' : 'grid-rows-[1fr] opacity-100'"
        >
          <div class="overflow-hidden" :inert="isHeaderCollapsed">
            <!-- Plan Library Section -->
            <div v-if="playerId" class="max-w-6xl mx-auto mt-6">
              <PlanLibrary :import-special-file="importAutoPlan" @plan-loaded="handlePlanLoaded">
                <template #dialogs>
                  <AutoPlanImportDialog
                    v-if="showAutoPlanDialog"
                    :plan-name="autoPlanName"
                    :ascension-count="autoPlanAscensionCount"
                    @resolve="resolveAutoPlan"
                    @cancel="cancelAutoPlan"
                  />
                </template>
              </PlanLibrary>
            </div>

            <!-- Ascension Action Buttons -->
            <div
              class="mt-6 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 lg:gap-3 max-w-6xl mx-auto"
            >
              <!-- Start from Scratch -->
              <div class="section-premium p-5 flex flex-col items-center text-center group relative overflow-hidden">
                <div
                  class="absolute -right-6 -top-6 w-20 h-20 bg-red-500/5 rounded-full blur-2xl group-hover:scale-150 transition-transform duration-700"
                ></div>
                <div class="relative z-10 flex flex-col items-center gap-3 flex-1">
                  <div class="p-2.5 bg-red-50 rounded-xl">
                    <svg class="w-6 h-6 text-red-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path
                        stroke-linecap="round"
                        stroke-linejoin="round"
                        stroke-width="2"
                        d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"
                      />
                    </svg>
                  </div>
                  <div>
                    <div class="text-body font-bold text-slate-800">Start from Scratch</div>
                    <p class="text-small text-slate-600 font-bold mt-1.5">
                      Clear your entire plan, reset all settings, and begin with a clean slate
                    </p>
                  </div>
                  <button
                    class="btn-premium btn-primary px-5 py-2 mt-auto w-full"
                    @click="confirmUnsavedChanges(startFromScratch)"
                  >
                    Reset
                  </button>
                </div>
              </div>

              <!-- Plan Next Ascension -->
              <div
                class="section-premium p-5 flex flex-col items-center text-center group relative overflow-hidden border-brand-primary/30"
              >
                <div
                  class="absolute -right-6 -top-6 w-20 h-20 bg-brand-primary/5 rounded-full blur-2xl group-hover:scale-150 transition-transform duration-700"
                ></div>
                <div class="relative z-10 flex flex-col items-center gap-3 flex-1">
                  <div class="p-2.5 bg-brand-primary/10 rounded-xl">
                    <svg class="w-6 h-6 text-brand-primary" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path
                        stroke-linecap="round"
                        stroke-linejoin="round"
                        stroke-width="2"
                        d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-6 9l2 2 4-4"
                      />
                    </svg>
                  </div>
                  <div>
                    <div class="text-body font-bold text-slate-800">Plan Future Ascension</div>
                    <p class="text-small text-slate-600 font-bold mt-1.5">
                      Load your latest backup, include pending TE, reset the clock, and start planning fresh
                    </p>
                  </div>
                  <button
                    class="btn-premium btn-primary px-5 py-2 mt-auto w-full"
                    :disabled="loading || !playerId"
                    @click="confirmUnsavedChanges(planNextAscension)"
                  >
                    Plan
                  </button>
                </div>
              </div>

              <!-- Continue Current Ascension -->
              <div class="section-premium p-5 flex flex-col items-center text-center group relative overflow-hidden">
                <div
                  class="absolute -right-6 -top-6 w-20 h-20 bg-blue-500/5 rounded-full blur-2xl group-hover:scale-150 transition-transform duration-700"
                ></div>
                <div class="relative z-10 flex flex-col items-center gap-3 flex-1">
                  <div class="p-2.5 bg-blue-50 rounded-xl">
                    <svg class="w-6 h-6 text-blue-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path
                        stroke-linecap="round"
                        stroke-linejoin="round"
                        stroke-width="2"
                        d="M13 5l7 7-7 7M5 5l7 7-7 7"
                      />
                    </svg>
                  </div>
                  <div>
                    <div class="text-body font-bold text-slate-800">Continue Current Ascension</div>
                    <p class="text-small text-slate-600 font-bold mt-1.5">
                      Resume from your current in-game farm with all events applied
                    </p>
                  </div>
                  <button
                    class="btn-premium btn-primary px-5 py-2 mt-auto w-full"
                    :disabled="loading || !playerId"
                    @click="confirmUnsavedChanges(triggerQuickContinue)"
                  >
                    Continue
                  </button>
                </div>
              </div>

              <!-- Reconcile Plan -->
              <div class="section-premium p-5 flex flex-col items-center text-center group relative overflow-hidden">
                <div
                  class="absolute -right-6 -top-6 w-20 h-20 bg-emerald-500/5 rounded-full blur-2xl group-hover:scale-150 transition-transform duration-700"
                ></div>
                <div class="relative z-10 flex flex-col items-center gap-3 flex-1">
                  <div class="p-2.5 bg-emerald-50 rounded-xl">
                    <svg class="w-6 h-6 text-emerald-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path
                        stroke-linecap="round"
                        stroke-linejoin="round"
                        stroke-width="2"
                        d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-6 9l2 2 4-4"
                      />
                    </svg>
                  </div>
                  <div>
                    <div class="text-body font-bold text-slate-800">Reconcile Plan</div>
                    <p class="text-small text-slate-600 font-bold mt-1.5">
                      Load a plan and compare against your current farm to track progress
                    </p>
                  </div>

                  <button
                    class="btn-premium btn-primary px-5 py-2 mt-auto w-full"
                    :disabled="loading || !playerId"
                    @click="confirmUnsavedChanges(triggerReconcile)"
                  >
                    Reconcile
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>


      <!-- The site's tabs (lib/siteNav.ts has the names and addresses). Outside the header, which
           folds away on the Auto Planner: the tabs are how you get anywhere, so they never hide. -->
      <!-- The search that's running, on every tab but its own (RunProgressBar.vue), so looking at
           the leaderboard or Classic mid-run doesn't mean losing sight of it or its Stop. -->
      <RunProgressBar
        v-if="showRunBar"
        class="mt-4"
        :here="runIsHere"
        :elsewhere="blockedBy && plannerTab === 'automatic' ? { running: blockedBy, here: hereLabel } : null"
        @show="showRun"
      />
      <!-- After a reload mid-run, "Your last run stopped: Resume / Dismiss" floats at the top of the Auto Planner too
           (ResumeBanner.vue, ux29-d): Resume is the panel box's own Carry on; never while a run is going. -->
      <ResumeBanner v-if="plannerTab === 'automatic' && !showRunBar && !myRunsRunning" class="mt-4" />
      <!-- A Science sweep, run in place (SweepRunner.vue): a window over the page, so the figures and
           Start sit where the sweep was clicked rather than on another screen. -->
      <SweepRunner
        v-if="uiStore.scienceSweep"
        :key="sweepKey(uiStore.scienceSweep)"
        :request="uiStore.scienceSweep"
        :player-id="playerId"
        :prepare="prepareAutoPlanner"
        @show-result="showSweepResult"
      />

      <nav v-if="playerId" class="mt-4 space-y-3" aria-label="Site">
        <!-- Chain Finder's goal switch, "Target TE | By a date" (spec-chainfinder, Jordan 12 Nov 2026: Joo's one page with a
             switch, not the old two goal tabs; GoalSwitch.vue). Each side is an address (#/auto/fastest, #/auto/by-date),
             set through onAutoTab as the old tabs were. None on the Auto Planner tab (Joo's simulator, #/auto/classic). -->
        <div v-if="plannerTab === 'automatic' && autoView !== 'classic'" class="flex flex-wrap items-center justify-center gap-x-1">
          <GoalSwitch class="min-w-0 flex-1 sm:flex-none" :current="autoView" :running="runningGoal" @select="onAutoTab" />
          <!-- The screens' intro line, in a "?" beside the switch (Jordan, 14 Nov 2026; layout/GoalHelp.vue). -->
          <GoalHelp
            :text="autoView === 'fastest' ? fastestLine(chainSearchStore.finalTE) : BYDATE_LINE"
            :testid="autoView === 'fastest' ? 'fastest-line' : 'bydate-line'"
          />
        </div>

        <div v-else-if="plannerTab === 'science'" class="flex justify-center">
          <div
            class="grid grid-cols-2 w-full sm:flex sm:w-auto sm:flex-wrap sm:justify-center gap-1 border-b border-slate-200"
          >
            <button
              v-for="v in scienceTabs"
              :key="v.id"
              type="button"
              class="min-w-0 px-2 sm:px-4 py-2 -mb-px border-b-2 label text-center"
              :class="
                scienceTabLit(v.id)
                  ? 'border-amber-600 text-amber-700'
                  : 'border-transparent text-slate-600 hover:text-slate-900'
              "
              @click="scienceView = v.id"
            >
              {{ v.label }}
            </button>
          </div>
        </div>
      </nav>

      <!-- Current Mode Label -->
      <div v-if="manualShown && plannerModeLabel" class="mt-4 flex justify-center">
        <span class="text-body font-bold text-slate-700">{{ plannerModeLabel }}</span>
      </div>

      <!-- Reconciliation Status Banner -->
      <div v-if="actionsStore.isReconciling" class="mt-4 flex flex-col items-center gap-2">
        <div
          class="w-full max-w-sm bg-gradient-to-r from-emerald-50/80 via-white to-green-50/80 rounded-2xl p-4 border border-emerald-100/50 shadow-sm relative overflow-hidden flex items-center justify-between transition-all duration-300"
        >
          <div class="flex items-center gap-3 relative z-10">
            <!-- Icon/Status -->
            <div
              class="w-8 h-8 rounded-full bg-emerald-100 flex items-center justify-center text-emerald-700 shadow-sm"
            >
              <svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path
                  stroke-linecap="round"
                  stroke-linejoin="round"
                  stroke-width="2"
                  d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z"
                />
              </svg>
            </div>

            <div class="flex flex-col gap-0 text-left">
              <span class="text-slate-600 label leading-none mb-0.5"
                >Reconciliation Mode</span
              >
              <span class="text-small font-bold text-emerald-700">
                Backup from {{ lastBackupFormatted }}
                <span class="text-emerald-400/80 font-normal">({{ lastBackupAge }})</span>
              </span>
            </div>
          </div>

          <div class="flex items-center gap-4 relative z-10">
            <!-- Incomplete Only Toggle -->
            <div class="flex items-center gap-2">
              <span class="text-slate-600 label">Incomplete Only</span>
              <button
                class="relative inline-flex h-4 w-8 items-center rounded-full transition-all duration-300 focus:outline-none shadow-inner"
                :class="actionsStore.showIncompleteOnly ? 'bg-emerald-500' : 'bg-slate-200'"
                @click="actionsStore.showIncompleteOnly = !actionsStore.showIncompleteOnly"
              >
                <span
                  class="inline-block h-2.5 w-2.5 transform rounded-full bg-white transition-all duration-300 shadow-sm"
                  :class="actionsStore.showIncompleteOnly ? 'translate-x-[13px]' : 'translate-x-1'"
                />
              </button>
            </div>

            <!-- Refresh Button -->
            <button
              class="h-8 w-8 rounded-lg bg-white border border-emerald-100 shadow-sm flex items-center justify-center text-emerald-700 hover:bg-emerald-50 transition-colors"
              title="Reload backup"
              :disabled="loading"
              @click="handleRefreshReconcile"
            >
              <svg
                class="w-4 h-4"
                :class="{ 'animate-spin': loading }"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
              >
                <path
                  stroke-linecap="round"
                  stroke-linejoin="round"
                  stroke-width="2"
                  d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"
                />
              </svg>
            </button>
          </div>
        </div>
      </div>

      <!-- 2x Earnings Event: status plus a wait for its next start or end (Joo's card, PR 731) -->
      <div v-if="manualShown" class="mt-4 flex flex-col items-center gap-2">
        <EventEdgeWaitCard
          class="w-full max-w-sm"
          label="Monday 2× Earnings Event"
          event-name="2x Earnings"
          active-text="Active"
          tone="orange"
          :is-active="isEarningsBoostActive"
          :seconds-until-change="isEarningsBoostActive ? secondsUntilEarningsBoostEnd : secondsUntilNextEarningsBoost"
          :tooltip="earningsEventTooltip"
          @wait="handleEarningsEventWait"
        />
      </div>

      <div v-if="loading" class="text-center py-4 text-gray-600">Loading player data...</div>


      <div v-if="manualShown">
        <!-- Action History and Available Actions side-by-side -->
        <div class="mt-6 grid grid-cols-1 lg:grid-cols-2 gap-6">
          <!-- Action History -->
          <div class="section-premium overflow-visible">
            <div class="px-4 py-3 flex justify-between items-center rounded-t-lg">
              <h2 class="text-title font-bold text-gray-800">Action History</h2>
              <div class="flex items-center gap-3">
                <label class="flex items-center gap-1.5 cursor-pointer select-none">
                  <span class="text-gray-600 label">Compact</span>
                  <button
                    type="button"
                    role="switch"
                    :aria-checked="compactActionHistory"
                    class="relative inline-flex h-4 w-8 items-center rounded-full transition-colors focus:outline-none"
                    :class="compactActionHistory ? 'bg-brand-primary' : 'bg-gray-200'"
                    @click="compactActionHistory = !compactActionHistory"
                  >
                    <span
                      class="inline-block h-3 w-3 transform rounded-full bg-white transition-transform shadow-sm"
                      :class="compactActionHistory ? 'translate-x-[18px]' : 'translate-x-0.5'"
                    />
                  </button>
                </label>
                <button
                  class="p-1 -mr-1 hover:bg-gray-100 rounded-lg cursor-pointer transition-colors"
                  @click="expandedSections.actionHistory = !expandedSections.actionHistory"
                >
                  <ChevronIcon :expanded="expandedSections.actionHistory" />
                </button>
              </div>
            </div>
            <div v-if="expandedSections.actionHistory" class="border-t border-gray-200 p-4 bg-gray-50 rounded-b-lg">
              <ActionHistory @undo="showUndoConfirmation" @clear-all="handleClearAll" />
            </div>
          </div>

          <!-- Available Actions -->
          <div class="section-premium overflow-visible">
            <div class="px-4 py-3 flex justify-between items-center rounded-t-lg">
              <h2 class="text-title font-bold text-gray-800">Available Actions</h2>
              <button
                class="p-1 -mr-1 hover:bg-gray-100 rounded-lg cursor-pointer transition-colors"
                @click="expandedSections.availableActions = !expandedSections.availableActions"
              >
                <ChevronIcon :expanded="expandedSections.availableActions" />
              </button>
            </div>
            <div v-if="expandedSections.availableActions" class="border-t border-gray-200 p-4 bg-gray-50 rounded-b-lg">
              <AvailableActions @refresh-backup="handleRefreshReconcile" />
            </div>
          </div>
        </div>
      </div>

      <!-- The Auto Planner's three screens; each has Your setup where its settings used to be. -->
      <div v-if="plannerTab === 'automatic' && (playerId || fileOnlySave) && !loading" class="mt-4 space-y-4">
        <!-- A save file loaded with no account on screen: said once, over the instant answer (DRAFT words, lib/saveScrub.ts). -->
        <p v-if="fileOnlySave" class="max-w-4xl mx-auto text-body font-bold text-violet-900" data-testid="no-account-line">
          {{ NO_ACCOUNT_LINE }}
        </p>
        <!-- A search running on another Auto Planner screen: this one greyed out under a line saying
             which, with Stop on the progress bar above. Fastest route greys only its panel, below its
             depth cards (FastestRoute.vue). -->
        <div
          :class="
            blockedBy && autoView !== 'fastest' ? 'opacity-40 pointer-events-none select-none space-y-4' : 'space-y-4'
          "
          :inert="blockedBy && autoView !== 'fastest' ? true : undefined"
        >
          <template v-if="autoView === 'classic'">
            <h1 class="sr-only">{{ NAMES.classic }}</h1>
            <p class="max-w-4xl mx-auto text-body text-slate-600">
              {{ CHAIN_FINDER_WORDS.autoPlannerIntro(fastestName(chainSearchStore.finalTE), NAMES.byDate) }}
            </p>
            <!-- This account's starting-TE override, when it is on (TeOverrideBanner.vue): said above the planner too, as on
                 the other screens. -->
            <TeOverrideBanner class="max-w-4xl mx-auto" />
            <AutomaticPlanner />
          </template>
          <!-- One screen, two depths: the "How thorough" cards are on it (FastestRoute.vue). -->
          <FastestRoute
            v-else-if="autoView === 'fastest'"
            :player-id="playerId"
            :depth="fastestDepth"
            :locked-to="activeScreen"
            :blocked-by="blockedBy"
            @update:depth="onDepth"
            @goal="onInsaneGoal"
            @by-date="goAuto('by-date')"
          />
          <ByDateScreen v-else :player-id="playerId" @goal="onInsaneGoal" />
        </div>
      </div>

      <div v-else-if="plannerTab === 'leaderboard'" class="max-w-6xl mx-auto mt-6">
        <!-- Reads the collector directly; the Worker serves the same data as its own page. `use`
             drops a chain into the Auto Planner, which is the only way a number from someone
             else's account becomes a claim about yours. The player id only picks which of this
             browser's owner codes asks for "my" runs; it is hashed locally and never sent. -->
        <LeaderboardPanel :player-id="playerId" @use="useLeaderboardChain" />
      </div>

      <!-- My Runs (15 Oct 2026; was Compare's My plans): your runs on the board (hidden ones too), saved on this
           computer, and not sent yet. Use and a saved entry's Open go to the Auto Planner, as Compare's Use does. -->
      <div v-else-if="plannerTab === 'myruns'" class="max-w-6xl mx-auto mt-6">
        <MyRunsView
          :player-id="playerId"
          :loading="loading"
          @use="useLeaderboardChain"
          @open="openFromMyRuns"
          @fresh="loadFreshSave"
          @recalc="recalcFromMyRuns"
          @setup="setUpAgainForMyRuns"
        />
      </div>

      <!-- Science: how the planner works (its default page), what the collected runs still can't tell
           us, and a way to send a sweep in. The last two are the Chain Explorer's sections, moved here
           from its page (it renders just them). -->
      <div v-else-if="plannerTab === 'science'" class="max-w-6xl mx-auto mt-6 space-y-4">
        <!-- How it works: the searches, the instant answer and how both were checked (a page of its own). -->
        <HowItWorks v-if="scienceView === 'how'" />
        <!-- When should I start? (StartTimeCard.vue): moved here from the top of Fastest (Allan, 14 Oct:
             too many boxes there). A result's "Check start times for this route" opens it on that route. -->
        <StartTimeCard v-else-if="scienceView === 'start'" />
        <div v-else>
          <h1 class="text-headline font-black text-slate-900">Help check the planner</h1>
          <p class="text-body text-slate-600 max-w-3xl">
            <template v-if="scienceView === 'check'">
              These are the runs the Leaderboard still needs. Run one on your account and it fills a gap.
            </template>
            <template v-else>A sweep sent in here fills a gap listed under {{ NAMES.check }}, the same as a run started there.</template>
            <!-- The cross-links went (fluff review 2, 5 Nov 2026, Sc10): How it works is the tab beside this one. -->
          </p>
        </div>
        <ChainExplorer v-if="scienceView === 'check' || scienceView === 'submit'" part="science" embedded :science-view="scienceView" :te-now="saveTE" :final-te="chainSearchStore.finalTE" :inventory="saveArtifacts" :gear-coverage="gearCoverage" :workers="chainSearchStore.workerBudget" :threads="chainSearchStore.machineThreads" @run-sweep="openSweep" @run-by-date="openByDate" />
      </div>

      <!-- Your setup, floating, on every Auto Planner screen: the gear opens it; workers adjust folded. On Single run it
           sits above Joo's fixed bar of totals (measured: it wraps on a phone and folds), not over it. -->
      <SetupDock
        v-if="plannerTab === 'automatic' && playerId && !loading"
        :screen="autoView"
        :bottom-offset="singleRunBarRoom"
        @height="setupPillHeight = $event"
      />
      <!-- And on My Runs (17 Oct 2026), which has no setup box: Fastest's setup, its hours under the button. -->
      <SetupDock
        v-else-if="plannerTab === 'myruns' && playerId && !loading"
        screen="fastest"
        :summary="setupSummary(chainSearchStore.availability, chainSearchStore.timeOff, chainSearchStore.noPrestige)"
        @height="setupPillHeight = $event"
      />

      <!-- The undo, clear-all and unsaved-changes confirmations: Joo's shared state (usePlanDialogs, PR 731), our
           wording for the unsaved-changes one (so not his PlannerDialogs, which carries the older wording). -->
      <!-- Undo Confirmation Dialog -->
      <UndoConfirmationDialog
        v-if="dialogs.state.undoAction"
        :action="dialogs.state.undoAction"
        :dependents-a="dialogs.state.undoDependentsA"
        :dependents-b="dialogs.state.undoDependentsB"
        @confirm="dialogs.executeUndo"
        @cancel="dialogs.cancelUndo"
      />

      <!-- Clear All Confirmation Dialog -->
      <ConfirmationDialog
        v-if="dialogs.state.showClearAllConfirmation"
        title="Clear All Actions"
        message="Are you sure you want to clear all actions? This cannot be undone."
        confirm-label="Clear All"
        @confirm="dialogs.executeClearAll"
        @cancel="dialogs.state.showClearAllConfirmation = false"
      />

      <!-- Unsaved Changes Protection Dialog -->
      <ConfirmationDialog
        v-if="dialogs.state.showUnsavedConfirm"
        title="Unsaved Changes"
        message="You have unsaved changes in your current plan. If you continue, they will be lost. Press Cancel to go back and save them first."
        confirm-label="Continue Without Saving"
        variant="danger"
        @confirm="
          dialogs.state.showUnsavedConfirm = false;
          dialogs.state.pendingAction?.();
        "
        @cancel="
          dialogs.state.showUnsavedConfirm = false;
          dialogs.state.pendingAction = null;
        "
      />

      <!-- Plan Selection Dialog (for Reconcile) -->
      <PlanSelectionDialog
        v-if="showReconcileLibraryModal"
        @select="handleLibraryReconcile"
        @cancel="showReconcileLibraryModal = false"
      />

      <!-- Artifact Set Selection Dialog -->
      <div v-if="showArtifactSetConfirm" class="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
        <div
          class="bg-white rounded-2xl shadow-2xl max-w-sm w-full overflow-hidden animate-in fade-in zoom-in-95 duration-200"
        >
          <div class="px-6 py-5 border-b border-slate-100">
            <h3 class="text-title font-bold text-slate-800">Current Artifact Set</h3>
            <p class="mt-2 text-body text-slate-600">Which artifact set do you currently have equipped in game?</p>
          </div>
          <div class="px-6 py-4 bg-slate-50 flex justify-end gap-3 rounded-b-2xl">
            <button
              class="px-4 py-2 text-body font-bold text-white bg-indigo-600 rounded-lg hover:bg-indigo-700 transition-colors shadow-sm"
              @click="handleArtifactSetSelection('elr')"
            >
              Delivery Rate Set
            </button>
            <button
              class="px-4 py-2 text-body font-bold text-white bg-indigo-600 rounded-lg hover:bg-indigo-700 transition-colors shadow-sm"
              @click="handleArtifactSetSelection('earnings')"
            >
              Earnings Set
            </button>
          </div>
        </div>
      </div>

      <!-- Continuity Check Dialog -->
      <ContinuityDialog />

      <WarningDialog />

      <RecalculationOverlay />

      <LoadingOverlay
        :show="loading"
        title="One Moment..."
        message="Fetching your data and crunching the numbers to set up your plan..."
      />

      <PlanFinalSummary
        v-if="manualShown"
        @update:collapsed="isFooterCollapsed = $event"
        @save-plan="saveCurrentPlan"
        @save-plan-as="savePlanAs"
      />
      <FloatingStats v-if="manualShown" />
      <FloatingNotes v-if="manualShown" />
      <!-- The event waits' "Waited ... until the start of ..." note (Joo's, PR 731). -->
      <PlannerToast />

      </main>

      <!-- On every screen, at the end of the page (a plain link, so it shows on phones too). -->
      <footer class="pt-8 text-center text-small text-slate-600" data-testid="site-footer">
        <a
          href="./about.html"
          class="inline-flex items-center min-h-[44px] px-3 underline decoration-dotted underline-offset-2 hover:text-slate-800"
          data-testid="about-link"
          >About and privacy</a
        >{{ ' ' }}<span aria-hidden="true">·</span>{{ ' ' }}<!-- The first-visit tour again (spec-firsttour): from step 1, or
        step 2 with a save in; Remind me later starts unticked. Not while a search runs (the tour never shows then). --><button
          type="button"
          class="inline-flex min-h-[44px] items-center px-3 underline decoration-dotted underline-offset-2 hover:text-slate-800 disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 rounded"
          :disabled="myRunsRunning"
          data-testid="tour-replay"
          @click="askTourReplay()"
        >
          {{ FOOTER_QUICK_TOUR }}
        </button
        >{{ ' ' }}<span aria-hidden="true">·</span>{{ ' ' }}<!-- The longer tour too, from any page (17 Nov 2026; More and About keep theirs). --><button
          type="button"
          class="inline-flex min-h-[44px] items-center px-3 underline decoration-dotted underline-offset-2 hover:text-slate-800 disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 rounded"
          :disabled="myRunsRunning"
          data-testid="tour-full-footer"
          @click="askFullTour()"
        >
          {{ FOOTER_FULL_TOUR }}
        </button>
      </footer>

      <!-- The first-visit tour (spec-firsttour, 8 Nov 2026; v2 spec-firsttour2, 9 Nov 2026): a welcome box for a new
           visitor (Take the tour / Skip / Load my save), then a slideshow of pictures, in a modal; it waits behind the
           consent box, the update banners, other dialogs, Setup and a running search. -->
      <TourModal
        :has-account="!!playerId"
        :has-save-file="fileOnlySave"
        :running="myRunsRunning"
        :egg-beta-active="eggBetaActive"
        :loading="loading"
        :new-visitor="tourNewVisitor"
      />
    </div>
  </div>
</template>

<script setup lang="ts">
import { usePlanDialogs } from 'lib/planners/composables/usePlanDialogs';
import { usePlanSaving } from 'lib/planners/composables/usePlanSaving';
import { formatMoment } from '@/lib/clock';
import { FIRST_VISIT_WORDS } from '@/lib/firstVisitWords';
import { isNewVisitor } from '@/lib/firstTour';
import TourModal from '@/components/TourModal.vue';
import { useMinuteClock } from '@/composables/useMinuteClock';
import { askFullTour, askTourReplay } from '@/composables/useFirstTour';
import { FOOTER_FULL_TOUR, FOOTER_QUICK_TOUR } from '@/lib/firstTourWords';
import { ref, computed, nextTick, onMounted, onUnmounted, watch, watchEffect, h, defineAsyncComponent, type FunctionalComponent } from 'vue';
import {
  firstLoadRoute,
  LAST_ROUTE_KEY,
  NAMES,
  canonicalUrl,
  fastestName,
  hashFor,
  firstVisitShows,
  openingRoute,
  routeFromLocation,
  topTabOf,
  type AutoView,
  type ChainView,
  type Depth,
  type ScienceView,
  type Section,
  type SiteRoute,
  type TopTab,
} from '@/lib/siteNav';
import { smartRunName } from '@/lib/stageWords';
import { CHAIN_FINDER_WORDS } from '@/lib/chainFinderWords';
import GoalSwitch from '@/components/auto/GoalSwitch.vue';
import { storeToRefs } from 'pinia';
import { getSavedPlayerID, savePlayerID, resolveColleggtibleContracts } from 'lib';
import { noteServerSave } from '@/lib/serverSave';
import { errorAfterSaveLoaded, LATEST_SAVE_FAILED, requestSave, SaveLoadError, SAVE_UNREACHABLE } from '@/lib/saveLoad';
import { saveInHandFor } from '@/lib/saveInHand';
import { isRawError, plainError } from '@/lib/plainError';
import ThePlayerIdForm from 'ui/components/PlayerIdForm.vue';
import { useInitialStateStore } from '@/stores/initialState';
import { offerStartTimes } from '@/lib/onVirtue';
import { backupSecondsOf, saveTEOf } from '@/lib/saveFreshness';
import { plannerStartTEOf } from '@/lib/teOverrideAccount';
import { needsSaveSetUp } from '@/search/saveStart';
import { useActionsStore } from '@/stores/actions';
import { usePlanStore } from '@/stores/plan';
import { useUIStore } from '@/stores/ui';
import { useFuelTankStore } from '@/stores/fuelTank';
import { useTruthEggsStore } from '@/stores/truthEggs';
import { useEventsStore } from 'lib/planners/stores/events';

import { useNotesStore } from 'lib/planners/stores/notes';
import CustomEggWatcher from 'ui/components/planners/CustomEggWatcher.vue';
import ActionHistory from '@/components/ActionHistory.vue';
import AvailableActions from '@/components/AvailableActions.vue';
import PlanFinalSummary from 'ui/components/planners/PlanFinalSummary.vue';
import ContinuityDialog from '@/components/ContinuityDialog.vue';
import ConfirmationDialog from 'ui/components/planners/ConfirmationDialog.vue';
import UndoConfirmationDialog from 'ui/components/planners/UndoConfirmationDialog.vue';
import FloatingStats from 'ui/components/planners/FloatingStats.vue';
import FloatingNotes from 'ui/components/planners/FloatingNotes.vue';
import PlannerToast from 'ui/components/planners/PlannerToast.vue';
import WarningDialog from 'ui/components/planners/WarningDialog.vue';
import RecalculationOverlay from 'ui/components/planners/RecalculationOverlay.vue';
import LoadingOverlay from 'ui/components/planners/LoadingOverlay.vue';
import PlanLibrary from 'ui/components/planners/PlanLibrary.vue';
import AutoPlanImportDialog from '@/components/AutoPlanImportDialog.vue';
import { useAutoPlanImport } from '@/composables/useAutoPlanImport';
import PlanSelectionDialog from 'ui/components/planners/PlanSelectionDialog.vue';
import { useChainSearchStore } from '@/stores/chainSearch';
import { usePrefsStore } from '@/stores/prefs';
import { allowForVisit, useTabPrefs } from '@/composables/useTabPrefs';
import { useMyRunsShown } from '@/composables/useMyRunsShown';
import { myRunsTab } from '@/lib/myRunsShown';
import { safeAsyncComponent } from 'lib/planners/import';
import RunProgressBar from '@/components/auto/RunProgressBar.vue';
import ResumeBanner from '@/components/auto/ResumeBanner.vue';
import { scrollToRun } from '@/lib/runAnchor';
import { runScreenOf, type SearchScreen } from '@/lib/runScreen';
import { usePlanStartForm } from '@/composables/usePlanStartForm';
import { useTablePrefetch } from '@/composables/useTablePrefetch';
import { pillPageRoom, useBottomBarRoom } from '@/composables/useBottomBarRoom';
import { useGearCoverage } from '@/composables/useGearCoverage';
import SiteTabs from '@/components/SiteTabs.vue';
import SiteHomeMenu from '@/components/layout/SiteHomeMenu.vue';
import GoalHelp from '@/components/layout/GoalHelp.vue';
import { BYDATE_LINE, fastestLine } from '@/lib/layoutWords';
import StudyBox from '@/components/StudyBox.vue';
import InstantWaitLine from '@/components/InstantWaitLine.vue';
import SaveLine from '@/components/layout/SaveLine.vue';
import { formatClockTime } from '@/lib/timeStyleWords';
import { useOverrideSync } from '@/composables/useOverrideSync';
import { installTrackerSync } from '@/composables/useTrackerSync';
import TeOverrideBanner from '@/components/auto/TeOverrideBanner.vue';
import SetupDock from '@/components/auto/SetupDock.vue';
import RunAnnouncer from '@/components/auto/RunAnnouncer.vue';
import { setupSummary } from '@/lib/nowWords';
import { useStartTimesStore } from '@/stores/startTimes';
import { revealRunTab, selectSearchTab } from '@/lib/searchTab';
import { choiceForEffort, openOn } from '@/lib/searchOption';
import { presetByDate } from '@/lib/byDateForm';
import { rememberedChainGoal } from '@/lib/autoScreen';
import type { MyRunsOpen } from '@/lib/myRunsDashboard';
import { fastOpen, needsFreshSave, type RecalcRequest } from '@/lib/recalc';
import { useStrongerStore } from '@/stores/stronger';
import type { SweepRequest } from '@/search/sweepRequest';
import { virtueInventory } from '@/search/csv';
import type { ByDateRequest } from '@/search/byDateRequest';
import { hashID, saveMetadata, loadMetadata } from '@/lib/storage/db';
import { useEventWaits } from 'lib/planners/composables/usePlannerEventWaits';
import EventEdgeWaitCard from 'ui/components/planners/actions/EventEdgeWaitCard.vue';
import { formatDuration } from 'lib/planners/format';
import { usePersistence } from 'lib/planners/composables/usePersistence';
import { compactActionHistory } from 'lib/planners/composables/useCompactActionHistory';
import { computeSnapshot } from 'lib/planners/engine/compute';
import NewVersionBanner from '@/components/NewVersionBanner.vue';
import PlannedUpdateNotice from '@/components/PlannedUpdateNotice.vue';
import { storageBlocked } from '@/lib/storageGuard';
import { installRecoveryLeaveGuard } from '@/lib/pinRecoveryGuard';
import { STORAGE_WRITE_FAILED_WORDS, storageWriteFailed } from '@/lib/storageWrites';
import { forgetLinkPlayerId, linkPlayerId } from '@/lib/urlPlayerId';
import IntegrityAlert from '@/components/auto/IntegrityAlert.vue';
import BigBoxConfirm from '@/components/auto/BigBoxConfirm.vue';
import SaveFileBar from '@/components/auto/SaveFileBar.vue';
import { isPlaceholderId, NO_ACCOUNT_LINE } from '@/lib/saveScrub';
import { idInputUpperCase, idPasteUpperCase, upperCaseIdPrefix } from '@/lib/playerIdEntry';
import { getSimulationContext, createBaseEngineState } from 'lib/planners/engine/adapter';
import type { Action, VirtueEgg } from '@/types';
import { setConsentAccount } from '@/composables/useConsent';
import { getArtifactLoadoutFromBackup } from '@/lib/artifacts';
import { detectArtifactSet } from '@/lib/artifacts/detectSet';
import {
  initStartFromScratch,
  initPlanFuture,
  initContinueCurrent,
  initReconcile,
  refreshReconcile,
  loadAndSyncBackup,
  captureReconciliationTargets,
  catchUpFarmState,
} from '@/lib/modes';

/** The browser refused site storage, so this visit runs on memory (lib/storageGuard.ts). Fixed for the visit. */
const storageIsBlocked = storageBlocked();
/** A storage write failed and that key hasn't been written since (lib/storageWrites.ts). Not with storage blocked:
 *  that has its own line. */
const storageWontSave = computed(() => storageWriteFailed.value && !storageIsBlocked);

// The big tab panels load on first use: each sits behind a v-if (a tab, a loaded backup, or
// `?insane=1`), and together they were a large share of the planner's first download that nobody
// sees until they pick a tab. safeAsyncComponent retries and offers a reload if a deploy replaced
// the files this tab was built against. My Runs and the Science screens too (29 Nov 2026 review):
// MyRunsView also brings LeaderboardPanel, which kept that one in the first download.
const AutomaticPlanner = safeAsyncComponent(() => import('@/components/auto/AutomaticPlanner.vue'));
const FastestRoute = safeAsyncComponent(() => import('@/components/auto/FastestRoute.vue'));
const ByDateScreen = safeAsyncComponent(() => import('@/components/auto/ByDateScreen.vue'));
const LeaderboardPanel = safeAsyncComponent(() => import('@/components/auto/LeaderboardPanel.vue'));
const ChainExplorer = safeAsyncComponent(() => import('@/explorer/ChainExplorer.vue'));
const MyRunsView = safeAsyncComponent(() => import('@/components/MyRunsView.vue'));
const SweepRunner = safeAsyncComponent(() => import('@/components/science/SweepRunner.vue'));
const HowItWorks = safeAsyncComponent(() => import('@/components/science/HowItWorks.vue'));
const StartTimeCard = safeAsyncComponent(() => import('@/components/auto/StartTimeCard.vue'));

// Dev server only (localhost or a LAN IP hitting the Vite dev server) - never in a production build.
const isDev = import.meta.env.DEV;

// A link's `?playerId=` was read and taken out of the address before the app started (lib/urlPlayerId.ts).
const playerId = ref(linkPlayerId() || getSavedPlayerID() || '');
// Never the stand-in ID a downloaded save carries (lib/saveScrub.ts): that is no account.
if (isPlaceholderId(playerId.value)) playerId.value = [getSavedPlayerID()].find(id => id && !isPlaceholderId(id)) || '';

// The Update button's cache-buster (PlanFinalSummary.vue) has done its job once the page is here;
// left in, it rode along in every link copied afterwards.
if (new URLSearchParams(window.location.search).has('_hardReload')) {
  const url = new URL(window.location.href);
  url.searchParams.delete('_hardReload');
  window.history.replaceState(window.history.state, '', url.toString());
}

const chainSearchStore = useChainSearchStore();
const strongerStore = useStrongerStore();

/** Take a chain off the board into the Auto Planner. It is someone else's ANSWER, not a result
 *  for this account -- their artifacts and starting TE produced it -- so this loads the shape and
 *  leaves the pricing to a run here. */
function useLeaderboardChain(chain: number[]): void {
  pinnedRoute = null;
  chainSearchStore.applyChain(chain, false);
  uiStore.autoView = 'classic';
  plannerTab.value = 'automatic';
}
/** My Runs' Open on a saved run or answer: its screen, showing what Open just put there. Like Use, without
 *  the tab click's fresh save (that would set the planner up again under the opened entry). */
function openFromMyRuns(to: MyRunsOpen): void {
  pinnedRoute = null;
  // A Next step's own setup (lib/myRunsDashboard.ts): the target, the level, the search tab and By a date's
  // deadline (taken by DeadlinePanel when it mounts, lib/byDateForm.ts). Never under a running search, which
  // owns them: the screen then opens as it is.
  if (!searchActive.value) {
    if (to.target != null) chainSearchStore.finalTE = to.target;
    if (to.level) strongerStore.level = to.level;
    if (to.byDate) presetByDate(to.byDate);
    if (to.tab) selectSearchTab(to.auto === 'by-date' ? 'by-date' : 'fastest', to.tab);
    // The search panel opens on it rather than on the option remembered there (SearchPanel.vue).
    if (to.level || to.tab)
      openOn(
        to.auto === 'by-date' ? 'by-date' : 'fastest',
        to.tab === 'exhaustive' ? { option: 'custom', veryHigh: false } : choiceForEffort(to.level ?? 'quick')
      );
  }
  uiStore.autoView = to.auto;
  if (to.depth) uiStore.fastestDepth = to.depth;
  plannerTab.value = 'automatic';
}
/**
 * My Runs' "Run Fast" (lib/recalc.ts; "Recalculate", which ran Check exactly, until 23 Oct 2026): a fresh save first
 * when the loaded one is 6 hours old or more (the same path as entering the Auto Planner; stops on its reason), then
 * the goal's screen with the Stronger check panel on Fast. Nothing starts: the player presses Find. Under a running
 * search the screen only opens, as Open does.
 */
async function recalcFromMyRuns(req: RecalcRequest): Promise<void> {
  if (searchActive.value) {
    openFromMyRuns(req.open);
    return;
  }
  if (needsFreshSave(backupSecondsOf(initialStateStore.rawBackup), Date.now() / 1000)) {
    const why = await prepareAutoPlanner();
    if (why) {
      error.value = why;
      return;
    }
  }
  openFromMyRuns(fastOpen(req.open));
}
const initialStateStore = useInitialStateStore();
// The Auto Planner's start and timezone, restored and defaulted before any screen or chunk loads.
usePlanStartForm();
// Precompute: the instant answer's tables fetched in the background once a save is loaded.
useTablePrefetch();
// The starting-TE override saved online: read when the account is set up (composables/useOverrideSync.ts).
useOverrideSync();
// The Build-up tracker's ticks and kept plan saved online: the same read pass, and pagehide (composables/useTrackerSync.ts).
installTrackerSync();
const actionsStore = useActionsStore();
const uiStore = useUIStore();
/** A save file loaded with no account on screen (SaveFileBar under the ID box): the Auto Planner shows it, Fastest only. */
const fileOnlySave = computed(() => !playerId.value && !!uiStore.runSaveLoaded?.noAccount);
/** Its Fastest screen, where the instant answer is (no fetch: `goTo` leaves a save the player picked alone). */
function onNoAccountSave(): void {
  if (!playerId.value) goAuto('fastest', 'smart');
}
const { plannerTab, isHeaderCollapsed, isFooterCollapsed, loading, error } = storeToRefs(uiStore);
/** The floating Setup pill shows (the two SetupDock mounts below): the page keeps room under its content for it. */
const setupDockShown = computed(
  () => (plannerTab.value === 'automatic' || plannerTab.value === 'myruns') && !!playerId.value && !loading.value
);
/**
 * A screen shows its own h1 (its title): every Auto Planner screen once the save is in, My Runs, Science's three
 * pages, the Leaderboard, and Manual with an account. Until then the header's title is the page's h1.
 */
const screenHasH1 = computed(
  () =>
    (plannerTab.value === 'automatic' && (!!playerId.value || fileOnlySave.value) && !loading.value) ||
    plannerTab.value === 'myruns' ||
    plannerTab.value === 'science' ||
    plannerTab.value === 'leaderboard' ||
    (plannerTab.value === 'manual' && !!playerId.value)
);
/** The pill's 1rem from the bottom, its height (56 px on a phone, about 45 px from sm up) and a margin, plus the safe area. */
const SETUP_DOCK_CLEARANCE = 'calc(env(safe-area-inset-bottom, 0px) + 6rem)';
/** Below 320 px the pill wraps its workers to a second row (SetupDock.vue, ux32-b): 3rem more room, else none. */
const NARROW_PILL_ROOM = 'clamp(0px, (320px - 100vw) * 1000, 3rem)';

/**
 * Which tab is open, and its address (lib/siteNav.ts). The address follows every change, so a
 * reload or a copied link opens the same screen; old `?insane=1` / `#deadline` links are read once
 * and rewritten to the new address.
 */
// Joo's ?tab=chain-finder lands on Chain Finder's remembered goal (lib/autoScreen.ts, the store's chainView).
const initialRoute = routeFromLocation(window.location.search, window.location.hash, { view: uiStore.chainView, depth: uiStore.fastestDepth });
const { autoView, fastestDepth, compareView, scienceView } = storeToRefs(uiStore);
/** Single run's fixed bar of totals (ChainSummaryBar.vue) and its fold tab, px: the Setup pill sits above them. */
const singleRunBarRoom = useBottomBarRoom(computed(() => setupDockShown.value && plannerTab.value === 'automatic' && autoView.value === 'classic'));
/** The room under the page for the pill; on Single run the bar's room on top, as the pill sits above the bar. */
const pageBottomRoom = computed(() =>
  singleRunBarRoom.value
    ? `calc(env(safe-area-inset-bottom, 0px) + 6rem + ${NARROW_PILL_ROOM} + ${singleRunBarRoom.value}px)`
    : `calc(${SETUP_DOCK_CLEARANCE} + ${NARROW_PILL_ROOM})`
);
/** The pill's height as measured (SetupDock emits it; 0 until then): taller than one row on My Runs with a long summary
 *  or during a search when its workers wrap, so the room follows it (Jordan, 12 Nov 2026: no control the pill covers
 *  for good). Never less than pageBottomRoom. */
const setupPillHeight = ref(0);
const pageRoom = computed(() => pillPageRoom(pageBottomRoom.value, setupPillHeight.value, singleRunBarRoom.value));
/** The same room as the page's scroll padding at the bottom while the pill shows: whatever the browser or the planner
 *  scrolls into view (Tab to a button, Find in page, a scrollIntoView) stops above the pill, not under it. */
watchEffect(() => {
  if (typeof document === 'undefined') return;
  document.documentElement.style.scrollPaddingBottom = setupDockShown.value ? pageRoom.value : '';
});
/** This browser's memory of the last tab (lib/siteNav.ts LAST_ROUTE_KEY): read once, written on every change. */
function readLastRoute(): string | null {
  try {
    return localStorage.getItem(LAST_ROUTE_KEY);
  } catch {
    return null;
  }
}
/**
 * The tab the page opens on, and whether this is a new player (lib/siteNav.ts openingRoute): the address
 * wins, then the last tab this browser remembers; with neither, Chain Finder on the goal the player used last
 * (`chainGoal`), else By a date with Egg Day (spec-startchain2, Jordan 12 Nov 2026 late): at once for a saved player
 * ID, and for a new player (no saved ID) when their first save loads (submitPlayerId).
 */
/** The first-visit tour starts by itself for a new visitor only (lib/firstTour.ts): no saved player ID and no remembered
 *  tab when the page loaded. */
const tourNewVisitor = isNewVisitor({ savedPlayerId: getSavedPlayerID(), lastRoute: readLastRoute() });
/** Chain Finder's goal the player picked last (lib/autoScreen.ts), read before the stores write it: where a first load
 *  lands. */
const chainGoal = rememberedChainGoal();
/** The player ID saved in this browser, when it is an account: the stand-in from a downloaded save is none (playerId
 *  above drops it too), so it would land on a Chain Finder with nothing to show. */
function savedRealPlayerId(): string {
  const id = getSavedPlayerID();
  return id && !isPlaceholderId(id) ? id : '';
}
const opening = openingRoute({ fromUrl: initialRoute, stored: readLastRoute(), savedPlayerId: savedRealPlayerId(), goal: chainGoal });
let newPlayerLanding = opening.newPlayer;
/**
 * First visit (spec-fluff3-chrome; lib/siteNav.ts firstVisitShows): the Manual Planner counts as asked for once a tab
 * came from the address or the browser's memory, or any route to it is applied later (the first-visit link is
 * `#/manual`). Until then, with no account and no save file, the page shows what the planner does instead of Joo's
 * empty Manual Planner; his components are untouched, only not shown.
 */
const manualAsked = ref(opening.route !== null);
const firstVisit = computed(() =>
  firstVisitShows({
    hasAccount: !!playerId.value,
    hasSaveFile: fileOnlySave.value,
    tab: plannerTab.value,
    manualAsked: manualAsked.value,
  })
);
/** The Manual Planner's pieces in this wrapper (cards, toggles, history and actions, the totals bar, the bubbles). */
const manualShown = computed(() => plannerTab.value === 'manual' && !firstVisit.value);

function currentRoute(): SiteRoute {
  const section: Section =
    plannerTab.value === 'automatic'
      ? 'auto'
      : plannerTab.value === 'leaderboard'
        ? 'compare'
        : plannerTab.value === 'myruns'
          ? 'myruns'
          : plannerTab.value === 'science'
            ? 'science'
            : 'manual';
  return {
    section,
    auto: autoView.value,
    depth: fastestDepth.value,
    compare: compareView.value,
    science: scienceView.value,
  };
}

function applyRoute(r: SiteRoute): void {
  if (r.section === 'manual') manualAsked.value = true;
  // Only an address to the Auto Planner names its screen; one to another tab leaves the remembered one (lib/autoScreen.ts).
  if (r.section === 'auto') {
    autoView.value = r.auto;
    fastestDepth.value = r.depth;
  }
  if (r.compare) compareView.value = r.compare;
  if (r.science) scienceView.value = r.science;
  plannerTab.value =
    r.section === 'auto'
      ? 'automatic'
      : r.section === 'compare'
        ? 'leaderboard'
        : r.section === 'myruns'
          ? 'myruns'
          : r.section === 'science'
            ? 'science'
            : 'manual';
}

if (initialRoute) {
  applyRoute(initialRoute);
  window.history.replaceState(null, '', canonicalUrl(window.location.href, initialRoute));
} else if (opening.route) {
  if (opening.eggDay) presetByDate({ eggDay: true });
  applyRoute(opening.route);
  window.history.replaceState(null, '', hashFor(opening.route));
}

// The address follows the tabs. Replaced, not pushed: Back leaves the site rather than stepping
// through every tab clicked on the way.
watch(
  () => hashFor(currentRoute()),
  hash => {
    if (window.location.hash !== hash) window.history.replaceState(null, '', hash);
    try {
      localStorage.setItem(LAST_ROUTE_KEY, hash);
    } catch {
      // a convenience, not a reason to fail
    }
  }
);
// A link inside the page (or an edited address) to another tab. Plain `#anchors` are not routes.
function onHashChange(): void {
  const r = routeFromLocation('', window.location.hash);
  if (!r) return;
  // Only the section the link names changes: a link to #/compare must not reset the Auto Planner's
  // screen and depth to their defaults (review, 30 Sept), or the other way round.
  const here = currentRoute();
  if (r.section === 'auto') goTo({ ...here, section: 'auto', auto: r.auto, depth: r.depth });
  else if (r.section === 'compare') goTo({ ...here, section: 'compare', compare: r.compare });
  else if (r.section === 'science') goTo({ ...here, section: 'science', science: r.science });
  else goTo({ ...here, section: r.section });
}
onMounted(() => window.addEventListener('hashchange', onHashChange));
// A PIN recovery code not yet saved is lost by a reload or a closed tab: ask first (lib/pinRecoveryGuard.ts).
installRecoveryLeaveGuard();
onUnmounted(() => window.removeEventListener('hashchange', onHashChange));

/**
 * The search screen a running search belongs to. The searches share one store, so while one runs
 * the other search screens are locked: Smart search's panel would otherwise show a full sweep's
 * progress as its own. Classic, Manual and Compare stay open, as the other tabs always did.
 */
function searchScreenOf(r: SiteRoute): SearchScreen | null {
  if (r.section !== 'auto' || r.auto === 'classic') return null;
  return r.auto === 'by-date' ? 'by-date' : r.depth;
}
const runningScreen = ref<SearchScreen | null>(null);
/** A search going, counting the gaps between a Full sweep queue's chains (saving one, starting the
 *  next): without them the lock dropped between chains and another screen could take the run over. */
const searchActive = computed(() => chainSearchStore.busy || chainSearchStore.sweepQueue.at >= 0);
watch(searchActive, active => {
  runningScreen.value = active ? (searchScreenOf(currentRoute()) ?? runningScreen.value) : null;
});
// Once the run says what it is, its screen is that kind's (runScreenOf), so the gaps between a queue's
// chains stay with it too.
watch(
  () => chainSearchStore.runProgress?.kind,
  kind => {
    // Not a sweep started from Science: Show it goes back to its window there (showRun).
    const science = uiStore.scienceRun && uiStore.scienceRun.phase !== 'done';
    if (searchActive.value && kind && kind !== 'start-times' && !science) runningScreen.value = kind;
  }
);

/**
 * The screen the running search belongs to, for the progress bar: the one it was started from, or,
 * for a run that started elsewhere (a carry-on from another screen), the one its kind lives on.
 */
const runScreen = computed<SearchScreen | null>(() =>
  runScreenOf(chainSearchStore.runProgress?.kind, runningScreen.value, fastestDepth.value)
);
/** The screen a search is going on: the run's own, or between a queue's chains (no run for a moment)
 *  the one the queue was started from. */
const activeScreen = computed<SearchScreen | null>(() => runScreen.value ?? runningScreen.value);
/** The screen shown now, in the same terms. */
const screenHere = computed<SearchScreen | 'classic'>(() =>
  autoView.value === 'classic' ? 'classic' : autoView.value === 'by-date' ? 'by-date' : fastestDepth.value
);
function screenName(s: SearchScreen | 'classic'): string {
  if (s === 'classic' || s === 'by-date') return s === 'classic' ? NAMES.classic : NAMES.byDate;
  // "Fastest to 490 TE (Simple)": By a date has a Simple and an Advanced too.
  return `${fastestName(chainSearchStore.finalTE)} (${s === 'full' ? NAMES.full : smartRunName(chainSearchStore.effort)})`;
}
/** The running search's name when this Auto Planner screen isn't where it runs, else ''. */
/** Fastest's two searches are on one page since 12 Oct 2026 (FastestRoute.vue): one screen here. */
function sameScreen(a: SearchScreen | 'classic' | null, b: SearchScreen | 'classic' | null): boolean {
  const fastest = (x: typeof a) => x === 'smart' || x === 'full';
  return a === b || (fastest(a) && fastest(b));
}
const blockedBy = computed(() => {
  const a = activeScreen.value;
  if (plannerTab.value !== 'automatic' || !a) return '';
  // A start-time sweep runs in Science › When should I start? (since 14 Oct): every search screen waits.
  if (chainSearchStore.runProgress?.kind === 'start-times') return NAMES.start;
  return sameScreen(a, screenHere.value) ? '' : screenName(a);
});
const hereLabel = computed(() => screenName(screenHere.value));

/** Whenever any search is running, the run's own screen included (the panel there shows the detail;
 *  the bar's button then scrolls to it). */
const showRunBar = computed(() => !!runScreen.value);
const runIsHere = computed(() => {
  // A start-time sweep's place is Science › When should I start? (StartTimeCard.vue).
  if (chainSearchStore.runProgress?.kind === 'start-times') return plannerTab.value === 'science' && scienceView.value === 'start';
  return !!runScreen.value && sameScreen(searchScreenOf(currentRoute()), runScreen.value);
});
/**
 * The bar's Jump to it / Show it: one click goes to the run's screen if it is not the one shown, then
 * waits for that screen's panels to mount and scrolls to the run's own progress block, found by its
 * kind (lib/runAnchor.ts). It used to switch tabs only, and land at the top of the page.
 */
function showRun(): void {
  const kind = chainSearchStore.runProgress?.kind;
  const anchor = kind === 'smart' || kind === 'full' || kind === 'by-date' ? kind : null;
  // A start-time sweep: Science › When should I start?, where it runs (moved from Fastest, 14 Oct).
  if (kind === 'start-times') {
    showStartTimes();
    return;
  }
  // The search tab the run is in first (SearchPanel.vue): the other tab hides it, and a hidden block
  // can't be scrolled to.
  if (anchor) revealRunTab(anchor, !!chainSearchStore.deadlineRunSimple);
  if (!runIsHere.value) {
    // A sweep started from Science: back to its window there, which is where it was started from.
    const science = uiStore.scienceRun;
    if (science && science.phase !== 'done' && !runningScreen.value) {
      goTo({ ...currentRoute(), section: 'science', science: 'check' });
      uiStore.scienceSweep = science.request;
      return;
    }
    const s = runScreen.value;
    if (s === 'by-date') goAuto('by-date');
    else if (s) goAuto('fastest', s);
  }
  if (anchor) void scrollToRun(anchor);
}

/** Science › When should I start?, scrolled to its card: the run bar's Show it for a start-time sweep,
 *  and a result's "Check start times for this route" (stores/startTimes.ts `show`). */
function showStartTimes(): void {
  goTo({ ...currentRoute(), section: 'science', science: 'start' });
  setTimeout(() => document.getElementById('start-times')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 300);
}
const startTimes = useStartTimesStore();
watch(() => startTimes.asked, showStartTimes);

/** Open a tab: a deliberate choice, so a backup finishing loading no longer pulls the page back. */
function goTo(r: SiteRoute): void {
  // Every screen opens, running search or not: the ones it isn't on show greyed out under a line
  // saying so (RunningElsewhere.vue), rather than refusing the click (the user, 30 Sept).
  pinnedRoute = null;
  // A link or a button that goes to the Leaderboard or Science opens it even when its tab is off (useTabPrefs).
  allowForVisit(r.section);
  const enteringAuto = r.section === 'auto' && plannerTab.value !== 'automatic';
  applyRoute(r);
  // Entering the Auto Planner fetches a fresh save and resets the planner around it -- never under a
  // search that's running (the progress bar's "Show it" is exactly that way in): it keeps the save
  // it started with, which is already set up. Nor over a save the player picked ("Use the save
  // from…" on a saved entry, "Load a save file"): that stays until they press Load my latest save.
  const pickedSave = uiStore.runSaveLoaded?.from === 'entry' || uiStore.runSaveLoaded?.from === 'file';
  if (enteringAuto && !searchActive.value && !pickedSave) void handleAutoPlannerTabClick();
}
/** A top tab: that section, as it was last left. The Auto Planner always opens Joo's simulator; Chain Finder opens its
 *  remembered goal (the store's chainView), on the running depth if a Fastest search runs (spec-chainfinder). */
function selectSection(tab: TopTab): void {
  if (tab === 'auto') goAuto('classic');
  else if (tab === 'chain') onAutoTab(uiStore.chainView);
  else goTo({ ...currentRoute(), section: tab });
}
/** The top tab lit (SiteTabs.vue): from the route, as plannerTab is 'automatic' for the Auto Planner and Chain Finder. */
const currentTopTab = computed(() => topTabOf(currentRoute()));
function goAuto(auto: AutoView, depth: Depth = fastestDepth.value): void {
  goTo({ section: 'auto', auto, depth });
}

/** A side of Chain Finder's goal switch (was an Auto Planner sub-tab). Fastest opens the depth that's running, if one is. */
function onAutoTab(auto: AutoView): void {
  const a = activeScreen.value;
  if (auto === 'fastest' && (a === 'smart' || a === 'full')) goAuto('fastest', a);
  else goAuto(auto);
}

/** A "How thorough" card on Fastest route. */
function onDepth(d: Depth): void {
  goAuto('fastest', d);
}

/** The Insane panel's own goal switch, when it asks (carrying on a fastest run from the date view). */
function onInsaneGoal(g: 'fastest' | 'deadline'): void {
  goAuto(g === 'deadline' ? 'by-date' : 'fastest', 'full');
}

// "Build this plan in the Auto Planner" from a search: Classic, in place, so the loaded save, the
// chain and its time-off cuts all carry over.
watch(
  () => uiStore.openPlannerRequested,
  () => {
    pinnedRoute = null;
    applyRoute({ section: 'auto', auto: 'classic', depth: fastestDepth.value });
  }
);

/**
 * A link to a tab keeps the page there while the save loads.
 *
 * The tab defaults to Manual, and every path that finishes loading a backup or a plan sets it back
 * to Manual -- reasonable for the Manual Planner, and wrong for a link whose whole purpose is another
 * tab (every "Run this sweep" link). Driven off `loading` because those handlers run AFTER a backup
 * finishes and would undo a one-shot switch. Only until the player picks a tab themselves.
 */
let pinnedRoute: SiteRoute | null = initialRoute && initialRoute.section !== 'manual' ? initialRoute : null;
watch(loading, (now, before) => {
  if (pinnedRoute && before && !now) applyRoute(pinnedRoute);
});
// Picking a leaderboard view or a Science view is picking a tab too (loads never change these).
watch([compareView, scienceView], () => (pinnedRoute = null));
// Another account loaded: a Full sweep queue started for the last one doesn't start its next chain
// on this one's save (its panel used to stop it by closing, which the tabs now do all the time).
watch(playerId, () => {
  if (chainSearchStore.sweepQueue.at >= 0) chainSearchStore.sweepQueue.cancelled = true;
});
// Your setup, remembered per account (lib/setupMemory.ts): this account's hours, hold shifts, time off and
// first ascension, or the defaults. Until it is in, `setupLoaded` holds back the instant answer and its Check
// exactly, so a reload doesn't start it on the defaults and restart it when the hours arrive.
watch(playerId, id => void chainSearchStore.loadSetupFor(id), { immediate: true });
// The account on screen, for the instant answer: it runs only once this account's save is set up the Auto
// Planner's way, never on a restored draft or an account switch's quick load (search/startProvenance.ts).
watch(playerId, id => (uiStore.screenPlayerId = id), { immediate: true });
// Every consent box, remembered per account (composables/useConsent.ts): this account's agreements, or
// nothing agreed. A switch never carries the last account's yes over.
watch(playerId, id => void setConsentAccount(id), { immediate: true });
// Your choices and Setup, saved online per account (stores/prefs.ts): read once as the account loads, written on
// the player's own changes only.
usePrefsStore();
// Which of the Leaderboard and Science tabs show (composables/useTabPrefs.ts): off until turned on in Setup, never
// with no collector. An address that asks for one opens it for this visit (allowForVisit, here and in goTo).
const { shown: optionalShown } = useTabPrefs(() => !!chainSearchStore.submitUrl);
if (initialRoute) allowForVisit(initialRoute.section);
/**
 * MY RUNS ONLY WITH SOMETHING TO SHOW (Jordan, 24 Oct 2026; lib/myRunsShown.ts): its tab (top and the Auto Planner's)
 * shows once the account has a followed route, a saved answer or snapshot, a kept result or a board run seen there,
 * and always while a search runs. On a reload of #/myruns it stays while that is worked out.
 */
const { content: myRunsContent } = useMyRunsShown({
  playerId: () => playerId.value,
  rawBackup: () => initialStateStore.rawBackup,
  library: () => chainSearchStore.savedRuns.length + chainSearchStore.savedAnswers.length,
});
const myRunsRunning = computed(() => searchActive.value || chainSearchStore.isRunning || chainSearchStore.deadlineRunning);

/** EGG-BETA ONLY: the timed reload (lib/eggBetaReload.ts). A build without AAP_EGG_BETA_RELOAD_AT (live, every other
 *  build) has __AAP_EGG_BETA_RELOAD__ replaced by `false` here (vite.config.ts; vitest.config.ts too), so the banner, its
 *  chunk and lib/eggBetaReload.ts are left out of the build. Used bare on purpose: a constant from another module is
 *  not folded, and left the chunk in. It waits while any search or run
 *  is going, or a finished one is still being sent. */
const EggBetaReloadBanner = __AAP_EGG_BETA_RELOAD__
  ? defineAsyncComponent(() => import('@/components/EggBetaReloadBanner.vue'))
  : null;
// A finished run's kept result being built counts too (code review 22 Nov 2026, rel-ui-1): its own send follows.
const eggBetaBusy = computed(
  () => myRunsRunning.value || chainSearchStore.resultSending || chainSearchStore.keepingResult
);
const eggBetaActive = ref(false);
const myRunsTabShown = computed(
  () => myRunsTab({ content: myRunsContent.value, running: myRunsRunning.value, onIt: plannerTab.value === 'myruns' }).shown
);
/** The save line (layout/SaveLine.vue, the simpler page, 9 Nov 2026): on Fastest, By a date and My Runs, in place of
 *  the chevron. Single run keeps its own save strip in its setup bar (YourSetup.vue). */
const saveLineShown = computed(
  () => !!playerId.value && (plannerTab.value === 'myruns' || (plannerTab.value === 'automatic' && autoView.value !== 'classic'))
);
/** On the save-line screens the player box folds once a save is in (My Runs too, which had no automatic fold: Jordan's
 *  iPhone showed it open there, 9 Nov 2026), unless the player opened it (Change player keeps it open). */
watch(
  () => [saveLineShown.value, !!initialStateStore.rawBackup],
  ([shown]) => {
    if (shown) collapseHeaderIfPlayerLoaded();
  },
  { immediate: true }
);
/** The last tab shown that is always there or still allowed: where a tab that has just gone falls back to. */
let lastShownTab: typeof plannerTab.value = 'myruns';
function tabHidden(tab: typeof plannerTab.value): boolean {
  return (
    (tab === 'leaderboard' && !optionalShown.value.leaderboard) ||
    (tab === 'science' && !optionalShown.value.science) ||
    (tab === 'myruns' && !myRunsTabShown.value)
  );
}
// On a tab that isn't shown (its box just turned off in Setup, an address for it in a copy with no collector, or My
// runs with nothing to show): the tab it came from, else My Runs, else the Auto Planner, never a blank page.
watch(
  [plannerTab, optionalShown, myRunsTabShown],
  () => {
    if (!tabHidden(plannerTab.value)) lastShownTab = plannerTab.value;
    else plannerTab.value = !tabHidden(lastShownTab) ? lastShownTab : !tabHidden('myruns') ? 'myruns' : 'automatic';
  },
  { immediate: true, flush: 'sync' }
);

/**
 * On a link into the Auto Planner, set the account up the way clicking its tab does.
 *
 * That click runs `initPlanFuture`, which is what fills the planner's working state from the save:
 * the starting TE, the current virtue farm, the plan's start. A tab opened straight onto a search
 * never went through that click -- so a "Run this sweep" link planned from TE 0 with no farm, and
 * the pre-flight refused it as "your virtue farm had not finished loading". Once per player id, so
 * the loading watcher does not re-run it, and never over a load already in progress.
 */

/** The top tabs, in Joo's order (Jordan, 12 Nov 2026): Manual Planner, Auto Planner, Chain Finder, My Runs, then
 *  Leaderboard, then Science. Which one is lit comes from the route (currentTopTab). */
const topTabs = computed(() => [
  {
    id: 'manual' as const,
    label: NAMES.manual,
    on: 'bg-slate-900 text-white shadow-lg shadow-slate-200',
  },
  {
    id: 'auto' as const,
    label: NAMES.auto,
    on: 'bg-indigo-600 text-white shadow-lg shadow-indigo-100',
  },
  {
    id: 'chain' as const,
    label: NAMES.chainFinder,
    on: 'bg-indigo-600 text-white shadow-lg shadow-indigo-100',
  },
  // My Runs once the account has something there, or while a search runs (myRunsTabShown); its board parts hide with
  // no collector.
  ...(myRunsTabShown.value
    ? [
        {
          id: 'myruns' as const,
          label: NAMES.myRuns,
          on: 'bg-indigo-600 text-white shadow-lg shadow-indigo-100',
        },
      ]
    : []),
  // Leaderboard and Science only when shown (useTabPrefs: ticked in Setup, or a link this visit, and a collector).
  ...(optionalShown.value.leaderboard
    ? [
        {
          id: 'compare' as const,
          label: NAMES.compare,
          on: 'bg-emerald-700 text-white shadow-lg shadow-emerald-100',
        },
      ]
    : []),
  ...(optionalShown.value.science
    ? [
        {
          id: 'science' as const,
          label: NAMES.science,
          on: 'bg-amber-600 text-white shadow-lg shadow-amber-100',
        },
      ]
    : []),
]);

/** The goal a search is running on, for the switch's dot (the old goal tabs' rule): By a date's run, or a Fastest one
 *  (either depth); none for a start-time sweep (Science's). */
const runningGoal = computed<ChainView | null>(() => {
  const a = activeScreen.value;
  if (!a || chainSearchStore.runProgress?.kind === 'start-times') return null;
  return a === 'by-date' ? 'by-date' : a === 'smart' || a === 'full' ? 'fastest' : null;
});

/**
 * TE straight from the loaded save, pending Truth Eggs included, the way the planner counts it when
 * it sets the save up (initialState + rollUpPendingTE: per egg, the claimed TE or the thresholds
 * passed, whichever is more, capped at 98). Science isn't a screen that sets the save up, and its
 * sweep ranges start from this.
 */
/** The save's artifacts, for the Science tab's gear cards to say which ones you have. */
const saveArtifacts = computed(() => virtueInventory(initialStateStore.rawBackup).artifacts);
/** Whether the save's gear has an instant answer of its own, for the "Any other gear" card (worked out
 *  only once Science's gap list is open). */
const gearCoverage = useGearCoverage(() => plannerTab.value === 'science' && scienceView.value === 'check');
const saveTE = computed(() => saveTEOf(initialStateStore.rawBackup));
/** When should I start? only before the player is on virtue (lib/onVirtue.ts, Jordan 16 Oct 2026); its
 *  address still opens, with a short note, for a link from before. */
const scienceTabs = computed<{ id: ScienceView; label: string }[]>(() => [
  { id: 'how', label: NAMES.how },
  { id: 'check', label: NAMES.check },
  { id: 'submit', label: NAMES.submit },
  ...(offerStartTimes(initialStateStore.rawBackup) ? [{ id: 'start' as const, label: NAMES.start }] : []),
]);

/** The sub-tab shown lit: the open one, or How it works while When should I start? is open with its tab hidden (on virtue). */
function scienceTabLit(id: ScienceView): boolean {
  if (scienceView.value === id) return true;
  return id === 'how' && scienceView.value === 'start' && !scienceTabs.value.some(t => t.id === 'start');
}

let autoInitFor = '';
/** The account whose save submitPlayerId fetched a moment ago, for initAutoOnce only (29 Nov 2026 review). */
let saveFetchedFor = '';
/** While initAutoOnce runs: prepareAutoPlanner sets up from that save in hand rather than fetching it again. */
let setUpFromFetchedFor = '';
async function initAutoOnce(): Promise<void> {
  const fetchedFor = saveFetchedFor;
  saveFetchedFor = '';
  if (plannerTab.value !== 'automatic' || !playerId.value || loading.value || autoInitFor === playerId.value) return;
  autoInitFor = playerId.value;
  setUpFromFetchedFor = fetchedFor;
  try {
    await handleAutoPlannerTabClick();
  } finally {
    setUpFromFetchedFor = '';
  }
}
const planStore = usePlanStore();
const fuelTankStore = useFuelTankStore();
const truthEggsStore = useTruthEggsStore();
const eventsStore = useEventsStore();

const notesStore = useNotesStore();
const {
  toggleEarningsBoost: handleEarningsEventWait,
  secondsUntilNextEarningsBoost,
  secondsUntilEarningsBoostEnd,
} = useEventWaits();
const { showAutoPlanDialog, autoPlanName, autoPlanAscensionCount, importAutoPlan, resolveAutoPlan, cancelAutoPlan } =
  useAutoPlanImport();
const { partitionHash, saveActiveDraft, initPersistence, broadcastPresence } = usePersistence();

const isEarningsBoostActive = computed(() => actionsStore.effectiveSnapshot?.earningsBoost?.active ?? false);

const lastBackupFormatted = computed(() => {
  const approxTime = initialStateStore.rawBackup?.approxTime;
  if (approxTime == null) return 'Unknown';
  const date = new Date(approxTime * 1000);

  return formatMoment(date.getTime(), { weekday: true, year: 'never' });
});

/** The backup's age moves with the minute (rel-ui-5, 22 Nov 2026: "Just now" never changed). */
const minuteNow = useMinuteClock();
const lastBackupAge = computed(() => {
  const approxTime = initialStateStore.rawBackup?.approxTime;
  if (approxTime == null) return '';
  const diff = Math.max(0, minuteNow.value - approxTime);

  if (diff < 60) return 'Just now';

  const minutes = Math.floor(diff / 60);
  if (minutes < 60) return `${minutes}m ago`;

  const hours = Math.floor(minutes / 60);
  const remainingMinutes = minutes % 60;
  return `${hours}h${remainingMinutes}m ago`;
});

/** The header's title; the save's name (`playerName`) is in the browser tab's title only (the ID box shows it). */
const pageTitle = 'Ascension Planner';
const playerName = computed(() => initialStateStore.rawBackup?.userName ?? '');
/** The browser tab keeps the name in the title. */
const documentTitle = computed(() => (playerName.value ? `${pageTitle} ${playerName.value}` : pageTitle));

watch(
  documentTitle,
  newTitle => {
    document.title = newTitle;
  },
  { immediate: true }
);

/** 9:00 PT in the player's own style (lib/timeStyleWords.ts; Jordan, 13 Nov 2026): "9:00 AM PT" in en-US. */
const earningsEventTooltip = computed(() =>
  isEarningsBoostActive.value
    ? `2x Earnings ends Tuesday at ${formatClockTime(9, 0, { zone: 'PT' })}. Press to wait ${formatDuration(secondsUntilEarningsBoostEnd.value)} until it ends.`
    : `Next 2x Earnings starts Monday at ${formatClockTime(9, 0, { zone: 'PT' })}. Press to wait ${formatDuration(secondsUntilNextEarningsBoost.value)} until it starts.`
);

onMounted(async () => {
  eventsStore.fetchEvents();

  if (playerId.value) {
    // Never the reason the rest of this doesn't run (red team 6 Nov 2026, R1): a draft this build can't open
    // or a database that doesn't answer left myRunsReady false, so My Runs and the Auto Planner never set up.
    try {
      await initPersistence(playerId.value);
    } catch (e) {
      console.error('Could not restore the draft:', e);
    }

    try {
      const pHash = await hashID(playerId.value);
      const savedBackup = await loadMetadata(pHash, 'rawBackup');
      if (savedBackup) {
        initialStateStore.rawBackup = savedBackup;
      }
    } catch (e) {
      console.error('Failed to load raw backup from DB', e);
    }
  }

  if (!actionsStore._initialSnapshot) {
    await actionsStore.recalculateAll();
  }

  // Fresh start: if only start_ascension exists and no farm state is loaded, add initial Wait for Full Habs
  const startAction = actionsStore.getStartAction();
  if (
    actionsStore.actions.length === 1 &&
    startAction &&
    !startAction.payload.initialFarmState &&
    !startAction.payload.isQuickContinue
  ) {
    actionsStore.pushWaitForFullHabsAction();
  }

  // A saved player id on a link into the Auto Planner: set it up now rather than waiting for a click.
  await initAutoOnce();
  // On My Runs: load the save into the stores now that the draft is restored (loadSaveForMyRuns).
  myRunsReady = true;
  loadSaveForMyRuns();
  // On the Auto Planner with the stores still not set up from the save (setUpForInstantAnswer).
  setUpForInstantAnswer();
});

// Auto-save logic
let saveTimeout: ReturnType<typeof setTimeout>;
function triggerAutoSave() {
  if (!playerId.value) return;
  clearTimeout(saveTimeout);
  saveTimeout = setTimeout(() => {
    void saveActiveDraft().catch(e => console.warn('Draft not saved:', e));
  }, 1000);
}

actionsStore.$subscribe(triggerAutoSave);
notesStore.$subscribe(triggerAutoSave);

// Re-init persistence when player ID changes. Kept, so an account switch can wait for the account's draft
// before setting up its save (submitPlayerId).
let persistenceInit: Promise<void> = Promise.resolve();
watch(playerId, newId => {
  if (newId) {
    persistenceInit = initPersistence(newId).catch(e => console.error('Could not restore the draft:', e));
  }
});
/** The page's error line (under the player ID box): brought into view when an error appears, smoothly unless the
 *  player asked for reduced motion. */
const pageErrorEl = ref<HTMLElement | null>(null);
watch(error, async e => {
  if (!e) return;
  await nextTick();
  const reduce = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  pageErrorEl.value?.scrollIntoView?.({ block: 'nearest', behavior: reduce ? 'auto' : 'smooth' });
});
/** The save load that failed and what it said, for the error's Try again (shown while that message is). */
const loadRetry = ref<{ id: string; message: string } | null>(null);
/** The player ID form's key: a new one puts a fresh form back (`resetIdBox`). */
const idFormKey = ref(0);
function failLoad(id: string, message: string): void {
  error.value = message;
  loadRetry.value = { id, message };
  // The box back as it was for the account on screen (Try again keeps the ID that failed).
  resetIdBox(false);
}

/**
 * The player ID box after a load that did not happen (R7 red team 4): the shared form commits the ID before the page
 * answers, so it was left read-only with that ID in it until a reload. A fresh form (its key) for the account on
 * screen, focused when `focus` (the box is editable while focused) so the player can type their own ID straight away.
 */
function resetIdBox(focus = true): void {
  idFormKey.value++;
  if (focus) void nextTick(() => document.getElementById('playerId')?.focus());
}
/** A whole lower-case ID pasted into the box loads as it would in upper case (lib/playerIdEntry.ts). */
function onIdPaste(e: ClipboardEvent): void {
  const id = idPasteUpperCase(e);
  if (id) void submitPlayerId(id);
}
/** The account whose save is being fetched now (an older load that answers late is dropped). */
let loadingSaveFor = '';
/** Bumped by each ID load: a save set-up started before it never loads its save over the new account (29 Nov 2026 review). */
let saveGen = 0;
/** For initPlanFuture: this set-up is still the latest load, for the account it started on. */
function saveLoadCurrent(gen: number, id: string): () => boolean {
  return () => gen === saveGen && playerId.value === id;
}
/** The stand-in ID from a downloaded save typed in (DRAFT words). */
const PLACEHOLDER_ID_ENTERED = "That's the stand-in ID a downloaded save carries, not an account. Enter your own player ID.";
/** The save came in but setting the planner up from it failed. */
const SAVE_SET_UP_FAILED = "Couldn't set up the planner from your save. Try again.";

// Section expansion state
const expandedSections = ref({
  actionHistory: true,
  availableActions: true,
});

// isHeaderCollapsed moved to UI store

type PlannerMode = 'scratch' | 'future' | 'continue' | 'library' | 'reconcile' | null;
const plannerMode = ref<PlannerMode>(null);
const loadedPlanName = ref('');

const plannerModeLabel = computed(() => {
  if (plannerMode.value === 'scratch') return 'Start from Scratch';
  if (plannerMode.value === 'future') return 'Plan Future Ascension';
  if (plannerMode.value === 'continue') return 'Continue Current Ascension';
  if (plannerMode.value === 'library') return loadedPlanName.value;
  if (plannerMode.value === 'reconcile') return `Reconciling ${loadedPlanName.value}`;
  return null;
});

function handlePlanLoaded(name: string) {
  plannerMode.value = 'library';
  loadedPlanName.value = name;
  plannerTab.value = 'manual';
  isHeaderCollapsed.value = true;
  scrollToTop();
}

// Current state from actions store
const currentSnapshot = computed(() => actionsStore.currentSnapshot);
const totalCost = computed(() => actionsStore.totalCost);
const actionCount = computed(() => actionsStore.actionCount);

// Modal state

const showReconcileLibraryModal = ref(false);
const showArtifactSetConfirm = ref(false);

const dialogs = usePlanDialogs();
const { confirmUnsavedChanges, showUndoConfirmation, handleClearAll } = dialogs;

function scrollToTop() {
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

/**
 * Start from Scratch: Full reset.
 * Delegates to initStartFromScratch mode initializer.
 */
async function startFromScratch() {
  error.value = '';
  try {
    plannerMode.value = 'scratch';
    plannerTab.value = 'manual';
    await initStartFromScratch();
    isHeaderCollapsed.value = true;
  } catch (e) {
    error.value = plainError(e, "Couldn't reset. Try again.");
    console.error('Start from Scratch error:', e);
  }
}

/**
 * Reconcile Plan: Fetch latest backup AND load a plan from library.
 */
function triggerReconcile() {
  actionsStore.showIncompleteOnly = true;
  showReconcileLibraryModal.value = true;
}

async function handleLibraryReconcile(plan: import('@/lib/storage/db').PlanData) {
  showReconcileLibraryModal.value = false;
  loading.value = true;
  error.value = '';

  try {
    plannerMode.value = 'reconcile';
    loadedPlanName.value = plan.name;
    plannerTab.value = 'manual';
    savePlayerID(playerId.value);
    await initReconcile(playerId.value, plan, broadcastPresence);
    isHeaderCollapsed.value = true;
  } catch (err) {
    console.error(err);
    alert('Failed to reconcile plan.');
  } finally {
    loading.value = false;
  }
}

async function handleRefreshReconcile() {
  if (!playerId.value || loading.value) return;

  loading.value = true;
  error.value = '';
  try {
    await refreshReconcile(playerId.value);
    // No full recalculateAll() needed here, as reconciliation statuses are reactive getters.
  } catch (err) {
    console.error(err);
    error.value = 'Failed to refresh backup.';
  } finally {
    loading.value = false;
  }
}

/**
 * After a failed fetch, rebuild the planner from the last save that DID load (fetchBackup keeps it on
 * this device), so the older save and the plan built from it match -- rather than leaving a plan from
 * one load beside a save from another. That mismatch is how a player at 170 TE was shown 147.
 */
async function planFromLastGoodSave(): Promise<void> {
  const older = initialStateStore.rawBackup;
  if (!playerId.value || !older) return;
  try {
    await initPlanFuture(playerId.value, older);
  } catch (e) {
    console.error('Could not rebuild the planner from the saved copy:', e);
  }
}

/** The fetch error in words a player can act on. The raw one names the forwarder's URL. */
function backupFailureReason(e: unknown): string {
  if (e instanceof SaveLoadError)
    return e.kind === 'not-found'
      ? "the game's server has no account under that player ID"
      : "the game's server couldn't be reached or sent nothing back";
  const msg = e instanceof Error ? e.message : String(e);
  if (/timeout|timed out/i.test(msg)) return "the game's server didn't answer in time";
  if (/failed to fetch|network|load failed/i.test(msg)) return "the game's server couldn't be reached";
  // Never the error itself: it names the forwarder's URL (the Words audit's S76).
  return isRawError(e) ? 'something went wrong on the way' : msg.length > 140 ? msg.slice(0, 140) + '…' : msg;
}

// IntegrityNotice's "Try again". Only initPlanFuture clears the warning: it is the one path that also
// rebuilds the plan snapshot the TE is read from (the header's reconcile refresh loads a save but
// leaves that snapshot as it was).
watch(
  () => uiStore.backupRetryRequested,
  () => {
    // On My Runs (the daily loop: load today's save, tick buys) a fresh save loads and the player stays there (review S-1);
    // from anywhere else it opens the Auto Planner as before.
    if (plannerTab.value === 'myruns') loadFreshSave();
    else void handleAutoPlannerTabClick();
  }
);

/** Opening the Auto Planner collapses the header, unless there's no player ID or no save loaded yet:
 *  the header is where the player enters one (Joo's d574c3b7). */
function collapseHeaderIfPlayerLoaded() {
  // Not when the player opened the top menu themselves and left it open (ui store `headerKeptOpen`).
  if (playerId.value && initialStateStore.rawBackup && !uiStore.headerKeptOpen) isHeaderCollapsed.value = true;
}
/** The chevron: open or fold the top menu; an open one is kept open through the automatic collapses. */
function toggleHeader() {
  isHeaderCollapsed.value = !isHeaderCollapsed.value;
  uiStore.setHeaderKeptOpen(!isHeaderCollapsed.value);
}

async function handleAutoPlannerTabClick() {
  plannerTab.value = 'automatic';
  collapseHeaderIfPlayerLoaded();
  await prepareAutoPlanner();
  // Collapse the header now if it stayed open for want of a save.
  if (plannerTab.value === 'automatic') collapseHeaderIfPlayerLoaded();
}

/**
 * Fetch a fresh save and set the planner up from it for the searches ("Plan Future" mode, zeroed
 * farm): what entering the Auto Planner does, and what a Science sweep does before showing its
 * figures (SweepRunner.vue). Resolves to '' when the planner is ready, else why not. A failed fetch
 * falls back to the last good save, and IntegrityNotice says so beside Start.
 */
async function prepareAutoPlanner(): Promise<string> {
  if (!playerId.value) return 'Enter your player ID at the top of the page first.';
  // Never under a search that is running: it is pricing against the planner as it is.
  if (searchActive.value) return 'A search is running. Let it finish or stop it first.';
  if (loading.value) return 'Your save is still loading. Try again in a moment.';
  // An ID load's own save, fetched a moment ago (initAutoOnce): set up from it, no second download (29 Nov 2026 review).
  const inHand = saveInHandFor(setUpFromFetchedFor, playerId.value, initialStateStore.rawBackup);
  setUpFromFetchedFor = '';
  const gen = saveGen;
  const stillCurrent = saveLoadCurrent(gen, playerId.value);
  loading.value = true;
  try {
    if (inHand) await initPlanFuture(playerId.value, inHand, 'fresh', { stillCurrent });
    else await initPlanFuture(playerId.value, undefined, undefined, { stillCurrent });
    // Another account was entered meanwhile: its load owns the page now.
    if (!stillCurrent()) return 'Your save is still loading. Try again in a moment.';
    uiStore.staleBackup = null;
    // A Try again that worked: the "Couldn't load your latest save." line goes with the button (QA 24 Oct 2026).
    error.value = errorAfterSaveLoaded(error.value);
    // Back from a run's own older save: its pinned start belongs to that save, not this one.
    if (uiStore.runSaveLoaded) chainSearchStore.resetPlanStartTo(initialStateStore.rawBackup?.approxTime);
    uiStore.runSaveLoaded = null;
    return '';
  } catch (e) {
    console.error('Failed to auto-init Auto Planner:', e);
    if (!stillCurrent()) return 'Your save is still loading. Try again in a moment.';
    error.value = LATEST_SAVE_FAILED;
    uiStore.staleBackup = backupFailureReason(e);
    await planFromLastGoodSave();
    return initialStateStore.rawBackup ? '' : `Your save could not be loaded: ${uiStore.staleBackup}.`;
  } finally {
    if (gen === saveGen) loading.value = false;
  }
}

/** My Runs' "Load a fresh one": the same fresh save as entering the Auto Planner, staying on My Runs. */
function loadFreshSave(): void {
  void prepareAutoPlanner();
}

/**
 * My Runs reads everything from the save, so it needs one LOADED into the stores. On a page load they hold the
 * Manual planner's restored draft instead (initPersistence -> importPlan -> hydrate: no save time, and the TE
 * and egg of whenever that plan was made) beside the last fetched save: the strip said "No save loaded" and the
 * board's look-alike rule read the draft's TE (fix 20). So on My Runs, with no save loaded into the stores, load
 * one the way entering the Auto Planner does (prepareAutoPlanner: a fresh save, else the stored one). After the
 * page's own restore (onMounted ends with it), at most once per account per page visit (a Manual plan opened
 * later from the library is never reset by a tab click: the strip's "Load your save" is there), never under a
 * search or over a save the player picked.
 *
 * An account switch (submitPlayerId) DOES load the save into the stores, but the 'default' way: the pending Truth
 * Eggs not rolled up (the TE is the claimed one) and the farm caught up to now. My Runs reads its TE and eggs from
 * the save itself (useNowPage), but the instant answer's key and the gear sets need the stores set up as Fastest
 * and By a date have them, so then it sets them up from the save already in hand (no second fetch; fix 21).
 */
const storesFromSave = computed(() => initialStateStore.hasData && initialStateStore.lastBackupTime > 0);
/** The stores hold the loaded save set up the Auto Planner's way: its own time, its pending TE rolled up (or this
 *  account's starting-TE override put back over it: lib/teOverrideAccount.ts). */
const storesSetUpFromSave = computed(
  () =>
    storesFromSave.value &&
    initialStateStore.lastBackupTime === backupSecondsOf(initialStateStore.rawBackup) &&
    chainSearchStore.currentTE === plannerStartTEOf(initialStateStore.rawBackup)
);
let myRunsReady = false;
let myRunsLoadFor = '';
function loadSaveForMyRuns(): void {
  // Set up only when the stores are this save's AND set up the Auto Planner's way (`startWait` ''): an account switch's quick
  // load of a save with no Truth Eggs pending passes the time-and-TE check, and was never set up (QA 11 Dec 2026, t1362/t1370:
  // My Runs' simulation, which waits for `startWait`, never started).
  if (!myRunsReady || plannerTab.value !== 'myruns' || !playerId.value || loading.value || (storesSetUpFromSave.value && chainSearchStore.startWait === '')) return;
  // Once per account and save time: a newer save (the header's refresh, a stale tab) is set up again, a failed
  // set-up isn't retried.
  const forSave = `${playerId.value}|${backupSecondsOf(initialStateStore.rawBackup)}`;
  if (myRunsLoadFor === forSave || searchActive.value || uiStore.runSaveLoaded) return;
  myRunsLoadFor = forSave;
  const raw = initialStateStore.rawBackup;
  const inHand =
    storesFromSave.value &&
    !!raw &&
    raw.eiUserId === playerId.value &&
    initialStateStore.lastBackupTime === backupSecondsOf(raw);
  void (inHand ? setUpFromSaveInHand() : prepareAutoPlanner());
}
/** initPlanFuture from the save already loaded (an account switch just fetched it). */
async function setUpFromSaveInHand(): Promise<void> {
  const raw = initialStateStore.rawBackup;
  if (!playerId.value || !raw || loading.value) return;
  const gen = saveGen;
  const stillCurrent = saveLoadCurrent(gen, playerId.value);
  loading.value = true;
  try {
    // The save the account switch fetched a moment ago: a fresh one.
    await initPlanFuture(playerId.value, raw, 'fresh', { stillCurrent });
  } catch (e) {
    console.error('Could not set the planner up from the loaded save:', e);
  } finally {
    if (gen === saveGen) loading.value = false;
  }
}
/**
 * My Runs' Build-up tracker Try again while the stores are not this save's (QA review 7 Nov 2026 #5): the set-up of
 * this account and save time forgotten and asked for once more. Called by the press only, so a set-up that still
 * cannot match is asked once per press, never in a loop (`loadSaveForMyRuns` keeps its once-per-save guard).
 */
function setUpAgainForMyRuns(): void {
  myRunsLoadFor = '';
  loadSaveForMyRuns();
}
// A switch back to an account counts again (its stores were loaded the switch's way). A set-up put off by a running
// search or a picked save is looked at again when that ends (spec-overridestart, 7 Nov 2026).
watch(playerId, () => (myRunsLoadFor = ''));
watch([plannerTab, playerId, loading, storesSetUpFromSave, searchActive, () => uiStore.runSaveLoaded, () => chainSearchStore.startWait], loadSaveForMyRuns);

/**
 * The same for the Auto Planner, whose instant answer waits for the save set up the Auto Planner's way
 * (chainSearch `startWait`, search/startProvenance.ts). The tab click and links set it up (goTo, initAutoOnce),
 * but a way in that skips them (the Leaderboard's "use this route", an account switched while on the tab) can
 * leave the stores as a restored draft or a switch's quick load, and the answer would wait for good; so can a
 * newer save loaded underneath without a set-up (the header's refresh, a stale tab). So set them up then: from the
 * save in hand after a switch, else as entering the Auto Planner does. Once per account and save, after the page's
 * own restore, never under a search or over a save the player picked.
 *
 * And after a Manual plan is opened from the library or a file (spec-manualleak, 28 Oct 2026): it fills the same
 * stores with its own start and a redacted save with no time ('no-save'), which nothing set up again, so the Auto
 * Planner sat on the plan's start (search/saveStart.ts `needsSaveSetUp`). Once per plan opened, and again when a
 * search that was running ends (it held the stores as they were).
 */
let autoSetUpFor = '';
/** Manual plans opened (initialState `hydrate`), so each one is set up again once. Counted here, on our side. */
let plansOpened = 0;
initialStateStore.$onAction(({ name }) => {
  if (name === 'hydrate') plansOpened++;
});
function setUpForInstantAnswer(): void {
  if (!myRunsReady || plannerTab.value !== 'automatic' || !playerId.value || loading.value) return;
  const wait = chainSearchStore.startWait;
  if (!needsSaveSetUp(wait, initialStateStore.setupSource)) return;
  // Once per account, save and plan opened: a newer save loaded underneath (a stale tab) is set up again, a failed
  // set-up isn't retried.
  const forSave = `${playerId.value}|${backupSecondsOf(initialStateStore.rawBackup)}|${plansOpened}`;
  if (autoSetUpFor === forSave || searchActive.value || uiStore.runSaveLoaded) return;
  autoSetUpFor = forSave;
  const raw = initialStateStore.rawBackup;
  const inHand = wait === 'switch' && !!raw && raw.eiUserId === playerId.value;
  void (inHand ? setUpFromSaveInHand() : prepareAutoPlanner());
}
watch(playerId, () => (autoSetUpFor = ''));
watch([plannerTab, playerId, loading, () => chainSearchStore.startWait, searchActive], setUpForInstantAnswer);

/** What we need to check's Run this sweep, on the Science tab: open its window. */
function openSweep(request: SweepRequest): void {
  uiStore.scienceSweep = request;
}
/** A By a date ask's button, on the Science tab: open that screen with the ask filled in (DeadlinePanel
 *  applies it). Under a running search the screen opens as it is: that search owns the boxes. */
function openByDate(request: ByDateRequest): void {
  if (!searchActive.value) uiStore.byDateRequest = request;
  goAuto('by-date');
}
function sweepKey(r: SweepRequest): string {
  return `${r.preset}|${r.bands}|${r.minGap}|${r.firstAscension}`;
}
/** The window's "See it in the Full sweep": the result is the store's, so that screen has it all. */
function showSweepResult(): void {
  uiStore.scienceSweep = null;
  goAuto('fastest', 'full');
}

/**
 * Load player data from the server when the player ID form is submitted.
 * This is NOT a mode initializer — it just fetches player data so the
 * mode buttons become usable and player info is displayed.
 */
async function submitPlayerId(id: string) {
  // "ei…" is the same ID as "EI…" (the follow key upper-cases it too); the shared check takes upper case only.
  id = upperCaseIdPrefix(id).trim();
  if (loading.value && loadingSaveFor === id) return;
  // The stand-in from a downloaded save is no account (lib/saveScrub.ts): never fetched, saved or shown as one.
  if (isPlaceholderId(id)) {
    error.value = PLACEHOLDER_ID_ENTERED;
    loadRetry.value = null;
    // The box editable again, the stand-in gone from it (it was left read-only until a reload).
    resetIdBox();
    return;
  }
  saveGen++;
  loadingSaveFor = id;
  error.value = '';
  loadRetry.value = null;
  loading.value = true;

  // The save first, and nothing changed until it is in (QA's break-it #1, 22 Oct 2026): the stores used to be
  // cleared before the fetch, so an empty or hung answer left a made-up default account on the page, with the
  // raw TypeError beside it. Now a failed load says so in plain words, with Try again, and whatever account
  // was loaded stays exactly as it was (lib/saveLoad.ts).
  let backup: import('lib').ei.IBackup;
  try {
    ({ backup } = await requestSave(id));
    resolveColleggtibleContracts(backup);
  } catch (e) {
    if (loadingSaveFor !== id) return;
    loadingSaveFor = '';
    loading.value = false;
    failLoad(id, e instanceof SaveLoadError ? e.message : SAVE_UNREACHABLE);
    console.error('Error fetching player data:', e);
    return;
  }
  if (loadingSaveFor !== id) return;
  loadingSaveFor = '';

  playerId.value = id;
  // My Runs sets this save up again (loadSaveForMyRuns), even for the same ID: this load leaves the pending Truth Eggs
  // not rolled up, and a save with a TE not claimed yet then never matched (spec-webkit-tracker, 7 Nov 2026).
  myRunsLoadFor = '';
  savePlayerID(id);
  // An account now: a save file loaded without one gives way to this account's own save (set up as on entering).
  if (uiStore.runSaveLoaded?.noAccount) uiStore.runSaveLoaded = null;
  // The saved ID is this account now: a link's ID kept for this tab (lib/urlPlayerId.ts) would otherwise
  // take a reload back to the link's account after the player had entered their own.
  forgetLinkPlayerId();
  notesStore.$reset();

  try {
    // Clear existing plan to ensure a fresh start with new player data
    // We skip recalculate because setInitialSnapshot will trigger it at the end of this function.
    await actionsStore.clearAll(undefined, true);
    // The account's draft (the playerId watcher) lands before the new snapshot, as it did when the fetch
    // sat here.
    await persistenceInit;

    try {
      const pHash = await hashID(id);
      // The server's save time is this save's now (lib/serverSave.ts: My Runs' strip, no quiet check needed).
      noteServerSave(pHash, backup);
      await saveMetadata(pHash, 'rawBackup', backup);
    } catch (dbErr) {
      console.error('Failed to save raw backup to DB', dbErr);
    }

    // Load into state store and sync global stores
    const { teEarnedPerEgg } = loadAndSyncBackup(id, backup, 'default');

    // Catch-up calculations (eggs, earnings, population) are now handled
    // automatically by computeSnapshot in the engine.
    const context = getSimulationContext();
    const baseState = createBaseEngineState(null);
    const initialSnapshot = computeSnapshot(baseState, context);

    // Sync farm state and Truth Eggs with caught-up values
    catchUpFarmState(initialSnapshot, baseState.bankValue, context.ascensionStartTime, teEarnedPerEgg);

    // Initialize initial state in actions store
    await actionsStore.setInitialSnapshot(initialSnapshot);

    loading.value = false;
  } catch (e) {
    loading.value = false;
    failLoad(id, SAVE_SET_UP_FAILED);
    console.error('Error setting up player data:', e);
    return;
  }
  // A new player's first save (lib/siteNav.ts openingRoute): straight to the instant answer on Chain Finder, the goal
  // they used last or By a date with Egg Day picked (spec-startchain2), rather than the Manual Planner. Once only; a
  // returning player keeps their tab.
  if (newPlayerLanding) {
    newPlayerLanding = false;
    if (plannerTab.value === 'manual') {
      if (opening.eggDay) presetByDate({ eggDay: true });
      applyRoute(firstLoadRoute(chainGoal));
    }
  }
  // A player id typed on a link into the Auto Planner: same set-up as the tab click, from the save just fetched.
  saveFetchedFor = id;
  await initAutoOnce();
}

async function triggerQuickContinue() {
  if (!playerId.value) return;
  loading.value = true;
  error.value = '';

  try {
    const { backup } = await requestSave(playerId.value);
    resolveColleggtibleContracts(backup);

    const loadout = getArtifactLoadoutFromBackup(backup);
    const detectedSet = detectArtifactSet(loadout);

    if (detectedSet) {
      handleArtifactSetSelection(detectedSet);
    } else {
      loading.value = false;
      showArtifactSetConfirm.value = true;
    }
  } catch (e) {
    loading.value = false;
    error.value = plainError(e, "Couldn't continue your current ascension. Try again.");
    console.error('Quick Continue error:', e);
  }
}

function handleArtifactSetSelection(selection: 'earnings' | 'elr') {
  showArtifactSetConfirm.value = false;
  quickContinueAscension(selection);
}

async function quickContinueAscension(selection: 'earnings' | 'elr') {
  if (!playerId.value) return;

  error.value = '';
  loading.value = true;

  try {
    plannerMode.value = 'continue';
    plannerTab.value = 'manual';
    savePlayerID(playerId.value);
    await initContinueCurrent(playerId.value, selection);
    isHeaderCollapsed.value = true;
  } catch (e) {
    error.value = plainError(e, "Couldn't continue your current ascension. Try again.");
    console.error('Quick Continue error:', e);
  } finally {
    loading.value = false;
  }
}

/**
 * Plan Next Ascension:
 * Delegates to initPlanFuture mode initializer.
 */
async function planNextAscension() {
  if (!playerId.value) return;

  error.value = '';
  loading.value = true;

  try {
    plannerMode.value = 'future';
    plannerTab.value = 'manual';
    savePlayerID(playerId.value);
    await initPlanFuture(playerId.value);
    uiStore.staleBackup = null;
    if (uiStore.runSaveLoaded) chainSearchStore.resetPlanStartTo(initialStateStore.rawBackup?.approxTime);
    uiStore.runSaveLoaded = null;
    isHeaderCollapsed.value = true;
  } catch (e) {
    error.value = plainError(e, "Couldn't plan your next ascension. Try again.");
    uiStore.staleBackup = backupFailureReason(e);
    await planFromLastGoodSave();
    console.error('Plan Next Ascension error:', e);
  } finally {
    loading.value = false;
  }
}

const { saveCurrentPlan, savePlanAs } = usePlanSaving(partitionHash);

// Chevron for the collapsible sections. A render function, not a `template:` string: the app ships
// Vue's runtime-only build, which cannot compile a template at runtime and renders such a component
// as an empty comment, so the collapse buttons had no visible icon at all.
const ChevronIcon: FunctionalComponent<{ expanded?: boolean }> = props =>
  h(
    'svg',
    {
      class: ['w-5 h-5 text-gray-600 transition-transform', { 'rotate-180': props.expanded }],
      fill: 'none',
      stroke: 'currentColor',
      viewBox: '0 0 24 24',
      'aria-hidden': 'true',
    },
    [h('path', { 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'stroke-width': '2', d: 'M19 9l-7 7-7-7' })]
  );
ChevronIcon.props = { expanded: Boolean };
</script>

<style scoped>
.text-gradient {
  background: linear-gradient(135deg, #1e293b 0%, #334155 100%);
  -webkit-background-clip: text;
  -webkit-text-fill-color: transparent;
}
.section-premium {
  @apply bg-white rounded-3xl border border-slate-100 shadow-sm hover:shadow-xl hover:shadow-slate-200/50 transition-all duration-500;
}
.btn-premium {
  @apply rounded-xl font-bold text-body transition-all duration-300 flex items-center justify-center gap-2;
}
.btn-primary {
  @apply bg-indigo-600 text-white hover:bg-indigo-700 shadow-lg shadow-indigo-200 active:scale-95;
}
.btn-ghost {
  @apply bg-transparent hover:bg-slate-50 border border-slate-100;
}
</style>

