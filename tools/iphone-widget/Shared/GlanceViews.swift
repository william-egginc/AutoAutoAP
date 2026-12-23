import SwiftUI
import WidgetKit

// The widget's views, shared by the widget and the app's Widget preview screen (App/WidgetPreviewView.swift), so the preview draws the real thing.
// Nothing here is WidgetKit-only except the environment values; the widget's own button and background are added in Widget/GlanceWidget.swift.

struct AccountState {
    var account: Account
    /// The nickname once known, else "Account N" (the header and the fallback lines).
    var label: String
    var loaded: Loaded
    /// When the collector last answered for this account (unix seconds), apart from the data's own time.
    var checkedAt: Double? = nil
}

/// `accounts`: the ones this widget shows (one for small, up to two for medium), in order; empty when no account is saved.
struct GlanceEntry: TimelineEntry {
    var date: Date
    var accounts: [AccountState]
}

// MARK: views

struct Palette {
    let scheme: ColorScheme
    // Grey means "this time has passed"; amber means "this snapshot is old". Nothing else is coloured (Design, 18 Dec 2026).
    var grey: Color { scheme == .dark ? Color(red: 0x9C / 255, green: 0xA3 / 255, blue: 0xAF / 255) : Color(red: 0x6B / 255, green: 0x72 / 255, blue: 0x80 / 255) }
    var amber: Color { scheme == .dark ? Color(red: 0xF5 / 255, green: 0x9E / 255, blue: 0x0B / 255) : Color(red: 0xB4 / 255, green: 0x53 / 255, blue: 0x09 / 255) }
}

/// WidgetKit's `widgetFamily` cannot be set by the app, so the preview sets this instead; the widget leaves it empty and the real family is used.
private struct PreviewFamilyKey: EnvironmentKey { static let defaultValue: WidgetFamily? = nil }
extension EnvironmentValues {
    var previewFamily: WidgetFamily? {
        get { self[PreviewFamilyKey.self] }
        set { self[PreviewFamilyKey.self] = newValue }
    }
}

/// The preview's switches (the widget leaves them empty and uses `Config`).
private struct PreviewShapeKey: EnvironmentKey { static let defaultValue: WidgetShape? = nil }
private struct PreviewFillKey: EnvironmentKey { static let defaultValue: CardFill? = nil }
extension EnvironmentValues {
    var previewShape: WidgetShape? {
        get { self[PreviewShapeKey.self] }
        set { self[PreviewShapeKey.self] = newValue }
    }
    var previewFill: CardFill? {
        get { self[PreviewFillKey.self] }
        set { self[PreviewFillKey.self] = newValue }
    }
}

struct AccountColumn: View {
    let state: AccountState
    let now: Date
    @Environment(\.colorScheme) private var scheme
    @Environment(\.widgetFamily) private var widgetFamily
    @Environment(\.previewFamily) private var previewFamily
    private var family: WidgetFamily { previewFamily ?? widgetFamily }
    @Environment(\.widgetRenderingMode) private var renderingMode
    @Environment(\.previewShape) private var previewShape
    private var shape: WidgetShape { previewShape ?? Config.widgetShape }

    var body: some View {
        switch shape {
        case .threeRings: ringsBody
        case .circle: circleBody
        case .border: borderBody
        }
    }

    // MARK: the three rings (Jordan, 19 Dec 2026, 10 PM)

    /// The three rings with Jordan's text order inside the 90 pt hole (name / "Shift to" / the egg / the date / "in 3d 1h"; Design's v2 sizes: 9, 9, 14.5 bold, 9, 16 heavy),
    /// the save's time under them (8.5 pt). The middle ring wears the colour of the egg the account is ON; old or can't reach greys and dots all three.
    private var ringsBody: some View {
        let p = Palette(scheme: scheme)
        var rings = RingsLook()
        if case .ok(let v, let stale) = state.loaded { rings = GlanceLogic.ringsLook(v, now: now, stale: stale) }
        return VStack(spacing: 3) {
            ZStack {
                ThreeRings(look: rings)
                ringsInside(p)
            }
            .frame(width: ThreeRings.diameter, height: ThreeRings.diameter)
            if case .ok(let v, let stale) = state.loaded {
                let f = GlanceLogic.saveFooterWords(v, now: now, stale: stale)
                Text(f.text).font(.system(size: 8.5)).foregroundColor(f.amber ? p.amber : Color.primary.opacity(0.6))
                    .underline(f.amber && renderingMode != .fullColor)
                    .lineLimit(2).minimumScaleFactor(0.85).multilineTextAlignment(.center).fixedSize(horizontal: false, vertical: true)
                    .frame(maxWidth: .infinity)
            }
        }
        .padding(.top, 2)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
    }

    @ViewBuilder
    private func ringsInside(_ p: Palette) -> some View {
        switch state.loaded {
        case .ok(let v, _):
            let name = GlanceLogic.headerName(v, fallback: state.label)
            let rows = GlanceLogic.circleRows(v, now: now)
            // Due ("Shift to / Integrity / now / due 10:16 PM"): one more line than the countdown has, so "now" and the due line are a little smaller and the lines sit closer
            // (the close-up showed "due …" touching the inner ring).
            let due = rows?.contains { $0.kind == .now } ?? false
            VStack(spacing: due ? 0 : 1) {
                ringsName(name)
                if let rows = rows {
                    ForEach(Array(rows.enumerated()), id: \.offset) { _, r in ringsRow(r, due: due) }
                } else {
                    Text(AppWords.noShift).font(.system(size: 10)).foregroundColor(p.grey).multilineTextAlignment(.center).lineLimit(2).frame(width: 70)
                }
            }
            .accessibilityElement(children: .ignore)
            .accessibilityLabel(spokenText(GlanceLogic.shiftView(v, now: now)) + (GlanceLogic.outerStartKnown(v) ? "" : ". " + AppWords.outerRingFromPlan))
        case .noCode, .noData, .unreachable:
            VStack(spacing: 2) {
                ringsName(state.label)
                Text(words(for: state.loaded)).font(.system(size: 9)).foregroundColor(isUnreachable ? p.amber : p.grey)
                    .multilineTextAlignment(.center).lineLimit(5).minimumScaleFactor(0.8).frame(width: 70)
            }
        }
    }

    /// Design's v2 decision: 9 pt semibold, shrink to 0.85, then cut (about 12 letters) with an ellipsis.
    private func ringsName(_ name: String) -> some View {
        Text(name).font(.system(size: 9, weight: .semibold)).foregroundColor(Color.primary.opacity(0.7)).lineLimit(1).minimumScaleFactor(0.85).frame(width: 56)
    }

    @ViewBuilder
    private func ringsRow(_ r: CircleRow, due: Bool) -> some View {
        switch r.kind {
        case .label: Text(r.text).font(.system(size: 9, weight: .semibold)).foregroundColor(.secondary)
        case .title: Text(r.text).font(.system(size: 14.5, weight: .heavy)).lineLimit(1).minimumScaleFactor(0.8).frame(width: 76)
        case .date: Text(r.text).font(.system(size: due ? 8.5 : 9)).foregroundColor(Color.primary.opacity(0.7)).lineLimit(1).minimumScaleFactor(0.7).frame(width: due ? 56 : 72)
        case .countdownWord: EmptyView()
        case .countdown:
            // "in" 9 pt and the countdown 16 pt heavy in one line, shrinking to 0.8 so it never touches the inner ring ("in 4h 30m" is the widest).
            let inWord: Text = Text(AppWords.inWord + " ").font(.system(size: 9)).foregroundColor(.secondary)
            // Close-up renders showed 16 pt touching the inner ring at "in 4h 30m": 15 pt, held to 62 pt, shrinking to 0.7.
            let count: Text = Text(r.text).font(.system(size: 15, weight: .heavy).monospacedDigit())
            (inWord + count).lineLimit(1).minimumScaleFactor(0.7).frame(width: 62)
        case .now: Text(r.text).font(.system(size: 14, weight: .heavy))
        }
    }

    // MARK: the circle (Jordan, 19 Dec 2026, evening)

    private let ringSize: CGFloat = 126
    private let ringStroke: CGFloat = 9

    /// The ring with the text inside it, the save's time tiny under it. Order inside: the name, "Shift to", the egg, the date, "in 3d 1h" (due: "now" and "due 8:02 PM";
    /// Prestige: "Prestige" in place of the two shift lines). Five lines in 108 pt are tight, so every line shrinks a little before it is cut; the name is the first line
    /// and is cut at the ring's chord (a name over 14 letters is shortened with "…").
    private var circleBody: some View {
        let p = Palette(scheme: scheme)
        return VStack(spacing: 3) {
            ZStack {
                ProgressCircle(look: look, diameter: ringSize, stroke: ringStroke)
                circleInside(p)
            }
            .frame(width: ringSize, height: ringSize)
            if case .ok(let v, let stale) = state.loaded {
                let f = GlanceLogic.saveFooterWords(v, now: now, stale: stale)
                Text(f.text).font(.system(size: 8.5)).foregroundColor(f.amber ? p.amber : Color.primary.opacity(0.6))
                    .underline(f.amber && renderingMode != .fullColor)
                    .lineLimit(2).minimumScaleFactor(0.85).multilineTextAlignment(.center).fixedSize(horizontal: false, vertical: true)
                    .frame(maxWidth: .infinity)
            }
        }
        .padding(.top, 4)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
    }

    @ViewBuilder
    private func circleInside(_ p: Palette) -> some View {
        switch state.loaded {
        case .ok(let v, _):
            let name = GlanceLogic.headerName(v, fallback: state.label)
            VStack(spacing: 1) {
                circleName(name)
                if let rows = GlanceLogic.circleRows(v, now: now) {
                    ForEach(Array(rows.enumerated()), id: \.offset) { _, r in circleRow(r, p) }
                } else {
                    Text(AppWords.noShift).font(.system(size: 11)).foregroundColor(p.grey).multilineTextAlignment(.center).lineLimit(2).frame(width: 84)
                }
            }
            .accessibilityElement(children: .ignore)
            .accessibilityLabel(spokenText(GlanceLogic.shiftView(v, now: now)))
        case .noCode, .noData, .unreachable:
            VStack(spacing: 3) {
                circleName(state.label)
                Text(words(for: state.loaded)).font(.system(size: 10)).foregroundColor(isUnreachable ? p.amber : p.grey)
                    .multilineTextAlignment(.center).lineLimit(4).minimumScaleFactor(0.8).frame(width: 86)
            }
        }
    }

    private func circleName(_ name: String) -> some View {
        // Design: 10 pt semibold in primary at about 70% (the grey was too light in sunlight); the ring is tight, so no larger.
        Text(name).font(.system(size: 10, weight: .semibold)).foregroundColor(Color.primary.opacity(0.7)).lineLimit(1).minimumScaleFactor(0.7).frame(width: 68)
    }

    @ViewBuilder
    private func circleRow(_ r: CircleRow, _ p: Palette) -> some View {
        switch r.kind {
        case .label: Text(r.text).font(.system(size: 11, weight: .semibold)).foregroundColor(.secondary)
        case .title: Text(r.text).font(.system(size: 17, weight: .heavy)).lineLimit(1).minimumScaleFactor(0.6).frame(width: 92)
        case .date: Text(r.text).font(.system(size: 10)).foregroundColor(Color.primary.opacity(0.7)).lineLimit(1).minimumScaleFactor(0.7).frame(width: 90)
        case .countdownWord: EmptyView()
        case .countdown:
            // "in" small and the countdown big in ONE line, held to about 0.75 of the ring's inner width and shrunk (to 0.6) rather than touch the stroke: "in 4h 30m", "in 14d 3h".
            let inWord: Text = Text(AppWords.inWord + " ").font(.system(size: 11)).foregroundColor(.secondary)
            let count: Text = Text(r.text).font(.system(size: 20, weight: .heavy).monospacedDigit())
            (inWord + count).lineLimit(1).minimumScaleFactor(0.6).frame(width: 80)
        case .now: Text(r.text).font(.system(size: 22, weight: .heavy))
        }
    }

    // MARK: the border (round 10, kept switchable: Config.widgetShape)

    private var borderBody: some View {
        let p = Palette(scheme: scheme)
        // The box: the border round the column's edge (the whole widget on small, or on medium with one account; one box per account with two), the text inside it.
        return Group {
            switch state.loaded {
            case .ok(let v, let stale):
                okColumn(v, stale, p)
            case .noCode, .noData, .unreachable:
                VStack(alignment: .leading, spacing: 4) {
                    Text(state.label).font(.system(size: 13, weight: .bold)).lineLimit(2).minimumScaleFactor(0.8)
                    Text(words(for: state.loaded)).font(.system(size: 12)).foregroundColor(isUnreachable ? p.amber : p.grey).lineLimit(4).minimumScaleFactor(0.8)
                    Spacer(minLength: 0)
                }
            }
        }
        .padding(.horizontal, GlanceMetrics.contentPadH)
        .padding(.vertical, GlanceMetrics.contentPadV)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        .overlay { ProgressBorder(look: look) }
    }

    /// The border's state: the egg's accent and the bar's value; grey and empty when there is nothing to show.
    private var look: RingLook {
        if case .ok(let v, let stale) = state.loaded {
            return GlanceLogic.ringLook(v, now: now, stale: stale)
        }
        return GlanceLogic.ringLook(nil, now: now, old: false)
    }

    private var isUnreachable: Bool { if case .unreachable = state.loaded { return true } else { return false } }

    private func words(for l: Loaded) -> String {
        switch l {
        case .noCode: return AppWords.widgetNoCode
        case .noData: return AppWords.widgetNoData
        default: return AppWords.widgetUnreachable
        }
    }

    /// "Shift to Integrity in 3d 1h": the lead in semibold, the countdown in heavy (a Text built from pieces, kept apart for the compiler).
    private func headlineText(_ h: (lead: String, tail: String?)?, _ p: Palette) -> Text {
        guard let h = h else { return Text(AppWords.noShift).font(.system(size: 12)).foregroundColor(p.grey) }
        guard let tail = h.tail else { return Text(h.lead).font(.system(size: 14, weight: .heavy)) }
        let lead: Text = Text(h.lead).font(.system(size: 14, weight: .semibold))
        let count: Text = Text(tail).font(.system(size: 14, weight: .heavy))
        return lead + Text(" ") + count
    }

    /// What VoiceOver reads for the sentence: the title, the spelled-out countdown, and the date.
    private func spokenText(_ sv: ShiftView?) -> String {
        guard let sv = sv else { return AppWords.noShift }
        let count: String = sv.countdown.map { ", " + $0 } ?? ""
        return sv.title + count + ", " + sv.when
    }

    private func footerRow(_ f: Footer, _ p: Palette) -> some View {
        let long = f.text.count > 22
        return HStack(alignment: .center, spacing: 4) {
            Text(f.text).font(.system(size: 10)).foregroundColor(f.amber ? p.amber : .secondary)
                .underline(f.amber && renderingMode != .fullColor)
                .lineLimit(long ? 3 : 1).minimumScaleFactor(long ? 0.8 : 0.6).fixedSize(horizontal: false, vertical: true)
            Spacer(minLength: 0)
        }
    }

    @ViewBuilder
    private func okColumn(_ v: Snapshot, _ stale: Bool, _ p: Palette) -> some View {
        let sv = GlanceLogic.shiftView(v, now: now)
        let f = GlanceLogic.saveFooterWords(v, now: now, stale: stale)
        let name = GlanceLogic.headerName(v, fallback: state.label)
        VStack(alignment: .leading, spacing: 4) {
            // 1. The account's name (Jordan's order, 19 Dec 2026, 8:08 PM). The egg picture, the refresh button and the "checked" line were taken off the widget
            //    (Jordan, 8:26 PM) and the code for them deleted (21 Dec 2026); the app keeps refresh and "Checked".
            Text(name).font(.system(size: 13, weight: .bold)).lineLimit(1).minimumScaleFactor(0.7)
            // 2. One sentence with the countdown in it, bold: "Shift to Integrity in 3d 1h" (it wraps after "Integrity" when the line is full; the countdown never splits).
            //    Due: "Shift to Integrity now". Prestige once no shift is left: "Prestige in 2d 3h" / "Prestige now". VoiceOver reads the spelled-out countdown.
            headlineText(GlanceLogic.headline(v, now: now), p)
                .lineLimit(2).minimumScaleFactor(0.85).fixedSize(horizontal: false, vertical: true)
                .accessibilityLabel(spokenText(sv))
            // 3. The full date (Today / Tomorrow kept), or "due 3:08 PM" once the time has passed.
            if let sv = sv {
                Text(sv.when).font(.system(size: 13, weight: sv.now ? .regular : .semibold)).foregroundColor(sv.now ? p.grey : .primary).lineLimit(1).minimumScaleFactor(0.6)
            }
            Spacer(minLength: 0)
            // 4. The save's own time (amber with ", old" or ", can't reach server").
            footerRow(f, p)
        }
    }
}

/// What a widget draws inside its card: one box per shown account side by side (the whole card with one), or the "no player ID" line when none is saved. The boxes sit
/// `outerPad` in from the card's edge and draw their own progress border. The widget turns its own content margins off (Widget/GlanceWidget.swift).
struct GlanceContent: View {
    let entry: GlanceEntry
    @Environment(\.colorScheme) private var scheme

    var body: some View {
        Group {
            if entry.accounts.isEmpty {
                // No account saved yet: the same line as an account without an ID.
                Text(AppWords.widgetNoCode).font(.system(size: 12)).foregroundColor(Palette(scheme: scheme).grey).padding(.horizontal, GlanceMetrics.contentPadH + GlanceMetrics.outerPad).padding(.vertical, GlanceMetrics.contentPadV + GlanceMetrics.outerPad).frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
            } else {
                HStack(alignment: .top, spacing: GlanceMetrics.outerPad * 2) {
                    ForEach(Array(entry.accounts.enumerated()), id: \.offset) { i, s in
                        AccountColumn(state: s, now: entry.date)
                    }
                }
                .padding(GlanceMetrics.outerPad)
            }
        }
    }
}
