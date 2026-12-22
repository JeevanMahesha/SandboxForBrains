import Foundation
import UserNotifications

/// Shared usage levels: bars turn orange at `warn`, red at `alert`, and `alert` is also the notification threshold.
enum Threshold {
    static let warn = 70.0
    static let alert = 85.0
    /// A metric must fall below this before it can alert again (hysteresis, avoids flapping around 85%).
    static let rearm = 80.0
    /// Swap smaller than this never counts, however full it is.
    static let swapMinBytes: UInt64 = 2 << 30
}

extension MemoryStats {
    /// Swap usage as a percentage, or 0 when swap is too small to matter.
    /// Shared by the alert rule and the Memory card so "red" always means "will alert".
    var significantSwapPercent: Double {
        swapUsed >= Threshold.swapMinBytes ? swapFraction * 100 : 0
    }
}

struct PulseAlert: Equatable {
    var id: String
    var title: String
    var body: String
    /// Minimum gap before the engine delivers this alert again. nil for alerts whose rule already
    /// fires once per crossing (CPU, GPU, memory, swap, storage, battery): a second cooldown on top
    /// would swallow a genuine new crossing.
    var cooldown: TimeInterval? = nil
}

/// Pure rule evaluation, so it is unit-testable. State is only the per-metric "high since / already fired" tracking.
///
/// CPU, GPU, memory, swap, storage and battery use one 85% rule:
/// - the metric must stay at or above 85% for `sustained` seconds (storage and battery react immediately),
/// - it alerts once per crossing, and only re-arms after dropping below 80%,
/// - storage, which can stay full for days, repeats as a reminder every 24 hours.
/// Memory pressure (critical) and thermal state (serious or critical) are separate signals and stay as they were.
struct AlertRules {
    var thresholdPercent = Threshold.alert
    var rearmPercent = Threshold.rearm
    var sustained: TimeInterval = 30
    var storageReminder: TimeInterval = 24 * 3600

    private struct Track {
        var highSince: Date?
        var fired = false
        var lastFired: Date?
    }
    private var tracks: [String: Track] = [:]

    /// True when `id` should alert now for the given usage percentage.
    /// `rearmBelow` overrides the level a metric must fall under before it can alert again.
    private mutating func crossing(_ id: String, value: Double, now: Date, sustained: TimeInterval,
                                   remindEvery: TimeInterval? = nil, rearmBelow: Double? = nil) -> Bool {
        var t = tracks[id] ?? Track()
        defer { tracks[id] = t }

        if value < (rearmBelow ?? rearmPercent) {   // recovered: forget everything, ready to alert again
            t = Track()
            return false
        }
        if value < thresholdPercent {
            // In the 80...85 band: no re-arm (`fired` is kept), but the "at or above 85%" run is broken,
            // so the sustain timer must restart once the value is back over the line.
            t.highSince = nil
            return false
        }
        if t.highSince == nil { t.highSince = now }

        guard let since = t.highSince, now.timeIntervalSince(since) >= sustained else { return false }
        if !t.fired {
            t.fired = true
            t.lastFired = now
            return true
        }
        if let every = remindEvery, let last = t.lastFired, now.timeIntervalSince(last) >= every {
            t.lastFired = now
            return true
        }
        return false
    }

    mutating func evaluate(_ s: Snapshot) -> [PulseAlert] {
        var alerts: [PulseAlert] = []
        let pct = { (v: Double) in Int(v.rounded()) }
        // Built lazily: only formatted when an alert is actually produced.
        let memHog = { s.topMemory.map { "\($0.displayName) is using \(formatBytes($0.memBytes))." } ?? "" }
        let secs = Int(sustained)

        // These two are level signals (returned every sample while true), so the engine rate-limits them.
        if s.memory.pressure == .critical {
            alerts.append(PulseAlert(id: "memory-pressure", title: "Memory pressure is critical",
                                     body: "Your Mac may freeze. \(memHog())", cooldown: 600))
        }

        if s.thermal == .serious || s.thermal == .critical {
            alerts.append(PulseAlert(id: "thermal", title: "Your Mac is overheating",
                                     body: "macOS is throttling performance. \(s.topCPU.map { "\($0.name) is the busiest app." } ?? "")",
                                     cooldown: 600))
        }

        if crossing("cpu", value: s.cpu, now: s.date, sustained: sustained) {
            let hog = s.topCPU.map { "\($0.name) is the busiest app (\(pct($0.cpuPercent))% of a core)." } ?? ""
            alerts.append(PulseAlert(id: "cpu", title: "CPU is at \(pct(s.cpu))%",
                                     body: "Above \(pct(thresholdPercent))% for \(secs) s. \(hog)"))
        }

        if let gpu = s.gpu, crossing("gpu", value: gpu.utilization, now: s.date, sustained: sustained) {
            alerts.append(PulseAlert(id: "gpu", title: "GPU is at \(pct(gpu.utilization))%",
                                     body: "Above \(pct(thresholdPercent))% for \(secs) s."))
        }

        let memPercent = s.memory.usedFraction * 100
        if crossing("memory", value: memPercent, now: s.date, sustained: sustained) {
            alerts.append(PulseAlert(id: "memory", title: "Memory is at \(pct(memPercent))%",
                                     body: "\(formatBytes(s.memory.used)) of \(formatBytes(s.memory.total)) in use. \(memHog())"))
        }

        // Swap only counts once it is big enough to matter, so a tiny swap file can't trigger it.
        // macOS grows the swap file in steps, which lowers the percentage without freeing anything, so
        // swap only re-arms once it has emptied below the minimum size (value 0), not when it drops under 80%.
        let swapPercent = s.memory.significantSwapPercent
        if crossing("swap", value: swapPercent, now: s.date, sustained: 0, rearmBelow: 1) {
            alerts.append(PulseAlert(id: "swap", title: "Swap is \(pct(swapPercent))% full",
                                     body: "\(formatBytes(s.memory.swapUsed)) of \(formatBytes(s.memory.swapTotal)) swap used. \(memHog())"))
        }

        if let storage = s.storage {
            let used = storage.usedFraction * 100
            if crossing("storage", value: used, now: s.date, sustained: 0, remindEvery: storageReminder) {
                alerts.append(PulseAlert(id: "storage", title: "Storage is \(pct(used))% full",
                                         body: "Only \(formatDisk(storage.available)) free. Swap needs room to grow."))
            }
        }

        if let battery = s.battery {
            // "85%" for a battery means 85% drained (15% left); plugged in never counts.
            let drained = battery.onACPower ? 0 : Double(100 - battery.percent)
            if crossing("battery", value: drained, now: s.date, sustained: 0) {
                alerts.append(PulseAlert(id: "battery", title: "Battery is at \(battery.percent)%",
                                         body: "Plug in your charger."))
            }
        }
        return alerts
    }
}

/// Delivers alerts as native notifications. Only alerts that ask for a `cooldown` are rate-limited here.
final class AlertEngine: NSObject, UNUserNotificationCenterDelegate, @unchecked Sendable {
    private var rules = AlertRules()
    private var lastFired: [String: Date] = [:]

    /// Whether `alert` should go out now, given when its id was last delivered.
    static func shouldDeliver(_ alert: PulseAlert, lastDelivered: Date?, now: Date) -> Bool {
        guard let cooldown = alert.cooldown, let last = lastDelivered else { return true }
        return now.timeIntervalSince(last) >= cooldown
    }

    private var canNotify: Bool {
        Bundle.main.bundleIdentifier != nil && Bundle.main.bundlePath.hasSuffix(".app")
    }

    func start() {
        guard canNotify else { return }
        let center = UNUserNotificationCenter.current()
        center.delegate = self
        center.requestAuthorization(options: [.alert, .sound]) { _, _ in }
    }

    func process(_ snapshot: Snapshot) {
        for alert in rules.evaluate(snapshot) {
            guard Self.shouldDeliver(alert, lastDelivered: lastFired[alert.id], now: snapshot.date) else { continue }
            lastFired[alert.id] = snapshot.date
            deliver(alert)
        }
    }

    private func deliver(_ alert: PulseAlert) {
        guard canNotify else {
            // Not running as an .app (e.g. `swift run`): notifications need a bundle, so log to stderr instead.
            fputs("[alert] \(alert.title): \(alert.body)\n", stderr)
            return
        }
        let content = UNMutableNotificationContent()
        content.title = alert.title
        content.body = alert.body
        content.sound = .default
        let request = UNNotificationRequest(identifier: "macpulse.\(alert.id)", content: content, trigger: nil)
        UNUserNotificationCenter.current().add(request)
    }

    // Show banners even though we are the active app when the popover is open.
    func userNotificationCenter(_ center: UNUserNotificationCenter, willPresent notification: UNNotification,
                                withCompletionHandler completionHandler: @escaping (UNNotificationPresentationOptions) -> Void) {
        completionHandler([.banner, .sound])
    }
}
