import Foundation
import IOKit
import IOKit.ps

/// Reads system-wide metrics. All calls are cheap syscalls / Mach calls.
final class SystemMetrics: @unchecked Sendable {
    private struct Ticks { var busy: UInt64; var total: UInt64 }
    private var previousTicks: Ticks?

    // MARK: CPU

    /// Total CPU usage (0...100) since the previous call. First call returns 0.
    func cpuUsage() -> Double {
        var size = mach_msg_type_number_t(MemoryLayout<host_cpu_load_info_data_t>.stride / MemoryLayout<integer_t>.stride)
        var info = host_cpu_load_info()
        let kr = withUnsafeMutablePointer(to: &info) {
            $0.withMemoryRebound(to: integer_t.self, capacity: Int(size)) {
                host_statistics(mach_host_self(), HOST_CPU_LOAD_INFO, $0, &size)
            }
        }
        guard kr == KERN_SUCCESS else { return 0 }

        let user = UInt64(info.cpu_ticks.0)
        let system = UInt64(info.cpu_ticks.1)
        let idle = UInt64(info.cpu_ticks.2)
        let nice = UInt64(info.cpu_ticks.3)
        let current = Ticks(busy: user + system + nice, total: user + system + nice + idle)
        defer { previousTicks = current }

        guard let prev = previousTicks, current.total > prev.total else { return 0 }
        let busy = Double(current.busy &- prev.busy)
        let total = Double(current.total &- prev.total)
        return min(100, max(0, busy / total * 100))
    }

    // MARK: Per-core CPU

    private var previousCoreTicks: [[UInt32]]?

    /// Usage (0...100) of each logical core since the previous call. Empty on the first call.
    func perCoreUsage() -> [Double] {
        var cpuCount: natural_t = 0
        var info: processor_info_array_t?
        var infoCount: mach_msg_type_number_t = 0
        guard host_processor_info(mach_host_self(), PROCESSOR_CPU_LOAD_INFO, &cpuCount, &info, &infoCount) == KERN_SUCCESS,
              let info
        else { return [] }
        defer {
            vm_deallocate(mach_task_self_, vm_address_t(bitPattern: info),
                          vm_size_t(infoCount) * vm_size_t(MemoryLayout<integer_t>.stride))
        }

        let states = Int(CPU_STATE_MAX)
        var current: [[UInt32]] = []
        for core in 0..<Int(cpuCount) {
            let base = core * states
            current.append((0..<states).map { UInt32(bitPattern: info[base + $0]) })
        }
        defer { previousCoreTicks = current }

        guard let previous = previousCoreTicks, previous.count == current.count else { return [] }
        return zip(current, previous).map { now, before in
            func delta(_ state: Int32) -> Double { Double(now[Int(state)] &- before[Int(state)]) }
            let busy = delta(CPU_STATE_USER) + delta(CPU_STATE_SYSTEM) + delta(CPU_STATE_NICE)
            let total = busy + delta(CPU_STATE_IDLE)
            return total > 0 ? min(100, busy / total * 100) : 0
        }
    }

    /// Chip name and performance / efficiency core counts (static, read once).
    static func cpuInfo() -> CPUInfo {
        func string(_ name: String) -> String? {
            var size = 0
            guard sysctlbyname(name, nil, &size, nil, 0) == 0, size > 0 else { return nil }
            var buffer = [CChar](repeating: 0, count: size)
            guard sysctlbyname(name, &buffer, &size, nil, 0) == 0 else { return nil }
            return String(cString: buffer)
        }
        func int(_ name: String) -> Int? {
            var value: Int32 = 0
            var size = MemoryLayout<Int32>.size
            return sysctlbyname(name, &value, &size, nil, 0) == 0 ? Int(value) : nil
        }
        let chip = string("machdep.cpu.brand_string") ?? "CPU"
        let performance = int("hw.perflevel0.logicalcpu")
        let efficiency = int("hw.perflevel1.logicalcpu") ?? 0
        let total = int("hw.logicalcpu") ?? ProcessInfo.processInfo.processorCount
        return CPUInfo(chip: chip, performanceCores: performance ?? total, efficiencyCores: performance == nil ? 0 : efficiency)
    }

    // MARK: GPU

    /// GPU utilization from the IOKit accelerator's performance statistics (no sudo needed).
    func gpu() -> GPUStats? {
        var iterator: io_iterator_t = 0
        guard IOServiceGetMatchingServices(kIOMainPortDefault, IOServiceMatching("IOAccelerator"), &iterator) == KERN_SUCCESS
        else { return nil }
        defer { IOObjectRelease(iterator) }

        var best: GPUStats?
        var service = IOIteratorNext(iterator)
        while service != 0 {
            defer { IOObjectRelease(service); service = IOIteratorNext(iterator) }

            var props: Unmanaged<CFMutableDictionary>?
            guard IORegistryEntryCreateCFProperties(service, &props, kCFAllocatorDefault, 0) == KERN_SUCCESS,
                  let dict = props?.takeRetainedValue() as? [String: Any],
                  let perf = dict["PerformanceStatistics"] as? [String: Any]
            else { continue }

            func number(_ key: String) -> Double? { (perf[key] as? NSNumber)?.doubleValue }
            guard let device = number("Device Utilization %") else { continue }

            var name = "GPU"
            if let model = dict["model"] as? String {
                name = model
            } else if let data = dict["model"] as? Data, let text = String(data: data, encoding: .utf8) {
                name = text.trimmingCharacters(in: .controlCharacters)
            }
            let stats = GPUStats(
                name: name,
                cores: (dict["gpu-core-count"] as? NSNumber)?.intValue,
                utilization: min(100, device),
                renderer: number("Renderer Utilization %"),
                tiler: number("Tiler Utilization %"),
                memoryInUse: number("In use system memory").map { UInt64($0) }
            )
            // Prefer the busiest accelerator if a Mac has several GPUs.
            if best == nil || stats.utilization > best!.utilization { best = stats }
        }
        return best
    }

    // MARK: Memory

    func memory() -> MemoryStats {
        var stats = MemoryStats()
        stats.total = ProcessInfo.processInfo.physicalMemory
        let pageSize = UInt64(getpagesize())

        var count = mach_msg_type_number_t(MemoryLayout<vm_statistics64_data_t>.stride / MemoryLayout<integer_t>.stride)
        var vm = vm_statistics64_data_t()
        let kr = withUnsafeMutablePointer(to: &vm) {
            $0.withMemoryRebound(to: integer_t.self, capacity: Int(count)) {
                host_statistics64(mach_host_self(), HOST_VM_INFO64, $0, &count)
            }
        }
        if kr == KERN_SUCCESS {
            let internalPages = UInt64(vm.internal_page_count)
            let purgeable = UInt64(vm.purgeable_count)
            stats.app = (internalPages > purgeable ? internalPages - purgeable : 0) * pageSize
            stats.wired = UInt64(vm.wire_count) * pageSize
            stats.compressed = UInt64(vm.compressor_page_count) * pageSize
            stats.used = stats.app + stats.wired + stats.compressed
        }

        var swap = xsw_usage()
        var swapSize = MemoryLayout<xsw_usage>.size
        if sysctlbyname("vm.swapusage", &swap, &swapSize, nil, 0) == 0 {
            stats.swapUsed = swap.xsu_used
            stats.swapTotal = swap.xsu_total
        }

        var level: Int32 = 1
        var levelSize = MemoryLayout<Int32>.size
        if sysctlbyname("kern.memorystatus_vm_pressure_level", &level, &levelSize, nil, 0) == 0 {
            stats.pressure = MemoryPressure(rawValue: Int(level)) ?? .normal
        }
        return stats
    }

    // MARK: Storage

    func storage() -> StorageStats? {
        let url = URL(fileURLWithPath: "/")
        guard let values = try? url.resourceValues(forKeys: [
            .volumeTotalCapacityKey,
            .volumeAvailableCapacityForImportantUsageKey,
        ]),
            let total = values.volumeTotalCapacity,
            let available = values.volumeAvailableCapacityForImportantUsage
        else { return nil }
        return StorageStats(total: UInt64(total), available: UInt64(max(0, available)))
    }

    // MARK: Battery

    func battery() -> BatteryStats? {
        guard let snapshot = IOPSCopyPowerSourcesInfo()?.takeRetainedValue(),
              let sources = IOPSCopyPowerSourcesList(snapshot)?.takeRetainedValue() as? [CFTypeRef]
        else { return nil }

        for source in sources {
            guard let desc = IOPSGetPowerSourceDescription(snapshot, source)?.takeUnretainedValue() as? [String: Any],
                  desc["Type"] as? String == "InternalBattery"
            else { continue }

            let percent = desc["Current Capacity"] as? Int ?? 0
            let charging = desc["Is Charging"] as? Bool ?? false
            let onAC = (desc["Power Source State"] as? String) == "AC Power"
            let key = charging ? "Time to Full Charge" : "Time to Empty"
            var minutes = desc[key] as? Int
            if let m = minutes, m < 0 { minutes = nil }

            let extra = batteryRegistry()
            return BatteryStats(
                percent: percent,
                isCharging: charging,
                onACPower: onAC,
                minutesRemaining: minutes,
                healthPercent: extra.health,
                cycleCount: extra.cycles
            )
        }
        return nil
    }

    private func batteryRegistry() -> (health: Int?, cycles: Int?) {
        let service = IOServiceGetMatchingService(kIOMainPortDefault, IOServiceMatching("AppleSmartBattery"))
        guard service != 0 else { return (nil, nil) }
        defer { IOObjectRelease(service) }

        var props: Unmanaged<CFMutableDictionary>?
        guard IORegistryEntryCreateCFProperties(service, &props, kCFAllocatorDefault, 0) == KERN_SUCCESS,
              let dict = props?.takeRetainedValue() as? [String: Any]
        else { return (nil, nil) }

        let cycles = dict["CycleCount"] as? Int
        var health: Int?
        if let design = dict["DesignCapacity"] as? Int, design > 0,
           let raw = (dict["AppleRawMaxCapacity"] as? Int) ?? (dict["NominalChargeCapacity"] as? Int), raw > 0
        {
            health = min(100, Int((Double(raw) / Double(design) * 100).rounded()))
        }
        return (health, cycles)
    }
}
