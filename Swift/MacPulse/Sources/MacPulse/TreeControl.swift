import Darwin
import Foundation

/// The few OS calls TreeControl needs, injectable so the safety rules can be tested without signalling real processes.
struct ProcessOps {
    /// Process start time (microseconds since 1970), or nil if the pid doesn't exist. Guards against pid reuse.
    var startTime: (Int32) -> UInt64?
    var owner: (Int32) -> uid_t?
    var signal: (Int32, Int32) -> Void

    static let live = ProcessOps(
        startTime: { pid in bsdInfo(pid).map { UInt64($0.pbi_start_tvsec) * 1_000_000 + UInt64($0.pbi_start_tvusec) } },
        owner: { pid in bsdInfo(pid).map { $0.pbi_uid } },
        signal: { pid, sig in _ = kill(pid, sig) }
    )

    private static func bsdInfo(_ pid: Int32) -> proc_bsdinfo? {
        var info = proc_bsdinfo()
        let size = Int32(MemoryLayout<proc_bsdinfo>.size)
        return proc_pidinfo(pid, PROC_PIDTBSDINFO, 0, &info, size) == size ? info : nil
    }
}

/// A process tree MacPulse has paused with SIGSTOP.
struct PausedTree: Codable, Identifiable, Equatable {
    struct Stamp: Codable, Equatable {
        var pid: Int32
        var start: UInt64
    }

    var id: String           // the group id, e.g. "tree:812"
    var name: String         // display name at the time of pausing
    var rootPid: Int32?      // set for a command-line tree
    var stamps: [Stamp]
    var pausedAt: Date
    var reminded = false
}

/// Pauses, resumes and quits whole process trees.
///
/// Safety rules: only command-line trees and the user's own non-app processes can be paused; every signal
/// is checked against the start time recorded at pause time, so a reused pid is never touched; paused trees are
/// saved so a relaunch after a crash resumes them; quitting MacPulse resumes everything it paused.
@MainActor
final class TreeControl: ObservableObject {
    @Published private(set) var paused: [PausedTree] = []

    static let reminderAfter: TimeInterval = 15 * 60
    static let killAfter: TimeInterval = 5
    private static let storeKey = "pausedTrees"
    private static let protectedNames: Set<String> = ["launchd", "kernel_task", "WindowServer", "loginwindow", "MacPulse"]

    private let ops: ProcessOps
    private let store: UserDefaults

    init(ops: ProcessOps = .live, store: UserDefaults = .standard) {
        self.ops = ops
        self.store = store
        if let data = store.data(forKey: Self.storeKey),
           let saved = try? JSONDecoder().decode([PausedTree].self, from: data) {
            paused = saved
        }
    }

    // MARK: Rules

    func canPause(_ group: ProcGroup) -> Bool {
        guard group.bundlePath == nil, !group.pids.isEmpty,
              !Self.protectedNames.contains(group.name), !group.pids.contains(getpid())
        else { return false }
        let me = getuid()
        return group.pids.allSatisfy { ops.owner($0) == me }
    }

    func isPaused(_ id: String) -> Bool { paused.contains { $0.id == id } }

    // MARK: Actions

    func pause(_ group: ProcGroup, at now: Date = Date()) {
        guard canPause(group) else { return }
        let stamps = group.pids.compactMap { pid in ops.startTime(pid).map { PausedTree.Stamp(pid: pid, start: $0) } }
        for stamp in stamps { ops.signal(stamp.pid, SIGSTOP) }
        if let index = paused.firstIndex(where: { $0.id == group.id }) {
            let known = Set(paused[index].stamps.map(\.pid))
            paused[index].stamps += stamps.filter { !known.contains($0.pid) }
        } else {
            paused.append(PausedTree(id: group.id, name: group.displayName, rootPid: group.rootPid, stamps: stamps, pausedAt: now))
        }
        save()
    }

    /// Continues the recorded processes that are still the same ones, plus `currentPids` (the tree's members now)
    /// as long as its root is still the process that was paused.
    func resume(_ id: String, currentPids: [Int32] = []) {
        guard let index = paused.firstIndex(where: { $0.id == id }) else { return }
        let tree = paused.remove(at: index)
        var targets = Set(alive(tree.stamps).map(\.pid))
        if let rootPid = tree.rootPid, let root = tree.stamps.first(where: { $0.pid == rootPid }), isSame(root) {
            targets.formUnion(currentPids)
        }
        for pid in targets.sorted() { ops.signal(pid, SIGCONT) }
        save()
    }

    func resumeAll() {
        for id in paused.map(\.id) { resume(id) }
    }

    /// Resumes anything left paused by a previous run (a crash, or a force quit of MacPulse).
    func recoverAfterLaunch() { resumeAll() }

    /// Sends SIGTERM to the whole tree, and SIGCONT so a paused process can act on it. Returns the stamps to pass
    /// to `killSurvivors` after `killAfter` seconds.
    @discardableResult
    func quit(_ group: ProcGroup) -> [PausedTree.Stamp] {
        var stamps = group.pids.compactMap { pid in ops.startTime(pid).map { PausedTree.Stamp(pid: pid, start: $0) } }
        if let index = paused.firstIndex(where: { $0.id == group.id }) {
            let known = Set(stamps.map(\.pid))
            stamps += alive(paused[index].stamps).filter { !known.contains($0.pid) }
            paused.remove(at: index)
            save()
        }
        for stamp in stamps { ops.signal(stamp.pid, SIGTERM) }
        for stamp in stamps { ops.signal(stamp.pid, SIGCONT) }
        return stamps
    }

    /// SIGKILL for any process from `stamps` that is still the same process (it ignored SIGTERM).
    func killSurvivors(_ stamps: [PausedTree.Stamp]) {
        for stamp in alive(stamps) { ops.signal(stamp.pid, SIGKILL) }
    }

    /// Quit, then force-kill whatever is left after `killAfter` seconds.
    func quitTree(_ group: ProcGroup) {
        let stamps = quit(group)
        Task { @MainActor [weak self] in
            try? await Task.sleep(for: .seconds(Self.killAfter))
            self?.killSurvivors(stamps)
        }
    }

    // MARK: Housekeeping

    /// Trees paused for `reminderAfter` that haven't had a reminder yet. Each is returned once.
    func dueReminders(now: Date = Date()) -> [PausedTree] {
        var due: [PausedTree] = []
        for i in paused.indices where !paused[i].reminded && now.timeIntervalSince(paused[i].pausedAt) >= Self.reminderAfter {
            paused[i].reminded = true
            due.append(paused[i])
        }
        if !due.isEmpty { save() }
        return due
    }

    /// Forgets trees whose processes have all exited (killed elsewhere).
    func dropExited() {
        let before = paused.count
        paused.removeAll { alive($0.stamps).isEmpty }
        if paused.count != before { save() }
    }

    private func isSame(_ stamp: PausedTree.Stamp) -> Bool { ops.startTime(stamp.pid) == stamp.start }
    private func alive(_ stamps: [PausedTree.Stamp]) -> [PausedTree.Stamp] { stamps.filter(isSame) }

    private func save() {
        if paused.isEmpty {
            store.removeObject(forKey: Self.storeKey)
        } else if let data = try? JSONEncoder().encode(paused) {
            store.set(data, forKey: Self.storeKey)
        }
    }
}
