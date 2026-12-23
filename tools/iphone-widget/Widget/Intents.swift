import AppIntents
import WidgetKit

/// One saved account as the widget's Edit screen offers it: labelled by its nickname once a snapshot has told it, else "Account 1", "Account 2" by place in the
/// app's list. The id is the account's id in the app's list (Shared/Accounts.swift), so a picked account stays picked when the list changes.
struct AccountEntity: AppEntity {
    static var typeDisplayRepresentation: TypeDisplayRepresentation = "Account"
    static var defaultQuery = AccountQuery()

    var id: String
    var label: String

    init(_ a: Account) {
        id = a.id
        label = GlanceStore.label(for: a)
    }

    var displayRepresentation: DisplayRepresentation { DisplayRepresentation(title: "\(label)") }
}

/// The picker's list is read from the saved accounts each time it opens, so an account added or removed in the app shows up there.
struct AccountQuery: EntityQuery {
    func entities(for identifiers: [String]) async throws -> [AccountEntity] {
        GlanceStore.accounts().filter { identifiers.contains($0.id) }.map(AccountEntity.init)
    }

    func suggestedEntities() async throws -> [AccountEntity] {
        GlanceStore.accounts().map(AccountEntity.init)
    }
}

/// What each widget shows. Small: `account`. Medium: `account` and `second`. Either left empty takes the accounts in the app's list from the top
/// (Shared/Accounts.swift `AccountList.shown`); an account since removed is ignored the same way. One account per widget keeps a Smart Stack working.
struct SelectAccountIntent: WidgetConfigurationIntent {
    static var title: LocalizedStringResource = "Account"
    static var description = IntentDescription("Small: the account it shows. Medium: the two it shows. Left empty, it takes the accounts in your list from the top.")

    @Parameter(title: "Account")
    var account: AccountEntity?

    @Parameter(title: "Second account (medium widget)")
    var second: AccountEntity?

    /// The second account is asked for only on the medium widget.
    static var parameterSummary: some ParameterSummary {
        When(widgetFamily: .equalTo, .systemMedium) {
            Summary {
                \.$account
                \.$second
            }
        } otherwise: {
            Summary {
                \.$account
            }
        }
    }
}
