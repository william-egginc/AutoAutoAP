import SwiftUI
import WidgetKit

// MARK: timeline

struct GlanceProvider: AppIntentTimelineProvider {
    typealias Entry = GlanceEntry
    typealias Intent = SelectAccountIntent

    func placeholder(in context: Context) -> GlanceEntry {
        GlanceEntry(date: .now, accounts: [AccountState(account: Account(id: "placeholder"), label: AppWords.accountN(1), loaded: .noData)])
    }

    func snapshot(for configuration: SelectAccountIntent, in context: Context) async -> GlanceEntry {
        await entry(for: configuration, family: context.family, at: .now).0
    }

    func timeline(for configuration: SelectAccountIntent, in context: Context) async -> Timeline<GlanceEntry> {
        let (first, transitions) = await entry(for: configuration, family: context.family, at: .now)
        // One entry now, and one at each moment the picture changes by itself (the shift's time, the countdown's steps, midnight, a snapshot turning old); asked again in 15 minutes.
        var entries = [first]
        for d in transitions { var e = first; e.date = d; entries.append(e) }
        return Timeline(entries: entries, policy: .after(Date.now.addingTimeInterval(15 * 60)))
    }

    private func entry(for c: SelectAccountIntent, family: WidgetFamily, at now: Date) async -> (GlanceEntry, [Date]) {
        let shown = AccountList.shown(GlanceStore.accounts(), first: c.account?.id, second: c.second?.id, count: family == .systemSmall ? 1 : 2)
        let loaded = await withTaskGroup(of: (Int, Loaded).self) { group -> [Loaded] in
            for (i, a) in shown.enumerated() { group.addTask { (i, await GlanceClient.load(a)) } }
            var out = [Loaded](repeating: .unreachable, count: shown.count)
            for await (i, l) in group { out[i] = l }
            return out
        }
        // Labels after the loads: a read that just brought a nickname names the account by it.
        let states = zip(shown, loaded).map { AccountState(account: $0, label: GlanceStore.label(for: $0), loaded: $1, checkedAt: GlanceStore.checkedAt(for: $0)) }
        var moments: Set<Date> = []
        for s in states { if case .ok(let v, _) = s.loaded { GlanceLogic.transitionDates(v, now: now).forEach { moments.insert($0) } } }
        return (GlanceEntry(date: now, accounts: states), moments.sorted())
    }
}

// MARK: views (the shared ones are in Shared/GlanceViews.swift)

struct GlanceEntryView: View {
    let entry: GlanceEntry

    var body: some View {
        // No refresh button on the widget (Jordan, 8:26 PM); the app keeps its own refresh arrow and pull down.
        GlanceContent(entry: entry)
            .widgetURL(Config.plannerURL)
            .containerBackground(for: .widget) { CardFillView() }
    }
}

struct GlanceWidget: Widget {
    var body: some WidgetConfiguration {
        AppIntentConfiguration(kind: Config.widgetKind, intent: SelectAccountIntent.self, provider: GlanceProvider()) { entry in
            GlanceEntryView(entry: entry)
        }
        .configurationDisplayName(AppWords.widgetName)
        .description(AppWords.widgetDescription)
        .supportedFamilies([.systemSmall, .systemMedium])
        // The boxes draw their own margins (a progress border round the widget's edge).
        .contentMarginsDisabled()
    }
}

@main
struct AAAPWidgetBundle: WidgetBundle {
    var body: some Widget { GlanceWidget() }
}
