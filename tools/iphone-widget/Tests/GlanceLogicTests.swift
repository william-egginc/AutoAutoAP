import Foundation
#if canImport(SwiftUI)
import SwiftUI
#endif
#if !STUB
import XCTest
#endif
// The logic files are compiled into this test target (see project.yml), so no @testable import is needed.

// The same cases as the planner's src/lib/widgetScript.spec.ts. Dates are built in UTC and read in UTC, so the tests hold in any zone.
/// A URLSession that answers from a table (path "t" query value -> status and body), for the load tests.
final class StubProtocol: URLProtocol {
    static var answers: [String: (Int, Data)] = [:]
    override class func canInit(with request: URLRequest) -> Bool { true }
    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }
    override func startLoading() {
        let t = URLComponents(url: request.url!, resolvingAgainstBaseURL: false)?.queryItems?.first(where: { $0.name == "t" })?.value ?? ""
        let (st, body) = StubProtocol.answers[t] ?? (500, Data())
        client?.urlProtocol(self, didReceive: HTTPURLResponse(url: request.url!, statusCode: st, httpVersion: nil, headerFields: nil)!, cacheStoragePolicy: .notAllowed)
        client?.urlProtocol(self, didLoad: body)
        client?.urlProtocolDidFinishLoading(self)
    }
    override func stopLoading() {}
}

final class GlanceLogicTests: XCTestCase {
    let utc = TimeZone(identifier: "UTC")!
    var cal: Calendar { var c = Calendar(identifier: .gregorian); c.timeZone = utc; return c }
    let us = Locale(identifier: "en_US")

    func at(_ y: Int, _ mo: Int, _ d: Int, _ h: Int, _ mi: Int) -> Double {
        cal.date(from: DateComponents(year: y, month: mo, day: d, hour: h, minute: mi))!.timeIntervalSince1970
    }
    var now: Date { Date(timeIntervalSince1970: at(2026, 12, 19, 11, 0)) }
    var nowSec: Double { at(2026, 12, 19, 11, 0) }
    /// The phone's formats may use a narrow no-break space before AM/PM: compare with plain spaces.
    func plain(_ s: String) -> String { s.replacingOccurrences(of: "\u{202F}", with: " ").replacingOccurrences(of: "\u{00A0}", with: " ") }

    // whenWords: a day word on every coming time (Today / Tomorrow), else the date
    func testTheWidgetDescriptionNamesTheThreeRings() {
        XCTAssertEqual(AppWords.widgetDescription, "Your next shift with a countdown, inside three rings: Truth Eggs this ascension, time to the next shift, and the current egg\u{2019}s Truth Eggs. Small: one account. Medium: two.")
    }
    func testReadingTheRingsWords() {
        XCTAssertEqual(AppWords.ringsKeyTitle, "Reading the rings")
        XCTAssertEqual(AppWords.ringsKeyRows.map { $0.name + " " + $0.text }, [
            "Outer ring: Truth Eggs earned this ascension, one piece per egg. A full ring means the prestige is ready.",
            "Middle ring: time to your next shift, in the colour of the egg you are on now.",
            "Inner ring: Truth Eggs for the egg you are on now.",
            "Dotted grey rings mean the numbers are old.",
        ])
        XCTAssertFalse(AppWords.ringsKeyRows.map { $0.text }.joined().lowercased().contains("this device"))
    }
    func testTheKeyDrawsEachRowWithOneRingStrong() {
        let looks = RingsKeyLooks.all
        XCTAssertEqual(looks.count, 4)
        XCTAssertGreaterThan(looks[0].outerProgress, 0); XCTAssertEqual(looks[0].middleProgress, 0); XCTAssertNil(looks[0].inner)
        XCTAssertEqual(looks[1].outerProgress, 0); XCTAssertGreaterThan(looks[1].middleProgress, 0); XCTAssertNil(looks[1].inner)
        XCTAssertEqual(looks[2].outerProgress, 0); XCTAssertEqual(looks[2].middleProgress, 0); XCTAssertNotNil(looks[2].inner)
        XCTAssertTrue(looks[3].grey); XCTAssertGreaterThan(looks[3].outerProgress, 0); XCTAssertNotNil(looks[3].inner)
        XCTAssertEqual(looks[0].outer.count, 5)
        XCTAssertEqual(looks[1].middle, Accent.kindness)
    }
    func testWhenToday() { XCTAssertEqual(plain(GlanceLogic.whenWords(at: at(2026, 12, 19, 15, 15), now: now, locale: us, calendar: cal)), "Today 3:15 PM") }
    func testWhenTomorrow() { XCTAssertEqual(plain(GlanceLogic.whenWords(at: at(2026, 12, 20, 9, 0), now: now, locale: us, calendar: cal)), "Tomorrow 9:00 AM") }
    func testWhenAnotherDayThisYear() { XCTAssertEqual(plain(GlanceLogic.whenWords(at: at(2026, 12, 21, 15, 15), now: now, locale: us, calendar: cal)), "Dec 21, 3:15 PM") }
    func testWhenAnotherYear() { XCTAssertEqual(plain(GlanceLogic.whenWords(at: at(2028, 1, 3, 15, 15), now: now, locale: us, calendar: cal)), "Jan 3, 2028, 3:15 PM") }
    func testWhenYesterdayIsADateUnlessAsked() {
        XCTAssertEqual(plain(GlanceLogic.whenWords(at: at(2026, 12, 18, 23, 5), now: now, locale: us, calendar: cal)), "Dec 18, 11:05 PM")
        XCTAssertEqual(plain(GlanceLogic.whenWords(at: at(2026, 12, 18, 21, 10), now: now, yesterday: true, locale: us, calendar: cal)), "Yesterday 9:10 PM")
    }
    func testWhenWithoutDayWordsIsTheTimeToday() {
        XCTAssertEqual(plain(GlanceLogic.whenWords(at: at(2026, 12, 19, 10, 5), now: now, dayWords: false, locale: us, calendar: cal)), "10:05 AM")
        XCTAssertEqual(plain(GlanceLogic.whenWords(at: at(2026, 12, 20, 9, 0), now: now, dayWords: false, locale: us, calendar: cal)), "Dec 20, 9:00 AM")
    }
    func testWhenFollowsThePhonesFormat() {
        XCTAssertTrue(GlanceLogic.whenWords(at: at(2026, 12, 21, 15, 15), now: now, locale: Locale(identifier: "de_DE"), calendar: cal).contains("15:15"))
    }

    // countdownWords: the top two non-zero units, minutes the smallest
    func testCountdownUnits() {
        let d = 86_400.0, h = 3600.0, m = 60.0
        XCTAssertEqual(GlanceLogic.countdownWords(seconds: 33 * m + 20), "in 33 minutes")
        XCTAssertEqual(GlanceLogic.countdownWords(seconds: 5 * h + 12 * m + 30), "in 5 hours 12 minutes")
        XCTAssertEqual(GlanceLogic.countdownWords(seconds: 2 * d + 5 * h + 40 * m), "in 2 days 5 hours")
        XCTAssertEqual(GlanceLogic.countdownWords(seconds: 17 * d + 4 * h), "in 2 weeks 3 days")
    }
    func testCountdownSkipsZeroUnitsAndSingularises() {
        let d = 86_400.0, h = 3600.0, m = 60.0
        XCTAssertEqual(GlanceLogic.countdownWords(seconds: 14 * d + 5 * h), "in 2 weeks 5 hours")
        XCTAssertEqual(GlanceLogic.countdownWords(seconds: 2 * h), "in 2 hours")
        XCTAssertEqual(GlanceLogic.countdownWords(seconds: h + m), "in 1 hour 1 minute")
        XCTAssertEqual(GlanceLogic.countdownWords(seconds: 7 * d), "in 1 week")
        XCTAssertEqual(GlanceLogic.countdownWords(seconds: 3 * d), "in 3 days")
    }
    func testCountdownNeverBelowOneMinute() {
        XCTAssertEqual(GlanceLogic.countdownWords(seconds: 59), "in 1 minute")
        XCTAssertEqual(GlanceLogic.countdownWords(seconds: 1), "in 1 minute")
    }

    // barFill: p0 at the snapshot, linearly to full at the shift
    func testBarFillIsLinearFromP0ToFull() {
        XCTAssertEqual(GlanceLogic.barFill(p0: 0.4, snapAtSec: 1000, shiftAt: 2000, nowSec: 1000), 0.4, accuracy: 1e-9)
        XCTAssertEqual(GlanceLogic.barFill(p0: 0.4, snapAtSec: 1000, shiftAt: 2000, nowSec: 1500), 0.7, accuracy: 1e-9)
        XCTAssertEqual(GlanceLogic.barFill(p0: 0.4, snapAtSec: 1000, shiftAt: 2000, nowSec: 2000), 1.0, accuracy: 1e-9)
    }
    func testBarFillIsClamped() {
        XCTAssertEqual(GlanceLogic.barFill(p0: 0.4, snapAtSec: 1000, shiftAt: 2000, nowSec: 500), 0.4, accuracy: 1e-9)
        XCTAssertEqual(GlanceLogic.barFill(p0: 0.4, snapAtSec: 1000, shiftAt: 2000, nowSec: 9000), 1.0, accuracy: 1e-9)
        XCTAssertEqual(GlanceLogic.barFill(p0: 1.7, snapAtSec: 1000, shiftAt: 2000, nowSec: 1200), 1.0, accuracy: 1e-9)
        XCTAssertEqual(GlanceLogic.barFill(p0: -1, snapAtSec: 1000, shiftAt: 2000, nowSec: 1000), 0.0, accuracy: 1e-9)
        XCTAssertEqual(GlanceLogic.barFill(p0: 0.3, snapAtSec: 2000, shiftAt: 1000, nowSec: 500), 0.3, accuracy: 1e-9) // a shift before the snapshot: no division by zero
        XCTAssertEqual(GlanceLogic.barFill(p0: 0.3, snapAtSec: 2000, shiftAt: 1000, nowSec: 1500), 1.0, accuracy: 1e-9)
    }

    // shiftView
    func snapshot(shift: Fact?, p0: Double? = nil, atMs: Double? = nil, noPrestige: Bool = false) -> Snapshot {
        Snapshot(at: atMs ?? (nowSec * 1000 - 600_000), saveTime: nil, label: nil, checkIn: Fact(at: nowSec + 60, egg: nil), shift: shift, prestige: noPrestige ? nil : Fact(at: nowSec + 90_000, egg: nil), p0: p0)
    }
    func view(_ sn: Snapshot) -> ShiftView? { GlanceLogic.shiftView(sn, now: now, locale: us, calendar: cal) }
    func pv(_ r: ShiftView?) -> ShiftView? { r.map { ShiftView(title: $0.title, when: plain($0.when), countdown: $0.countdown, now: $0.now, progress: $0.progress, isPrestige: $0.isPrestige) } }

    func testComingShiftTitleWhenCountdownAndBar() {
        // the snapshot is 10 minutes old, p0 0.4, the shift in 4 h: the bar is 0.4 + 0.6 * (600 / 15000)
        let r = pv(view(snapshot(shift: Fact(at: nowSec + 14_400, egg: "Humility"), p0: 0.4)))
        XCTAssertEqual(r?.title, "Shift to Humility")
        XCTAssertEqual(r?.when, "Today 3:00 PM")
        XCTAssertEqual(r?.countdown, "in 4 hours")
        XCTAssertEqual(r?.now, false)
        XCTAssertEqual(r!.progress!, 0.424, accuracy: 1e-9)
    }
    func testShiftTomorrowAndLater() {
        XCTAssertEqual(pv(view(snapshot(shift: Fact(at: at(2026, 12, 20, 9, 0), egg: "Curiosity"))))?.when, "Tomorrow 9:00 AM")
        XCTAssertEqual(pv(view(snapshot(shift: Fact(at: at(2026, 12, 21, 9, 0), egg: "Curiosity"))))?.when, "Dec 21, 9:00 AM")
    }
    func testNoP0NoBar() { XCTAssertNil(view(snapshot(shift: Fact(at: nowSec + 600, egg: "Humility")))?.progress) }
    func testPassedShiftSaysNowBoldWithDueAndNoCountdown() {
        let r = pv(view(snapshot(shift: Fact(at: at(2026, 12, 19, 9, 0), egg: "Humility"), p0: 0.4)))
        XCTAssertEqual(r, ShiftView(title: "Shift to Humility now", when: "due 9:00 AM", countdown: nil, now: true, progress: 1))
        XCTAssertEqual(view(snapshot(shift: Fact(at: at(2026, 12, 19, 9, 0), egg: nil)))?.title, "Shift now")
        XCTAssertNil(view(snapshot(shift: Fact(at: at(2026, 12, 19, 9, 0), egg: "Humility")))?.progress)
    }
    func testTheFlipHappensAtTheTime() {
        let t = at(2026, 12, 19, 15, 8)
        let sn = snapshot(shift: Fact(at: t, egg: "Humility"), p0: 0.5)
        XCTAssertFalse(GlanceLogic.shiftView(sn, now: Date(timeIntervalSince1970: t - 1), locale: us, calendar: cal)!.now)
        XCTAssertTrue(GlanceLogic.shiftView(sn, now: Date(timeIntervalSince1970: t), locale: us, calendar: cal)!.now)
    }
    func testNoShiftAndNoPrestigeNoView() { XCTAssertNil(view(snapshot(shift: nil, noPrestige: true))) }

    // footerWords: "as of", with a day word; ", old" over 6 hours
    func testFooterToday() {
        let f = GlanceLogic.footerWords(snapAtMs: at(2026, 12, 19, 9, 41) * 1000, now: now, locale: us, calendar: cal)
        XCTAssertEqual(plain(f.text), "as of Today 9:41 AM")
        XCTAssertFalse(f.old)
    }
    func testFooterYesterdayAndOtherDays() {
        XCTAssertEqual(plain(GlanceLogic.footerWords(snapAtMs: at(2026, 12, 18, 21, 10) * 1000, now: now, locale: us, calendar: cal).text), "as of Yesterday 9:10 PM, old")
        XCTAssertEqual(plain(GlanceLogic.footerWords(snapAtMs: at(2026, 12, 17, 9, 41) * 1000, now: now, locale: us, calendar: cal).text), "as of Dec 17, 9:41 AM, old")
    }
    func testOldNeedsTheWordAndSixHoursExactlyIsNotYetOld() {
        XCTAssertFalse(GlanceLogic.footerWords(snapAtMs: nowSec * 1000 - 6 * 3_600_000, now: now, locale: us, calendar: cal).old)
        XCTAssertTrue(GlanceLogic.footerWords(snapAtMs: nowSec * 1000 - 6 * 3_600_000 - 1000, now: now, locale: us, calendar: cal).text.hasSuffix(", old"))
    }

    // the collector's JSON, the codes, the timeline moments
    func testDecodesWhatTheCollectorSends() throws {
        let json = #"{"v":{"at":1800000000000,"saveTime":1799999000,"label":"Main","checkIn":{"at":1800001000},"shift":{"at":1800003600,"egg":"Humility"},"prestige":null,"p0":0.42,"name":"Willsalt"},"updated":1800000001000,"now":1800000002000}"#
        let s = try XCTUnwrap(GlanceClient.snapshot(from: Data(json.utf8)))
        XCTAssertEqual(s.shift?.egg, "Humility")
        XCTAssertNil(s.prestige)
        XCTAssertEqual(s.p0, 0.42)
        XCTAssertEqual(s.name, "Willsalt")
        XCTAssertEqual(s.checkIn?.at, 1_800_001_000)
        XCTAssertNil(GlanceClient.snapshot(from: Data(#"{"error":"not found"}"#.utf8)))
    }
    func testHeaderIsTheNicknameElseMainOrAlt() {
        func sn(_ n: String?) -> Snapshot { Snapshot(at: 0, saveTime: nil, label: nil, checkIn: nil, shift: nil, prestige: nil, p0: nil, name: n) }
        XCTAssertEqual(GlanceLogic.headerName(sn("Willsalt"), fallback: "Main"), "Willsalt")
        XCTAssertEqual(GlanceLogic.headerName(sn("Will salt_1-2"), fallback: "Alt"), "Will salt_1-2")
        XCTAssertEqual(GlanceLogic.headerName(sn(nil), fallback: "Main"), "Main")
        XCTAssertEqual(GlanceLogic.headerName(nil, fallback: "Alt"), "Alt")
        XCTAssertEqual(GlanceLogic.headerName(sn(""), fallback: "Main"), "Main")
        XCTAssertEqual(GlanceLogic.headerName(sn(" Willsalt"), fallback: "Main"), "Main")
        XCTAssertEqual(GlanceLogic.headerName(sn("Wíllsalt"), fallback: "Main"), "Main")
        XCTAssertEqual(GlanceLogic.headerName(sn("abcdefghijklmnopqrstu"), fallback: "Main"), "Main")
        XCTAssertEqual(GlanceLogic.headerName(sn("EI1234567890123456"), fallback: "Main"), "Main")
        XCTAssertEqual(GlanceLogic.headerName(sn("1234567890123456"), fallback: "Main"), "Main")
    }
    // The player ID and the codes worked out from it: the same vector as the planner's src/lib/glance.spec.ts (a placeholder ID, never a real one)
    let vectorId = "EI1234567890123456"
    let vectorK = "c3de0b5e6758891f25111a1dfbd14deccbd3de200a9a93ba1ea30165f847711e"
    let vectorT = "g9OAPJt4kjEG_pafSB-v2H"
    let vectorW = "iLDPr1HjtzqNX0Z_pf_0bM"
    func testTheSharedVectorMatchesThePage() {
        XCTAssertEqual(GlanceCodes.accountKey(vectorId), vectorK)
        XCTAssertEqual(GlanceCodes.readCode(accountKey: vectorK), vectorT)
        XCTAssertEqual(GlanceCodes.writeCode(accountKey: vectorK), vectorW)
        XCTAssertEqual(GlanceCodes.readCode(forPlayerId: "  ei1234567890123456 "), vectorT)
    }
    func testTheKeyIsTheSameForAnyCaseAndSpaces() {
        XCTAssertEqual(GlanceCodes.accountKey(" ei1234567890123456\n"), vectorK)
    }
    func testThePlayerIdIsNormalisedAndOnlyAnIdIsKept() {
        XCTAssertEqual(GlanceLogic.normalizedPlayerId(" ei1234567890123456 "), "EI1234567890123456")
        XCTAssertNil(GlanceLogic.normalizedPlayerId("EI123456789012345"))
        XCTAssertNil(GlanceLogic.normalizedPlayerId("EI12345678901234567"))
        XCTAssertNil(GlanceLogic.normalizedPlayerId("EI12345678901234AB"))
        XCTAssertNil(GlanceLogic.normalizedPlayerId("my id is EI1234567890123456"))
        XCTAssertNil(GlanceLogic.normalizedPlayerId("1234567890123456"))
        XCTAssertNil(GlanceLogic.normalizedPlayerId(""))
        XCTAssertNil(GlanceLogic.normalizedPlayerId(vectorT))
        XCTAssertNil(GlanceCodes.readCode(forPlayerId: "not an id"))
    }
    func testTheIdIsShownMaskedNeverInFull() {
        let m = GlanceLogic.maskedPlayerId(last4: "3456")
        XCTAssertEqual(m, "EI\u{2022}\u{2022}\u{2022}\u{2022}\u{2022}\u{2022}\u{2022}\u{2022}\u{2022}\u{2022}\u{2022}\u{2022}3456")
        XCTAssertFalse(m.contains("1234567890"))
    }
    func testTheReadUrlCarriesOnlyTheDerivedCode() {
        let u = GlanceClient.url(for: vectorT)!.absoluteString
        XCTAssertTrue(u.hasSuffix("/glance?t=" + vectorT))
        XCTAssertFalse(u.contains("1234567890123456"))
        XCTAssertFalse(u.contains(vectorK))
    }
    func testTransitionMomentsAreAheadInOrderWithinADayAndFewEnough() {
        // 11:00 UTC; the shift in 3 h 30 m. Midnight is 13 h away; the snapshot turns old 6 h + 1 s after it was made.
        let v = Snapshot(at: nowSec * 1000, saveTime: nil, label: nil, checkIn: nil, shift: Fact(at: nowSec + 12_600, egg: "Humility"), prestige: nil, p0: 0.2)
        let t = GlanceLogic.transitionDates(v, now: now, calendar: cal).map { $0.timeIntervalSince1970 - nowSec }
        XCTAssertEqual(t, t.sorted())
        XCTAssertTrue(t.contains(12_600))   // the flip
        XCTAssertTrue(t.contains(21_601))   // old
        XCTAssertTrue(t.contains(46_800))   // midnight
        XCTAssertTrue(t.contains(12_600 - 60) && t.contains(12_600 - 3540))   // every minute in the last hour
        XCTAssertFalse(t.contains(12_600 - 3600 - 60))                         // 15 minutes before that
        XCTAssertTrue(t.contains(12_600 - 3600 - 900))
        XCTAssertTrue(t.allSatisfy { $0 > 0 && $0 < 86_400 })
        XCTAssertLessThan(t.count, 160)
    }
    func testAFarShiftHasNoCountdownMomentsInTheNextDay() {
        let v = Snapshot(at: nowSec * 1000, saveTime: nil, label: nil, checkIn: nil, shift: Fact(at: nowSec + 20 * 86_400, egg: "Humility"), prestige: nil, p0: 0.2)
        let t = GlanceLogic.transitionDates(v, now: now, calendar: cal).map { $0.timeIntervalSince1970 - nowSec }
        XCTAssertEqual(t, [21_601, 46_800])
    }

    // MARK: accounts (the list, the migration, which ones a widget shows)

    let a1 = Account(id: "Main"), a2 = Account(id: "Alt"), a3 = Account(id: "3C1F"), a4 = Account(id: "7B2E")

    func testMigrationKeepsOldSlotsUnderTheirOldIds() {
        XCTAssertEqual(AccountList.migrated(withData: ["Alt", "Main"]), [a1, a2])   // the old order, whatever order they were found in
        XCTAssertEqual(AccountList.migrated(withData: ["Alt"]), [a2])
        XCTAssertEqual(AccountList.migrated(withData: []), [])
        XCTAssertEqual(AccountList.migrated(withData: ["Main", "Other"]), [a1])
    }
    func testListRoundTripsAndDropsDuplicatesAndEmptyIds() {
        XCTAssertEqual(AccountList.decode(AccountList.encode([a1, a3])), [a1, a3])
        XCTAssertEqual(AccountList.decode(AccountList.encode([a1, a1, Account(id: ""), a3])), [a1, a3])
        XCTAssertNil(AccountList.decode(nil))
        XCTAssertNil(AccountList.decode(Data("not json".utf8)))
        XCTAssertEqual(AccountList.decode(AccountList.encode([])), [])
    }
    func testLabelIsTheNicknameElseAccountNByPlace() {
        XCTAssertEqual(AccountList.label(of: a2, in: [a1, a2], nickname: "Willsalt"), "Willsalt")
        XCTAssertEqual(AccountList.label(of: a1, in: [a1, a2], nickname: nil), "Account 1")
        XCTAssertEqual(AccountList.label(of: a2, in: [a1, a2], nickname: ""), "Account 2")
        XCTAssertEqual(AccountList.label(of: a2, in: [a2, a1], nickname: nil), "Account 1")   // by place in the list now
    }
    func testAddAndRemove() {
        XCTAssertEqual(AccountList.adding(a3, to: [a1]), [a1, a3])
        XCTAssertEqual(AccountList.adding(a1, to: [a1]), [a1])   // never twice
        let full = (0..<AccountList.maxAccounts).map { Account(id: "x\($0)") }
        XCTAssertEqual(AccountList.adding(a3, to: full), full)   // the limit
        XCTAssertEqual(AccountList.removing(a1, from: [a1, a2, a3]), [a2, a3])
        XCTAssertEqual(AccountList.removing(a4, from: [a1]), [a1])
    }
    func testShownNothingPickedTakesTheListFromTheTop() {
        XCTAssertEqual(AccountList.shown([], first: nil, second: nil, count: 2), [])
        XCTAssertEqual(AccountList.shown([a1, a2, a3], first: nil, second: nil, count: 1), [a1])
        XCTAssertEqual(AccountList.shown([a1, a2, a3], first: nil, second: nil, count: 2), [a1, a2])
        XCTAssertEqual(AccountList.shown([a1], first: nil, second: nil, count: 2), [a1])   // one account: one column
    }
    func testShownPicks() {
        XCTAssertEqual(AccountList.shown([a1, a2, a3], first: "3C1F", second: nil, count: 1), [a3])
        XCTAssertEqual(AccountList.shown([a1, a2, a3], first: "3C1F", second: nil, count: 2), [a3, a1])   // the next one, wrapping
        XCTAssertEqual(AccountList.shown([a1, a2, a3], first: "Alt", second: "3C1F", count: 2), [a2, a3])
        XCTAssertEqual(AccountList.shown([a1, a2, a3], first: "Main", second: "Main", count: 2), [a1, a2])   // the same twice becomes the next
        XCTAssertEqual(AccountList.shown([a1, a2, a3], first: nil, second: "3C1F", count: 2), [a1, a3])
    }
    func testShownIgnoresAnAccountThatWasRemoved() {
        XCTAssertEqual(AccountList.shown([a1, a2], first: "7B2E", second: nil, count: 2), [a1, a2])
        XCTAssertEqual(AccountList.shown([a1, a2], first: "Main", second: "7B2E", count: 2), [a1, a2])
        XCTAssertEqual(AccountList.shown([a1, a2], first: "7B2E", second: "Alt", count: 2), [a1, a2])
    }

    // MARK: what a read came to (the widget's diagnostic lines)

    func snap(_ atSec: Double) -> Snapshot { Snapshot(at: atSec * 1000, shift: Fact(at: atSec + 3600, egg: "Humility")) }
    func body(_ atSec: Double) -> Data { Data("{\"v\":{\"at\":\(atSec * 1000),\"shift\":{\"at\":\(atSec + 3600),\"egg\":\"Humility\"}},\"updated\":1,\"now\":2}".utf8) }

    func testFetchedSorting() {
        XCTAssertEqual(GlanceClient.fetched(status: 200, data: body(nowSec)), .snapshot(snap(nowSec)))
        XCTAssertEqual(GlanceClient.fetched(status: 404, data: nil), .notFound)
        XCTAssertEqual(GlanceClient.fetched(status: 404, data: Data("{}".utf8)), .notFound)
        XCTAssertEqual(GlanceClient.fetched(status: nil, data: nil), .failed)          // no answer at all
        XCTAssertEqual(GlanceClient.fetched(status: 500, data: Data("oops".utf8)), .failed)
        XCTAssertEqual(GlanceClient.fetched(status: 429, data: nil), .failed)
        XCTAssertEqual(GlanceClient.fetched(status: 200, data: Data("{}".utf8)), .failed)   // a 200 with no snapshot is not data
        XCTAssertEqual(GlanceClient.fetched(status: 200, data: Data("garbage".utf8)), .failed)
    }
    func testResolveWhatToShow() {
        let s = snap(nowSec), old = snap(nowSec - 7200)
        XCTAssertEqual(GlanceClient.resolve(.snapshot(s), cached: old), .ok(s, stale: false))
        XCTAssertEqual(GlanceClient.resolve(.notFound, cached: old), .noData)               // the server holds nothing: say so, whatever is cached
        XCTAssertEqual(GlanceClient.resolve(.failed, cached: old), .ok(old, stale: true))   // a tunnel: the last numbers, marked
        XCTAssertEqual(GlanceClient.resolve(.failed, cached: nil), .unreachable)            // nothing to fall back on
    }
    func testFooterWhenTheLastReadFailed() {
        let at = (nowSec - 600) * 1000   // ten minutes ago
        let fresh = GlanceLogic.footerWords(snapAtMs: at, now: now, locale: us, calendar: cal)
        XCTAssertEqual(plain(fresh.text), "as of Today 10:50 AM")
        XCTAssertFalse(fresh.amber)
        let stale = GlanceLogic.footerWords(snapAtMs: at, now: now, stale: true, locale: us, calendar: cal)
        XCTAssertEqual(plain(stale.text), "as of Today 10:50 AM, can\u{2019}t reach server")
        XCTAssertTrue(stale.amber)
        XCTAssertFalse(stale.old)
        let both = GlanceLogic.footerWords(snapAtMs: (nowSec - 7 * 3600) * 1000, now: now, stale: true, locale: us, calendar: cal)
        XCTAssertTrue(plain(both.text).hasSuffix(", old, can\u{2019}t reach server"))
        XCTAssertTrue(both.old && both.stale)
    }
    func testTheWords() {
        XCTAssertEqual(AppWords.widgetUnreachable, "Can\u{2019}t reach the planner\u{2019}s server.")
        XCTAssertEqual(AppWords.widgetNoData, "No data yet for this account. Open My Runs on the planner.")
        XCTAssertEqual(AppWords.widgetNoCode, "No player ID yet. Open the app to add one.")
        XCTAssertEqual(AppWords.accountN(2), "Account 2")
        for w in [AppWords.widgetUnreachable, AppWords.widgetNoData, AppWords.widgetNoCode, AppWords.removeConfirmMessage, AppWords.noAccounts, AppWords.pickDescription] {
            XCTAssertFalse(w.lowercased().contains("this device"))
        }
    }

    // MARK: "checked" apart from "as of"

    func testCheckedWords() {
        XCTAssertEqual(plain(GlanceLogic.checkedWords(checkedAt: nowSec - 300, now: now, locale: us, calendar: cal)), "checked Today 10:55 AM")
        XCTAssertEqual(plain(GlanceLogic.checkedWords(checkedAt: at(2026, 12, 18, 21, 10), now: now, locale: us, calendar: cal)), "checked Yesterday 9:10 PM")
        XCTAssertEqual(plain(GlanceLogic.checkedWords(checkedAt: at(2026, 12, 10, 9, 0), now: now, locale: us, calendar: cal)), "checked Dec 10, 9:00 AM")
        XCTAssertEqual(plain(AppWords.checkedLine("Today 10:55 AM")), "Checked Today 10:55 AM")
    }
    func testAnAnswerIsACheckAndAFailureIsNot() {
        XCTAssertTrue(Fetched.snapshot(snap(nowSec)).answered)
        XCTAssertTrue(Fetched.notFound.answered)
        XCTAssertFalse(Fetched.failed.answered)
    }

    // MARK: a refresh reads every account and a 404 moves "checked" too (the same shape as the app's loadAll)

    func testRefreshReadsEveryAccountAndANotFoundAlsoMovesChecked() async throws {
        let suite = "aaap-test-" + UUID().uuidString
        let d = UserDefaults(suiteName: suite)!
        GlanceStore.defaultsOverride = d
        defer { d.removePersistentDomain(forName: suite); GlanceStore.defaultsOverride = nil }
        let cfg = URLSessionConfiguration.ephemeral
        cfg.protocolClasses = [StubProtocol.self]
        let session = URLSession(configuration: cfg)
        let one = Account(id: "one"), two = Account(id: "two"), three = Account(id: "three")
        StubProtocol.answers = ["c1": (200, body(nowSec)), "c2": (404, Data("{\"error\":\"no\"}".utf8)), "c3": (500, Data())]
        let codes = [one: "c1", two: "c2", three: "c3"]
        func refresh() async -> [String: Loaded] {
            await withTaskGroup(of: (String, Loaded).self) { g -> [String: Loaded] in
                for a in [one, two, three] { g.addTask { (a.id, await GlanceClient.load(a, code: codes[a]!, session: session)) } }
                var out: [String: Loaded] = [:]
                for await (id, l) in g { out[id] = l }
                return out
            }
        }
        let first = await refresh()
        XCTAssertEqual(first["one"], .ok(snap(nowSec), stale: false))
        XCTAssertEqual(first["two"], .noData)
        XCTAssertEqual(first["three"], .unreachable)
        let c1 = GlanceStore.checkedAt(for: one), c2 = GlanceStore.checkedAt(for: two)
        XCTAssertNotNil(c1)
        XCTAssertNotNil(c2)                                   // a 404 is an answer
        XCTAssertNil(GlanceStore.checkedAt(for: three))       // a failure is not
        try await Task.sleep(nanoseconds: 1_200_000_000)
        _ = await refresh()
        XCTAssertGreaterThan(GlanceStore.checkedAt(for: one)!, c1!)
        XCTAssertGreaterThan(GlanceStore.checkedAt(for: two)!, c2!)   // the 404 account moves too
        XCTAssertNil(GlanceStore.checkedAt(for: three))
    }

    // MARK: the ring (Design's spec, 19 Dec 2026)

    func testShortCountdownFormats() {
        func sec(_ d: Int, _ h: Int, _ m: Int, _ s: Int = 0) -> Double { Double(d * 86_400 + h * 3_600 + m * 60 + s) }
        XCTAssertEqual(GlanceLogic.shortCountdown(seconds: sec(3, 2, 7, 30)), "3d 2h")
        XCTAssertEqual(GlanceLogic.shortCountdown(seconds: sec(0, 2, 5)), "2h 5m")
        XCTAssertEqual(GlanceLogic.shortCountdown(seconds: sec(0, 0, 45)), "45m")
        XCTAssertEqual(GlanceLogic.shortCountdown(seconds: sec(0, 0, 0, 59)), "<1m")
        XCTAssertEqual(GlanceLogic.shortCountdown(seconds: 0), "<1m")
        XCTAssertEqual(GlanceLogic.shortCountdown(seconds: -5), "<1m")
        XCTAssertEqual(GlanceLogic.shortCountdown(seconds: sec(0, 5, 0, 30)), "5h")          // hours only
        XCTAssertEqual(GlanceLogic.shortCountdown(seconds: sec(1, 0, 30)), "1d")             // the next unit down is zero: days only
        XCTAssertEqual(GlanceLogic.shortCountdown(seconds: sec(20, 0, 0)), "20d")            // no weeks
        XCTAssertEqual(GlanceLogic.shortCountdown(seconds: sec(0, 0, 1, 30)), "1m")          // rounded down
        XCTAssertEqual(GlanceLogic.shortCountdown(seconds: sec(0, 0, 59, 59)), "59m")        // rollover just before the hour
        XCTAssertEqual(GlanceLogic.shortCountdown(seconds: sec(0, 1, 0)), "1h")
        XCTAssertEqual(GlanceLogic.shortCountdown(seconds: sec(0, 23, 59, 59)), "23h 59m")
        XCTAssertEqual(GlanceLogic.shortCountdown(seconds: sec(1, 0, 0)), "1d")
    }
    func testShortCountdownForASnapshot() {
        let s = Snapshot(at: nowSec * 1000, shift: Fact(at: nowSec + 3 * 86_400 + 2 * 3_600 + 60, egg: "Humility"))
        XCTAssertEqual(GlanceLogic.shortCountdown(s, now: now), "3d 2h")
        XCTAssertNil(GlanceLogic.shortCountdown(Snapshot(at: nowSec * 1000, shift: Fact(at: nowSec - 10, egg: "Humility")), now: now))   // due: the title says now
        XCTAssertNil(GlanceLogic.shortCountdown(Snapshot(at: nowSec * 1000), now: now))                                                    // no shift
    }
    func testAccentLookup() {
        XCTAssertEqual(Accent.forEgg("Curiosity"), .curiosity)
        XCTAssertEqual(Accent.forEgg("Integrity"), .integrity)
        XCTAssertEqual(Accent.forEgg("Humility"), .humility)
        XCTAssertEqual(Accent.forEgg("Resilience"), .resilience)
        XCTAssertEqual(Accent.forEgg("Kindness"), .kindness)
        XCTAssertEqual(Accent.forEgg(" humility "), .humility)
        XCTAssertEqual(Accent.forEgg("Prestige"), .grey)   // Prestige is not an egg: it only comes from its own state
        XCTAssertEqual(Accent.forEgg("Unknownium"), .grey)
        XCTAssertEqual(Accent.forEgg(nil), .grey)
        XCTAssertEqual(Accent.forEgg(""), .grey)
    }
    func testAccentTokens() {
        // Design's egg palette (19 Dec 2026), sampled from the egg artwork and lightened or darkened per card for contrast
        XCTAssertEqual(Accent.curiosity.hex(dark: false), 0x1E293A); XCTAssertEqual(Accent.curiosity.hex(dark: true), 0x8FA6C2)
        XCTAssertEqual(Accent.integrity.hex(dark: false), 0x80735A); XCTAssertEqual(Accent.integrity.hex(dark: true), 0xBDB197)
        XCTAssertEqual(Accent.humility.hex(dark: false), 0x5A82AB); XCTAssertEqual(Accent.humility.hex(dark: true), 0xCFE6FF)
        XCTAssertEqual(Accent.resilience.hex(dark: false), 0xA37A00); XCTAssertEqual(Accent.resilience.hex(dark: true), 0xFFD84A)
        XCTAssertEqual(Accent.kindness.hex(dark: false), 0x0A6FD8); XCTAssertEqual(Accent.kindness.hex(dark: true), 0x3AA0FF)
        XCTAssertEqual(Accent.te.hex(dark: false), 0x9D1CD8); XCTAssertEqual(Accent.te.hex(dark: true), 0xD678FF)
        XCTAssertEqual(Accent.prestige.hex(dark: false), 0x0F766E); XCTAssertEqual(Accent.prestige.hex(dark: true), 0x2DD4BF)
        XCTAssertEqual(Accent.grey.hex(dark: false), 0x9CA3AF); XCTAssertEqual(Accent.grey.hex(dark: true), 0x6B7280)
        // Prestige teal and the TE violet are clear of every egg colour, in both schemes.
        for a in [Accent.curiosity, .integrity, .humility, .resilience, .kindness] {
            XCTAssertTrue(a.hex(dark: false) != Accent.prestige.hex(dark: false) && a.hex(dark: true) != Accent.prestige.hex(dark: true))
            XCTAssertTrue(a.hex(dark: false) != Accent.te.hex(dark: false) && a.hex(dark: true) != Accent.te.hex(dark: true))
        }
    }
    func testRingComing() {
        let v = Snapshot(at: nowSec * 1000, shift: Fact(at: nowSec + 3600, egg: "Integrity"), p0: 0.4)
        let r = GlanceLogic.ringLook(v, now: now, old: false)
        XCTAssertEqual(r.accent, .integrity)
        XCTAssertFalse(r.filled)
        XCTAssertEqual(r.progress, 0.4, accuracy: 0.0001)
    }
    func testRingDueIsFullAndFilled() {
        let v = Snapshot(at: (nowSec - 7200) * 1000, shift: Fact(at: nowSec - 60, egg: "Humility"), p0: 0.4)
        let r = GlanceLogic.ringLook(v, now: now, old: false)
        XCTAssertEqual(r, RingLook(progress: 1, filled: true, accent: .humility))
    }
    func testRingOldHasNoAccent() {
        let v = Snapshot(at: (nowSec - 8 * 3600) * 1000, shift: Fact(at: nowSec + 3600, egg: "Kindness"), p0: 0.4)
        let r = GlanceLogic.ringLook(v, now: now, old: true)
        XCTAssertEqual(r.accent, .grey)
        XCTAssertFalse(r.filled)
        let due = GlanceLogic.ringLook(Snapshot(at: (nowSec - 8 * 3600) * 1000, shift: Fact(at: nowSec - 5, egg: "Kindness"), p0: 0.4), now: now, old: true)
        XCTAssertEqual(due.accent, .grey)   // old and due: still no colour
        XCTAssertTrue(due.filled)
    }
    func testRingWithNothingToShowIsAnEmptyGreyTrack() {
        XCTAssertEqual(GlanceLogic.ringLook(nil, now: now, old: false), RingLook(progress: 0, filled: false, accent: .grey))
        XCTAssertEqual(GlanceLogic.ringLook(Snapshot(at: nowSec * 1000), now: now, old: false), RingLook(progress: 0, filled: false, accent: .grey))   // no shift
        // a shift with no p0 has no bar: an empty track in the egg's colour
        let noBar = GlanceLogic.ringLook(Snapshot(at: nowSec * 1000, shift: Fact(at: nowSec + 600, egg: "Humility")), now: now, old: false)
        XCTAssertEqual(noBar.progress, 0, accuracy: 0.0001)
        XCTAssertEqual(noBar.accent, .humility)
    }
    func testShortWordsHaveNoThisDeviceAndTheUnitsAreSpecs() {
        XCTAssertEqual(AppWords.shortDay + AppWords.shortHour + AppWords.shortMinute, "dhm")
        XCTAssertEqual(AppWords.shortUnderMinute, "<1m")
    }

    // MARK: the Widget preview's made-up states

    func testPreviewSamplesCoverEveryStateWorthLooking() {
        let all = PreviewSamples.all(now: nowSec)
        func loaded(_ t: String) -> Loaded { all.first(where: { $0.title.hasPrefix(t) })!.loaded }
        for egg in ["Curiosity", "Integrity", "Humility", "Resilience", "Kindness"] {
            XCTAssertTrue(all.contains(where: { if case .ok(let v, _) = $0.loaded { return v.shift?.egg == egg && GlanceLogic.shortCountdown(v, now: now) != nil } else { return false } }))
        }
        // due now: the shift is behind us and the ring is full
        if case .ok(let v, _) = loaded("Due now") { XCTAssertEqual(GlanceLogic.shiftView(v, now: now)?.now, true) } else { XCTFail("due") }
        // old: the footer says so
        if case .ok(let v, _) = loaded("Old snapshot") { XCTAssertTrue(GlanceLogic.footerWords(snapAtMs: v.at, now: now).old) } else { XCTFail("old") }
        // can't reach, last copy: marked stale
        if case .ok(_, let stale) = loaded("Can't reach the server, last copy") { XCTAssertTrue(stale) } else { XCTFail("stale") }
        XCTAssertEqual(loaded("No data yet"), .noData)
        XCTAssertEqual(loaded("No player ID"), .noCode)
        XCTAssertEqual(loaded("Can't reach the server, nothing saved"), .unreachable)
        // the long nickname is one the widget really shows (plain, 20 characters), and the long egg title is over 19
        if case .ok(let v, _) = loaded("Long nickname") { XCTAssertEqual(GlanceLogic.headerName(v, fallback: "x"), PreviewSamples.longNickname); XCTAssertEqual(PreviewSamples.longNickname.count, 20) } else { XCTFail("nick") }
        XCTAssertTrue(PreviewSamples.longEgg.count > 19)
        if case .ok(let v, _) = loaded("No shift ahead") { XCTAssertNil(v.shift) } else { XCTFail("noshift") }
        XCTAssertEqual(AppWords.previewLink, "Widget preview")
    }

    // MARK: the Prestige state (Jordan, 19 Dec: "Prestige should show once shifts run out")

    func prestigeSnap(at t: Double, p0: Double? = 0.5, atMs: Double? = nil) -> Snapshot {
        Snapshot(at: atMs ?? (nowSec - 600) * 1000, shift: nil, prestige: Fact(at: t, egg: nil), p0: p0)
    }
    func testPrestigeComingHasItsOwnTitleCountdownAndBar() {
        let sn = prestigeSnap(at: nowSec + 2 * 86_400 + 3 * 3_600)
        let r = pv(view(sn))
        XCTAssertEqual(r?.title, "Prestige")
        XCTAssertEqual(r?.isPrestige, true)
        XCTAssertEqual(r?.now, false)
        XCTAssertEqual(r?.when, "Dec 21, 2:00 PM")
        XCTAssertEqual(r?.countdown, "in 2 days 3 hours")
        XCTAssertNotNil(r?.progress)
        XCTAssertEqual(GlanceLogic.shortCountdown(sn, now: now), "2d 3h")
    }
    func testPrestigeDueSaysPrestigeNow() {
        let sn = prestigeSnap(at: at(2026, 12, 19, 9, 0))
        let r = pv(view(sn))
        XCTAssertEqual(r, ShiftView(title: "Prestige now", when: "due 9:00 AM", countdown: nil, now: true, progress: 1, isPrestige: true))
        XCTAssertNil(GlanceLogic.shortCountdown(sn, now: now))
    }
    func testPrestigeWithoutP0HasNoBar() { XCTAssertNil(view(prestigeSnap(at: nowSec + 600, p0: nil))?.progress) }
    func testAShiftAheadWinsOverThePrestige() {
        let sn = snapshot(shift: Fact(at: nowSec + 3_600, egg: "Humility"), p0: 0.3)
        XCTAssertEqual(view(sn)?.title, "Shift to Humility")
        XCTAssertEqual(view(sn)?.isPrestige, false)
    }
    func testPrestigeRing() {
        let coming = GlanceLogic.ringLook(prestigeSnap(at: nowSec + 7_200, p0: 0.5), now: now, old: false)
        XCTAssertEqual(coming.accent, .prestige)
        XCTAssertTrue(coming.glyphIsPrestige)
        XCTAssertFalse(coming.filled)
        XCTAssertTrue(coming.progress > 0.5 && coming.progress < 1)
        let due = GlanceLogic.ringLook(prestigeSnap(at: nowSec - 30), now: now, old: false)
        XCTAssertEqual(due, RingLook(progress: 1, filled: true, accent: .prestige, glyphIsPrestige: true))
        let old = GlanceLogic.ringLook(prestigeSnap(at: nowSec + 7_200, atMs: (nowSec - 8 * 3600) * 1000), now: now, old: true)
        XCTAssertEqual(old.accent, .grey)             // old: no colour, but the glyph is still the Prestige one (shape carries the kind)
        XCTAssertTrue(old.glyphIsPrestige)
        let noBar = GlanceLogic.ringLook(prestigeSnap(at: nowSec + 600, p0: nil), now: now, old: false)
        XCTAssertEqual(noBar.progress, 0, accuracy: 0.0001)   // no p0: an empty teal track
        XCTAssertEqual(noBar.accent, .prestige)
        // a shift stays an egg
        XCTAssertFalse(GlanceLogic.ringLook(Snapshot(at: nowSec * 1000, shift: Fact(at: nowSec + 600, egg: "Humility"), prestige: Fact(at: nowSec + 9_000, egg: nil), p0: 0.4), now: now, old: false).glyphIsPrestige)
    }
    func testPrestigeMomentsLikeAShift() {
        let sn = prestigeSnap(at: nowSec + 1_800)
        let t = GlanceLogic.transitionDates(sn, now: now, calendar: cal).map { $0.timeIntervalSince1970 }
        XCTAssertTrue(t.contains(nowSec + 1_800))          // the flip to "now"
        XCTAssertTrue(t.contains(nowSec + 1_800 - 60))     // a minute step in the last hour
    }
    func testPrestigeSamples() {
        let all = PreviewSamples.all(now: nowSec)
        func has(_ t: String) -> Loaded? { all.first(where: { $0.title.hasPrefix(t) })?.loaded }
        for t in ["Prestige coming", "Prestige due", "Prestige, no progress", "Prestige, old"] { XCTAssertNotNil(has(t)) }
        if case .ok(let v, _)? = has("Prestige due") { XCTAssertEqual(GlanceLogic.shiftView(v, now: now)?.title, "Prestige now") } else { XCTFail("prestige due sample") }
        XCTAssertEqual(AppWords.prestige, "Prestige")
        XCTAssertEqual(AppWords.prestigeNow, "Prestige now")
    }

    // MARK: the border (Jordan, 19 Dec evening)

    func testAPrestigeRingKeepsItsKind() {
        let p = GlanceLogic.ringLook(Snapshot(at: nowSec * 1000, prestige: Fact(at: nowSec + 600, egg: nil), p0: 0.5), now: now, old: false)
        XCTAssertTrue(p.glyphIsPrestige)
    }
    #if canImport(SwiftUI)
    func testBorderStartsAtTheTopCentreAndRunsClockwise() {
        let rect = CGRect(x: 0, y: 0, width: 150, height: 150)
        let shape = BorderShape(cornerRadius: 16)
        let start = shape.path(in: rect).trimmedPath(from: 0, to: 0.001).boundingRect
        XCTAssertEqual(Double(start.midX), 75, accuracy: 1.5)
        XCTAssertEqual(Double(start.midY), 0, accuracy: 0.5)
        // a little way on, it is to the right of the top centre and still on the top edge (clockwise)
        let early = shape.path(in: rect).trimmedPath(from: 0, to: 0.05).boundingRect
        XCTAssertTrue(early.maxX > 75 + 10)
        XCTAssertTrue(early.minX < 76)
        // a quarter of the way round it has gone down the right side: its lowest point is well below the top
        let quarter = shape.path(in: rect).trimmedPath(from: 0, to: 0.25).boundingRect
        XCTAssertTrue(quarter.maxY > 60)
        XCTAssertEqual(Double(quarter.maxX), 150, accuracy: 0.5)
        // the whole path is the box
        let all = shape.path(in: rect).boundingRect
        XCTAssertEqual(Double(all.width), 150, accuracy: 0.5)
        XCTAssertEqual(Double(all.height), 150, accuracy: 0.5)
    }
    #endif

    // MARK: Design's rule: whenever the footer is amber (old or can't reach), the border is grey; only the footer is amber

    func testAnAmberFooterGreysTheBorder() {
        let v = Snapshot(at: (nowSec - 600) * 1000, shift: Fact(at: nowSec + 3_600, egg: "Curiosity"), p0: 0.4)   // fresh
        let fresh = GlanceLogic.ringLook(v, now: now, stale: false)
        XCTAssertEqual(fresh.accent, .curiosity)
        let cantReach = GlanceLogic.ringLook(v, now: now, stale: true)    // the last read failed: the footer is amber
        XCTAssertEqual(cantReach.accent, .grey)
        XCTAssertEqual(cantReach.progress, fresh.progress, accuracy: 1e-9)
        let old = Snapshot(at: (nowSec - 8 * 3600) * 1000, shift: Fact(at: nowSec + 3_600, egg: "Curiosity"), p0: 0.4)
        XCTAssertEqual(GlanceLogic.ringLook(old, now: now, stale: false).accent, .grey)
        XCTAssertEqual(GlanceLogic.ringLook(old, now: now, stale: true).accent, .grey)
        // the footer itself is the one amber thing
        XCTAssertTrue(GlanceLogic.footerWords(snapAtMs: v.at, now: now, stale: true, locale: us, calendar: cal).amber)
        XCTAssertFalse(GlanceLogic.footerWords(snapAtMs: v.at, now: now, stale: false, locale: us, calendar: cal).amber)
        // due and can't reach: still a full border and a filled egg, in grey
        let due = Snapshot(at: (nowSec - 600) * 1000, shift: Fact(at: nowSec - 30, egg: "Kindness"), p0: 0.4)
        let d = GlanceLogic.ringLook(due, now: now, stale: true)
        XCTAssertEqual(d.accent, .grey)
        XCTAssertTrue(d.filled)
        XCTAssertEqual(d.progress, 1, accuracy: 1e-9)
    }

    // MARK: Jordan's line order (19 Dec, 8:08 PM): name, "Shift to X in 3d 1h", the date, "from your save of …"

    func testSaveWhenWords() {
        func w(_ t: Double) -> String { plain(GlanceLogic.saveWhenWords(at: t, now: now, locale: us, calendar: cal)) }
        XCTAssertEqual(w(at(2026, 12, 19, 8, 12)), "today at 8:12 AM")
        XCTAssertEqual(w(at(2026, 12, 18, 21, 10)), "yesterday at 9:10 PM")
        XCTAssertEqual(w(at(2026, 12, 15, 16, 12)), "Dec 15 at 4:12 PM")
        XCTAssertEqual(w(at(2027, 1, 3, 15, 15)), "Jan 3, 2027 at 3:15 PM")
    }
    func testFooterIsTheSaveTimeAndStaysAmberForOldAndCantReach() {
        let saveT = at(2026, 12, 19, 8, 12)
        let fresh = Snapshot(at: (nowSec - 600) * 1000, saveTime: saveT, shift: Fact(at: nowSec + 3_600, egg: "Humility"), p0: 0.3)
        let f = GlanceLogic.saveFooterWords(fresh, now: now, stale: false, locale: us, calendar: cal)
        XCTAssertEqual(plain(f.text), "from your save of today at 8:12 AM")
        XCTAssertFalse(f.amber)
        let s = GlanceLogic.saveFooterWords(fresh, now: now, stale: true, locale: us, calendar: cal)
        XCTAssertEqual(plain(s.text), "from your save of today at 8:12 AM, can\u{2019}t reach server")
        XCTAssertTrue(s.amber)
        let old = Snapshot(at: (nowSec - 8 * 3600) * 1000, saveTime: saveT, shift: Fact(at: nowSec + 3_600, egg: "Humility"))
        let o = GlanceLogic.saveFooterWords(old, now: now, stale: false, locale: us, calendar: cal)
        XCTAssertEqual(plain(o.text), "from your save of today at 8:12 AM, old")
        XCTAssertTrue(o.old && o.amber)
        let both = GlanceLogic.saveFooterWords(old, now: now, stale: true, locale: us, calendar: cal)
        XCTAssertTrue(plain(both.text).hasSuffix(", old, can\u{2019}t reach server"))
        // a snapshot with no save time (the page did not know it) keeps the "as of" wording
        let none = Snapshot(at: (nowSec - 600) * 1000, shift: Fact(at: nowSec + 3_600, egg: "Humility"))
        XCTAssertEqual(plain(GlanceLogic.saveFooterWords(none, now: now, stale: false, locale: us, calendar: cal).text), "as of Today 10:50 AM")
    }
    func testHeadlineIsOneSentenceWithTheCountdownInIt() {
        func h(_ v: Snapshot) -> (String, String?)? { GlanceLogic.headline(v, now: now).map { ($0.lead, $0.tail?.replacingOccurrences(of: "\u{00A0}", with: " ")) } }
        let a = h(Snapshot(at: nowSec * 1000, shift: Fact(at: nowSec + 3 * 86_400 + 3_600 + 90, egg: "Integrity"), p0: 0.2))
        XCTAssertEqual(a?.0, "Shift to Integrity"); XCTAssertEqual(a?.1, "in 3d 1h")
        let b = h(Snapshot(at: nowSec * 1000, shift: Fact(at: nowSec + 45 * 60, egg: "Humility")))
        XCTAssertEqual(b?.0, "Shift to Humility"); XCTAssertEqual(b?.1, "in 45m")
        let due = h(Snapshot(at: nowSec * 1000, shift: Fact(at: nowSec - 30, egg: "Integrity")))
        XCTAssertEqual(due?.0, "Shift to Integrity now"); XCTAssertNil(due?.1)
        let p = h(Snapshot(at: nowSec * 1000, prestige: Fact(at: nowSec + 2 * 86_400 + 3 * 3_600, egg: nil)))
        XCTAssertEqual(p?.0, "Prestige"); XCTAssertEqual(p?.1, "in 2d 3h")
        let pd = h(Snapshot(at: nowSec * 1000, prestige: Fact(at: nowSec - 30, egg: nil)))
        XCTAssertEqual(pd?.0, "Prestige now"); XCTAssertNil(pd?.1)
        XCTAssertNil(h(Snapshot(at: nowSec * 1000)))
        // the pieces of the countdown never split across lines
        let raw = GlanceLogic.headline(Snapshot(at: nowSec * 1000, shift: Fact(at: nowSec + 3 * 86_400 + 3_600, egg: "Integrity")), now: now)?.tail ?? ""
        XCTAssertTrue(!raw.contains(" "))
    }

    // MARK: the circle (Jordan, 19 Dec evening): name / "Shift to" / "Integrity" / date / "in 3d 1h" inside the ring

    func rows(_ v: Snapshot) -> [String] { (GlanceLogic.circleRows(v, now: now, locale: us, calendar: cal) ?? []).map { plain($0.text) } }
    func kinds(_ v: Snapshot) -> [CircleRow.Kind] { (GlanceLogic.circleRows(v, now: now, locale: us, calendar: cal) ?? []).map { $0.kind } }

    func testCircleRowsComing() {
        let v = Snapshot(at: (nowSec - 600) * 1000, shift: Fact(at: nowSec + 3 * 86_400 + 3_600 + 90, egg: "Integrity"), p0: 0.3)
        // the date BEFORE the countdown (Jordan's order); the countdown's "in" is its own small word
        XCTAssertEqual(rows(v), ["Shift to", "Integrity", "Dec 22, 12:01 PM", "in", "3d 1h"])
        XCTAssertEqual(kinds(v), [.label, .title, .date, .countdownWord, .countdown])
    }
    func testCircleRowsDue() {
        let v = Snapshot(at: (nowSec - 600) * 1000, shift: Fact(at: at(2026, 12, 19, 9, 0), egg: "Integrity"), p0: 0.3)
        XCTAssertEqual(rows(v), ["Shift to", "Integrity", "now", "due 9:00 AM"])
        XCTAssertEqual(kinds(v), [.label, .title, .now, .date])
    }
    func testCircleRowsPrestige() {
        let c = Snapshot(at: (nowSec - 600) * 1000, prestige: Fact(at: nowSec + 2 * 86_400 + 3 * 3_600, egg: nil), p0: 0.3)
        XCTAssertEqual(rows(c), ["Prestige", "Dec 21, 2:00 PM", "in", "2d 3h"])           // "Prestige" in place of the two shift lines
        let d = Snapshot(at: (nowSec - 600) * 1000, prestige: Fact(at: at(2026, 12, 19, 9, 0), egg: nil), p0: 0.3)
        XCTAssertEqual(rows(d), ["Prestige", "now", "due 9:00 AM"])
        XCTAssertNil(GlanceLogic.circleRows(Snapshot(at: nowSec * 1000), now: now))
    }
    func testCircleNameFitsInTheRingOnlyWhenShortEnough() {
        XCTAssertTrue(GlanceLogic.nameFitsInRing("Williamthe5thc"))
        XCTAssertTrue(GlanceLogic.nameFitsInRing("Account 1"))
        XCTAssertFalse(GlanceLogic.nameFitsInRing("Abcdefghij_klmnopqrs"))
    }
    func testWidgetShapeAndFillChoices() {
        XCTAssertEqual(Set(WidgetShape.allCases), [.circle, .border, .threeRings])
        XCTAssertEqual(Set(CardFill.allCases), [.solid, .translucent])
    }

    // MARK: THE THREE RINGS (Jordan, 19 Dec 2026): outer prestige (segments by egg), middle shift, inner TE

    let day = 86_400.0
    func asc(_ start: Double, _ segs: [(String, Double)]) -> Asc { Asc(start: start, segs: segs.map { Seg(e: $0.0, at: $0.1) }) }
    func ringSnap(shiftAt: Double? = nil, egg: String? = "Humility", prestigeAt: Double? = nil, ss: Double? = nil, teAt: Double? = nil, pte: Double? = nil, a: Asc? = nil, atSec: Double? = nil, saveT: Double? = nil) -> Snapshot {
        Snapshot(at: (atSec ?? nowSec - 600) * 1000, saveTime: saveT, shift: shiftAt.map { Fact(at: $0, egg: egg) }, prestige: prestigeAt.map { Fact(at: $0, egg: nil) }, p0: nil, ss: ss, teAt: teAt, pte: pte, asc: a)
    }

    func testOuterSegmentsAreTheTimeBetweenShiftsInVisitOrder() {
        // a 4-day ascension: Curiosity 1 day, Integrity 2 days, Humility 1 day; now is its middle
        let a = asc(nowSec - 2 * day, [("Curiosity", nowSec - 2 * day), ("Integrity", nowSec - day), ("Humility", nowSec + day)])
        let l = GlanceLogic.ringsLook(ringSnap(shiftAt: nowSec + day, prestigeAt: nowSec + 2 * day, a: a), now: now, stale: false)
        XCTAssertEqual(l.outer.map { $0.accent }, [.curiosity, .integrity, .humility])
        XCTAssertEqual(l.outer[0].from, 0, accuracy: 1e-9);  XCTAssertEqual(l.outer[0].to, 0.25, accuracy: 1e-9)
        XCTAssertEqual(l.outer[1].from, 0.25, accuracy: 1e-9); XCTAssertEqual(l.outer[1].to, 0.75, accuracy: 1e-9)
        XCTAssertEqual(l.outer[2].from, 0.75, accuracy: 1e-9); XCTAssertEqual(l.outer[2].to, 1, accuracy: 1e-9)
        XCTAssertEqual(l.outerProgress, 0.5, accuracy: 1e-9)
    }
    func testSegmentsUnderTwoPercentMergeIntoTheirNeighbour() {
        let segs = [RingSegment(accent: .curiosity, from: 0, to: 0.01), RingSegment(accent: .integrity, from: 0.01, to: 0.5), RingSegment(accent: .humility, from: 0.5, to: 0.51), RingSegment(accent: .kindness, from: 0.51, to: 1)]
        let m = GlanceLogic.mergeSmallSegments(segs)
        XCTAssertEqual(m.map { $0.accent }, [.integrity, .kindness])     // a tiny first goes into the next; a tiny middle into the one before
        XCTAssertEqual(m[0].from, 0, accuracy: 1e-9); XCTAssertEqual(m[0].to, 0.51, accuracy: 1e-9)
        XCTAssertEqual(m[1].from, 0.51, accuracy: 1e-9); XCTAssertEqual(m[1].to, 1, accuracy: 1e-9)
        XCTAssertEqual(GlanceLogic.mergeSmallSegments([RingSegment(accent: .humility, from: 0, to: 1)]).count, 1)
    }
    func testMiddleRingIsTheStretchInTheEggTheAccountIsOn() {
        let a = asc(nowSec - 2 * day, [("Curiosity", nowSec - 2 * day), ("Integrity", nowSec - day), ("Humility", nowSec + 3 * day)])
        let l = GlanceLogic.ringsLook(ringSnap(shiftAt: nowSec + 3 * day, egg: "Humility", prestigeAt: nowSec + 6 * day, ss: nowSec - day, a: a), now: now, stale: false)
        XCTAssertEqual(l.middle, .integrity)                                // the egg it is ON, not the one it shifts to
        XCTAssertEqual(l.middleProgress, 0.25, accuracy: 1e-9)              // 1 day of 4
        XCTAssertFalse(l.due)
    }
    func testMiddleFallsBackToTheNextEggWithoutAnAscension() {
        let l = GlanceLogic.ringsLook(ringSnap(shiftAt: nowSec + day, egg: "Resilience", ss: nowSec - day), now: now, stale: false)
        XCTAssertEqual(l.middle, .resilience)
        XCTAssertEqual(l.middleProgress, 0.5, accuracy: 1e-9)
        XCTAssertTrue(l.outer.isEmpty)
    }
    func testMiddleWithNoShiftLeftRunsToThePrestigeInTheCurrentEggsColour() {
        let a = asc(nowSec - 3 * day, [("Curiosity", nowSec - 3 * day), ("Kindness", nowSec - day)])
        let l = GlanceLogic.ringsLook(ringSnap(prestigeAt: nowSec + day, ss: nowSec - day, a: a), now: now, stale: false)
        XCTAssertEqual(l.middle, .kindness)
        XCTAssertEqual(l.middleProgress, 0.5, accuracy: 1e-9)
    }
    func testMiddleStartsFromTheSaveTimeThenTheSnapshotWhenNoStretchStart() {
        let bySave = GlanceLogic.ringsLook(ringSnap(shiftAt: nowSec + 600, ss: nil, a: nil, saveT: nowSec - 600), now: now, stale: false)
        XCTAssertEqual(bySave.middleProgress, 0.5, accuracy: 1e-9)
        let bySnap = GlanceLogic.ringsLook(ringSnap(shiftAt: nowSec + 300, atSec: nowSec - 300), now: now, stale: false)
        XCTAssertEqual(bySnap.middleProgress, 0.5, accuracy: 1e-9)
    }
    func testDueShiftFillsTheMiddleRing() {
        let l = GlanceLogic.ringsLook(ringSnap(shiftAt: nowSec - 30, ss: nowSec - day), now: now, stale: false)
        XCTAssertEqual(l.middleProgress, 1, accuracy: 1e-9)
        XCTAssertTrue(l.due)
    }
    func testInnerTERingRunsFromPteAtTheSnapshotToFullAtTeAt() {
        // the snapshot is 10 minutes old with pte 0.6; the TE comes in 50 minutes: now is 1/6 of the way: 0.6 + 0.4 / 6
        let l = GlanceLogic.ringsLook(ringSnap(shiftAt: nowSec + 3 * day, ss: nowSec - day, teAt: nowSec + 3000, pte: 0.6), now: now, stale: false)
        XCTAssertEqual(l.inner!, 0.6 + 0.4 / 6, accuracy: 1e-6)
        XCTAssertEqual(GlanceLogic.ringsLook(ringSnap(shiftAt: nowSec + day, pte: 0.6), now: now, stale: false).inner!, 0.6, accuracy: 1e-9)   // no teAt: as it was
        XCTAssertNil(GlanceLogic.ringsLook(ringSnap(shiftAt: nowSec + day), now: now, stale: false).inner)                                      // no number: an empty track
        let past = GlanceLogic.ringsLook(ringSnap(shiftAt: nowSec + day, teAt: nowSec - 60, pte: 0.6), now: now, stale: false)
        XCTAssertEqual(past.inner!, 0.9999, accuracy: 1e-9)                                                                                      // its TE has come: nearly full until a new snapshot
    }
    func testOldOrCantReachGreysAllThreeFills() {
        let v = ringSnap(shiftAt: nowSec + day, ss: nowSec - day, pte: 0.5, a: asc(nowSec - day, [("Curiosity", nowSec - day)]), atSec: nowSec - 8 * 3600)
        XCTAssertTrue(GlanceLogic.ringsLook(v, now: now, stale: false).grey)
        XCTAssertTrue(GlanceLogic.ringsLook(ringSnap(shiftAt: nowSec + day), now: now, stale: true).grey)
        XCTAssertFalse(GlanceLogic.ringsLook(ringSnap(shiftAt: nowSec + day), now: now, stale: false).grey)
    }
    func testNothingToShowIsEmptyTracks() {
        let l = GlanceLogic.ringsLook(nil, now: now, stale: false)
        XCTAssertTrue(l.outer.isEmpty); XCTAssertNil(l.inner)
        XCTAssertEqual(l.outerProgress, 0, accuracy: 1e-9); XCTAssertEqual(l.middleProgress, 0, accuracy: 1e-9)
    }
    func testSnapshotDecodesTheRingFields() throws {
        let json = #"{"v":{"at":1800000000000,"shift":{"at":1800003600,"egg":"Humility"},"prestige":{"at":1800090000},"ss":1799990000,"teAt":1800001000,"pte":0.42,"asc":{"start":1799900000,"segs":[{"e":"Curiosity","at":1799900000},{"e":"Integrity","at":1799950000}]}},"updated":1,"now":2}"#
        let s = try XCTUnwrap(GlanceClient.snapshot(from: Data(json.utf8)))
        XCTAssertEqual(s.ss, 1799990000); XCTAssertEqual(s.teAt, 1800001000); XCTAssertEqual(s.pte!, 0.42, accuracy: 1e-9)
        XCTAssertEqual(s.asc?.segs.map { $0.e }, ["Curiosity", "Integrity"])
        XCTAssertEqual(s.asc?.start, 1799900000)
        // an old snapshot without them still decodes
        XCTAssertNotNil(GlanceClient.snapshot(from: Data(#"{"v":{"at":1800000000000,"checkIn":null,"shift":null,"prestige":null}}"#.utf8)))
    }
    func testWidgetShapeHasTheThreeRings() { XCTAssertEqual(Set(WidgetShape.allCases), [.circle, .border, .threeRings]) }

    // MARK: the outer ring tells only what is known: a grey "Before", never an assumed Curiosity (22 Dec 2026)

    func testBeforeIsGreyAndTheMiddleRingKeepsTheEggHeIsOn() {
        // Before from 3 days ago, Kindness from the save, Humility ahead
        let a = asc(nowSec - 3 * day, [("Before", nowSec - 3 * day), ("Kindness", nowSec - 600), ("Humility", nowSec + 2 * day)])
        let l = GlanceLogic.ringsLook(ringSnap(shiftAt: nowSec + 2 * day, egg: "Humility", prestigeAt: nowSec + 4 * day, ss: nowSec - day, a: a), now: now, stale: false)
        XCTAssertEqual(l.outer.map { $0.accent }, [.grey, .kindness, .humility])
        XCTAssertEqual(l.middle, .kindness)
    }
    func testMiddleRingFallsBackToTheNextEggWhenOnlyBeforeIsKnown() {
        let a = asc(nowSec - 3 * day, [("Before", nowSec - 3 * day), ("Humility", nowSec + 2 * day)])
        let l = GlanceLogic.ringsLook(ringSnap(shiftAt: nowSec + 2 * day, egg: "Humility", prestigeAt: nowSec + 4 * day, ss: nowSec - day, a: a), now: now, stale: false)
        XCTAssertEqual(l.middle, .humility)        // not grey: the egg he is on is not known, the next egg's colour stands in
    }
    func testOuterStartKnownOrNot() {
        let known = ringSnap(shiftAt: nowSec + day, prestigeAt: nowSec + 2 * day, a: asc(nowSec - 3 * day, [("Before", nowSec - 3 * day), ("Kindness", nowSec - 600)]))
        XCTAssertTrue(GlanceLogic.outerStartKnown(known))
        // no Before and the first segment began at the save: the plan's own start stood in
        let unknown = ringSnap(shiftAt: nowSec + day, prestigeAt: nowSec + 2 * day, a: asc(nowSec - 600, [("Kindness", nowSec - 600), ("Humility", nowSec + day)]))
        XCTAssertFalse(GlanceLogic.outerStartKnown(unknown))
        // a plan that has not begun: Curiosity first, in the future: known
        let planned = ringSnap(shiftAt: nowSec + day, prestigeAt: nowSec + 3 * day, a: asc(nowSec + 3600, [("Curiosity", nowSec + 3600), ("Integrity", nowSec + day)]))
        XCTAssertTrue(GlanceLogic.outerStartKnown(planned))
        XCTAssertTrue(GlanceLogic.outerStartKnown(ringSnap(shiftAt: nowSec + day)))     // no ascension: nothing to say
        XCTAssertTrue(AppWords.outerRingFromPlan.contains("outer ring"))
    }

    // MARK: the outer ring by TE (Jordan, 20 Dec 2026): a segment per egg sized by the TE it needs this ascension, filled by what it has gained

    func teAsc(_ rows: [(String, Int, Int, Int)]) -> Asc {
        Asc(start: nowSec - day, segs: [Seg(e: "Before", at: nowSec - day), Seg(e: "Humility", at: nowSec - 600)], te: rows.map { TeRow(e: $0.0, from: Double($0.1), now: Double($0.2), to: Double($0.3)) })
    }
    func testOuterRingByTEIsSizedByNeedAndFilledByGain() {
        // Curiosity 20 -> 22 done, Humility 20 -> 24 with 1 gained, Integrity 20 -> 23 with none: needs 2, 4, 3 (total 9)
        let a = teAsc([("Curiosity", 20, 22, 22), ("Humility", 20, 21, 24), ("Integrity", 20, 20, 23)])
        let l = GlanceLogic.ringsLook(ringSnap(shiftAt: nowSec + day, prestigeAt: nowSec + 2 * day, a: a), now: now, stale: false)
        XCTAssertEqual(l.outer.map { $0.accent }, [.curiosity, .humility, .integrity])
        XCTAssertEqual(l.outer[0].from, 0, accuracy: 1e-9);        XCTAssertEqual(l.outer[0].to, 2.0 / 9, accuracy: 1e-9)
        XCTAssertEqual(l.outer[1].from, 2.0 / 9, accuracy: 1e-9);  XCTAssertEqual(l.outer[1].to, 6.0 / 9, accuracy: 1e-9)
        XCTAssertEqual(l.outer[2].to, 1, accuracy: 1e-9)
        XCTAssertEqual(l.outer[0].filledTo!, 2.0 / 9, accuracy: 1e-9)                       // done: solid
        XCTAssertEqual(l.outer[1].filledTo!, 2.0 / 9 + (4.0 / 9) * 0.25, accuracy: 1e-9)    // 1 of 4
        XCTAssertEqual(l.outer[2].filledTo!, 6.0 / 9, accuracy: 1e-9)                       // nothing gained: empty
        XCTAssertEqual([l.outer[0].minArc, l.outer[1].minArc, l.outer[2].minArc], [true, true, false])   // a TE gained shows at least a short arc
    }
    func testTEWithMoreThanTheTargetIsSolid() {
        let l = GlanceLogic.ringsLook(ringSnap(shiftAt: nowSec + day, prestigeAt: nowSec + 2 * day, a: teAsc([("Kindness", 96, 99, 98), ("Humility", 20, 20, 22)])), now: now, stale: false)
        XCTAssertEqual(l.outer[0].filledTo!, l.outer[0].to, accuracy: 1e-9)
    }
    func testTESegmentsUnderTwoPercentOfTheNeedMergeIntoTheirNeighbour() {
        // needs 60, 1, 39 (total 100): the 1% one goes into the first
        let l = GlanceLogic.ringsLook(ringSnap(shiftAt: nowSec + day, prestigeAt: nowSec + 2 * day, a: teAsc([("Curiosity", 0, 30, 60), ("Integrity", 0, 0, 1), ("Humility", 0, 10, 39)])), now: now, stale: false)
        XCTAssertEqual(l.outer.map { $0.accent }, [.curiosity, .humility])
        XCTAssertEqual(l.outer[0].to, 0.61, accuracy: 1e-9)
        XCTAssertEqual(l.outer[0].filledTo!, 0.61 * 30.0 / 61.0, accuracy: 1e-9)     // the gain and the need add up
    }
    func testNoTargetOrNoNeedFallsBackToTheTimeSegments() {
        let withTimeOnly = Asc(start: nowSec - day, segs: [Seg(e: "Before", at: nowSec - day), Seg(e: "Humility", at: nowSec - 600)], te: nil)
        let a = GlanceLogic.ringsLook(ringSnap(shiftAt: nowSec + day, prestigeAt: nowSec + 2 * day, a: withTimeOnly), now: now, stale: false)
        XCTAssertEqual(a.outer.map { $0.accent }, [.grey, .humility])
        XCTAssertNil(a.outer[0].filledTo)                                           // the time ring is filled by the clock
        let noNeed = teAsc([("Curiosity", 20, 20, 20), ("Humility", 5, 5, 5)])
        XCTAssertEqual(GlanceLogic.ringsLook(ringSnap(shiftAt: nowSec + day, prestigeAt: nowSec + 2 * day, a: noNeed), now: now, stale: false).outer.map { $0.accent }, [.grey, .humility])
    }
    func testTheMiddleAndInnerRingsAreUnchangedByTheTERows() {
        let withTe = teAsc([("Curiosity", 20, 22, 22), ("Humility", 20, 21, 24)])
        var noTe = withTe; noTe.te = nil
        let s1 = ringSnap(shiftAt: nowSec + day, ss: nowSec - day, teAt: nowSec + 3000, pte: 0.6, a: withTe)
        let s2 = ringSnap(shiftAt: nowSec + day, ss: nowSec - day, teAt: nowSec + 3000, pte: 0.6, a: noTe)
        let l1 = GlanceLogic.ringsLook(s1, now: now, stale: false), l2 = GlanceLogic.ringsLook(s2, now: now, stale: false)
        XCTAssertEqual(l1.middle, l2.middle); XCTAssertEqual(l1.middleProgress, l2.middleProgress, accuracy: 1e-9)
        XCTAssertEqual(l1.inner!, l2.inner!, accuracy: 1e-9)
    }
    func testSnapshotDecodesTheTERows() throws {
        let json = #"{"v":{"at":1800000000000,"prestige":{"at":1800090000},"asc":{"start":1799900000,"segs":[{"e":"Before","at":1799900000}],"te":[{"e":"Curiosity","from":20,"now":22,"to":22},{"e":"Humility","from":20,"now":21,"to":24}]}}}"#
        let s = try XCTUnwrap(GlanceClient.snapshot(from: Data(json.utf8)))
        XCTAssertEqual(s.asc?.te?.map { $0.e }, ["Curiosity", "Humility"])
        XCTAssertEqual(s.asc?.te?[1].to, 24)
        // an older snapshot without te still decodes
        let older = try XCTUnwrap(GlanceClient.snapshot(from: Data(#"{"v":{"at":1800000000000,"asc":{"start":1,"segs":[{"e":"Humility","at":1}]}}}"#.utf8)))
        XCTAssertNil(older.asc?.te)
    }
}
