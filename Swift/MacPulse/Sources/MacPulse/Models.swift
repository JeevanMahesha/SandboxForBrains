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

struct ProcGroup: Identifiable {
    var id: String
    var name: String
    var bundlePath: String?
    var pids: [Int32]
    var memBytes: UInt64
    var cpuPercent: Double
    var topChild: String

    var isApp: Bool { bundlePath != nil }
}

struct Snapshot {
    var date: Date
    var cpu: Double
    var memory: MemoryStats
    var storage: StorageStats?
    var battery: BatteryStats?
    var thermal: ProcessInfo.ThermalState
    var groups: [ProcGroup]

    var topMemory: ProcGroup? { groups.max { $0.memBytes < $1.memBytes } }
    var topCPU: ProcGroup? { groups.max { $0.cpuPercent < $1.cpuPercent } }
}

struct HistoryPoint: Identifiable {
    var id = UUID()
    var date: Date
    var cpu: Double
    var memory: Double
}

func formatBytes(_ bytes: UInt64) -> String {
    ByteCountFormatter.string(fromByteCount: Int64(bytes), countStyle: .memory)
}

func formatDisk(_ bytes: UInt64) -> String {
    ByteCountFormatter.string(fromByteCount: Int64(bytes), countStyle: .file)
}
