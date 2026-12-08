import Foundation

struct SpeedResult: Equatable {
    var downMbps: Double
    var upMbps: Double
    var latencyMs: Double?        // idle round-trip time
    var responsivenessRPM: Double? // round trips per minute under load (higher is better)
    var date: Date

    /// Apple's own buckets for responsiveness under load.
    var responsivenessLabel: String? {
        guard let rpm = responsivenessRPM else { return nil }
        if rpm >= 1000 { return "High" }
        if rpm >= 300 { return "Medium" }
        return "Low"
    }
}

enum SpeedTestError: Error, Equatable {
    case unavailable
    case failed(String)

    var message: String {
        switch self {
        case .unavailable: return "networkQuality isn't available on this Mac."
        case .failed(let reason): return reason
        }
    }
}

/// Runs Apple's built-in `networkQuality` tool on demand. It saturates the link
/// for up to 20 seconds and transfers roughly 100+ MB, so it never runs automatically.
@MainActor
final class SpeedTest: ObservableObject {
    enum State: Equatable {
        case idle
        case running
        case done(SpeedResult)
        case failed(String)
    }

    @Published private(set) var state: State = .idle

    nonisolated private static let tool = "/usr/bin/networkQuality"
    nonisolated private static let maxRuntimeSeconds = 20

    var isRunning: Bool { state == .running }

    func start() {
        guard !isRunning else { return }
        state = .running
        Task {
            do {
                let data = try await Task.detached(priority: .utility) { try Self.run() }.value
                state = .done(try Self.parse(data))
            } catch let error as SpeedTestError {
                state = .failed(error.message)
            } catch {
                state = .failed("Couldn't read the speed test result.")
            }
        }
    }

    // MARK: - Pure parsing (unit-tested)

    /// Parses `networkQuality -c` JSON. Throughputs arrive in bits per second.
    nonisolated static func parse(_ data: Data, now: Date = Date()) throws -> SpeedResult {
        guard let json = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any] else {
            throw SpeedTestError.failed("Couldn't read the speed test result.")
        }
        if let code = json["error_code"] as? Int, code != 0 {
            let detail = json["error_domain"] as? String ?? "error \(code)"
            throw SpeedTestError.failed("Speed test failed (\(detail)). Check your connection.")
        }
        guard let down = (json["dl_throughput"] as? NSNumber)?.doubleValue,
              let up = (json["ul_throughput"] as? NSNumber)?.doubleValue
        else {
            throw SpeedTestError.failed("The speed test returned no throughput. Are you online?")
        }
        return SpeedResult(
            downMbps: down / 1_000_000,
            upMbps: up / 1_000_000,
            latencyMs: (json["base_rtt"] as? NSNumber)?.doubleValue,
            responsivenessRPM: (json["responsiveness"] as? NSNumber)?.doubleValue,
            date: now
        )
    }

    // MARK: - Process

    nonisolated private static func run() throws -> Data {
        guard FileManager.default.isExecutableFile(atPath: tool) else { throw SpeedTestError.unavailable }

        let process = Process()
        process.executableURL = URL(fileURLWithPath: tool)
        process.arguments = ["-c", "-M", String(maxRuntimeSeconds)]
        let output = Pipe()
        process.standardOutput = output
        process.standardError = FileHandle.nullDevice

        do { try process.run() } catch { throw SpeedTestError.unavailable }
        let data = output.fileHandleForReading.readDataToEndOfFile()
        process.waitUntilExit()

        guard !data.isEmpty else {
            throw SpeedTestError.failed("The speed test produced no output. Are you online?")
        }
        return data
    }
}
