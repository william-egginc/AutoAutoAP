import Foundation
import Security

/// Where the player IDs, the read codes and the last good snapshots are kept, shared by the app and the widget.
/// - The player ID per account (typed once in the app) is in the Keychain, in the keychain access group both targets are entitled to (Config.keychainGroup),
///   readable only while the phone is unlocked and never moved to another device (WhenUnlockedThisDeviceOnly). It is never sent anywhere and never shown in
///   full after Save. `Config.keepPlayerId` false keeps no ID at all.
/// - The read code worked out from it (`GlanceCodes.readCode`) is in the Keychain too, readable after the first unlock (this device only), so a widget
///   can refresh while the phone is locked. It is a code, not an ID: it only reads the widget's numbers.
/// - The last four digits (for the masked line), the last good snapshot per account (times, an egg name, a nickname: nothing secret) and the list of accounts
///   are in the App Group's UserDefaults.
enum GlanceStore {
    private static let idService = "aaap-widget-id"
    private static let codeService = "aaap-widget-read"

    private static func query(_ service: String, _ a: Account) -> [String: Any] {
        var q: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: a.id,
        ]
        if !Config.keychainGroup.isEmpty { q[kSecAttrAccessGroup as String] = Config.keychainGroup }
        return q
    }

    private static func read(_ service: String, _ a: Account) -> String? {
        var q = query(service, a)
        q[kSecReturnData as String] = true
        q[kSecMatchLimit as String] = kSecMatchLimitOne
        var out: AnyObject?
        guard SecItemCopyMatching(q as CFDictionary, &out) == errSecSuccess, let d = out as? Data else { return nil }
        return String(data: d, encoding: .utf8)
    }

    private static func write(_ value: String, _ service: String, _ a: Account, accessible: CFString) -> Bool {
        SecItemDelete(query(service, a) as CFDictionary)
        var q = query(service, a)
        q[kSecValueData as String] = Data(value.utf8)
        q[kSecAttrAccessible as String] = accessible
        return SecItemAdd(q as CFDictionary, nil) == errSecSuccess
    }

    /// The read code the widget uses (nil: no ID was added for this account).
    static func readCode(for a: Account) -> String? { read(codeService, a) }

    /// Whether an ID was added for this account.
    static func hasPlayerId(for a: Account) -> Bool { readCode(for: a) != nil }

    /// The masked ID for the code screen ("EI" and dots, then the last four digits), nil without one. Never the full ID.
    static func maskedPlayerId(for a: Account) -> String? {
        guard hasPlayerId(for: a), let l = defaults?.string(forKey: last4Key(a)) else { return nil }
        return GlanceLogic.maskedPlayerId(last4: l)
    }

    /// Keep an ID typed or pasted for an account. False when it is not a player ID or the Keychain refused.
    @discardableResult
    static func save(playerIdText: String, for a: Account) -> Bool {
        guard let id = GlanceLogic.normalizedPlayerId(playerIdText) else { return false }
        let code = GlanceCodes.readCode(accountKey: GlanceCodes.accountKey(id))
        guard write(code, codeService, a, accessible: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly) else { return false }
        if Config.keepPlayerId {
            guard write(id, idService, a, accessible: kSecAttrAccessibleWhenUnlockedThisDeviceOnly) else { return false }
        } else {
            SecItemDelete(query(idService, a) as CFDictionary)
        }
        defaults?.set(String(id.suffix(4)), forKey: last4Key(a))
        defaults?.removeObject(forKey: cacheKey(a))
        defaults?.removeObject(forKey: checkedKey(a))
        return true
    }

    /// Forget an account: its ID, its code, its masked line and its last snapshot.
    static func remove(for a: Account) {
        SecItemDelete(query(idService, a) as CFDictionary)
        SecItemDelete(query(codeService, a) as CFDictionary)
        defaults?.removeObject(forKey: last4Key(a))
        defaults?.removeObject(forKey: cacheKey(a))
        defaults?.removeObject(forKey: checkedKey(a))
    }

    // MARK: shared defaults

    /// Tests point this at their own suite (the logic tests have no App Group).
    static var defaultsOverride: UserDefaults?
    private static var defaults: UserDefaults? { defaultsOverride ?? (Config.appGroup.isEmpty ? nil : UserDefaults(suiteName: Config.appGroup)) }
    private static func cacheKey(_ a: Account) -> String { "snapshot." + a.id }
    private static func last4Key(_ a: Account) -> String { "last4." + a.id }
    private static func checkedKey(_ a: Account) -> String { "checked." + a.id }

    /// When the collector last ANSWERED a read for this account (a snapshot or "nothing for it"), unix seconds; nil before. Not the data's own time: a read that
    /// found nothing new still moves this, so a refresh is visible. A read that failed does not move it.
    static func checkedAt(for a: Account) -> Double? {
        guard let d = defaults, d.object(forKey: checkedKey(a)) != nil else { return nil }
        return d.double(forKey: checkedKey(a))
    }

    static func markChecked(for a: Account, at: Date = .now) { defaults?.set(at.timeIntervalSince1970.rounded(.down), forKey: checkedKey(a)) }

    static func cachedSnapshot(for a: Account) -> Snapshot? {
        guard let d = defaults?.data(forKey: cacheKey(a)) else { return nil }
        return try? JSONDecoder().decode(Snapshot.self, from: d)
    }

    static func cache(_ s: Snapshot, for a: Account) {
        if let d = try? JSONEncoder().encode(s) { defaults?.set(d, forKey: cacheKey(a)) }
    }

    // MARK: the list of accounts

    private static let listKey = "accounts.v1"

    /// The saved accounts, in order. The first time this runs after the list was introduced (in the app or in the widget, whichever comes first) it is made from
    /// the Main and Alt slots that hold something, under their old ids, so a saved ID stays where it is and nothing is copied or re-typed.
    static func accounts() -> [Account] {
        if let l = AccountList.decode(defaults?.data(forKey: listKey)) { return l }
        let withData = Account.legacyIds.filter { read(codeService, Account(id: $0)) != nil || read(idService, Account(id: $0)) != nil }
        let l = AccountList.migrated(withData: withData)
        // Nothing found is not stored: before the phone's first unlock after a restart the Keychain cannot be read, and an empty list kept then would hide the saved accounts for good.
        if !l.isEmpty { storeList(l) }
        return l
    }

    private static func storeList(_ l: [Account]) {
        if let d = AccountList.encode(l) { defaults?.set(d, forKey: listKey) }
    }

    /// Put an account whose ID has just been saved at the end of the list. False at the limit (the caller then removes what it saved). An account is added only
    /// once its ID is saved, so the list never holds a blank one the user backed out of.
    @discardableResult
    static func addAccount(_ a: Account) -> Bool {
        let list = accounts()
        let next = AccountList.adding(a, to: list)
        guard next.contains(a) else { return false }
        if next != list { storeList(next) }
        return true
    }

    /// A fresh id for an account the user is about to fill in (nothing is stored for it yet).
    static func newAccount() -> Account { Account(id: UUID().uuidString) }

    /// Delete an account: its ID, its code, its masked line, its snapshot, and its place in the list.
    static func removeAccount(_ a: Account) {
        remove(for: a)
        storeList(AccountList.removing(a, from: accounts()))
    }

    /// The nickname the last snapshot of this account carried (plain names only), nil before one.
    static func nickname(for a: Account) -> String? {
        let n = GlanceLogic.headerName(cachedSnapshot(for: a), fallback: "")
        return n.isEmpty ? nil : n
    }

    /// The name to show for an account: its nickname, else "Account N".
    static func label(for a: Account) -> String { AccountList.label(of: a, in: accounts(), nickname: nickname(for: a)) }
}
