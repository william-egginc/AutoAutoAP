import Foundation

// The widget's pure logic: the snapshot the collector keeps, and the words and times drawn from it. Foundation only, so it is tested on its own
// (Tests/GlanceLogicTests.swift, the same cases as the planner's src/lib/widgetScript.spec.ts). Times in a snapshot are unix seconds, `at` is ms.

struct Fact: Codable, Equatable {
    var at: Double
    var egg: String?
}

/// What GET /glance returns inside `v` (collector/glance.js). A missing or null fact decodes as nil. `p0`: how far the egg being laid is from its last TE
/// to its next at `at` (0...1); the bar fills linearly from there to full at the shift's time. The widget shows the shift, or the prestige once no shift is left; the check-in stays in the snapshot, unused.
struct Snapshot: Codable, Equatable {
    var at: Double
    var saveTime: Double?
    var label: String?
    var checkIn: Fact?
    var shift: Fact?
    var prestige: Fact?
    var p0: Double?
    /// The account's in-game nickname (collector `name`): the header. Absent: Main or Alt.
    var name: String?
    // The three rings (collector be4233746): each ring is a straight line over times held here, so it moves between snapshots.
    /// Where the current stretch began (unix seconds): the middle (shift) ring runs from here to the shift.
    var ss: Double?
    /// When the egg being laid reaches its next TE (unix seconds): the inner ring runs from `pte` at `at` to full here.
    var teAt: Double?
    /// The egg's pure TE progress 0...1 at `at`.
    var pte: Double?
    /// The ascension: its start and the egg laid from each time (the first is Curiosity); it ends at `prestige.at`. The outer (prestige) ring's segments.
    var asc: Asc?
}

struct Seg: Codable, Equatable {
    var e: String
    var at: Double
}

struct Asc: Codable, Equatable {
    var start: Double
    var segs: [Seg]
    /// The outer ring by TE (collector asc.te): per egg its TE at the ascension's start (`from`), now and the plan's target (`to`). Absent: the time segments are drawn.
    var te: [TeRow]? = nil
}

struct TeRow: Codable, Equatable {
    var e: String
    var from: Double
    var now: Double
    var to: Double
}

/// What one account's column draws (Jordan's layout, 19 Dec 2026): the title, when, the countdown (nil once due), the bar (0...1; nil without p0).
struct ShiftView: Equatable {
    var title: String
    var when: String
    var countdown: String?
    var now: Bool
    var progress: Double?
    /// The Prestige state (no shift left): the ring wears the Prestige glyph and the title is "Prestige".
    var isPrestige: Bool = false
}

struct Footer: Equatable {
    var text: String
    var old: Bool
    /// The last read failed, so this is the last good copy.
    var stale: Bool = false
    /// Amber: the snapshot is old, or it could not be refreshed.
    var amber: Bool { old || stale }
}

enum GlanceLogic {
    static func formatter(_ template: String, _ locale: Locale, _ calendar: Calendar) -> DateFormatter {
        let f = DateFormatter()
        f.locale = locale
        f.calendar = calendar
        f.timeZone = calendar.timeZone
        f.setLocalizedDateFormatFromTemplate(template)
        return f
    }

    /// A time with its day: "Today 3:08 PM", "Tomorrow 9:00 AM", another day this year "Dec 21, 3:15 PM", another year "Jan 3, 2028, 3:15 PM". The phone's
    /// own formats. `dayWords: false` leaves out "Today" and "Tomorrow" ("due 3:08 PM"). `yesterday: true` adds "Yesterday" (the footer's "as of").
    static func whenWords(at: Double, now: Date, dayWords: Bool = true, yesterday: Bool = false, locale: Locale = .current, calendar: Calendar = .current) -> String {
        let d = Date(timeIntervalSince1970: at)
        let time = formatter("jm", locale, calendar).string(from: d)
        if calendar.isDate(d, inSameDayAs: now) { return dayWords ? AppWords.today + " " + time : time }
        if dayWords, let t = calendar.date(byAdding: .day, value: 1, to: now), calendar.isDate(d, inSameDayAs: t) { return AppWords.tomorrow + " " + time }
        if yesterday, let y = calendar.date(byAdding: .day, value: -1, to: now), calendar.isDate(d, inSameDayAs: y) { return AppWords.yesterday + " " + time }
        let sameYear = calendar.component(.year, from: d) == calendar.component(.year, from: now)
        let date = formatter(sameYear ? "MMMd" : "yMMMd", locale, calendar).string(from: d)
        return date + ", " + time
    }

    /// "in 2 weeks 3 days", "in 2 days 5 hours", "in 5 hours 12 minutes", "in 33 minutes": the top two non-zero units of weeks, days, hours and minutes,
    /// spelled out. Minutes are the smallest unit and never below one ("in 1 minute" until the time itself).
    static func countdownWords(seconds: Double) -> String {
        var rest = max(1, Int(seconds / 60))
        var parts: [String] = []
        for (size, one, many) in [(10_080, AppWords.week, AppWords.weeks), (1_440, AppWords.day, AppWords.days), (60, AppWords.hour, AppWords.hours), (1, AppWords.minute, AppWords.minutes)] {
            let n = rest / size
            rest %= size
            if n > 0 { parts.append("\(n) " + (n == 1 ? one : many)) }
            if parts.count == 2 { break }
        }
        return AppWords.inWord + " " + parts.joined(separator: " ")
    }

    /// The bar: from `p0` at the snapshot's time, linearly to full at the shift's time (the page's own constant-rate estimate); never below p0, never past 1.
    static func barFill(p0: Double, snapAtSec: Double, shiftAt: Double, nowSec: Double) -> Double {
        let start = min(1, max(0, p0))
        guard shiftAt > snapAtSec else { return nowSec >= shiftAt ? 1 : start }
        let f = min(1, max(0, (nowSec - snapAtSec) / (shiftAt - snapAtSec)))
        return start + (1 - start) * f
    }

    /// "as of Today 2:25 PM", "as of Yesterday 9:10 PM", else "as of Dec 17, 9:41 AM"; ", old" over 6 hours; ", can't reach server" when the last read failed.
    static func footerWords(snapAtMs: Double, now: Date, stale: Bool = false, locale: Locale = .current, calendar: Calendar = .current) -> Footer {
        let at = snapAtMs / 1000
        let old = now.timeIntervalSince1970.rounded(.down) - at.rounded(.down) > Config.oldAfterSeconds
        return Footer(text: AppWords.asOf + " " + whenWords(at: at, now: now, yesterday: true, locale: locale, calendar: calendar) + (old ? AppWords.oldSuffix : "") + (stale ? AppWords.cantReachSuffix : ""), old: old, stale: stale)
    }

    /// "checked Today 6:05 PM": when the collector last answered, apart from the data's own "as of" (a refresh that found nothing new still moves it).
    static func checkedWords(checkedAt: Double, now: Date, locale: Locale = .current, calendar: Calendar = .current) -> String {
        AppWords.checked + " " + whenWords(at: checkedAt, now: now, yesterday: true, locale: locale, calendar: calendar)
    }

    /// The column's content: nil when the snapshot has neither a shift nor a prestige. With no shift the prestige takes its place (Jordan, 19 Dec 2026: "Prestige
    /// should show once shifts run out"): the title "Prestige", the same time line, countdown and bar (from `p0`, to full at the prestige). Before the time: its
    /// day word, the countdown and the bar. From the time on: "Shift to Humility now" (bold) or "Prestige now", with "due 3:08 PM", no countdown, the bar full,
    /// until a newer snapshot moves on.
    static func shiftView(_ v: Snapshot, now: Date, locale: Locale = .current, calendar: Calendar = .current) -> ShiftView? {
        let isPrestige = v.shift == nil
        guard let s = v.shift ?? v.prestige else { return nil }
        let nowSec = now.timeIntervalSince1970.rounded(.down)
        let base = isPrestige ? AppWords.prestige : ((s.egg ?? "").isEmpty ? "Shift" : "Shift to " + s.egg!)
        if s.at > nowSec {
            let bar = v.p0.map { barFill(p0: $0, snapAtSec: v.at / 1000, shiftAt: s.at, nowSec: nowSec) }
            return ShiftView(title: base, when: whenWords(at: s.at, now: now, locale: locale, calendar: calendar), countdown: countdownWords(seconds: s.at - nowSec), now: false, progress: bar, isPrestige: isPrestige)
        }
        let due = whenWords(at: s.at, now: now, dayWords: false, locale: locale, calendar: calendar)
        return ShiftView(title: isPrestige ? AppWords.prestigeNow : AppWords.shiftNow(s.egg), when: AppWords.due(due), countdown: nil, now: true, progress: v.p0 == nil ? nil : 1, isPrestige: isPrestige)
    }

    /// When the picture changes by itself, so the timeline can have an entry then. Only moments after `now`, within 24 hours, in order, at most ~160:
    /// the shift's time (it flips to "now"), the moment the snapshot turns old, the next midnight (Today becomes Tomorrow), the countdown's own steps
    /// (every minute in the last hour before the shift, every 15 minutes before that), and the bar's steps (the same ones).
    static func transitionDates(_ v: Snapshot, now: Date, calendar: Calendar = .current) -> [Date] {
        let nowSec = now.timeIntervalSince1970
        let limit = nowSec + 86_400
        var t: [Double] = [v.at / 1000 + Config.oldAfterSeconds + 1]
        if let m = calendar.nextDate(after: now, matching: DateComponents(hour: 0, minute: 0, second: 0), matchingPolicy: .nextTime) { t.append(m.timeIntervalSince1970) }
        if let s = v.shift ?? v.prestige, s.at > nowSec {
            t.append(s.at)
            var k = 1.0
            while s.at - k * 60 > nowSec && k <= 60 { t.append(s.at - k * 60); k += 1 }
            var j = 1.0
            while s.at - 3600 - j * 900 > nowSec && s.at - 3600 - j * 900 < limit { t.append(s.at - 3600 - j * 900); j += 1 }
        }
        return Array(Set(t.filter { $0 > nowSec && $0 < limit })).sorted().map { Date(timeIntervalSince1970: $0) }
    }

    /// The header: the nickname when the snapshot has one that is plain (1-20 of A-Za-z0-9 space _ -, nothing ID-shaped, checked again here), else Main or Alt.
    static func headerName(_ v: Snapshot?, fallback: String) -> String {
        guard let n = v?.name, n == n.trimmingCharacters(in: .whitespaces),
              n.range(of: "^[A-Za-z0-9 _-]{1,20}$", options: .regularExpression) != nil,
              n.range(of: "EI[0-9]{16}|[0-9]{16}", options: [.regularExpression, .caseInsensitive]) == nil else { return fallback }
        return n
    }

    /// A player ID as typed or pasted: trimmed and upper-cased, and only if it is exactly "EI" and 16 digits (nothing around it). Nil otherwise.
    static func normalizedPlayerId(_ s: String) -> String? {
        let t = s.trimmingCharacters(in: .whitespacesAndNewlines).uppercased()
        return t.range(of: "^EI[0-9]{16}$", options: .regularExpression) != nil ? t : nil
    }

    /// An ID as shown after Save: never in full, only its last four digits ("EI" and twelve dots, then 3456). From the last four, not the ID.
    static func maskedPlayerId(last4: String) -> String {
        "EI" + String(repeating: "\u{2022}", count: 12) + last4
    }
}
