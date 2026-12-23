import Foundation

// The widget's colours and ring state as pure logic (Design's ring spec, 19 Dec 2026). Foundation only,
// so Tests/GlanceLogicTests.swift pins the tokens and the states; the views only draw what this says.

/// The accent of a shift: one pair per egg, one for Prestige, grey for anything else (and for an old snapshot).
enum Accent: Equatable {
    case curiosity, integrity, humility, resilience, kindness, prestige, te, grey

    /// The egg's accent by the name the snapshot carries ("Humility"); an unknown or missing name is grey.
    static func forEgg(_ name: String?) -> Accent {
        switch (name ?? "").trimmingCharacters(in: .whitespaces).lowercased() {
        case "curiosity": return .curiosity
        case "integrity": return .integrity
        case "humility": return .humility
        case "resilience": return .resilience
        case "kindness": return .kindness
        default: return .grey
        }
    }

    /// RGB as 0xRRGGBB. Light and dark. The five eggs are Design's palette sampled from the egg artwork (19 Dec 2026) and lightened or darkened per card for contrast;
    /// `te` is the Truth egg's violet (the TE ring); Prestige teal is the single ring's Prestige state; grey is the old-snapshot fill.
    func hex(dark: Bool) -> UInt32 {
        switch self {
        case .curiosity: return dark ? 0x8FA6C2 : 0x1E293A
        case .integrity: return dark ? 0xBDB197 : 0x80735A
        case .humility: return dark ? 0xCFE6FF : 0x5A82AB
        case .resilience: return dark ? 0xFFD84A : 0xA37A00
        case .kindness: return dark ? 0x3AA0FF : 0x0A6FD8
        case .te: return dark ? 0xD678FF : 0x9D1CD8
        case .prestige: return dark ? 0x2DD4BF : 0x0F766E
        case .grey: return dark ? 0x6B7280 : 0x9CA3AF
        }
    }
}

/// What the ring and the glyph inside it draw.
struct RingLook: Equatable {
    /// 0...1: how much of the ring is filled (the bar's value; 0 with no value).
    var progress: Double
    /// Due now: a filled egg and a full ring. Coming (and everything else): an outline egg.
    var filled: Bool
    var accent: Accent
    /// The tinted-mode silhouette is the Prestige arrow, not an egg.
    var glyphIsPrestige: Bool = false
}

extension GlanceLogic {
    /// "3d 2h", "2h 5m", "45m", "5h", "<1m": the largest non-zero unit of days, hours and minutes and the next one down when it is not zero, everything else rounded
    /// DOWN (so 59 m 59 s is "59m", and a minute and a half is "1m"). No weeks: twenty days is "20d". Under a minute: "<1m".
    static func shortCountdown(seconds: Double) -> String {
        let total = max(0, Int(seconds))
        guard total >= 60 else { return AppWords.shortUnderMinute }
        let d = total / 86_400, h = (total % 86_400) / 3_600, m = (total % 3_600) / 60
        let parts: [(Int, String)] = [(d, AppWords.shortDay), (h, AppWords.shortHour), (m, AppWords.shortMinute)]
        guard let i = parts.firstIndex(where: { $0.0 > 0 }) else { return AppWords.shortUnderMinute }
        var out = "\(parts[i].0)" + parts[i].1
        if i + 1 < parts.count, parts[i + 1].0 > 0 { out += " \(parts[i + 1].0)" + parts[i + 1].1 }
        return out
    }

    /// The short countdown for a snapshot's shift: nil once it is due (the title says "now") or with no shift.
    static func shortCountdown(_ v: Snapshot, now: Date) -> String? {
        guard let s = v.shift ?? v.prestige else { return nil }
        let nowSec = now.timeIntervalSince1970.rounded(.down)
        return s.at > nowSec ? shortCountdown(seconds: s.at - nowSec) : nil
    }

    /// The border's look for a snapshot as the footer sees it: grey whenever the footer is amber (the snapshot is over six hours old, or the last read failed), so
    /// amber stays the one warning colour and only the footer wears it (Design, 19 Dec 2026).
    static func ringLook(_ v: Snapshot?, now: Date, stale: Bool, locale: Locale = .current, calendar: Calendar = .current) -> RingLook {
        let amber = v.map { footerWords(snapAtMs: $0.at, now: now, stale: stale, locale: locale, calendar: calendar).amber } ?? false
        return ringLook(v, now: now, old: amber)
    }

    /// The ring's look: the egg's accent and the bar's value while coming; a full ring and a filled egg once due; grey everywhere for an old snapshot, a missing
    /// one, or neither a shift nor a prestige (an empty track). `old`: the snapshot is over six hours old.
    static func ringLook(_ v: Snapshot?, now: Date, old: Bool) -> RingLook {
        guard let v = v, let s = v.shift ?? v.prestige else { return RingLook(progress: 0, filled: false, accent: .grey) }
        let sv = shiftView(v, now: now)
        let prestige = sv?.isPrestige ?? false
        // An old snapshot is grey, but the glyph keeps its kind: shape, not colour, tells a Prestige from an egg.
        let accent: Accent = old ? .grey : (prestige ? .prestige : Accent.forEgg(s.egg))
        if sv?.now == true { return RingLook(progress: 1, filled: true, accent: accent, glyphIsPrestige: prestige) }
        return RingLook(progress: min(1, max(0, sv?.progress ?? 0)), filled: false, accent: accent, glyphIsPrestige: prestige)
    }
}

/// Jordan's line order (19 Dec 2026, 8:08 PM): the account name; one sentence "Shift to Integrity in 3d 1h" (the countdown in it, bold); the full date; and the save's own
/// time as the footer. The pieces below are pure so the tests pin them.
extension GlanceLogic {
    /// "today at 4:12 PM", "yesterday at 9:10 PM", else "Dec 19 at 4:12 PM" (with the year in another year): the save's time in a sentence after "from your save of".
    static func saveWhenWords(at: Double, now: Date, locale: Locale = .current, calendar: Calendar = .current) -> String {
        let d = Date(timeIntervalSince1970: at)
        let time = formatter("jm", locale, calendar).string(from: d)
        let day: String
        if calendar.isDate(d, inSameDayAs: now) {
            day = AppWords.today.lowercased()
        } else if let y = calendar.date(byAdding: .day, value: -1, to: now), calendar.isDate(d, inSameDayAs: y) {
            day = AppWords.yesterday.lowercased()
        } else {
            let sameYear = calendar.component(.year, from: d) == calendar.component(.year, from: now)
            day = formatter(sameYear ? "MMMd" : "yMMMd", locale, calendar).string(from: d)
        }
        return day + " " + AppWords.atWord + " " + time
    }

    /// The footer: "from your save of today at 4:12 PM", then ", old" over six hours since the page last sent it, then ", can't reach server" when the last read failed
    /// (amber for either). A snapshot with no save time keeps the "as of" footer.
    static func saveFooterWords(_ v: Snapshot, now: Date, stale: Bool, locale: Locale = .current, calendar: Calendar = .current) -> Footer {
        let base = footerWords(snapAtMs: v.at, now: now, stale: stale, locale: locale, calendar: calendar)
        guard let st = v.saveTime else { return base }
        let text = AppWords.fromYourSaveOf + " " + saveWhenWords(at: st, now: now, locale: locale, calendar: calendar) + (base.old ? AppWords.oldSuffix : "") + (stale ? AppWords.cantReachSuffix : "")
        return Footer(text: text, old: base.old, stale: stale)
    }

    /// The one sentence: `lead` ("Shift to Integrity", "Prestige", or "Shift to Integrity now" / "Prestige now" once due) and, before the time, `tail` ("in 3d 1h", its pieces
    /// joined with no-break spaces so the countdown never splits). nil with nothing to show.
    static func headline(_ v: Snapshot, now: Date, locale: Locale = .current, calendar: Calendar = .current) -> (lead: String, tail: String?)? {
        guard let sv = shiftView(v, now: now, locale: locale, calendar: calendar) else { return nil }
        guard !sv.now, let short = shortCountdown(v, now: now) else { return (sv.title, nil) }
        return (sv.title, (AppWords.inWord + " " + short).replacingOccurrences(of: " ", with: "\u{00A0}"))
    }
}

/// The widget's shape: the ring (Jordan's pick, 19 Dec 2026, evening) or the border round the box (round 10, kept switchable: `Config.widgetShape`).
enum WidgetShape: CaseIterable { case circle, border, threeRings }

/// The card behind it: solid (#F2F2F7 / #1C1C1E) or translucent (a material and a low-opacity tint). iOS decides what the Home Screen does with a translucent one.
enum CardFill: CaseIterable { case solid, translucent }

/// One line inside the circle (Jordan's order): the lines of "Shift to / Integrity / Dec 22, 9:16 PM / in 3d 1h".
struct CircleRow: Equatable {
    enum Kind: Equatable { case label, title, date, countdownWord, countdown, now }
    var text: String
    var kind: Kind
}

extension GlanceLogic {
    /// The lines inside the ring, top to bottom (the account name is drawn above them, apart):
    /// coming shift  "Shift to", "Integrity", the date, "in" + "3d 1h";   due  "Shift to", "Integrity", "now", "due 8:02 PM";
    /// Prestige (no shift left)  "Prestige", the date, "in" + "2d 3h";   due  "Prestige", "now", "due 8:02 PM". nil with neither a shift nor a prestige.
    static func circleRows(_ v: Snapshot, now: Date, locale: Locale = .current, calendar: Calendar = .current) -> [CircleRow]? {
        guard let sv = shiftView(v, now: now, locale: locale, calendar: calendar) else { return nil }
        var rows: [CircleRow] = []
        if sv.isPrestige {
            rows.append(CircleRow(text: AppWords.prestige, kind: .title))
        } else {
            rows.append(CircleRow(text: AppWords.shiftToLabel, kind: .label))
            rows.append(CircleRow(text: v.shift?.egg ?? "", kind: .title))
        }
        if sv.now {
            rows.append(CircleRow(text: AppWords.nowWord, kind: .now))
            rows.append(CircleRow(text: sv.when, kind: .date))        // "due 8:02 PM"
        } else {
            rows.append(CircleRow(text: sv.when, kind: .date))
            if let short = shortCountdown(v, now: now) {
                rows.append(CircleRow(text: AppWords.inWord, kind: .countdownWord))
                rows.append(CircleRow(text: short, kind: .countdown))
            }
        }
        return rows
    }

    /// Whether the account name fits on the ring's top line (about 66 pt at 9.5 pt); a longer one is cut there. "Williamthe5thc" fits.
    static func nameFitsInRing(_ name: String) -> Bool { name.count <= 14 }
}

// MARK: the three rings (Jordan, 19 Dec 2026): outer = the ascension to the prestige, in segments by egg; middle = the stretch to the next shift; inner = TE progress.

struct RingSegment: Equatable {
    var accent: Accent
    var from: Double
    var to: Double
    /// Where this segment's own fill ends (by TE: the share of the need already gained); nil: the clock's progress decides (the time ring).
    var filledTo: Double? = nil
    /// At least one TE gained: the fill shows at least a short arc even when it is smaller (the view's 3 pt rule).
    var minArc: Bool = false
}

struct RingsLook: Equatable {
    /// The outer ring's segments (fractions of the ascension's time, in visit order); empty when the snapshot has no ascension or no prestige.
    var outer: [RingSegment] = []
    var outerProgress: Double = 0
    /// The middle ring's colour: the egg the account is ON (the latest segment at or before now; the next egg's colour without an ascension), not the one it shifts to.
    var middle: Accent = .grey
    var middleProgress: Double = 0
    /// The inner (TE) ring's fill; nil draws an empty track.
    var inner: Double? = nil
    /// Old or can't reach (the footer is amber): all three fills are drawn grey and dotted.
    var grey = false
    /// The shift (or, with none left, the prestige) is due now.
    var due = false
}

extension GlanceLogic {
    /// A segment under `minWidth` of the ring goes into its neighbour (the one before it; a tiny first one into the next): Design's rule so no colour is a speck.
    static func mergeSmallSegments(_ segs: [RingSegment], minWidth: Double = 0.02) -> [RingSegment] {
        var out: [RingSegment] = []
        var carry: Double?
        for s in segs {
            if s.to - s.from < minWidth {
                if var last = out.popLast() { last.to = s.to; out.append(last) } else { carry = carry ?? s.from }
            } else {
                var n = s
                if let c = carry { n.from = c; carry = nil }
                out.append(n)
            }
        }
        return out.isEmpty ? segs : out
    }

    /// The outer ring by TE: each egg's need (target minus start) is its share of the ring, in the order given; its fill is the share of that need already gained.
    /// A share under `minWidth` of the whole need goes into its neighbour (the one before, or the next for a tiny first), adding need and gain, as the time ring's merge does.
    static func teSegments(_ rows: [TeRow], minWidth: Double = 0.02) -> [RingSegment] {
        struct Item { var accent: Accent; var need: Double; var gained: Double; var any: Bool }
        let items = rows.filter { $0.to > $0.from }.map { Item(accent: Accent.forEgg($0.e), need: $0.to - $0.from, gained: max(0, min($0.now, $0.to) - $0.from), any: $0.now > $0.from) }
        let total = items.reduce(0) { $0 + $1.need }
        guard total > 0 else { return [] }
        var merged: [Item] = []
        var carry: Item?
        for it in items {
            if it.need / total < minWidth {
                if var last = merged.popLast() { last.need += it.need; last.gained += it.gained; last.any = last.any || it.any; merged.append(last) }
                else if var c = carry { c.need += it.need; c.gained += it.gained; c.any = c.any || it.any; carry = c }
                else { carry = it }
            } else {
                var n = it
                if let c = carry { n.need += c.need; n.gained += c.gained; n.any = n.any || c.any; carry = nil }
                merged.append(n)
            }
        }
        if merged.isEmpty { merged = items }
        var from = 0.0
        return merged.map { m in
            let width = m.need / total
            let seg = RingSegment(accent: m.accent, from: from, to: from + width, filledTo: from + width * min(1, m.gained / m.need), minArc: m.any)
            from += width
            return seg
        }
    }

    private static func frac(_ t: Double, _ a: Double, _ b: Double) -> Double { b > a ? min(1, max(0, (t - a) / (b - a))) : 0 }

    /// What the three rings draw at `now`, from times alone (so they move between snapshots).
    static func ringsLook(_ v: Snapshot?, now: Date, stale: Bool, locale: Locale = .current, calendar: Calendar = .current) -> RingsLook {
        guard let v = v else { return RingsLook() }
        let t = now.timeIntervalSince1970
        var look = RingsLook()
        look.grey = footerWords(snapAtMs: v.at, now: now, stale: stale, locale: locale, calendar: calendar).amber
        let prestigeAt = v.prestige?.at
        // outer, by TE when the page sent the rows: a segment per egg sized by the TE it needs this ascension, filled by what it has gained
        if let a = v.asc, let te = a.te, !te.isEmpty {
            let segs = teSegments(te)
            if !segs.isEmpty { look.outer = segs; look.outerProgress = 1 }
        }
        // outer, by time (the fallback): the ascension's time, a segment per egg laid
        if look.outer.isEmpty, let a = v.asc, let end = prestigeAt, end > a.start {
            let segs = a.segs.sorted { $0.at < $1.at }.filter { $0.at < end }
            var raw: [RingSegment] = []
            for (i, sg) in segs.enumerated() {
                let from = i == 0 ? 0 : frac(sg.at, a.start, end)
                let to = i + 1 < segs.count ? frac(segs[i + 1].at, a.start, end) : 1
                if to > from { raw.append(RingSegment(accent: Accent.forEgg(sg.e), from: from, to: to)) }
            }
            look.outer = mergeSmallSegments(raw)
            look.outerProgress = frac(t, a.start, end)
        }
        // middle: from the stretch's start to the shift (or the prestige once no shift is left), in the colour of the egg the account is on
        let target = v.shift?.at ?? prestigeAt
        if let target = target {
            let start = v.ss ?? v.saveTime ?? v.at / 1000
            look.middleProgress = target <= t ? 1 : frac(t, start, target)
            look.due = target <= t
        }
        // The egg he is on: the latest known egg at or before now ("Before" is no egg), else the next shift's egg.
        if let a = v.asc, let cur = a.segs.sorted(by: { $0.at < $1.at }).last(where: { $0.at <= t && Accent.forEgg($0.e) != .grey }) {
            look.middle = Accent.forEgg(cur.e)
        } else {
            look.middle = Accent.forEgg(v.shift?.egg)
        }
        // inner: the egg's own TE progress, carried on to full at teAt
        if let p = v.pte {
            let p0 = min(1, max(0, p))
            if let teAt = v.teAt {
                let snapAt = v.at / 1000
                look.inner = teAt <= t ? 0.9999 : min(0.9999, p0 + (1 - p0) * frac(t, snapAt, teAt))
            } else {
                look.inner = p0
            }
        }
        return look
    }
}

extension GlanceLogic {
    /// Whether the outer ring's start is the ascension's real start (or a plan's own, still ahead). False when the page could not tell the start and the ring begins where the page's own
    /// simulation did (the first segment is an egg that began at or before the snapshot, with no "Before" segment): VoiceOver then says so.
    static func outerStartKnown(_ v: Snapshot) -> Bool {
        guard let a = v.asc, let first = a.segs.sorted(by: { $0.at < $1.at }).first else { return true }
        return first.e == "Before" || first.at > v.at / 1000
    }
}

/// THE KEY'S FOUR SWATCHES (21 Dec 2026): the widget's own ring drawing (`ThreeRings`) at 36 pt, one ring filled per row and the other two left as faint tracks, and the
/// last row all three dotted grey. Five egg pieces on the outer ring in Design's shares and visit order; the fills are Design's key's (74%, 62%, 70%).
enum RingsKeyLooks {
    static let shares: [(Accent, Double)] = [(.curiosity, 0.18), (.integrity, 0.12), (.humility, 0.26), (.resilience, 0.28), (.kindness, 0.16)]
    static var segments: [RingSegment] {
        var from = 0.0
        return shares.map { a, w in defer { from += w }; return RingSegment(accent: a, from: from, to: from + w) }
    }
    static var all: [RingsLook] {
        [
            RingsLook(outer: segments, outerProgress: 0.74, middle: .kindness),
            RingsLook(outer: segments, outerProgress: 0, middle: .kindness, middleProgress: 0.62),
            RingsLook(outer: segments, outerProgress: 0, middle: .kindness, inner: 0.7),
            RingsLook(outer: segments, outerProgress: 0.74, middle: .kindness, middleProgress: 0.62, inner: 0.7, grey: true),
        ]
    }
}
