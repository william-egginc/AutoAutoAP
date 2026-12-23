import SwiftUI

/// READING THE RINGS (21 Dec 2026; the same four lines as the planner's My runs key): four rows under "Widget preview", each a 36 pt swatch drawn by the widget's own
/// ring code (`ThreeRings`, scaled from its 130 pt) with the row's words from `AppWords`. The swatches are hidden from VoiceOver; each row reads as one sentence.
struct RingsKeyView: View {
    private static let side: CGFloat = 36

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(AppWords.ringsKeyTitle).font(.headline)
            ForEach(Array(AppWords.ringsKeyRows.enumerated()), id: \.offset) { i, row in
                HStack(spacing: 10) {
                    ThreeRings(look: RingsKeyLooks.all[i])
                        .frame(width: ThreeRings.diameter, height: ThreeRings.diameter)
                        .scaleEffect(Self.side / ThreeRings.diameter)
                        .frame(width: Self.side, height: Self.side)
                        .accessibilityHidden(true)
                    (Text(row.name).bold() + Text(" " + row.text))
                        .font(.subheadline)
                        .foregroundColor(.secondary)
                }
                .frame(minHeight: Self.side)
                .accessibilityElement(children: .combine)
            }
        }
    }
}
