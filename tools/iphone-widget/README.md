# iPhone widget for the Ascension Planner

A small app and a home screen widget (Swift, WidgetKit, iOS 17 or later) that show your next egg shift, when it is, and three rings: this ascension's eggs, the time to the next shift, and your Truth Eggs. No third-party packages.

It isn't in the App Store. You build it yourself in Xcode and put it on your own phone.

1. Install Xcode and [XcodeGen](https://github.com/yonaskolb/XcodeGen).
2. In `project.yml`, replace the two placeholders: `BUNDLE_PREFIX` (any name of your own, like `com.yourname.aaapwidget`) and `DEVELOPMENT_TEAM` (your Apple developer Team ID).
3. Run `xcodegen` in this folder, open the project, pick your phone and press Run. With a free Apple account the app has to be put on again every 7 days.
4. On the planner site, open My Runs once with the widget turned on, so there is something to show. Then open the app and add your player ID. The ID stays in the phone's Keychain and is never sent; the app only sends a read code worked out from it.

- `Shared/` is used by both the app and the widget: reading the server (`GlanceClient`, `Config`), what the numbers mean (`GlanceLogic`), and how it looks (`GlanceLook`, `GlanceRing`, `GlanceViews`).
- `Harness/run-logic-check.sh` runs the logic tests on a Mac without Xcode.
- `scriptable/aaap-widget.js` is an older version for the Scriptable app.
- [NOTES.md](NOTES.md) has the full design notes.

It isn't affiliated with Egg, Inc. or Auxbrain.
