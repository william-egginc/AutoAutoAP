import Foundation

/// Every word the app and the widget show that is not a time or the snapshot's own text. Change them here only.
/// before the app is built for his phone. 12-hour times follow the phone's format; never "this device".
enum AppWords {
    // The widget
    static let widgetName = "AutoAutoAP"
    static let widgetDescription = "Your next shift with a countdown, inside three rings: Truth Eggs this ascension, time to the next shift, and the current egg\u{2019}s Truth Eggs. Small: one account. Medium: two."
    // Reading the rings (Jordan OK'd the four lines, 21 Dec 2026; the same words as the planner's My runs key, lib/ringsKey.ts)
    static let ringsKeyTitle = "Reading the rings"
    static let ringsKeyRows: [(name: String, text: String)] = [
        ("Outer ring:", "Truth Eggs earned this ascension, one piece per egg. A full ring means the prestige is ready."),
        ("Middle ring:", "time to your next shift, in the colour of the egg you are on now."),
        ("Inner ring:", "Truth Eggs for the egg you are on now."),
        ("Dotted grey rings", "mean the numbers are old."),
    ]
    static let widgetNoCode = "No player ID yet. Open the app to add one."
    static let widgetUnreachable = "Can\u{2019}t reach the planner\u{2019}s server."
    static let widgetNoData = "No data yet for this account. Open My Runs on the planner."
    static let cantReachSuffix = ", can\u{2019}t reach server"
    static let refreshAccessibility = "Refresh"
    static let entityTitle = "Account"
    static let pickFirst = "Account"
    static let pickSecond = "Second account (medium widget)"
    static let pickDescription = "Small: the account it shows. Medium: the two it shows. Left empty, it takes the accounts in your list from the top."
    static func accountN(_ n: Int) -> String { "Account \(n)" }
    // The column (Jordan's layout, 19 Dec 2026)
    static let today = "Today"
    static let tomorrow = "Tomorrow"
    static let yesterday = "Yesterday"
    static let inWord = "in"
    static let week = "week", weeks = "weeks", day = "day", days = "days", hour = "hour", hours = "hours", minute = "minute", minutes = "minutes"
    // The short countdown (Design's ring spec): "3d 2h", "2h 5m", "45m", "<1m". DRAFT: Words checks it, Jordan OKs it.
    static let shortDay = "d", shortHour = "h", shortMinute = "m"
    static let shortUnderMinute = "<1m"
    static let asOf = "as of"
    // The footer (Jordan, 19 Dec 2026, 8:08 PM): the save's own time, worded like the planner: "from your save of today at 4:12 PM", "... of Dec 19 at 4:12 PM".
    static let fromYourSaveOf = "from your save of"
    static let atWord = "at"
    static let checked = "checked"
    static let oldSuffix = ", old"
    static let noShift = "No shift ahead."
    /// VoiceOver only (the outer ring is a picture): said when the ring's start is the plan's, not the ascension's.
    static let outerRingFromPlan = "The outer ring starts at the plan\u{2019}s start; the earlier part of this ascension is not known."
    static let shiftToLabel = "Shift to"
    static let nowWord = "now"
    static let prestige = "Prestige"
    static let prestigeNow = "Prestige now"
    static func shiftNow(_ egg: String?) -> String { (egg ?? "").isEmpty ? "Shift now" : "Shift to " + egg! + " now" }
    static func due(_ time: String) -> String { "due " + time }
    // The app
    static let title = "AutoAutoAP widget"
    static let intro = "Add the player ID for each account you want on the widget. It stays in this phone\u{2019}s Keychain and is never sent anywhere; the widget reads your numbers with a code worked out from it."
    static let codeField = "Player ID"
    static let paste = "Paste"
    static let save = "Save"
    static let removeAccount = "Remove account"
    static let removeConfirmTitle = "Remove this account?"
    static let removeConfirmMessage = "Its player ID is deleted from this phone, and the account leaves the widget."
    static let addAccount = "Add account"
    static let previewLink = "Widget preview"
    static let newAccount = "New account"
    static let cancel = "Cancel"
    static let refreshing = "Refreshing"
    static func checkedLine(_ when: String) -> String { "Checked " + when }
    static let refresh = "Refresh"
    static let noAccounts = "No accounts yet. Tap + to add one."
    static let limitReached = "That is the most accounts the widget keeps."
    static let replace = "Replace"
    static let saved = "Saved"
    static let notACode = "That is not a player ID. It starts with EI and has 16 digits."
    static let gotData = "Found numbers as of"
    static let noDataYet = "No data yet. Open My Runs on the planner."
    static let noCodeYet = "No player ID yet"
    static func showingLast(_ asOf: String) -> String { "Showing the last numbers, " + asOf + "." }
}
