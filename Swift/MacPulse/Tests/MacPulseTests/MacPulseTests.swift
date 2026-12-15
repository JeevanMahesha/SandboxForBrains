import Foundation
import XCTest
@testable import MacPulse

final class GroupingTests: XCTestCase {
    func test_extractsOutermostBundle() {
        let path = "/Applications/Cursor.app/Contents/Frameworks/Cursor Helper.app/Contents/MacOS/Cursor Helper"
        XCTAssertTrue(ProcessGrouping.bundlePath(fromExecutable: path) == "/Applications/Cursor.app")
        XCTAssertTrue(ProcessGrouping.bundlePath(fromExecutable: "/usr/bin/node") == nil)
    }

    func test_groupsHelpersAndChildrenUnderTheirApp() {
        let procs = [
            RawProcess(pid: 10, ppid: 1, name: "Cursor", path: "/Applications/Cursor.app/Contents/MacOS/Cursor", memBytes: 100, cpuPercent: 5),
            RawProcess(pid: 11, ppid: 10, name: "Cursor Helper", path: "/Applications/Cursor.app/Contents/Frameworks/Cursor Helper.app/Contents/MacOS/Cursor Helper", memBytes: 300, cpuPercent: 10),
            RawProcess(pid: 12, ppid: 11, name: "node", path: "/usr/local/bin/node", memBytes: 600, cpuPercent: 20),
            RawProcess(pid: 20, ppid: 1, name: "mds", path: "/System/Library/Frameworks/CoreServices.framework/mds", memBytes: 50, cpuPercent: 1),
        ]
        let groups = ProcessGrouping.group(procs)
        let cursor = groups.first { $0.name == "Cursor" }
        XCTAssertTrue(cursor?.pids.count == 3)
        XCTAssertTrue(cursor?.memBytes == 1000)
        XCTAssertTrue(cursor?.cpuPercent == 35)
        XCTAssertTrue(cursor?.topChild == "node")
        XCTAssertTrue(groups.contains { $0.name == "mds" && $0.bundlePath == nil })
        XCTAssertTrue(groups.count == 2)
    }

    func test_survivesParentCycles() {
        let procs = [
            RawProcess(pid: 5, ppid: 6, name: "a", path: "/bin/a", memBytes: 1, cpuPercent: 0),
            RawProcess(pid: 6, ppid: 5, name: "b", path: "/bin/b", memBytes: 1, cpuPercent: 0),
        ]
        XCTAssertTrue(ProcessGrouping.group(procs).count == 2)
    }
}

final class AlertRuleTests: XCTestCase {
    private func snapshot(cpu: Double = 10, gpu: Double? = nil, memUsedPercent: Double = 50,
                          pressure: MemoryPressure = .normal,
                          swapUsed: UInt64 = 0, swapTotal: UInt64 = 0,
                          storageUsedPercent: Double = 50, batteryPercent: Int = 80, onAC: Bool = false,
                          at date: Date = Date()) -> Snapshot {
        var mem = MemoryStats()
        mem.total = 16 << 30
        mem.used = UInt64(Double(mem.total) * memUsedPercent / 100)
        mem.pressure = pressure
        mem.swapUsed = swapUsed
        mem.swapTotal = swapTotal
        let total: UInt64 = 200_000_000_000
        let available = UInt64(Double(total) * (1 - storageUsedPercent / 100))
        let group = ProcGroup(id: "x", name: "Hog", bundlePath: nil, pids: [1], memBytes: 5 << 30, cpuPercent: 150, topChild: "hog")
        return Snapshot(
            date: date, cpu: cpu, memory: mem,
            storage: StorageStats(total: total, available: available),
            battery: BatteryStats(percent: batteryPercent, isCharging: false, onACPower: onAC, minutesRemaining: nil, healthPercent: nil, cycleCount: nil),
            thermal: .nominal, groups: [group],
            gpu: gpu.map { GPUStats(name: "GPU", cores: 8, utilization: $0, renderer: nil, tiler: nil, memoryInUse: nil) }
        )
    }

    private func ids(_ alerts: [PulseAlert]) -> Set<String> { Set(alerts.map(\.id)) }

    func test_quietWhenHealthy() {
        var rules = AlertRules()
        XCTAssertTrue(rules.evaluate(snapshot()).isEmpty)
    }

    func test_criticalPressureNamesTheHog() {
        var rules = AlertRules()
        let alerts = rules.evaluate(snapshot(pressure: .critical))
        XCTAssertTrue(alerts.first?.id == "memory-pressure")
        XCTAssertTrue(alerts.first?.body.contains("Hog") == true)
    }

    func test_cpuMustBeSustainedThenFiresOnce() {
        var rules = AlertRules()
        let t0 = Date()
        XCTAssertTrue(rules.evaluate(snapshot(cpu: 90, at: t0)).isEmpty)                                       // just crossed
        XCTAssertTrue(ids(rules.evaluate(snapshot(cpu: 90, at: t0.addingTimeInterval(31)))) == ["cpu"])        // sustained 30 s
        XCTAssertTrue(rules.evaluate(snapshot(cpu: 95, at: t0.addingTimeInterval(60))).isEmpty)                // no repeat while high
    }

    func test_belowThresholdNeverFires() {
        var rules = AlertRules()
        let t0 = Date()
        XCTAssertTrue(rules.evaluate(snapshot(cpu: 84, at: t0)).isEmpty)
        XCTAssertTrue(rules.evaluate(snapshot(cpu: 84, at: t0.addingTimeInterval(120))).isEmpty)
    }

    func test_rearmsOnlyBelowEighty() {
        var rules = AlertRules()
        let t0 = Date()
        _ = rules.evaluate(snapshot(cpu: 90, at: t0))
        XCTAssertTrue(ids(rules.evaluate(snapshot(cpu: 90, at: t0.addingTimeInterval(31)))) == ["cpu"])
        // Dips into the 80-85 band: still armed-off, no new alert when it rises again.
        _ = rules.evaluate(snapshot(cpu: 82, at: t0.addingTimeInterval(40)))
        XCTAssertTrue(rules.evaluate(snapshot(cpu: 90, at: t0.addingTimeInterval(100))).isEmpty)
        // Recovers below 80, then a fresh sustained crossing alerts again.
        _ = rules.evaluate(snapshot(cpu: 50, at: t0.addingTimeInterval(110)))
        _ = rules.evaluate(snapshot(cpu: 90, at: t0.addingTimeInterval(120)))
        XCTAssertTrue(ids(rules.evaluate(snapshot(cpu: 90, at: t0.addingTimeInterval(151)))) == ["cpu"])
    }

    func test_dipIntoBandRestartsSustainTimer() {
        var rules = AlertRules()
        let t0 = Date()
        _ = rules.evaluate(snapshot(cpu: 90, at: t0))
        _ = rules.evaluate(snapshot(cpu: 82, at: t0.addingTimeInterval(15)))                          // run broken
        XCTAssertTrue(rules.evaluate(snapshot(cpu: 86, at: t0.addingTimeInterval(31))).isEmpty)       // new run only just began
        XCTAssertTrue(ids(rules.evaluate(snapshot(cpu: 86, at: t0.addingTimeInterval(62)))) == ["cpu"]) // 31 s into the new run
    }

    func test_spikeThenBandNeverAlerts() {
        var rules = AlertRules()
        let t0 = Date()
        _ = rules.evaluate(snapshot(cpu: 90, at: t0))                                                  // one spike
        for step in [10.0, 31, 60, 120] {                                                              // then 80-84% for minutes
            XCTAssertTrue(rules.evaluate(snapshot(cpu: 82, at: t0.addingTimeInterval(step))).isEmpty)
        }
    }

    func test_longTimeInBandThenOneSpikeDoesNotAlert() {
        var rules = AlertRules()
        let t0 = Date()
        _ = rules.evaluate(snapshot(cpu: 90, at: t0))
        _ = rules.evaluate(snapshot(cpu: 82, at: t0.addingTimeInterval(10)))
        XCTAssertTrue(rules.evaluate(snapshot(cpu: 86, at: t0.addingTimeInterval(600))).isEmpty)
    }

    func test_storageDoesNotRemindWhileInBand() {
        var rules = AlertRules()
        let t0 = Date()
        XCTAssertTrue(ids(rules.evaluate(snapshot(storageUsedPercent: 90, at: t0))) == ["storage"])
        XCTAssertTrue(rules.evaluate(snapshot(storageUsedPercent: 82, at: t0.addingTimeInterval(25 * 3600))).isEmpty)
    }

    func test_swapReArmsOnlyWhenItEmptiesNotWhenTheFileGrows() {
        var rules = AlertRules()
        XCTAssertTrue(ids(rules.evaluate(snapshot(swapUsed: 18 << 29, swapTotal: 2 << 30))) == ["swap"])   // 9 of 10 GB-ish: 90%
        XCTAssertTrue(rules.evaluate(snapshot(swapUsed: 18 << 29, swapTotal: 3 << 30)).isEmpty)           // file grew: 60%, no re-arm
        XCTAssertTrue(rules.evaluate(snapshot(swapUsed: 27 << 29, swapTotal: 3 << 30)).isEmpty)           // 90% again: still the same episode
        _ = rules.evaluate(snapshot(swapUsed: 0, swapTotal: 3 << 30))                                     // swap emptied
        XCTAssertTrue(ids(rules.evaluate(snapshot(swapUsed: 8 << 30, swapTotal: 9 << 30))) == ["swap"])   // new episode
    }

    func test_significantSwapPercentMatchesTheAlertCondition() {
        var m = MemoryStats()
        m.swapUsed = 900 << 20; m.swapTotal = 1 << 30
        XCTAssertTrue(m.significantSwapPercent == 0)                      // tiny swap never shows red or alerts
        m.swapUsed = 8 << 30; m.swapTotal = 9 << 30
        XCTAssertTrue(m.significantSwapPercent >= Threshold.alert)
    }

    func test_trackedAlertsAreNotSuppressedByEngineCooldown() {
        let now = Date()
        let cpu = PulseAlert(id: "cpu", title: "t", body: "b")                // cooldown nil: the rule already limits it
        XCTAssertTrue(AlertEngine.shouldDeliver(cpu, lastDelivered: now.addingTimeInterval(-60), now: now))
    }

    func test_levelAlertsKeepTheirTenMinuteCooldown() {
        var rules = AlertRules()
        let alerts = rules.evaluate(snapshot(pressure: .critical))
        let pressure = alerts.first { $0.id == "memory-pressure" }
        XCTAssertTrue(pressure?.cooldown == 600)
        let now = Date()
        XCTAssertTrue(pressure.map { AlertEngine.shouldDeliver($0, lastDelivered: nil, now: now) } == true)
        XCTAssertTrue(pressure.map { AlertEngine.shouldDeliver($0, lastDelivered: now.addingTimeInterval(-60), now: now) } == false)
        XCTAssertTrue(pressure.map { AlertEngine.shouldDeliver($0, lastDelivered: now.addingTimeInterval(-601), now: now) } == true)
    }

    func test_newCrossingAfterRecoveryIsStillDeliveredWithin10Minutes() {
        var rules = AlertRules()
        let t0 = Date()
        _ = rules.evaluate(snapshot(cpu: 90, at: t0))
        let first = rules.evaluate(snapshot(cpu: 90, at: t0.addingTimeInterval(31)))
        _ = rules.evaluate(snapshot(cpu: 70, at: t0.addingTimeInterval(60)))                           // recovered
        _ = rules.evaluate(snapshot(cpu: 90, at: t0.addingTimeInterval(70)))
        let second = rules.evaluate(snapshot(cpu: 90, at: t0.addingTimeInterval(101)))                 // < 600 s after the first
        XCTAssertTrue(ids(first) == ["cpu"] && ids(second) == ["cpu"])
        let delivered = second.filter { AlertEngine.shouldDeliver($0, lastDelivered: t0.addingTimeInterval(31), now: t0.addingTimeInterval(101)) }
        XCTAssertTrue(ids(delivered) == ["cpu"])                                                        // engine must not swallow it
    }

    func test_gpuAndMemoryUseTheSameRule() {
        var rules = AlertRules()
        let t0 = Date()
        _ = rules.evaluate(snapshot(gpu: 90, memUsedPercent: 90, at: t0))
        let alerts = rules.evaluate(snapshot(gpu: 90, memUsedPercent: 90, at: t0.addingTimeInterval(31)))
        XCTAssertTrue(ids(alerts) == ["gpu", "memory"])
        XCTAssertTrue(alerts.first { $0.id == "memory" }?.body.contains("Hog") == true)
        XCTAssertTrue(rules.evaluate(snapshot(gpu: nil)).isEmpty)                  // no GPU stats: nothing to alert
    }

    func test_swapNeedsBothPercentAndSizeAndFiresImmediately() {
        var rules = AlertRules()
        XCTAssertTrue(rules.evaluate(snapshot(swapUsed: 900 << 20, swapTotal: 1 << 30)).isEmpty)          // 88% but tiny
        XCTAssertTrue(ids(rules.evaluate(snapshot(swapUsed: 8 << 30, swapTotal: 9 << 30))) == ["swap"])   // 89% and 8 GB
    }

    func test_storageFiresImmediatelyThenRemindsDaily() {
        var rules = AlertRules()
        let t0 = Date()
        XCTAssertTrue(ids(rules.evaluate(snapshot(storageUsedPercent: 93, at: t0))) == ["storage"])
        XCTAssertTrue(rules.evaluate(snapshot(storageUsedPercent: 93, at: t0.addingTimeInterval(3600))).isEmpty)
        XCTAssertTrue(ids(rules.evaluate(snapshot(storageUsedPercent: 93, at: t0.addingTimeInterval(24 * 3600 + 1))))
                      == ["storage"])
        // Freed space below 80% re-arms it.
        _ = rules.evaluate(snapshot(storageUsedPercent: 70, at: t0.addingTimeInterval(25 * 3600)))
        XCTAssertTrue(ids(rules.evaluate(snapshot(storageUsedPercent: 90, at: t0.addingTimeInterval(26 * 3600)))) == ["storage"])
    }

    func test_batteryMeansEightyFivePercentDrainedAndUnplugged() {
        var rules = AlertRules()
        XCTAssertTrue(rules.evaluate(snapshot(batteryPercent: 20)).isEmpty)                    // 80% drained
        XCTAssertTrue(ids(rules.evaluate(snapshot(batteryPercent: 15))) == ["battery"])        // 85% drained
        XCTAssertTrue(rules.evaluate(snapshot(batteryPercent: 10)).isEmpty)                    // already alerted
        var plugged = AlertRules()
        XCTAssertTrue(plugged.evaluate(snapshot(batteryPercent: 5, onAC: true)).isEmpty)       // on AC never alerts
    }

    func test_thresholdLevelsAreOrdered() {
        XCTAssertTrue(Threshold.warn < Threshold.alert && Threshold.rearm < Threshold.alert)
    }
}

final class SpeedTestParsingTests: XCTestCase {
    private func data(_ json: String) -> Data { Data(json.utf8) }

    func test_parsesThroughputToMbps() {
        let json = #"{"dl_throughput": 71639424, "ul_throughput": 52989304, "base_rtt": 80.7, "responsiveness": 223.3}"#
        let r = try? SpeedTest.parse(data(json))
        XCTAssertTrue(r != nil)
        XCTAssertTrue(abs((r?.downMbps ?? 0) - 71.639424) < 0.0001)
        XCTAssertTrue(abs((r?.upMbps ?? 0) - 52.989304) < 0.0001)
        XCTAssertTrue(r?.latencyMs == 80.7)
        XCTAssertTrue(r?.responsivenessLabel == "Low")
    }

    func test_optionalFieldsMayBeMissing() {
        let r = try? SpeedTest.parse(data(#"{"dl_throughput": 1000000, "ul_throughput": 2000000}"#))
        XCTAssertTrue(r?.latencyMs == nil)
        XCTAssertTrue(r?.responsivenessLabel == nil)
    }

    func test_rejectsGarbageAndMissingThroughput() {
        XCTAssertTrue((try? SpeedTest.parse(data("not json"))) == nil)
        XCTAssertTrue((try? SpeedTest.parse(data("{}"))) == nil)
    }

    func test_reportsToolErrors() {
        do {
            _ = try SpeedTest.parse(data(#"{"error_code": 6, "error_domain": "NSURLErrorDomain"}"#))
            XCTAssertTrue(false)
        } catch let error as SpeedTestError {
            XCTAssertTrue(error.message.contains("NSURLErrorDomain"))
        } catch { XCTAssertTrue(false) }
    }

    func test_responsivenessBuckets() {
        func label(_ rpm: Double) -> String? {
            SpeedResult(downMbps: 1, upMbps: 1, latencyMs: nil, responsivenessRPM: rpm, date: Date()).responsivenessLabel
        }
        XCTAssertTrue(label(100) == "Low")
        XCTAssertTrue(label(500) == "Medium")
        XCTAssertTrue(label(1500) == "High")
    }

    func test_formatMbps() {
        XCTAssertTrue(formatMbps(250.4) == "250 Mbps")
        XCTAssertTrue(formatMbps(12.34) == "12.3 Mbps")
        XCTAssertTrue(formatMbps(0.85) == "850 Kbps")
        XCTAssertTrue(formatMbps(0) == "0 bps")
    }
}
