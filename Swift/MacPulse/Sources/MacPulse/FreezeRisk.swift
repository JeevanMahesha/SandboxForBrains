import Foundation

enum RiskLevel: Int, Comparable {
    case low, rising, high

    static func < (a: RiskLevel, b: RiskLevel) -> Bool { a.rawValue < b.rawValue }

    var label: String {
        switch self {
        case .low: return "Low"
        case .rising: return "Rising"
        case .high: return "High"
        }
    }
}

/// Predicts a swap freeze before it happens. Swap growth carries the signal; pressure and
/// compression confirm it. Pure state machine fed one snapshot at a time, so it is unit-testable.
///
/// - Rising: swap grew `risingGrowth` within `window`, or pressure is at warning.
/// - High: swap grew `highGrowth` within `window` and (pressure is warning or worse, or compressed
///   memory is `highCompressed` of RAM or more), held for `hold`. Critical pressure is High at once.
/// - The alert fires when High is reached, once. It re-arms only after `rearmAfterLow` at Low,
///   and never within `cooldown` of the last alert.
struct FreezeRisk {
    struct Config {
        var window: TimeInterval = 120
        var risingGrowth: UInt64 = 512 << 20
        var highGrowth: UInt64 = 1 << 30
        var highCompressed = 0.30
        var hold: TimeInterval = 20
        var rearmAfterLow: TimeInterval = 120
        var cooldown: TimeInterval = 600
    }

    struct Reading: Equatable {
        var level: RiskLevel
        /// Swap growth within the window, in bytes (current minus the lowest point in the window).
        var swapGrowth: UInt64
        /// True on the one update that should notify.
        var alert: Bool
    }

    var config = Config()

    private var swapSamples: [(date: Date, used: UInt64)] = []
    private var highSince: Date?
    private var lowSince: Date?
    private var armed = true
    private var lastAlert: Date?

    mutating func update(_ s: Snapshot) -> Reading {
        let now = s.date
        let m = s.memory

        swapSamples.append((now, m.swapUsed))
        swapSamples.removeAll { now.timeIntervalSince($0.date) > config.window }
        let lowest = swapSamples.map(\.used).min() ?? m.swapUsed
        let growth = m.swapUsed > lowest ? m.swapUsed - lowest : 0

        let compressedFraction = m.total == 0 ? 0 : Double(m.compressed) / Double(m.total)
        let confirmed = m.pressure != .normal || compressedFraction >= config.highCompressed
        let highCandidate = growth >= config.highGrowth && confirmed

        if highCandidate {
            if highSince == nil { highSince = now }
        } else {
            highSince = nil
        }

        let level: RiskLevel
        if m.pressure == .critical {
            level = .high
        } else if let since = highSince, now.timeIntervalSince(since) >= config.hold {
            level = .high
        } else if growth >= config.risingGrowth || m.pressure == .warning || highCandidate {
            level = .rising
        } else {
            level = .low
        }

        // Re-arm after a calm stretch at Low.
        if level == .low {
            if lowSince == nil { lowSince = now }
            if let since = lowSince, now.timeIntervalSince(since) >= config.rearmAfterLow { armed = true }
        } else {
            lowSince = nil
        }

        var alert = false
        if level == .high, armed {
            let cooledDown = lastAlert.map { now.timeIntervalSince($0) >= config.cooldown } ?? true
            if cooledDown {
                alert = true
                armed = false
                lastAlert = now
            }
        }
        return Reading(level: level, swapGrowth: growth, alert: alert)
    }
}
