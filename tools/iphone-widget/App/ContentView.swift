import SwiftUI
import UIKit
import WidgetKit

/// The host app: the accounts the widget can show, one player ID each.
/// - "+" opens a NEW ACCOUNT section at the bottom, scrolls to it and puts the cursor in its Player ID field. Nothing is stored for it until Save works; Cancel
///   (or leaving the app) drops it, so there is never a blank account saved. Paste or type the ID, Save: it goes to the Keychain (shared with the widget), the
///   widget's read code is worked out from it, the account joins the list, and the widgets reload.
/// - After Save the ID is shown masked ("EI" and dots, then the last four digits), never in full, and never sent anywhere: only the code worked out from it goes
///   out, in the widget's own read. "Remove account" deletes the ID and the account.
/// - The refresh arrow (and a pull down) reads every account again and reloads the widgets, with a spinner while it runs. Each account says what the read came to and,
///   apart from the data's own "as of", when the server last answered ("Checked Today 6:05 PM"): a refresh that found nothing new still moves that time.
struct ContentView: View {
    @State private var accounts: [Account] = GlanceStore.accounts()
    @State private var draft: Account?
    @State private var loaded: [String: Loaded] = [:]
    /// When the collector last answered for each account, copied here after every read so the line under an account changes with state (not by re-reading defaults in a body).
    @State private var checked: [String: Double] = [:]
    @State private var busy: Set<String> = []
    @State private var refreshing = false
    @State private var note = ""

    var body: some View {
        NavigationStack {
            ScrollViewReader { proxy in
                Form {
                    Section { Text(AppWords.intro).font(.footnote) }
                    if accounts.isEmpty && draft == nil {
                        Section { Text(AppWords.noAccounts).font(.footnote).foregroundColor(.secondary) }
                    }
                    ForEach(accounts) { a in
                        AccountSection(account: a, isDraft: false, focusOnAppear: false, loaded: loaded[a.id], checked: checked[a.id], checking: busy.contains(a.id),
                                       onSaved: { Task { @MainActor in await load(a) } }, onRemoved: { removed(a) }, onCancel: {})
                            .id(a.id)
                    }
                    if let d = draft {
                        AccountSection(account: d, isDraft: true, focusOnAppear: true, loaded: nil, checked: nil, checking: busy.contains(d.id),
                                       onSaved: { adopt(d) }, onRemoved: {}, onCancel: { draft = nil })
                            .id(d.id)
                    }
                    if !note.isEmpty {
                        Section { Text(note).font(.footnote).foregroundColor(.secondary) }
                    }
                    Section { NavigationLink(AppWords.previewLink) { WidgetPreviewView() } }
                }
                .navigationTitle(AppWords.title)
                .toolbar {
                    ToolbarItem(placement: .navigationBarLeading) {
                        if refreshing {
                            ProgressView().accessibilityLabel(AppWords.refreshing)
                        } else {
                            Button { Task { @MainActor in await refreshAll() } } label: { Image(systemName: "arrow.clockwise") }.accessibilityLabel(AppWords.refresh)
                        }
                    }
                    ToolbarItem(placement: .navigationBarTrailing) {
                        Button { add(proxy) } label: { Image(systemName: "plus") }.accessibilityLabel(AppWords.addAccount)
                    }
                }
                .refreshable { await refreshAll() }
                .task {
                    syncChecked()
                    await loadAll()
                }
            }
        }
    }

    /// "+": a new, unsaved account section at the bottom, scrolled into view. At the limit: a line says so.
    private func add(_ proxy: ScrollViewProxy) {
        if let d = draft {
            withAnimation { proxy.scrollTo(d.id, anchor: .center) }
            return
        }
        guard accounts.count < AccountList.maxAccounts else { note = AppWords.limitReached; return }
        note = ""
        let d = GlanceStore.newAccount()
        draft = d
        // After the section is drawn.
        DispatchQueue.main.async { withAnimation { proxy.scrollTo(d.id, anchor: .center) } }
    }

    /// Save worked on the draft: it joins the list now (and not before). At the limit its saved ID is taken back out.
    private func adopt(_ d: Account) {
        if GlanceStore.addAccount(d) {
            draft = nil
            accounts = GlanceStore.accounts()
            WidgetCenter.shared.reloadAllTimelines()
            Task { @MainActor in await load(d) }
        } else {
            GlanceStore.remove(for: d)
            draft = nil
            note = AppWords.limitReached
        }
    }

    private func syncChecked() {
        for a in accounts { checked[a.id] = GlanceStore.checkedAt(for: a) }
    }

    private func removed(_ a: Account) {
        loaded[a.id] = nil
        checked[a.id] = nil
        accounts = GlanceStore.accounts()
        WidgetCenter.shared.reloadAllTimelines()
    }

    @MainActor
    private func load(_ a: Account) async {
        guard GlanceStore.hasPlayerId(for: a) else { loaded[a.id] = .noCode; return }
        busy.insert(a.id)
        let l = await GlanceClient.load(a)
        loaded[a.id] = l
        checked[a.id] = GlanceStore.checkedAt(for: a)
        busy.remove(a.id)
    }

    /// Every account read at once; the results are written back on the main actor.
    @MainActor
    private func loadAll() async {
        let list = accounts.filter { GlanceStore.hasPlayerId(for: $0) }
        for a in accounts where !list.contains(a) { loaded[a.id] = .noCode }
        list.forEach { busy.insert($0.id) }
        let results = await withTaskGroup(of: (String, Loaded).self) { g -> [(String, Loaded)] in
            for a in list { g.addTask { (a.id, await GlanceClient.load(a)) } }
            var out: [(String, Loaded)] = []
            for await r in g { out.append(r) }
            return out
        }
        for (id, l) in results { loaded[id] = l; busy.remove(id) }
        syncChecked()
    }

    /// The arrow and the pull down: every account again, the widgets told to reload, and the spinner until the reads are done.
    @MainActor
    private func refreshAll() async {
        guard !refreshing else { return }
        refreshing = true
        defer { refreshing = false }
        WidgetCenter.shared.reloadAllTimelines()
        await loadAll()
    }
}

struct AccountSection: View {
    let account: Account
    let isDraft: Bool
    let focusOnAppear: Bool
    let loaded: Loaded?
    /// When the collector last answered for this account (unix seconds).
    let checked: Double?
    let checking: Bool
    /// Save worked (an existing account's new ID, or a draft's first).
    let onSaved: () -> Void
    let onRemoved: () -> Void
    let onCancel: () -> Void
    @State private var text = ""
    @State private var status = ""
    @State private var masked: String?
    @State private var label = ""
    @State private var replacing = false
    @State private var confirmRemove = false
    @FocusState private var focused: Bool

    var body: some View {
        Section(isDraft ? AppWords.newAccount : label) {
            if let m = masked, !replacing {
                Text(m).font(.system(.body, design: .monospaced))
                Button(AppWords.replace) { replacing = true; status = "" }
            } else {
                // A secure field: the ID is not shown while it is typed or pasted.
                SecureField(AppWords.codeField, text: $text)
                    .font(.system(.body, design: .monospaced))
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled()
                    .focused($focused)
                HStack {
                    Button(AppWords.paste) { text = (UIPasteboard.general.string ?? "").trimmingCharacters(in: .whitespacesAndNewlines) }
                    Spacer()
                    Button(AppWords.save) { save() }.buttonStyle(.borderedProminent)
                }
                .buttonStyle(.bordered)
            }
            if isDraft {
                Button(AppWords.cancel, role: .cancel) { onCancel() }
            } else {
                Button(AppWords.removeAccount, role: .destructive) { confirmRemove = true }
                    .confirmationDialog(AppWords.removeConfirmTitle, isPresented: $confirmRemove, titleVisibility: .visible) {
                        Button(AppWords.removeAccount, role: .destructive) { remove() }
                    } message: {
                        Text(AppWords.removeConfirmMessage)
                    }
            }
            if checking { ProgressView() }
            if !status.isEmpty { Text(status).font(.footnote).foregroundColor(.secondary) }
            if !isDraft, let c = checked {
                Text(AppWords.checkedLine(GlanceLogic.whenWords(at: c, now: .now, yesterday: true))).font(.footnote).foregroundColor(.secondary)
            }
        }
        .onAppear {
            label = GlanceStore.label(for: account)
            masked = GlanceStore.maskedPlayerId(for: account)
            if masked == nil && !isDraft { status = AppWords.noCodeYet }
            if let l = loaded { apply(l) }
        }
        .task {
            // A new account: the cursor goes to its ID field (a moment after it is drawn, or the field is not ready).
            guard focusOnAppear else { return }
            try? await Task.sleep(nanoseconds: 400_000_000)
            focused = true
        }
        .onChange(of: loaded) { _, l in
            if let l = l { apply(l) }
        }
    }

    /// What a read came to, in plain words under the account.
    private func apply(_ l: Loaded) {
        label = GlanceStore.label(for: account)
        switch l {
        case .ok(let v, let stale):
            let asOf = GlanceLogic.footerWords(snapAtMs: v.at, now: .now).text
            status = stale ? AppWords.widgetUnreachable + " " + AppWords.showingLast(asOf) : AppWords.gotData + " " + asOf.replacingOccurrences(of: "as of ", with: "")
        case .noData: status = AppWords.noDataYet
        case .unreachable: status = AppWords.widgetUnreachable
        case .noCode: status = AppWords.noCodeYet
        }
    }

    private func remove() {
        GlanceStore.removeAccount(account)
        onRemoved()
    }

    private func save() {
        guard GlanceStore.save(playerIdText: text, for: account) else {
            status = AppWords.notACode
            return
        }
        text = ""
        replacing = false
        focused = false
        masked = GlanceStore.maskedPlayerId(for: account)
        status = AppWords.saved
        WidgetCenter.shared.reloadAllTimelines()
        onSaved()
    }
}
