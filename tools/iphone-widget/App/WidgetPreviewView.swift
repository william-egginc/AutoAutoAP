import SwiftUI
import WidgetKit

/// The Widget preview screen: the REAL widget views (Shared/GlanceViews.swift) drawn at the small and medium sizes in a card, for each account's live data and
/// for the made-up states in Shared/PreviewSamples.swift. For checking the look without waiting for the home screen: dark, and large text.
/// The labels on this screen are for checking only (not widget words). Sizes: 158 and 338 by 158 points (a 6.1-inch phone); the widget has no content margin of its own now (the border box draws its own). The large-text switch sets Dynamic Type on the card; the widget's fixed-size fonts ignore it, which is what the real widget does too.
struct WidgetPreviewView: View {
    @State private var dark = false
    @State private var large = false
    @State private var shape = Config.widgetShape
    @State private var translucent = Config.cardFill == .translucent
    @State private var live: [AccountState] = []
    @State private var loading = false

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 18) {
                RingsKeyView()
                Toggle("Dark", isOn: $dark)
                Toggle("Large text", isOn: $large)
                Picker("Look", selection: $shape) {
                    Text("Three rings").tag(WidgetShape.threeRings)
                    Text("One ring").tag(WidgetShape.circle)
                    Text("Border").tag(WidgetShape.border)
                }
                .pickerStyle(.segmented)
                Toggle("Translucent card, over a sample wallpaper", isOn: $translucent)
                Text("Your accounts, as the widget reads them now").font(.headline)
                if loading && live.isEmpty { ProgressView() }
                if live.isEmpty && !loading { Text("No accounts saved.").font(.footnote).foregroundColor(.secondary) }
                ForEach(live.indices, id: \.self) { i in
                    PreviewPair(caption: live[i].label, first: live[i], second: live.count > 1 ? live[(i + 1) % live.count] : nil, dark: dark, large: large, shape: shape, fill: translucent ? .translucent : .solid)
                }
                Text("Made-up states").font(.headline)
                ForEach(Array(PreviewSamples.all(now: Date().timeIntervalSince1970).enumerated()), id: \.offset) { _, s in
                    let now = Date().timeIntervalSince1970
                    PreviewPair(caption: s.title, first: state(s), second: state(PreviewSamples.companion(now: now)), dark: dark, large: large, shape: shape, fill: translucent ? .translucent : .solid)
                }
            }
            .padding()
        }
        .navigationTitle(AppWords.previewLink)
        .task { await loadLive() }
    }

    private func state(_ s: PreviewSample) -> AccountState {
        AccountState(account: Account(id: "preview-" + s.title), label: s.label, loaded: s.loaded, checkedAt: s.checkedAt)
    }

    @MainActor
    private func loadLive() async {
        loading = true
        defer { loading = false }
        let list = GlanceStore.accounts()
        let loaded = await withTaskGroup(of: (Int, Loaded).self) { g -> [Loaded] in
            for (i, a) in list.enumerated() { g.addTask { (i, await GlanceClient.load(a)) } }
            var out = [Loaded](repeating: .unreachable, count: list.count)
            for await (i, l) in g { out[i] = l }
            return out
        }
        live = zip(list, loaded).map { AccountState(account: $0, label: GlanceStore.label(for: $0), loaded: $1, checkedAt: GlanceStore.checkedAt(for: $0)) }
    }
}

/// One state at both sizes: small (one account) and medium (this one and a second).
struct PreviewPair: View {
    let caption: String
    let first: AccountState
    let second: AccountState?
    let dark: Bool
    let large: Bool
    var shape: WidgetShape = Config.widgetShape
    var fill: CardFill = Config.cardFill

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(caption).font(.subheadline.bold())
            PreviewCard(family: .systemSmall, accounts: [first], dark: dark, large: large, shape: shape, fill: fill)
            PreviewCard(family: .systemMedium, accounts: [first] + (second.map { [$0] } ?? []), dark: dark, large: large, shape: shape, fill: fill)
        }
    }
}

/// A widget's card at its real size, drawn by the same GlanceContent the widget uses .
struct PreviewCard: View {
    let family: WidgetFamily
    let accounts: [AccountState]
    let dark: Bool
    let large: Bool
    var shape: WidgetShape = Config.widgetShape
    var fill: CardFill = Config.cardFill

    private var size: CGSize { family == .systemSmall ? CGSize(width: 158, height: 158) : CGSize(width: 338, height: 158) }

    var body: some View {
        GlanceContent(entry: GlanceEntry(date: .now, accounts: accounts))
            .environment(\.previewFamily, family)
            .frame(width: size.width, height: size.height)
            .background(CardFillView())
            .background(SampleWallpaper())
            // The switches go on the OUTSIDE: the background views read them too.
            .environment(\.previewShape, shape)
            .environment(\.previewFill, fill)
            .clipShape(RoundedRectangle(cornerRadius: 22, style: .continuous))
            .environment(\.colorScheme, dark ? .dark : .light)
            .dynamicTypeSize(large ? .accessibility3 : .large)
    }
}

/// A stand-in for the Home Screen wallpaper, so a translucent card has something behind it in the preview (the real wallpaper is iOS's to draw).
struct SampleWallpaper: View {
    var body: some View {
        LinearGradient(colors: [Color(hex: 0xF97316), Color(hex: 0xDB2777), Color(hex: 0x4F46E5)], startPoint: .topLeading, endPoint: .bottomTrailing)
    }
}
