import CryptoKit
import Foundation

/// The widget's codes, worked out on the phone from the player ID (Jordan, 19 Dec 2026, option A "the EID version"). The same maths as the planner's
/// src/lib/glance.ts `glanceCodes` and lib/followCloud.ts `followKey`, pinned by one shared test vector in both (Tests/GlanceLogicTests.swift,
/// src/lib/glance.spec.ts):
///   k = lowercase hex SHA-256("aaap-follow-v1:" + the ID, trimmed and upper-cased)
///   t = the first 22 base64url characters of SHA-256("aaap-glance-read-v1:" + k)      (what the widget reads with)
///   w = the same with "aaap-glance-write-v1:"                                           (the page writes with it; the phone never needs it)
/// The ID is never sent anywhere. Only `t` goes out, in `GET /glance?t=`.
enum GlanceCodes {
    private static func sha256(_ s: String) -> Data { Data(SHA256.hash(data: Data(s.utf8))) }

    /// The account key for a normalised ID (see `GlanceLogic.normalizedPlayerId`).
    static func accountKey(_ id: String) -> String {
        sha256("aaap-follow-v1:" + id.trimmingCharacters(in: .whitespacesAndNewlines).uppercased()).map { String(format: "%02x", $0) }.joined()
    }

    private static func code22(_ text: String) -> String {
        let b64 = sha256(text).base64EncodedString().replacingOccurrences(of: "+", with: "-").replacingOccurrences(of: "/", with: "_").replacingOccurrences(of: "=", with: "")
        return String(b64.prefix(22))
    }

    static func readCode(accountKey k: String) -> String { code22("aaap-glance-read-v1:" + k) }
    static func writeCode(accountKey k: String) -> String { code22("aaap-glance-write-v1:" + k) }

    /// The read code for a typed or pasted ID; nil when it is not a player ID.
    static func readCode(forPlayerId text: String) -> String? {
        guard let id = GlanceLogic.normalizedPlayerId(text) else { return nil }
        return readCode(accountKey: accountKey(id))
    }
}
