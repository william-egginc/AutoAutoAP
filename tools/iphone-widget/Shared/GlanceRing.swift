import SwiftUI
import WidgetKit
#if canImport(AppKit)
import AppKit
#endif

// The progress border and the egg pictures (Design's ring spec of 19 Dec 2026, then Jordan's: the ring became a border round the box, and the egg is the game's own
// artwork). Our own drawings remain for the tinted-mode silhouette and the Prestige arrow. What they show comes from Shared/GlanceLook.swift (`RingLook`).

extension Color {
    /// 0xRRGGBB.
    init(hex: UInt32) {
        self.init(red: Double((hex >> 16) & 0xFF) / 255, green: Double((hex >> 8) & 0xFF) / 255, blue: Double(hex & 0xFF) / 255)
    }
}

/// An egg: pointed a little at the top, fuller at the bottom, about 0.78 as wide as it is tall.
struct EggShape: Shape {
    func path(in r: CGRect) -> Path {
        let w = r.width, h = r.height, cx = r.midX
        var p = Path()
        p.move(to: CGPoint(x: cx, y: r.minY))
        p.addCurve(to: CGPoint(x: r.maxX, y: r.minY + h * 0.64),
                   control1: CGPoint(x: cx + w * 0.30, y: r.minY),
                   control2: CGPoint(x: r.maxX, y: r.minY + h * 0.34))
        p.addCurve(to: CGPoint(x: cx, y: r.maxY),
                   control1: CGPoint(x: r.maxX, y: r.minY + h * 0.86),
                   control2: CGPoint(x: cx + w * 0.32, y: r.maxY))
        p.addCurve(to: CGPoint(x: r.minX, y: r.minY + h * 0.64),
                   control1: CGPoint(x: cx - w * 0.32, y: r.maxY),
                   control2: CGPoint(x: r.minX, y: r.minY + h * 0.86))
        p.addCurve(to: CGPoint(x: cx, y: r.minY),
                   control1: CGPoint(x: r.minX, y: r.minY + h * 0.34),
                   control2: CGPoint(x: cx - w * 0.30, y: r.minY))
        p.closeSubpath()
        return p
    }
}

/// Prestige's glyph: an upward arrow with a small star on its head (not an egg).
struct PrestigeGlyphShape: Shape {
    func path(in r: CGRect) -> Path {
        var p = Path()
        let w = r.width, h = r.height, cx = r.midX
        // the arrow: head, then shaft
        p.move(to: CGPoint(x: cx, y: r.minY))
        p.addLine(to: CGPoint(x: r.maxX, y: r.minY + h * 0.46))
        p.addLine(to: CGPoint(x: cx + w * 0.17, y: r.minY + h * 0.46))
        p.addLine(to: CGPoint(x: cx + w * 0.17, y: r.maxY))
        p.addLine(to: CGPoint(x: cx - w * 0.17, y: r.maxY))
        p.addLine(to: CGPoint(x: cx - w * 0.17, y: r.minY + h * 0.46))
        p.addLine(to: CGPoint(x: r.minX, y: r.minY + h * 0.46))
        p.closeSubpath()
        return p
    }
}

/// A five-point star, for the Prestige glyph's head.
struct StarShape: Shape {
    func path(in r: CGRect) -> Path {
        var p = Path()
        let c = CGPoint(x: r.midX, y: r.midY), outer = min(r.width, r.height) / 2, inner = outer * 0.45
        for i in 0..<10 {
            let a = -Double.pi / 2 + Double(i) * Double.pi / 5
            let rad = i % 2 == 0 ? outer : inner
            let pt = CGPoint(x: c.x + CGFloat(cos(a)) * rad, y: c.y + CGFloat(sin(a)) * rad)
            if i == 0 { p.move(to: pt) } else { p.addLine(to: pt) }
        }
        p.closeSubpath()
        return p
    }
}

/// A rounded box outline that STARTS at the top centre and runs clockwise (round-cornered rectangle, circular corners). Trimmed from 0, it is a progress border.
struct BorderShape: Shape {
    var cornerRadius: CGFloat
    func path(in r: CGRect) -> Path {
        let cr = max(0, min(cornerRadius, min(r.width, r.height) / 2))
        var p = Path()
        p.move(to: CGPoint(x: r.midX, y: r.minY))
        p.addLine(to: CGPoint(x: r.maxX - cr, y: r.minY))
        p.addArc(center: CGPoint(x: r.maxX - cr, y: r.minY + cr), radius: cr, startAngle: .degrees(-90), endAngle: .degrees(0), clockwise: false)
        p.addLine(to: CGPoint(x: r.maxX, y: r.maxY - cr))
        p.addArc(center: CGPoint(x: r.maxX - cr, y: r.maxY - cr), radius: cr, startAngle: .degrees(0), endAngle: .degrees(90), clockwise: false)
        p.addLine(to: CGPoint(x: r.minX + cr, y: r.maxY))
        p.addArc(center: CGPoint(x: r.minX + cr, y: r.maxY - cr), radius: cr, startAngle: .degrees(90), endAngle: .degrees(180), clockwise: false)
        p.addLine(to: CGPoint(x: r.minX, y: r.minY + cr))
        p.addArc(center: CGPoint(x: r.minX + cr, y: r.minY + cr), radius: cr, startAngle: .degrees(180), endAngle: .degrees(270), clockwise: false)
        p.addLine(to: CGPoint(x: r.midX, y: r.minY))
        return p
    }
}

/// A circle that STARTS at the top centre (12 o'clock) and runs clockwise. Trimmed from 0 it is a progress ring.
struct CircleArcShape: Shape {
    func path(in r: CGRect) -> Path {
        var p = Path()
        p.addArc(center: CGPoint(x: r.midX, y: r.midY), radius: min(r.width, r.height) / 2, startAngle: .degrees(-90), endAngle: .degrees(270), clockwise: false)
        return p
    }
}

/// The ring (Jordan's pick, 19 Dec 2026; Design's mock widget-circle-vs-border): `diameter` 126 pt on small, a 9 pt stroke, the accent, a track at 24%, from 12 o'clock
/// clockwise, round caps. The text sits inside it (AccountColumn). `widgetAccentable` on the ring only.
struct ProgressCircle: View {
    let look: RingLook
    let diameter: CGFloat
    let stroke: CGFloat
    @Environment(\.colorScheme) private var scheme

    var body: some View {
        let color = Color(hex: look.accent.hex(dark: scheme == .dark))
        let p = min(1, max(0, look.progress))
        let end = p > 0 ? max(p, 0.012) : 0
        ZStack {
            CircleArcShape().stroke(color.opacity(0.24), lineWidth: stroke)
            CircleArcShape().trim(from: 0, to: end).stroke(color, style: StrokeStyle(lineWidth: stroke, lineCap: .round))
        }
        .padding(stroke / 2)
        .frame(width: diameter, height: diameter)
        .widgetAccentable()
        .accessibilityHidden(true)
    }
}

/// THE THREE RINGS (Jordan, 19 Dec 2026; Design's v3): 130 pt across; the outer ring (4 pt) is the ascension to the prestige, a segment per egg laid in visit order, filled
/// up to now; the middle ring (8 pt) is the stretch to the next shift, in the colour of the egg the account is on; the inner ring (4 pt) is the egg's TE progress in the Truth
/// egg's violet. 2 pt gaps. Every track is its colour at 24%. Old or can't reach: every fill is neutral grey and DOTTED (3 pt on, 3 pt off), the tracks stay solid and faint.
struct ThreeRings: View {
    let look: RingsLook
    @Environment(\.colorScheme) private var scheme

    static let diameter: CGFloat = 130
    private let outerR: CGFloat = 63   // centre line of the 4 pt outer ring (edge at 65)
    private let middleR: CGFloat = 55  // 8 pt: 59 to 51
    private let innerR: CGFloat = 47   // 4 pt: 49 to 45; the hole inside is 90 pt across

    private func color(_ a: Accent) -> Color { Color(hex: (look.grey ? Accent.grey : a).hex(dark: scheme == .dark)) }
    private func track(_ a: Accent) -> Color { color(a).opacity(0.24) }
    private func style(_ w: CGFloat, round: Bool) -> StrokeStyle {
        look.grey ? StrokeStyle(lineWidth: w, lineCap: .butt, dash: [3, 3]) : StrokeStyle(lineWidth: w, lineCap: round ? .round : .butt)
    }
    /// One arc of the circle of radius `r` (centre line), from fraction `a` to `b`, drawn and sized to its circle.
    private func arc(_ r: CGFloat, _ a: CGFloat, _ b: CGFloat, _ c: Color, _ st: StrokeStyle) -> some View {
        CircleArcShape().trim(from: a, to: b).stroke(c, style: st).frame(width: 2 * r, height: 2 * r)
    }

    var body: some View {
        ZStack {
            outer
            // middle: its track, then the fill from 12 o'clock
            arc(middleR, 0, 1, track(look.middle), StrokeStyle(lineWidth: 8))
            arc(middleR, 0, fillEnd(look.middleProgress), color(look.middle), style(8, round: true))
            // inner: the TE ring
            arc(innerR, 0, 1, track(.te), StrokeStyle(lineWidth: 4))
            if let p = look.inner { arc(innerR, 0, fillEnd(p), color(.te), style(4, round: true)) }
        }
        .frame(width: Self.diameter, height: Self.diameter)
        .widgetAccentable()
        .accessibilityHidden(true)
    }

    /// A started ring under about 1% still draws a dot.
    private func fillEnd(_ p: Double) -> CGFloat { p > 0 ? CGFloat(max(min(1, p), 0.012)) : 0 }

    /// Where a segment's fill ends: by TE each segment has its own; by time the clock's progress fills them in turn. A TE gained shows at least a 3 pt arc (Design).
    private func segmentFillEnd(_ seg: RingSegment, _ a: CGFloat, _ b: CGFloat) -> CGFloat {
        let minArc = CGFloat(3.0 / (2 * Double.pi * Double(outerR)))
        let upTo = min(b, CGFloat(seg.filledTo ?? look.outerProgress))
        return seg.minArc && upTo < a + minArc ? min(b, a + minArc) : upTo
    }

    /// The prestige ring: a segment per egg, each its own track and filled up to now, with a hair of gap between them (butt caps, so neighbours never overlap).
    @ViewBuilder private var outer: some View {
        let gap = CGFloat(1.0 / (2 * Double.pi * Double(outerR)))   // 1 pt of arc
        if look.outer.isEmpty {
            arc(outerR, 0, 1, Color(hex: Accent.grey.hex(dark: scheme == .dark)).opacity(0.24), StrokeStyle(lineWidth: 4))
        } else {
            ForEach(Array(look.outer.enumerated()), id: \.offset) { _, seg in
                let a = CGFloat(seg.from) + (seg.from > 0 ? gap : 0)
                let b = CGFloat(seg.to) - (seg.to < 1 ? gap : 0)
                if b > a {
                    arc(outerR, a, b, track(seg.accent), StrokeStyle(lineWidth: 4, lineCap: .butt))
                    let upTo = segmentFillEnd(seg, a, b)
                    if upTo > a { arc(outerR, a, upTo, color(seg.accent), style(4, round: false)) }
                }
            }
        }
    }
}

/// The measures of the box: the column's box is the widget's rounded edge inset `outerPad`; the border is drawn inside it; the text sits `contentPad` from its edge.
enum GlanceMetrics {
    static let cardRadius: CGFloat = 22     // the system widget corner, about (ContainerRelativeShape does not give a radius to a custom path)
    static let outerPad: CGFloat = 4
    static let stroke: CGFloat = 4
    static let contentPadH: CGFloat = 14     // from the box's edge: clear of the 4 pt stroke by about 10
    static let contentPadV: CGFloat = 10
    static var boxRadius: CGFloat { cardRadius - outerPad }
}

/// The progress border: a track in the accent at 24% all the way round, the fill from the top centre clockwise with round caps. A started shift under about 1%
/// still draws a dot. `widgetAccentable` is on the border and the egg only, never on text, so tinted mode recolours them and the state still reads by shape.
struct ProgressBorder: View {
    let look: RingLook
    @Environment(\.colorScheme) private var scheme

    var body: some View {
        let color = Color(hex: look.accent.hex(dark: scheme == .dark))
        let p = min(1, max(0, look.progress))
        let end = p > 0 ? max(p, 0.012) : 0
        let radius = GlanceMetrics.boxRadius - GlanceMetrics.stroke / 2
        ZStack {
            BorderShape(cornerRadius: radius).stroke(color.opacity(0.24), lineWidth: GlanceMetrics.stroke)
            BorderShape(cornerRadius: radius).trim(from: 0, to: end).stroke(color, style: StrokeStyle(lineWidth: GlanceMetrics.stroke, lineCap: .round, lineJoin: .round))
        }
        .padding(GlanceMetrics.stroke / 2)
        .widgetAccentable()
        .accessibilityHidden(true)
    }
}

/// The card: #F2F2F7 light, #1C1C1E dark (Design). In tinted and clear modes the system draws its own.
struct CardBackground: View {
    @Environment(\.colorScheme) private var scheme
    var body: some View { Color(hex: scheme == .dark ? 0x1C1C1E : 0xF2F2F7) }
}

/// The card behind the widget: solid, or translucent (a thin material under a low-opacity tint). Whether iOS lets a translucent card show the wallpaper on the Home Screen is
/// iOS's decision (README "Translucent card"); text stays readable either way because the tint keeps about half the card's colour.
struct CardFillView: View {
    @Environment(\.previewFill) private var previewFill
    var body: some View {
        switch previewFill ?? Config.cardFill {
        case .solid:
            CardBackground()
        case .translucent:
            ZStack {
                Rectangle().fill(.ultraThinMaterial)
                CardBackground().opacity(0.45)
            }
        }
    }
}
