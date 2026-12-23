# AutoAutoAP iPhone widget app (Swift, WidgetKit)

Written 19 Dec 2026 on a Mac WITHOUT Xcode, so it has not been built into an app yet. What was checked here: the pure logic compiles and passes all the
tests (`sh Harness/run-logic-check.sh`, a stand-in for XCTest), and the widget and shared code type-checks against the macOS SDK. The SwiftUI app screen
(`App/ContentView.swift`, UIKit) and the signing and entitlements are untested until the first build. Keep the Scriptable script (`scriptable/aaap-widget.js`) as the backup.

No third-party packages. iOS 17 or later (his phone is on 27). Swift 5.9 language mode.

## What it is
- **Host app** (`App/`): the list of accounts (20 Dec 2026: "+" adds one, "Remove account" deletes one; up to 8), each with a **player ID** (since 19 Dec 2026,
  Jordan's option A "the EID version"; other widgets already take the ID). Type or paste it into a secure field, Save. It is checked (exactly "EI" and 16
  digits), kept in the Keychain, the widget's read code is worked out from it, and the widgets reload. After Save it shows only as "EI", dots and the last four
  digits, with Replace. It is never sent anywhere. **"+" opens a New account section at the bottom** (scrolled into view, the cursor in its Player ID field); nothing is stored until Save works, Cancel or leaving the app drops it, so no blank account is ever kept. An account is named by its nickname once a snapshot has told it, else "Account 1", "Account 2". A refresh
  button in the top bar (and a pull down) reads every account again and reloads the widgets, with a spinner while it runs; under each account a plain line says what the read came to, and "Checked Today 6:05 PM" says when the server last answered, apart from the data's own "as of" (a refresh that found nothing new still moves it).
- **Saved IDs carry over.** The first time the new version runs (app or widget), the list is made from the old Main and Alt slots that hold anything, in that
  order, under their OLD ids ("Main", "Alt" are now just the Keychain item names). Nothing is copied or re-typed; the IDs, codes, last four digits and snapshots stay
  where they were. An empty result is not stored (before the first unlock after a restart the Keychain cannot be read, and an empty list kept then would hide the accounts).
- **Widget extension** (`Widget/`): one widget, small or medium.
  - **Small**: one account. Edit Widget, Account: any saved account (the picker lists them, by nickname). Two small widgets with different accounts work in a Smart
    Stack. Left empty: the first account in the list.
  - **Medium**: two accounts side by side: Account and "Second account (medium widget)". Left empty: the first two in the list; a second the same as the first
    becomes the next in the list; a removed account is ignored the same way. With one account saved, one column.
  - **Layout**: the name has its own full line, then the title, the time, the countdown (13 pt, its own line), the bar, "as of …", and "checked …" with the refresh button at its end.
  - **Edit Widget** asks for "Account" on small and "Account" plus "Second account (medium widget)" on medium (a parameter summary).
  - **Refresh**: the widget has no button (taken off 19 Dec 2026, deleted 21 Dec): iOS decides when it reads again. The APP has a refresh arrow and a pull down. **Flip is gone** (each widget picks its account; a Smart Stack of widgets replaces it).
  - **What it says when something is wrong** (`Loaded`): no ID: "No player ID yet. Open the app to add one."; the server could not be reached and nothing earlier is kept:
    "Can\u2019t reach the planner\u2019s server." (amber); the server holds nothing (404): "No data yet for this account. Open My Runs on the planner."; the server could not be
    reached but an earlier copy exists: the numbers, with the footer "as of Today 2:25 PM, can\u2019t reach server" (amber; ", old, can\u2019t reach server" when also over 6 hours).
  - After updating from the Main/Alt/Flip version, existing widgets forget their picked account (the setting changed type) and show the first account until
    Edit Widget is used once on each.
- Reads `GET /glance?t=<code>` from the collector. **`Shared/Config.swift` `collectorBase`: LIVE now (TEST on the next line, commented; one constant).**
- Same layout as the Scriptable script (Jordan's own, 19 Dec 2026), one column per account (small: one; medium: two side by side): the account and, on the
  right, a countdown ("in 2 weeks 3 days", "in 2 days 5 hours", "in 5 hours 12 minutes", "in 33 minutes": the top two non-zero units; our own words, not
  `.relative`); "Shift to Humility"; when ("Today 3:08 PM", "Tomorrow 9:00 AM", else "Dec 21, 3:15 PM" or with the year); a progress bar; "as of Today 2:25 PM"
  ("Yesterday ...", else a date; amber ", old" over 6 hours). Once the time passes: "Shift to Humility now" in bold, "due 3:08 PM", no countdown, the bar
  full, until a newer snapshot. The bar fills linearly from `p0` (the snapshot's new field: how far the egg being laid is from its last TE to its next) to full at the
  shift's time; with no `p0` there is no bar. Check-in and prestige are not shown. Plain grey/system styling. Timeline entries: the shift's time, midnight, the
  snapshot turning old, every minute in the last hour before the shift, every 15 minutes before that, up to a day ahead (iOS asks again in 15 minutes).
- **The codes are worked out on the phone** (`Shared/GlanceCodes.swift`, CryptoKit): k = hex SHA-256("aaap-follow-v1:" + the ID), t = the first 22 base64url
  characters of SHA-256("aaap-glance-read-v1:" + k). The widget does `GET /glance?t=<t>`; the page writes with the matching secret derived from the same k. One
  shared test vector (placeholder ID, k, t, w) is pinned in `Tests/GlanceLogicTests.swift`, the planner's `src/lib/glance.spec.ts` and `widgetScript.spec.ts`.
- **What the Keychain holds** (`Shared/GlanceStore.swift`), shared by the app and the widget through a **keychain access group** (a Keychain is not shared by an
  App Group alone): the player ID per account, WhenUnlockedThisDeviceOnly (never leaves this phone, not in a backup to another device, readable only unlocked);
  and the read code worked out from it, AfterFirstUnlockThisDeviceOnly, so a widget can refresh while the phone is locked (a code, not an ID: it only reads the
  widget's numbers). The widget itself never needs the ID. `Config.keepPlayerId = false` keeps no ID at all (only the code and the last four digits).
  The last four digits, the last good snapshots (times, an egg name, a nickname) and the list of accounts are in the App Group's UserDefaults. Both group names come from Info.plist keys, set once from
  `BUNDLE_PREFIX`.

- **Look** (Jordan, 19 Dec 2026, from Design's ring spec): the progress is a BORDER round the widget's rounded edge (4 pt stroke inset 4 pt, starting at the top centre, clockwise, round caps; the track is the accent at 24%), in the shift's accent (five egg colours, Prestige teal; grey when old, empty when there is nothing to show). With two accounts on medium each gets its own box and border; with one, the border goes round the whole card. The widget turns its content margins off (`contentMarginsDisabled`) and the boxes draw their own. The egg is the game's OWN artwork beside the countdown (below). One countdown only: the short form ("3d 1h", bold); the spelled-out one is only the VoiceOver label. Corner radius assumed 22 pt (the system widget corner); `ContainerRelativeShape` gives no radius to a custom path, so the border is circular-cornered at about that size and concentric with the card to within a point or so.
- **Line order** (Jordan, 19 Dec 2026, 8:08 PM): 1) the account's name (the egg picture at the end of that line); 2) one bold-ish sentence with the countdown in it: "Shift to Integrity in 3d 1h" (it wraps after the egg name on a narrow widget; the countdown never splits), due: "Shift to Integrity now", and with no shift left "Prestige in 2d 3h" / "Prestige now"; 3) the full date, Today/Tomorrow kept ("due 3:08 PM" once passed); 4) the footer: the SAVE's time, "from your save of today at 4:12 PM" / "yesterday at …" / "Dec 19 at …" (the snapshot's own `saveTime`; with none, the old "as of …"), amber with ", old" (the page has not sent for over six hours) and ", can't reach server"; the refresh button at its end, and "checked …" under it on small only. VoiceOver reads the spelled-out countdown.
- **Trimmed (Jordan, 19 Dec 2026, 8:26 PM)**: the widget no longer shows the egg picture (or its tinted silhouette), the refresh button or the "checked" line. Its lines are: the account name, "Shift to Integrity in 3d 1h", the date, "from your save of today at 4:12 PM", inside the progress border. The code for them was DELETED on 21 Dec 2026 (`EggIcon`, the six game egg images, `RefreshControl`, `RefreshGlanceIntent`, the `refresh` parameter, `RingLook.art`); a copy is in `../ios-before-j-tidy-2026-12-21`. The APP keeps its refresh arrow, the pull down and the "Checked …" lines.
- **The circle (Jordan's pick, 19 Dec 2026 evening; Design's mock a mock-up)**: a progress RING 126 pt, 9 pt stroke, in the shift's accent, 24% track, from 12 o'clock clockwise, round caps (grey and the footer amber when old or can't reach). Inside it, top to bottom: the account name (9.5 pt), "Shift to", the egg ("Integrity", 17 pt bold), the date ("Dec 22, 9:16 PM"; Today/Tomorrow kept), "in 3d 1h" (the "in" small, the countdown 20 pt bold). Due: "Shift to / Integrity / now" and "due 8:02 PM". Prestige (no shift left): "Prestige" in place of the two shift lines. "from your save of today at 4:12 PM" is tiny (8.5 pt, up to two lines) under the ring. Medium: one ring per account. `Config.widgetShape` switches back to the border (`.border`); the preview has a switch for it.
- **Translucent card** (`Config.cardFill`, `CardFillView`): a thin material under a 45% tint of the card colour (`.solid` is the fallback). See the note for what iOS does with it.
- **THE THREE RINGS (Jordan, 19 Dec 2026, 10 PM; Design's v3; the default, `Config.widgetShape = .threeRings`; `.circle` and `.border` stay switchable)**: 130 pt across; the OUTER ring (4 pt) is the ascension to the prestige, a segment per egg laid in visit order (the first is Curiosity), filled up to now; the MIDDLE ring (8 pt) is the stretch to the next shift (to the prestige once no shift is left), in the colour of the egg the account is ON (the latest segment at or before now; the next egg's colour without an ascension); the INNER ring (4 pt) is the egg's TE progress in the Truth egg's violet. 2 pt gaps; tracks are the colour at 24%. Old or can't reach: every fill is neutral grey and DOTTED (3 on, 3 off), the tracks stay solid and faint. Segments under 2% of the ring merge into their neighbour. Inside the 90 pt hole, Jordan's order (name 9 pt / "Shift to" 9 / the egg 14.5 heavy / the date 9 / "in" 9 + the countdown 15 heavy), "from your save of …" (8.5 pt) under the rings. Each ring is a straight line over times the snapshot holds (`ss`, `shift.at`, `teAt`/`pte`, `asc`, `prestige.at`), so the rings move between snapshots (`GlanceLogic.ringsLook`). Colours: Design's egg palette (`Accent.hex`), sampled from the egg artwork; it replaced the amber/blue/purple/rose/green set for the single ring and the border too.
- **Widget preview** (a link at the bottom of the app, "Widget preview"): draws the REAL widget views (`Shared/GlanceViews.swift`, the same file the widget uses) at small (158 x 158) and medium (338 x 158) in a card, for each account's live data and for the made-up states in `Shared/PreviewSamples.swift` (coming per egg, due now, old, can't reach, long nickname, 19+ character egg title, no shift, no data, no ID), with Dark and Large text switches. On a Mac without Xcode: `sh Harness/render-preview.sh` writes the same sheet to PNG files (`../preview-renders`).

## No game artwork; the app icon
Since 21 Dec 2026 nothing in this project is the game's artwork: the six egg images are gone, and the eggs, rings and glyphs are our own drawings and colours. The app icon is Design's three rings (`Shared/Assets.xcassets/AppIcon.appiconset`: one 1024 px image with the dark and tinted appearances for iOS 18; source `wireframes/app-icon/icon.html`); the app target's `ASSETCATALOG_COMPILER_APPICON_NAME` is `AppIcon`, the widget's stays empty. Not yet seen on a phone.

## Files
```
project.yml            XcodeGen spec (the only two placeholders: BUNDLE_PREFIX, DEVELOPMENT_TEAM)
Shared/                Config, GlanceLogic (pure), GlanceStore (Keychain, defaults), GlanceClient (GET /glance), AppWords (every word; DRAFT)
App/                   the host app (SwiftUI)
Widget/                the widget (WidgetKit, App Intents)
Tests/                 GlanceLogicTests.swift (XCTest): the same cases as the planner's src/lib/widgetScript.spec.ts, plus the JSON, the code shape, the timeline moments
Harness/               run-logic-check.sh: runs those tests on a Mac with only Command Line Tools
```

## Build on the Mac with Xcode (game hands)
1. Put this folder on the Mac. In `project.yml` set `BUNDLE_PREFIX` (for example `com.<something>.aaapwidget`) and `DEVELOPMENT_TEAM` (the 10-character Team ID).
   Everything else follows from those two: the widget is `<prefix>.widget`, the App Group `group.<prefix>`, the keychain group `<TeamID>.<prefix>.shared`.
2. `brew install xcodegen` (once), then in this folder `xcodegen generate`. It writes `AAAPWidget.xcodeproj`. (No Homebrew or XcodeGen? Manual route below.)
3. Open `AAAPWidget.xcodeproj`. For all three targets check Signing & Capabilities: Team is set; the app and the widget both show **App Groups** (`group.<prefix>`)
   and **Keychain Sharing** (`<prefix>.shared`). Xcode registers the App Group and the identifiers with the developer account on the first build.
4. Run the tests: Product, Test (the scheme AAAPWidget runs AAAPWidgetTests). They should all pass. (On a Mac with no Xcode: `sh Harness/run-logic-check.sh`.)
5. Plug in the iPhone, trust the Mac, choose it as the destination, Run. First time: Settings, General, VPN & Device Management, trust the developer app. Turn on
   Developer Mode if asked.
6. In the app, tap + for each account, type or paste its player ID and Save (accounts saved by the earlier version are already there). Then long-press the
   home screen, +, AutoAutoAP, small or medium.
A free account's signature lasts 7 days; Jordan's paid developer account lasts a year.

### Manual route (no XcodeGen)
New Xcode project, iOS App, SwiftUI, name `AAAPWidget`. Add a Widget Extension target (untick Live Activity and Control; tick "Include Configuration App Intent"), name `AAAPWidgetExtension`;
delete the template files it makes. Add the files: `App/*.swift` to the app, `Widget/*.swift` to the extension, `Shared/*.swift` to BOTH (and to a Unit Testing Bundle target
that also takes `Tests/GlanceLogicTests.swift`). Capabilities on app and extension: App Groups (`group.<prefix>`) and Keychain Sharing (`<prefix>.shared`). Add to both Info.plists the
keys `AAAPAppGroup` = `group.<prefix>` and `AAAPKeychainGroup` = `$(AppIdentifierPrefix)<prefix>.shared`. iOS deployment target 17.0.

## Words that need Jordan's OK before this is built for his phone (`Shared/AppWords.swift`)
Widget: "AutoAutoAP" (the name), "Your next shift, with a countdown and a progress bar. Small: one account. Medium: two.", "No player ID yet. Open the app to add one.",
"Can\u2019t reach the planner\u2019s server.", "No data yet for this account. Open My Runs on the planner.", ", can\u2019t reach server", "checked <when>" (widget), "Checked <when>" (app), "New account", "Cancel", "Refreshing" (VoiceOver) (after "as of \u2026"), "Refresh" (VoiceOver on the button).
Edit Widget screen: "Account", "Second account (medium widget)", "Small: the account it shows. Medium: the two it shows. Left empty, it takes the accounts in your list from the top.";
accounts are named by nickname, else "Account 1", "Account 2".
App: "AutoAutoAP widget", "Add the player ID for each account you want on the widget. It stays in this phone\u2019s Keychain and is never sent anywhere; the widget reads your numbers with a code worked out from it.", "Player ID", "Paste", "Save",
"Replace", "Remove account", "Remove this account?", "Its player ID is deleted from this phone, and the account leaves the widget.", "Add account" and "Refresh" (VoiceOver on + and the arrow),
"No accounts yet. Tap + to add one.", "That is the most accounts the widget keeps.", "Saved", "That is not a player ID. It starts with EI and has 16 digits.", "Found numbers as of <time>",
"Showing the last numbers, as of <time>.", "No data yet. Open My Runs on the planner.", "No player ID yet".
Times and dates come from the phone's own format. Nothing says "this device".

## Known gaps, honestly
- Not built here: expect to fix small compile errors on the first Xcode build (the logic and widget files were type-checked on the macOS SDK, the iOS-only app screen was not).
- The widget cannot know the planner changed since the last snapshot: as with the script, the footer says "as of" and goes amber ", old" over 6 hours.
- The refresh button needs iOS 17 interactive widgets. WidgetKit may limit how often a widget reloads; a tap is a user action and normally goes through.
- The widget's Edit screen is not tested here (no Xcode): the account picker (`AccountEntity`/`AccountQuery`) type-checks on the macOS SDK only.
- No QR scan yet (needs a QR on the planner's card).
