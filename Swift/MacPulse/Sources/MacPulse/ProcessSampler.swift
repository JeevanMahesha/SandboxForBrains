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

    /// Groups processes under the app that owns them: first by their own `.app`
    /// bundle, then by the nearest ancestor that lives in an `.app`, else by name.
    static func group(_ processes: [RawProcess], displayName: (String) -> String = appName(fromBundlePath:)) -> [ProcGroup] {
        let byPid = Dictionary(processes.map { ($0.pid, $0) }, uniquingKeysWith: { a, _ in a })
        var memo: [Int32: String?] = [:]

        func owningBundle(_ pid: Int32, depth: Int = 0) -> String? {
            if let cached = memo[pid] { return cached }
            guard let proc = byPid[pid], depth < 25 else { return nil }
            var result = bundlePath(fromExecutable: proc.path)
            if result == nil, proc.ppid > 1, proc.ppid != pid {
                result = owningBundle(proc.ppid, depth: depth + 1)
            }
            memo[pid] = result
            return result
        }

        var groups: [String: ProcGroup] = [:]
        var biggest: [String: (name: String, mem: UInt64)] = [:]

        for proc in processes {
            let bundle = owningBundle(proc.pid)
            let key = bundle ?? "proc:\(proc.name)"
            var group = groups[key] ?? ProcGroup(
                id: key,
                name: bundle.map(displayName) ?? proc.name,
                bundlePath: bundle,
                pids: [],
                memBytes: 0,
                cpuPercent: 0,
                topChild: proc.name
            )
            group.pids.append(proc.pid)
            group.memBytes += proc.memBytes
            group.cpuPercent += proc.cpuPercent
            if proc.memBytes >= (biggest[key]?.mem ?? 0) {
                biggest[key] = (proc.name, proc.memBytes)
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

        return ProcessGrouping.group(raws) { [self] bundle in displayName(forBundle: bundle) }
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
