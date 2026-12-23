import Foundation

/// One saved account in the app and the widget. `id` is the Keychain item's account name and the key of its last snapshot and last four digits. The accounts saved
/// before the list existed keep their old names as ids ("Main", "Alt"), so their IDs, codes and snapshots carry over with no copying; new ones get a UUID.
struct Account: Codable, Hashable, Identifiable {
    var id: String
    static let legacyIds = ["Main", "Alt"]
}

/// The list of saved accounts and its pure rules (no Keychain, no defaults: Tests/GlanceLogicTests.swift runs them).
enum AccountList {
    static let maxAccounts = 8

    /// The list stored in the App Group's defaults, nil when it is missing or unreadable (a first run of this version, or damage).
    static func decode(_ data: Data?) -> [Account]? {
        guard let d = data, let l = try? JSONDecoder().decode([Account].self, from: d) else { return nil }
        var seen = Set<String>()
        return l.filter { !$0.id.isEmpty && seen.insert($0.id).inserted }
    }

    static func encode(_ list: [Account]) -> Data? { try? JSONEncoder().encode(list) }

    /// The first list, made once when none is stored: every old Main/Alt slot that holds anything (an ID or a code in the Keychain) becomes an account, in the
    /// old order, under its old id. `withData` is the old ids that have an item.
    static func migrated(withData: [String]) -> [Account] {
        Account.legacyIds.filter { withData.contains($0) }.map { Account(id: $0) }
    }

    /// The name shown for an account: its nickname once a snapshot has told it, else "Account 1", "Account 2" by place in the list.
    static func label(of a: Account, in list: [Account], nickname: String?) -> String {
        if let n = nickname, !n.isEmpty { return n }
        let i = list.firstIndex(of: a) ?? list.count
        return AppWords.accountN(i + 1)
    }

    static func adding(_ a: Account, to list: [Account]) -> [Account] {
        list.contains(a) || list.count >= maxAccounts ? list : list + [a]
    }

    static func removing(_ a: Account, from list: [Account]) -> [Account] { list.filter { $0 != a } }

    /// Which accounts a widget shows. `count` 1 (small) or 2 (medium). An account picked in Edit Widget that no longer exists is ignored. Nothing picked:
    /// the first account; the second, when none is picked or it is the same as the first, is the next one in the list after the first (wrapping).
    static func shown(_ list: [Account], first: String?, second: String?, count: Int) -> [Account] {
        guard !list.isEmpty else { return [] }
        let a = list.first(where: { $0.id == first }) ?? list[0]
        guard count > 1, list.count > 1 else { return [a] }
        if let s = list.first(where: { $0.id == second }), s != a { return [a, s] }
        let i = list.firstIndex(of: a) ?? 0
        return [a, list[(i + 1) % list.count]]
    }
}
