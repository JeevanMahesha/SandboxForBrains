import Foundation

enum MemoryPressure: Int {
    case normal = 1
    case warning = 2
    case critical = 4

    var label: String {
        switch self {
        case .normal: return "Normal"
        case .warning: return "Warning"
        case .critical: return "Critical"
        }
    }
}

struct MemoryStats {
    var total: UInt64 = 0
    var used: UInt64 = 0        // app + wired + compressed (matches Activity Monitor "Memory Used")
    var app: UInt64 = 0
    var wired: UInt64 = 0
    var compressed: UInt64 = 0
    var swapUsed: UInt64 = 0
    var swapTotal: UInt64 = 0
    var pressure: MemoryPressure = .normal

    var usedFraction: Double { total == 0 ? 0 : Double(used) / Double(total) }
    var swapFraction: Double { swapTotal == 0 ? 0 : Double(swapUsed) / Double(swapTotal) }
}

struct StorageStats {
    var total: UInt64
    var available: UInt64
    var used: UInt64 { total > available ? total - available : 0 }
    var usedFraction: Double { total == 0 ? 0 : Double(used) / Double(total) }
}

struct BatteryStats {
    var percent: Int
    var isCharging: Bool
    var onACPower: Bool
    var minutesRemaining: Int?   // to empty when discharging, to full when charging
    var healthPercent: Int?
    var cycleCount: Int?
}

/// Static processor layout, read once.
struct CPUInfo {
    var chip: String
    var performanceCores: Int
    var efficiencyCores: Int

    var totalCores: Int { performanceCores + efficiencyCores }

    var summary: String {
        efficiencyCores > 0
            ? "\(chip) · \(performanceCores)P + \(efficiencyCores)E cores"
            : "\(chip) · \(totalCores) cores"
    }

    /// Apple Silicon lists efficiency cores first, then performance cores.
    func isPerformanceCore(_ index: Int) -> Bool {
        efficiencyCores == 0 || index >= efficiencyCores
    }
}

struct GPUStats {
    var name: String
    var cores: Int?
    var utilization: Double    // 0...100, overall device
    var renderer: Double?
    var tiler: Double?
    var memoryInUse: UInt64?

    var summary: String {
        cores.map { "\(name) · \($0) cores" } ?? name
    }
}

struct NetworkRate {
    var downBytesPerSec: Double
    var upBytesPerSec: Double

    var downMbps: Double { downBytesPerSec * 8 / 1_000_000 }
    var upMbps: Double { upBytesPerSec * 8 / 1_000_000 }
}

struct ProcGroup: Identifiable {
    var id: String
    var name: String
    var bundlePath: String?
    var pids: [Int32]
    var memBytes: UInt64
    var cpuPercent: Double
    var topChild: String
    /// Set for a command-line tree (a process started by an app or a shell, plus its descendants).
    var rootPid: Int32? = nil
    /// Last part of the tree root's working directory, e.g. "SandboxForBrains".
    var folder: String? = nil

    var isApp: Bool { bundlePath != nil }
    var isCLITree: Bool { rootPid != nil }
    /// "claude — SandboxForBrains" for a tree with a known folder, else just the name.
    var displayName: String { folder.map { "\(name) — \($0)" } ?? name }
}

struct Snapshot {
    var date: Date
    var cpu: Double
    var memory: MemoryStats
    var storage: StorageStats?
    var battery: BatteryStats?
    var thermal: ProcessInfo.ThermalState
    var groups: [ProcGroup]
    var network: NetworkRate? = nil
    var coreUsage: [Double] = []
    var gpu: GPUStats? = nil

    var topMemory: ProcGroup? { groups.max { $0.memBytes < $1.memBytes } }
    var topCPU: ProcGroup? { groups.max { $0.cpuPercent < $1.cpuPercent } }
}

struct HistoryPoint: Identifiable {
    var id = UUID()
    var date: Date
    var cpu: Double
    var memory: Double
    var down: Double = 0   // Mbps
    var gpu: Double = 0    // percent
}

/// "12.3 Mbps", "850 Kbps" or "0 bps" for a rate given in megabits per second.
func formatMbps(_ mbps: Double) -> String {
    if mbps >= 100 { return String(format: "%.0f Mbps", mbps) }
    if mbps >= 1 { return String(format: "%.1f Mbps", mbps) }
    let kbps = mbps * 1000
    if kbps >= 1 { return String(format: "%.0f Kbps", kbps) }
    return "0 bps"
}

func formatBytes(_ bytes: UInt64) -> String {
    format(bytes, style: .memory)
}

func formatDisk(_ bytes: UInt64) -> String {
    format(bytes, style: .file)
}

/// One formatter per style, created once (these run dozens of times per popover refresh).
private let memoryFormatter = makeFormatter(.memory)
private let fileFormatter = makeFormatter(.file)

private func makeFormatter(_ style: ByteCountFormatter.CountStyle) -> ByteCountFormatter {
    let formatter = ByteCountFormatter()
    formatter.countStyle = style
    formatter.allowsNonnumericFormatting = false   // "0 KB", not "Zero KB"
    return formatter
}

private func format(_ bytes: UInt64, style: ByteCountFormatter.CountStyle) -> String {
    (style == .memory ? memoryFormatter : fileFormatter).string(fromByteCount: Int64(bytes))
}
