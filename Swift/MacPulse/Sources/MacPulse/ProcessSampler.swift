import Darwin
import Foundation

/// One raw process reading, before grouping.
struct RawProcess {
    var pid: Int32
    var ppid: Int32
    var name: String
    var path: String
    var memBytes: UInt64
    var cpuPercent: Double
}

/// Pure grouping logic, kept separate so it can be unit-tested.
enum ProcessGrouping {
    /// Outermost `.app` bundle path inside an executable path, if any.
    static func bundlePath(fromExecutable path: String) -> String? {
        guard let range = path.range(of: ".app/") else { return nil }
        return String(path[..<range.upperBound].dropLast())
    }

    static func appName(fromBundlePath path: String) -> String {
        let last = (path as NSString).lastPathComponent
        return last.hasSuffix(".app") ? String(last.dropLast(4)) : last
    }

    /// Shells (and `login`) mark the edge of an app: they stay in the app's group, and whatever they start is a tree.
    static let shells: Set<String> = ["zsh", "bash", "fish", "sh", "dash", "ksh", "tcsh", "csh", "nu", "login"]

    static func isShell(_ name: String) -> Bool {
        shells.contains(name.hasPrefix("-") ? String(name.dropFirst()) : name)   // login shells are named "-zsh"
    }

    /// "SandboxForBrains" for a working directory, "~" for home, nil for "/" or unknown.
    static func folderName(_ cwd: String, home: String = NSHomeDirectory()) -> String? {
        if cwd.isEmpty || cwd == "/" { return nil }
        if cwd == home { return "~" }
        return (cwd as NSString).lastPathComponent
    }

    private enum Owner {
        case app(String)        // bundle path
        case tree(Int32)        // root pid of a command-line tree
        case named(String)      // a daemon or anything else: grouped by its own name
    }

    /// Groups processes by owner:
    /// - inside an `.app` bundle: that app;
    /// - started by an app or a shell (directly or through other non-app processes): a command-line tree,
    ///   rooted at the process whose parent is the app or shell, so `claude` and its `node` children are one row;
    /// - shells, and processes with no app or shell above them (daemons): as before, the nearest app
    ///   above them, else their own name.
    static func group(_ processes: [RawProcess], displayName: (String) -> String = appName(fromBundlePath:)) -> [ProcGroup] {
        let byPid = Dictionary(processes.map { ($0.pid, $0) }, uniquingKeysWith: { a, _ in a })
        var bundleMemo: [Int32: String?] = [:]

        /// Nearest `.app` bundle at or above `pid` (the original rule).
        func owningBundle(_ pid: Int32, depth: Int = 0) -> String? {
            if let cached = bundleMemo[pid] { return cached }
            guard let proc = byPid[pid], depth < 25 else { return nil }
            var result = bundlePath(fromExecutable: proc.path)
            if result == nil, proc.ppid > 1, proc.ppid != pid {
                result = owningBundle(proc.ppid, depth: depth + 1)
            }
            bundleMemo[pid] = result
            return result
        }

        func isBoundary(_ proc: RawProcess) -> Bool {
            bundlePath(fromExecutable: proc.path) != nil || isShell(proc.name)
        }

        func owner(of proc: RawProcess) -> Owner {
            if let bundle = bundlePath(fromExecutable: proc.path) { return .app(bundle) }
            if !isShell(proc.name) {
                // Walk up through non-app, non-shell processes until the parent is an app or a shell.
                var current = proc
                for _ in 0..<25 {
                    guard current.ppid > 1, current.ppid != current.pid, let parent = byPid[current.ppid] else { break }
                    if isBoundary(parent) { return .tree(current.pid) }
                    current = parent
                }
            }
            if let bundle = owningBundle(proc.pid) { return .app(bundle) }
            return .named(proc.name)
        }

        var groups: [String: ProcGroup] = [:]
        var biggest: [String: UInt64] = [:]

        for proc in processes {
            let key: String
            var group: ProcGroup
            switch owner(of: proc) {
            case .app(let bundle):
                key = bundle
                group = groups[key] ?? ProcGroup(id: key, name: displayName(bundle), bundlePath: bundle, pids: [],
                                                 memBytes: 0, cpuPercent: 0, topChild: proc.name)
            case .tree(let root):
                key = "tree:\(root)"
                group = groups[key] ?? ProcGroup(id: key, name: byPid[root]?.name ?? proc.name, bundlePath: nil, pids: [],
                                                 memBytes: 0, cpuPercent: 0, topChild: proc.name, rootPid: root)
            case .named(let name):
                key = "proc:\(name)"
                group = groups[key] ?? ProcGroup(id: key, name: name, bundlePath: nil, pids: [],
                                                 memBytes: 0, cpuPercent: 0, topChild: proc.name)
            }
            group.pids.append(proc.pid)
            group.memBytes += proc.memBytes
            group.cpuPercent += proc.cpuPercent
            if proc.memBytes >= (biggest[key] ?? 0) {
                biggest[key] = proc.memBytes
                group.topChild = proc.name
            }
            groups[key] = group
        }
        return Array(groups.values)
    }
}

/// Samples every visible process via libproc. Keeps the previous CPU-time
/// reading per pid so CPU % can be computed as a delta.
final class ProcessSampler: @unchecked Sendable {
    private var previousCPU: [Int32: UInt64] = [:]
    private var previousWall: UInt64 = 0
    private var timebase = mach_timebase_info_data_t()
    private var nameCache: [String: String] = [:]

    init() { mach_timebase_info(&timebase) }

    private func nanos(_ ticks: UInt64) -> UInt64 {
        ticks &* UInt64(timebase.numer) / UInt64(max(1, timebase.denom))
    }

    func sample() -> [ProcGroup] {
        let wallNow = mach_absolute_time()
        let wallDelta = previousWall == 0 ? 0 : nanos(wallNow &- previousWall)

        let capacity = Int(proc_listallpids(nil, 0)) + 64
        var pids = [Int32](repeating: 0, count: capacity)
        let count = Int(proc_listallpids(&pids, Int32(capacity * MemoryLayout<Int32>.size)))
        pids = Array(pids.prefix(max(0, count))).filter { $0 > 0 }

        var raws: [RawProcess] = []
        raws.reserveCapacity(pids.count)
        var cpuNow: [Int32: UInt64] = [:]
        var pathBuf = [CChar](repeating: 0, count: 4096)
        var nameBuf = [CChar](repeating: 0, count: 256)

        for pid in pids {
            var usage = rusage_info_v4()
            let rc = withUnsafeMutablePointer(to: &usage) {
                $0.withMemoryRebound(to: rusage_info_t?.self, capacity: 1) {
                    proc_pid_rusage(pid, RUSAGE_INFO_V4, $0)
                }
            }
            guard rc == 0 else { continue } // not readable (other users' / protected)

            var bsd = proc_bsdinfo()
            let got = proc_pidinfo(pid, PROC_PIDTBSDINFO, 0, &bsd, Int32(MemoryLayout<proc_bsdinfo>.size))
            let ppid: Int32 = got > 0 ? Int32(bsd.pbi_ppid) : 0

            let pathLen = proc_pidpath(pid, &pathBuf, UInt32(pathBuf.count))
            let path = pathLen > 0 ? String(cString: pathBuf) : ""
            let nameLen = proc_name(pid, &nameBuf, UInt32(nameBuf.count))
            var name = nameLen > 0 ? String(cString: nameBuf) : ((path as NSString).lastPathComponent)
            if name.isEmpty { name = "pid \(pid)" }

            let cpuNs = nanos(usage.ri_user_time &+ usage.ri_system_time)
            cpuNow[pid] = cpuNs
            var cpuPercent = 0.0
            if wallDelta > 0, let before = previousCPU[pid], cpuNs >= before {
                cpuPercent = Double(cpuNs - before) / Double(wallDelta) * 100
            }

            raws.append(RawProcess(
                pid: pid, ppid: ppid, name: name, path: path,
                memBytes: usage.ri_phys_footprint, cpuPercent: cpuPercent
            ))
        }

        previousCPU = cpuNow
        previousWall = wallNow

        var groups = ProcessGrouping.group(raws) { [self] bundle in displayName(forBundle: bundle) }
        for i in groups.indices {
            if let root = groups[i].rootPid { groups[i].folder = Self.workingDirectory(root).flatMap { ProcessGrouping.folderName($0) } }
        }
        return groups
    }

    /// Current directory of `pid`, one libproc call. Only asked for tree roots.
    static func workingDirectory(_ pid: Int32) -> String? {
        var info = proc_vnodepathinfo()
        let size = Int32(MemoryLayout<proc_vnodepathinfo>.size)
        guard proc_pidinfo(pid, PROC_PIDVNODEPATHINFO, 0, &info, size) == size else { return nil }
        return withUnsafeBytes(of: info.pvi_cdir.vip_path) { raw in
            raw.bindMemory(to: CChar.self).baseAddress.map { String(cString: $0) }
        }
    }

    private func displayName(forBundle path: String) -> String {
        if let cached = nameCache[path] { return cached }
        var name = ProcessGrouping.appName(fromBundlePath: path)
        if let info = Bundle(path: path)?.infoDictionary {
            name = (info["CFBundleDisplayName"] as? String) ?? (info["CFBundleName"] as? String) ?? name
        }
        nameCache[path] = name
        return name
    }
}
