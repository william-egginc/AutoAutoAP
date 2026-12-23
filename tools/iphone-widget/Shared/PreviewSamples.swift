import Foundation

/// The made-up states the app's Widget preview draws next to the live accounts (App/WidgetPreviewView.swift). Pure, so Tests/GlanceLogicTests.swift checks that every
/// state worth looking at is in the list. Times are relative to `now`; nothing here is a real account.
struct PreviewSample {
    /// A short name for the list (a test-only label, not a widget word).
    var title: String
    /// The account label the widget would show (a nickname or "Account 1").
    var label: String
    var loaded: Loaded
    var checkedAt: Double?
}

enum PreviewSamples {
    /// A plain 20-character nickname (the longest the collector keeps).
    static let longNickname = "Abcdefghij_klmnopqrs"
    /// An egg title over 19 characters (the widget would shrink it).
    static let longEgg = "Extraordinarily Long Egg"

    /// The ascension the made-up samples are in, as the page now draws it (22 Dec 2026): the save has no shift history, so everything before the save is one grey "Before"
    /// segment from the ascension's start 3 days ago, then the egg it is on (Kindness) from the save, then the shifts to come. `startKnown: false` leaves out "Before" (the page's
    /// own start stood in).
    private static func ascension(_ now: Double, saveAt: Double, next: (egg: String, at: Double)?, startKnown: Bool = true) -> Asc {
        let d = 86_400.0
        var segs = startKnown ? [Seg(e: "Before", at: now - 3 * d), Seg(e: "Kindness", at: saveAt)] : [Seg(e: "Kindness", at: saveAt)]
        if let n = next { segs.append(Seg(e: n.egg, at: n.at)) }
        // The outer ring by TE (a made-up ascension): Curiosity and Integrity are done, Kindness is being worked on, Humility and Resilience are still to come.
        let te = [TeRow(e: "Curiosity", from: 20, now: 24, to: 24), TeRow(e: "Integrity", from: 20, now: 23, to: 23), TeRow(e: "Kindness", from: 20, now: 22, to: 26),
                  TeRow(e: "Humility", from: 20, now: 20, to: 24), TeRow(e: "Resilience", from: 20, now: 20, to: 22)]
        return Asc(start: startKnown ? now - 3 * d : saveAt, segs: segs, te: te)
    }

    /// A snapshot with no shift left and a prestige `inSec` ahead (negative: due).
    private static func prestigeSnap(_ now: Double, ageSec: Double = 120, inSec: Double, p0: Double? = 0.6) -> Snapshot {
        Snapshot(at: (now - ageSec) * 1000, saveTime: now - ageSec - 300, shift: nil, prestige: Fact(at: now + inSec, egg: nil), p0: p0,
                 ss: now - 12 * 3_600, teAt: now + 3_600, pte: p0, asc: ascension(now, saveAt: now - ageSec - 300, next: nil))
    }

    /// A snapshot with a shift `inSec` ahead (negative: due), the ascension and the three rings' numbers: the stretch began 12 hours ago, the egg's next TE is an hour away, the
    /// ascension ends 2 days after the shift.
    private static func snap(_ now: Double, ageSec: Double = 120, inSec: Double?, egg: String = "Humility", p0: Double? = 0.4, name: String? = nil) -> Snapshot {
        Snapshot(at: (now - ageSec) * 1000, saveTime: now - ageSec - 300, shift: inSec.map { Fact(at: now + $0, egg: egg) }, prestige: inSec == nil ? nil : Fact(at: now + inSec! + 2 * 86_400, egg: nil),
                 p0: inSec == nil ? nil : p0, name: name, ss: now - 12 * 3_600, teAt: now + 3_600, pte: p0, asc: ascension(now, saveAt: now - ageSec - 300, next: inSec.map { (egg, now + $0) }))
    }

    /// The companion column for the medium preview of one state.
    static func companion(now: Double) -> PreviewSample {
        PreviewSample(title: "Companion", label: "Account 2", loaded: .ok(snap(now, inSec: 4 * 3600 + 30 * 60, egg: "Humility", p0: 0.5), stale: false), checkedAt: now - 60)
    }

    static func all(now: Double) -> [PreviewSample] {
        func ok(_ s: Snapshot, stale: Bool = false) -> Loaded { .ok(s, stale: stale) }
        let d = 86_400.0, h = 3_600.0, m = 60.0
        return [
            PreviewSample(title: "Coming: Curiosity (3d 2h)", label: "Account 1", loaded: ok(snap(now, inSec: 3 * d + 2 * h + 7 * m, egg: "Curiosity", p0: 0.15)), checkedAt: now - 60),
            PreviewSample(title: "Coming: Integrity (2h 5m)", label: "Account 1", loaded: ok(snap(now, inSec: 2 * h + 5 * m, egg: "Integrity", p0: 0.55)), checkedAt: now - 60),
            PreviewSample(title: "Coming: Humility (45m)", label: "Account 1", loaded: ok(snap(now, inSec: 45 * m, egg: "Humility", p0: 0.8)), checkedAt: now - 60),
            PreviewSample(title: "Coming: Resilience (5h)", label: "Account 1", loaded: ok(snap(now, inSec: 5 * h + 30, egg: "Resilience", p0: 0.3)), checkedAt: now - 60),
            PreviewSample(title: "Coming: Kindness (under a minute)", label: "Account 1", loaded: ok(snap(now, inSec: 40, egg: "Kindness", p0: 0.9)), checkedAt: now - 60),
            PreviewSample(title: "Due now", label: "Account 1", loaded: ok(snap(now, ageSec: 2 * h, inSec: -90, egg: "Humility", p0: 0.5)), checkedAt: now - 60),
            PreviewSample(title: "Old snapshot (8 hours)", label: "Account 1", loaded: ok(snap(now, ageSec: 8 * h, inSec: 3 * h, egg: "Integrity", p0: 0.4)), checkedAt: now - 60),
            PreviewSample(title: "Can't reach the server, last copy", label: "Account 1", loaded: ok(snap(now, ageSec: 20 * m, inSec: 3 * h, egg: "Curiosity", p0: 0.4), stale: true), checkedAt: now - 30 * m),
            PreviewSample(title: "Start of the ascension not known", label: "Account 1", loaded: ok({ var v = snap(now, inSec: 2 * d, egg: "Resilience", p0: 0.3); v.asc = ascension(now, saveAt: now - 420, next: (egg: "Resilience", at: now + 2 * d), startKnown: false); return v }()), checkedAt: now - 60),
            PreviewSample(title: "Long nickname", label: "Account 1", loaded: ok(snap(now, inSec: 2 * d, egg: "Resilience", p0: 0.2, name: longNickname)), checkedAt: now - 60),
            PreviewSample(title: "Long egg title (19+ characters)", label: "Account 1", loaded: ok(snap(now, inSec: 3 * h, egg: longEgg, p0: 0.5)), checkedAt: now - 60),
            PreviewSample(title: "Prestige coming (2d 3h)", label: "Account 1", loaded: ok(prestigeSnap(now, inSec: 2 * d + 3 * h + 5 * m, p0: 0.6)), checkedAt: now - 60),
            PreviewSample(title: "Prestige coming (45m)", label: "Account 1", loaded: ok(prestigeSnap(now, inSec: 45 * m, p0: 0.9)), checkedAt: now - 60),
            PreviewSample(title: "Prestige due now", label: "Account 1", loaded: ok(prestigeSnap(now, ageSec: 2 * h, inSec: -60, p0: 0.7)), checkedAt: now - 60),
            PreviewSample(title: "Prestige, no progress number", label: "Account 1", loaded: ok(prestigeSnap(now, inSec: 5 * h, p0: nil)), checkedAt: now - 60),
            PreviewSample(title: "Prestige, old snapshot (8 hours)", label: "Account 1", loaded: ok(prestigeSnap(now, ageSec: 8 * h, inSec: 3 * h, p0: 0.5)), checkedAt: now - 60),
            PreviewSample(title: "No shift ahead", label: "Account 1", loaded: ok(snap(now, inSec: nil)), checkedAt: now - 60),
            PreviewSample(title: "No data yet", label: "Account 1", loaded: .noData, checkedAt: nil),
            PreviewSample(title: "No player ID", label: "Account 1", loaded: .noCode, checkedAt: nil),
            PreviewSample(title: "Can't reach the server, nothing saved", label: "Account 1", loaded: .unreachable, checkedAt: nil),
        ]
    }
}
