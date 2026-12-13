import Darwin
import Foundation

/// Live network throughput, derived from per-interface byte counters.
/// Free to read (no traffic is generated), so it can run on every sample.
final class NetworkMetrics: @unchecked Sendable {
    private var lastIn: [String: UInt32] = [:]
    private var lastOut: [String: UInt32] = [:]
    private var lastTime: TimeInterval?

    /// Interfaces that carry real traffic: Wi-Fi / Ethernet / Thunderbolt (`en*`) and cellular.
    /// Tunnels (`utun*`), AirDrop (`awdl*`) and loopback are skipped to avoid double counting.
    static func isPhysical(_ name: String) -> Bool {
        name.hasPrefix("en") || name.hasPrefix("pdp_ip")
    }

    /// Download / upload rate since the previous call, or nil on the first call.
    func rate() -> NetworkRate? {
        var head: UnsafeMutablePointer<ifaddrs>?
        guard getifaddrs(&head) == 0, let first = head else { return nil }
        defer { freeifaddrs(head) }

        var seenIn: [String: UInt32] = [:]
        var seenOut: [String: UInt32] = [:]
        var deltaIn: UInt64 = 0
        var deltaOut: UInt64 = 0

        var cursor: UnsafeMutablePointer<ifaddrs>? = first
        while let ifa = cursor {
            defer { cursor = ifa.pointee.ifa_next }
            guard let addr = ifa.pointee.ifa_addr,
                  Int32(addr.pointee.sa_family) == AF_LINK,
                  let raw = ifa.pointee.ifa_data
            else { continue }

            let name = String(cString: ifa.pointee.ifa_name)
            let flags = Int32(bitPattern: ifa.pointee.ifa_flags)
            guard Self.isPhysical(name), flags & IFF_UP != 0, flags & IFF_RUNNING != 0 else { continue }

            let data = raw.assumingMemoryBound(to: if_data.self).pointee
            let bytesIn = data.ifi_ibytes
            let bytesOut = data.ifi_obytes
            seenIn[name] = bytesIn
            seenOut[name] = bytesOut

            // Counters are 32-bit and wrap; wrapping subtraction handles that.
            if let previousIn = lastIn[name], let previousOut = lastOut[name] {
                deltaIn += UInt64(bytesIn &- previousIn)
                deltaOut += UInt64(bytesOut &- previousOut)
            }
        }

        let now = ProcessInfo.processInfo.systemUptime
        defer {
            lastIn = seenIn
            lastOut = seenOut
            lastTime = now
        }
        guard let before = lastTime, now > before else { return nil }
        let seconds = now - before
        return NetworkRate(downBytesPerSec: Double(deltaIn) / seconds,
                           upBytesPerSec: Double(deltaOut) / seconds)
    }
}
