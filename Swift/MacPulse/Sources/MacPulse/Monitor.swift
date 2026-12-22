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
    @Published private(set) var risk = FreezeRisk.Reading(level: .low, swapGrowth: 0, alert: false)

    let speedTest = SpeedTest()
    let trees = TreeControl()
    let cpuInfo = SystemMetrics.cpuInfo()

    /// Sampling interval: fast while the popover is open, slow in the background.
    var popoverOpen = false

    private let metrics = SystemMetrics()
    private let processes = ProcessSampler()
    private let network = NetworkMetrics()
    private let alerts = AlertEngine()
    private var freezeRisk = FreezeRisk()
    private let fastInterval: TimeInterval = 2
    private let slowInterval: TimeInterval = 5
    private let historyWindow: TimeInterval = 300
    private var observers: [NSObjectProtocol] = []
    private var cancellables: Set<AnyCancellable> = []

    init() {
        launchAtLogin = SMAppService.mainApp.status == .enabled
        alerts.start()
        alerts.onAction = { [weak self] action, groupId in self?.perform(action, groupId: groupId) }
        trees.recoverAfterLaunch()   // anything still stopped from a crashed run
        // Views read monitor.trees directly, so a pause or resume must refresh them too.
        trees.objectWillChange.sink { [weak self] in self?.objectWillChange.send() }.store(in: &cancellables)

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

        risk = freezeRisk.update(snap)
        if risk.alert {
            let culprit = snap.topMemory
            alerts.deliver(FreezeAlert.make(swapGrowth: risk.swapGrowth, culprit: culprit,
                                            canPause: culprit.map(trees.canPause) ?? false), id: "freeze")
        }
        trees.dropExited()
        for tree in trees.dueReminders(now: snap.date) {
            alerts.deliver(FreezeAlert.reminder(tree), id: "paused.\(tree.id)")
        }
    }

    // MARK: Tree actions (popover buttons and notification buttons)

    /// The group with `id` in the latest sample.
    func group(_ id: String) -> ProcGroup? { snapshot?.groups.first { $0.id == id } }

    /// The largest group that can be paused, for the freeze-risk banner.
    var pausableCulprit: ProcGroup? {
        snapshot?.groups.filter { trees.canPause($0) && !trees.isPaused($0.id) }.max { $0.memBytes < $1.memBytes }
    }

    func pause(_ group: ProcGroup) { trees.pause(group) }

    func resume(_ id: String) { trees.resume(id, currentPids: group(id)?.pids ?? []) }

    /// Quits a tree (SIGTERM, then SIGKILL after 5 s) or, for an app, asks it to quit.
    func quit(_ group: ProcGroup) {
        if group.isApp { QuitActions.terminate(group, force: false) } else { trees.quitTree(group) }
    }

    private func perform(_ action: String, groupId: String) {
        // A paused tree may have no row any more; an empty group still lets TreeControl use its recorded pids.
        let target = group(groupId) ?? ProcGroup(id: groupId, name: "", bundlePath: nil, pids: [], memBytes: 0,
                                                 cpuPercent: 0, topChild: "")
        switch action {
        case FreezeAlert.pauseAction: pause(target)
        case FreezeAlert.resumeAction: resume(groupId)
        case FreezeAlert.quitAction: quit(target)
        default: break
        }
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
