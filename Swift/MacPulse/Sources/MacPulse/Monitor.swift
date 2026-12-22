import AppKit
import Combine
import Foundation
import ServiceManagement

@MainActor
final class Monitor: ObservableObject {
    @Published private(set) var snapshot: Snapshot?
    @Published private(set) var history: [HistoryPoint] = []
    @Published var sortByMemory = true
    @Published private(set) var launchAtLogin = false
    @Published var launchError: String?

    let speedTest = SpeedTest()
    let trees = TreeControl()
    let cpuInfo = SystemMetrics.cpuInfo()

    /// Sampling interval: fast while the popover is open, slow in the background.
    var popoverOpen = false

    private let metrics = SystemMetrics()
    private let processes = ProcessSampler()
    private let network = NetworkMetrics()
    private let alerts = AlertEngine()
    private let fastInterval: TimeInterval = 2
    private let slowInterval: TimeInterval = 5
    private let historyWindow: TimeInterval = 300
    private var observers: [NSObjectProtocol] = []

    init() {
        launchAtLogin = SMAppService.mainApp.status == .enabled
        alerts.start()
        trees.recoverAfterLaunch()   // anything still stopped from a crashed run

        let center = NotificationCenter.default
        observers.append(center.addObserver(forName: NSApplication.didBecomeActiveNotification, object: nil, queue: .main) { [weak self] _ in
            MainActor.assumeIsolated { self?.popoverOpen = true }
        })
        observers.append(center.addObserver(forName: NSApplication.willTerminateNotification, object: nil, queue: .main) { [weak self] _ in
            MainActor.assumeIsolated { self?.trees.resumeAll() }   // never leave a tree stopped behind us
        })
        observers.append(center.addObserver(forName: NSApplication.didResignActiveNotification, object: nil, queue: .main) { [weak self] _ in
            MainActor.assumeIsolated { self?.popoverOpen = false }
        })

        Task { await run() }
    }

    private func run() async {
        var last = Date.distantPast
        while !Task.isCancelled {
            let interval = popoverOpen ? fastInterval : slowInterval
            if Date().timeIntervalSince(last) >= interval {
                last = Date()
                await tick()
            }
            try? await Task.sleep(for: .milliseconds(500))
        }
    }

    private func tick() async {
        let metrics = metrics, processes = processes, network = network
        let snap = await Task.detached(priority: .utility) { () -> Snapshot in
            Snapshot(
                date: Date(),
                cpu: metrics.cpuUsage(),
                memory: metrics.memory(),
                storage: metrics.storage(),
                battery: metrics.battery(),
                thermal: ProcessInfo.processInfo.thermalState,
                groups: processes.sample(),
                network: network.rate(),
                coreUsage: metrics.perCoreUsage(),
                gpu: metrics.gpu()
            )
        }.value

        snapshot = snap
        history.append(HistoryPoint(date: snap.date, cpu: snap.cpu, memory: snap.memory.usedFraction * 100,
                                    down: snap.network?.downMbps ?? 0, gpu: snap.gpu?.utilization ?? 0))
        let cutoff = snap.date.addingTimeInterval(-historyWindow)
        history.removeAll { $0.date < cutoff }
        alerts.process(snap)
        trees.dropExited()
    }

    /// Top 5 groups for the current sort mode.
    var topGroups: [ProcGroup] {
        guard let groups = snapshot?.groups else { return [] }
        let sorted = sortByMemory
            ? groups.sorted { $0.memBytes > $1.memBytes }
            : groups.sorted { $0.cpuPercent > $1.cpuPercent }
        return Array(sorted.prefix(5))
    }

    func setLaunchAtLogin(_ enabled: Bool) {
        do {
            if enabled { try SMAppService.mainApp.register() } else { try SMAppService.mainApp.unregister() }
            launchError = nil
        } catch {
            launchError = "Copy MacPulse.app to /Applications first."
        }
        launchAtLogin = SMAppService.mainApp.status == .enabled
    }
}
