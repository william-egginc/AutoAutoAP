import Foundation

/// What loading one account came to.
enum Loaded: Equatable {
    /// A snapshot. `stale`: the planner's server could not be reached just now, so this is the last good copy (its "as of" tells how old).
    case ok(Snapshot, stale: Bool)
    /// No player ID was added for this account.
    case noCode
    /// The server answered that it holds nothing for this account (never written, or nothing for 7 days).
    case noData
    /// The server could not be reached or answered badly, and there is no earlier copy to show.
    case unreachable
}

/// What one GET /glance came to, before the last good copy is considered.
enum Fetched: Equatable {
    case snapshot(Snapshot)
    case notFound
    case failed

    /// The collector answered (a snapshot, or "nothing for it"): that counts as a check, whether or not anything was new. A failure does not.
    var answered: Bool { self != .failed }
}

private struct Envelope: Decodable {
    var v: Snapshot?
}

enum GlanceClient {
    /// GET /glance?t=<read code> (worked out from the player ID, see GlanceCodes): the collector answers { v, updated, now }, 404 for an unknown or expired code (7 days since the last write).
    static func url(for code: String) -> URL? {
        guard var c = URLComponents(string: Config.collectorBase + "/glance") else { return nil }
        c.queryItems = [URLQueryItem(name: "t", value: code)]
        return c.url
    }

    /// Decode a /glance body; nil when it holds no snapshot.
    static func snapshot(from data: Data) -> Snapshot? {
        (try? JSONDecoder().decode(Envelope.self, from: data))?.v
    }

    /// Sort one answer: 200 with a snapshot, 404, or anything else (no answer, another status, a body without a snapshot) as a failure.
    static func fetched(status: Int?, data: Data?) -> Fetched {
        guard let st = status else { return .failed }
        if st == 200, let d = data, let s = snapshot(from: d) { return .snapshot(s) }
        if st == 404 { return .notFound }
        return .failed
    }

    /// What to show: a fresh snapshot; "no data" for a 404 (the server's row is gone; the earlier copy stays only for the account's nickname and a later failure); on a failure the last good copy marked
    /// stale (so a widget in a tunnel still shows its last numbers with "as of"), else "unreachable".
    static func resolve(_ f: Fetched, cached: Snapshot?) -> Loaded {
        switch f {
        case .snapshot(let s): return .ok(s, stale: false)
        case .notFound: return .noData
        case .failed: return cached.map { .ok($0, stale: true) } ?? .unreachable
        }
    }

    /// A fresh read of one account.
    static func load(_ a: Account, session: URLSession = .shared) async -> Loaded {
        guard let code = GlanceStore.readCode(for: a) else { return .noCode }
        return await load(a, code: code, session: session)
    }

    /// The same with the read code in hand (the tests give their own).
    static func load(_ a: Account, code: String, session: URLSession = .shared) async -> Loaded {
        guard let u = url(for: code) else { return .unreachable }
        var req = URLRequest(url: u)
        req.timeoutInterval = 15
        req.cachePolicy = .reloadIgnoringLocalCacheData
        var f = Fetched.failed
        do {
            let (data, resp) = try await session.data(for: req)
            f = fetched(status: (resp as? HTTPURLResponse)?.statusCode, data: data)
        } catch {
            f = .failed
        }
        if case .snapshot(let s) = f { GlanceStore.cache(s, for: a) }
        // The collector answered (even with nothing new): that is a check. A failure is not.
        if f.answered { GlanceStore.markChecked(for: a) }
        return resolve(f, cached: GlanceStore.cachedSnapshot(for: a))
    }
}
