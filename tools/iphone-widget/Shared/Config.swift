import Foundation

/// The few things to change, in one place.
enum Config {
    /// The collector: LIVE (its /glance has been live since 19 Dec 2026). To try the TEST one, swap which of the two lines is commented (one constant).
    static let collectorBase = "https://ascension-chain-collector.williamthe5thc.workers.dev"
    // static let collectorBase = "https://ascension-chain-collector-test.williamthe5thc.workers.dev" // TEST

    /// The widget's kind (WidgetKit's name for it), shared by the widget and its refresh button.
    static let widgetKind = "AAAPGlanceWidget"

    /// The widget's look: three rings (Jordan, 19 Dec 2026, 10 PM), the single ring, or the border round the box (round 10). One constant; the preview can try all three.
    static let widgetShape: WidgetShape = .threeRings

    /// The card behind it: translucent was asked for. What iOS does with it on the Home Screen is decided by iOS (see the note); `.solid` is the fallback.
    static let cardFill: CardFill = .translucent

    /// What a tap on the widget opens.
    static let plannerURL = URL(string: "https://egg-beta.williamstest.fyi/")!

    /// A snapshot older than this is "old" (amber, and the word).
    static let oldAfterSeconds: Double = 6 * 3600

    /// Keep the player ID itself in the Keychain (Jordan's OK, 19 Dec 2026: "other widgets already take the EID"). The widget does not need it: it reads with
    /// the code worked out from it, which is kept separately, so false here keeps only that code and the last four digits for the masked line.
    static let keepPlayerId = true

    /// The App Group and the Keychain access group are read from Info.plist (set once in project.yml from BUNDLE_PREFIX), so the
    /// bundle ID is the only place a placeholder has to be replaced.
    static var appGroup: String { (Bundle.main.object(forInfoDictionaryKey: "AAAPAppGroup") as? String) ?? "" }
    static var keychainGroup: String { (Bundle.main.object(forInfoDictionaryKey: "AAAPKeychainGroup") as? String) ?? "" }
}
