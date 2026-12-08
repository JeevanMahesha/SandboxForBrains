import Foundation
import UserNotifications

struct PulseAlert: Equatable {
    var id: String
    var title: String
    var body: String
}

/// Pure rule evaluation (state: only the "CPU high since" timestamp), so it is unit-testable.
struct AlertRules {
    var cpuThreshold = 90.0
    var cpuSustained: TimeInterval = 30
    var swapFraction = 0.8
    var swapMinBytes: UInt64 = 2 << 30
    var diskMinFree: UInt64 = 10_000_000_000
    var batteryPercent = 15

    private var cpuHighSince: Date?

    mutating func evaluate(_ s: Snapshot) -> [PulseAlert] {
        var alerts: [PulseAlert] = []
        let memHog = s.topMemory.map { "\($0.name) is using \(formatBytes($0.memBytes))." } ?? ""

        if s.memory.pressure == .critical {
            alerts.append(PulseAlert(id: "memory-pressure", title: "Memory pressure is critical",
                                     body: "Your Mac may freeze. \(memHog)"))
        }

        if s.memory.swapTotal > 0,
           s.memory.swapFraction >= swapFraction,
           s.memory.swapUsed >= swapMinBytes
        {
            alerts.append(PulseAlert(id: "swap", title: "Swap is nearly full",
                                     body: "\(formatBytes(s.memory.swapUsed)) of \(formatBytes(s.memory.swapTotal)) swap used. \(memHog)"))
        }

        if s.cpu >= cpuThreshold {
            if cpuHighSince == nil { cpuHighSince = s.date }
            if let since = cpuHighSince, s.date.timeIntervalSince(since) >= cpuSustained {
                let hog = s.topCPU.map { "\($0.name) is using \(Int($0.cpuPercent))% of a core." } ?? ""
                alerts.append(PulseAlert(id: "cpu", title: "CPU has been maxed out",
                                         body: "Over \(Int(cpuThreshold))% for \(Int(cpuSustained))s. \(hog)"))
            }
        } else {
            cpuHighSince = nil
        }

        if s.thermal == .serious || s.thermal == .critical {
            alerts.append(PulseAlert(id: "thermal", title: "Your Mac is overheating",
                                     body: "macOS is throttling performance. \(s.topCPU.map { "\($0.name) is the busiest app." } ?? "")"))
        }

        if let storage = s.storage, storage.available < diskMinFree {
            alerts.append(PulseAlert(id: "disk", title: "Low disk space",
                                     body: "Only \(formatDisk(storage.available)) free. Swap needs room to grow."))
        }

        if let battery = s.battery, !battery.onACPower, battery.percent <= batteryPercent {
            alerts.append(PulseAlert(id: "battery", title: "Battery low",
                                     body: "\(battery.percent)% remaining. Plug in your charger."))
        }
        return alerts
    }
}

/// Delivers alerts as native notifications with a per-rule cooldown.
final class AlertEngine: NSObject, UNUserNotificationCenterDelegate, @unchecked Sendable {
    private var rules = AlertRules()
    private var lastFired: [String: Date] = [:]
    private let cooldown: TimeInterval = 600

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
            if let last = lastFired[alert.id], snapshot.date.timeIntervalSince(last) < cooldown { continue }
            lastFired[alert.id] = snapshot.date
            deliver(alert)
        }
    }

    private func deliver(_ alert: PulseAlert) {
        guard canNotify else {
            print("[alert] \(alert.title): \(alert.body)")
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
