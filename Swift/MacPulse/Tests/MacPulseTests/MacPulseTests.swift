import Foundation
import Testing
@testable import MacPulse

struct GroupingTests {
    @Test func test_extractsOutermostBundle() {
        let path = "/Applications/Cursor.app/Contents/Frameworks/Cursor Helper.app/Contents/MacOS/Cursor Helper"
        #expect(ProcessGrouping.bundlePath(fromExecutable: path) == "/Applications/Cursor.app")
        #expect(ProcessGrouping.bundlePath(fromExecutable: "/usr/bin/node") == nil)
    }

    @Test func test_groupsHelpersUnderTheirApp() {
        let procs = [
            RawProcess(pid: 10, ppid: 1, name: "Cursor", path: "/Applications/Cursor.app/Contents/MacOS/Cursor", memBytes: 100, cpuPercent: 5),
            RawProcess(pid: 11, ppid: 10, name: "Cursor Helper", path: "/Applications/Cursor.app/Contents/Frameworks/Cursor Helper.app/Contents/MacOS/Cursor Helper", memBytes: 300, cpuPercent: 10),
            RawProcess(pid: 20, ppid: 1, name: "mds", path: "/System/Library/Frameworks/CoreServices.framework/mds", memBytes: 50, cpuPercent: 1),
        ]
        let groups = ProcessGrouping.group(procs)
        let cursor = groups.first { $0.name == "Cursor" }
        #expect(cursor?.pids.count == 2)
        #expect(cursor?.memBytes == 400)
        #expect(cursor?.cpuPercent == 15)
        #expect(cursor?.topChild == "Cursor Helper")
        #expect(groups.contains { $0.name == "mds" && $0.bundlePath == nil && $0.rootPid == nil })
        #expect(groups.count == 2)
    }

    // Code.app -> Code Helper -> claude -> node, node; Terminal.app -> login -> zsh -> claude -> node
    private var agentTrees: [RawProcess] {
        [
            RawProcess(pid: 10, ppid: 1, name: "Code", path: "/Applications/Visual Studio Code.app/Contents/MacOS/Code", memBytes: 100, cpuPercent: 1),
            RawProcess(pid: 11, ppid: 10, name: "Code Helper", path: "/Applications/Visual Studio Code.app/Contents/Frameworks/Code Helper.app/Contents/MacOS/Code Helper", memBytes: 200, cpuPercent: 1),
            RawProcess(pid: 12, ppid: 11, name: "claude", path: "/Users/me/.local/bin/claude", memBytes: 500, cpuPercent: 10),
            RawProcess(pid: 13, ppid: 12, name: "node", path: "/opt/homebrew/bin/node", memBytes: 2000, cpuPercent: 30),
            RawProcess(pid: 14, ppid: 13, name: "node", path: "/opt/homebrew/bin/node", memBytes: 1000, cpuPercent: 20),
            RawProcess(pid: 20, ppid: 1, name: "Terminal", path: "/System/Applications/Utilities/Terminal.app/Contents/MacOS/Terminal", memBytes: 80, cpuPercent: 1),
            RawProcess(pid: 21, ppid: 20, name: "login", path: "/usr/bin/login", memBytes: 5, cpuPercent: 0),
            RawProcess(pid: 22, ppid: 21, name: "-zsh", path: "/bin/zsh", memBytes: 5, cpuPercent: 0),
            RawProcess(pid: 23, ppid: 22, name: "claude", path: "/Users/me/.local/bin/claude", memBytes: 700, cpuPercent: 5),
            RawProcess(pid: 24, ppid: 23, name: "node", path: "/opt/homebrew/bin/node", memBytes: 300, cpuPercent: 5),
        ]
    }

    @Test func test_cliTreeStartedByAnAppIsItsOwnGroup() {
        let groups = ProcessGrouping.group(agentTrees)
        let tree = groups.first { $0.rootPid == 12 }
        #expect(tree?.name == "claude")
        #expect(Set(tree?.pids ?? []) == [12, 13, 14])
        #expect(tree?.memBytes == 3500)
        #expect(tree?.topChild == "node")
        #expect(tree?.bundlePath == nil)
        #expect(tree?.isCLITree == true)
        let code = groups.first { $0.name == "Visual Studio Code" }
        #expect(Set(code?.pids ?? []) == [10, 11])                     // the agent's memory no longer hides in Code
    }

    @Test func test_cliTreeStartedFromAShellIsItsOwnGroupAndShellsStayWithTheirApp() {
        let groups = ProcessGrouping.group(agentTrees)
        let tree = groups.first { $0.rootPid == 23 }
        #expect(Set(tree?.pids ?? []) == [23, 24])
        let terminal = groups.first { $0.name == "Terminal" }
        #expect(Set(terminal?.pids ?? []) == [20, 21, 22])             // login and zsh stay with Terminal
        #expect(groups.count == 4)
    }

    @Test func test_twoTreesWithTheSameNameStaySeparate() {
        let trees = ProcessGrouping.group(agentTrees).filter { $0.name == "claude" }
        #expect(trees.count == 2)
        #expect(Set(trees.map(\.id)).count == 2)
    }

    @Test func test_daemonsWithoutAnAppStillGroupByName() {
        let procs = [
            RawProcess(pid: 30, ppid: 1, name: "mdworker_shared", path: "/System/Library/mdworker_shared", memBytes: 10, cpuPercent: 0),
            RawProcess(pid: 31, ppid: 1, name: "mdworker_shared", path: "/System/Library/mdworker_shared", memBytes: 10, cpuPercent: 0),
        ]
        let groups = ProcessGrouping.group(procs)
        #expect(groups.count == 1)
        #expect(groups.first?.rootPid == nil)
    }

    @Test func test_folderNameFromWorkingDirectory() {
        #expect(ProcessGrouping.folderName("/Users/me/WorkSpace/SandboxForBrains", home: "/Users/me") == "SandboxForBrains")
        #expect(ProcessGrouping.folderName("/Users/me", home: "/Users/me") == "~")
        #expect(ProcessGrouping.folderName("/", home: "/Users/me") == nil)
        #expect(ProcessGrouping.folderName("", home: "/Users/me") == nil)
    }

    @Test func test_displayNameIncludesTheFolder() {
        var g = ProcGroup(id: "tree:12", name: "claude", bundlePath: nil, pids: [12], memBytes: 1, cpuPercent: 0, topChild: "claude")
        #expect(g.displayName == "claude")
        g.folder = "SandboxForBrains"
        #expect(g.displayName == "claude — SandboxForBrains")
    }

    @Test func test_survivesParentCycles() {
        let procs = [
            RawProcess(pid: 5, ppid: 6, name: "a", path: "/bin/a", memBytes: 1, cpuPercent: 0),
            RawProcess(pid: 6, ppid: 5, name: "b", path: "/bin/b", memBytes: 1, cpuPercent: 0),
        ]
        #expect(ProcessGrouping.group(procs).count == 2)
    }
}

struct AlertRuleTests {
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

    @Test func test_quietWhenHealthy() {
        var rules = AlertRules()
        #expect(rules.evaluate(snapshot()).isEmpty)
    }

    @Test func test_cpuMustBeSustainedThenFiresOnce() {
        var rules = AlertRules()
        let t0 = Date()
        #expect(rules.evaluate(snapshot(cpu: 90, at: t0)).isEmpty)                                       // just crossed
        #expect(ids(rules.evaluate(snapshot(cpu: 90, at: t0.addingTimeInterval(31)))) == ["cpu"])        // sustained 30 s
        #expect(rules.evaluate(snapshot(cpu: 95, at: t0.addingTimeInterval(60))).isEmpty)                // no repeat while high
    }

    @Test func test_belowThresholdNeverFires() {
        var rules = AlertRules()
        let t0 = Date()
        #expect(rules.evaluate(snapshot(cpu: 84, at: t0)).isEmpty)
        #expect(rules.evaluate(snapshot(cpu: 84, at: t0.addingTimeInterval(120))).isEmpty)
    }

    @Test func test_rearmsOnlyBelowEighty() {
        var rules = AlertRules()
        let t0 = Date()
        _ = rules.evaluate(snapshot(cpu: 90, at: t0))
        #expect(ids(rules.evaluate(snapshot(cpu: 90, at: t0.addingTimeInterval(31)))) == ["cpu"])
        // Dips into the 80-85 band: still armed-off, no new alert when it rises again.
        _ = rules.evaluate(snapshot(cpu: 82, at: t0.addingTimeInterval(40)))
        #expect(rules.evaluate(snapshot(cpu: 90, at: t0.addingTimeInterval(100))).isEmpty)
        // Recovers below 80, then a fresh sustained crossing alerts again.
        _ = rules.evaluate(snapshot(cpu: 50, at: t0.addingTimeInterval(110)))
        _ = rules.evaluate(snapshot(cpu: 90, at: t0.addingTimeInterval(120)))
        #expect(ids(rules.evaluate(snapshot(cpu: 90, at: t0.addingTimeInterval(151)))) == ["cpu"])
    }

    @Test func test_dipIntoBandRestartsSustainTimer() {
        var rules = AlertRules()
        let t0 = Date()
        _ = rules.evaluate(snapshot(cpu: 90, at: t0))
        _ = rules.evaluate(snapshot(cpu: 82, at: t0.addingTimeInterval(15)))                          // run broken
        #expect(rules.evaluate(snapshot(cpu: 86, at: t0.addingTimeInterval(31))).isEmpty)       // new run only just began
        #expect(ids(rules.evaluate(snapshot(cpu: 86, at: t0.addingTimeInterval(62)))) == ["cpu"]) // 31 s into the new run
    }

    @Test func test_spikeThenBandNeverAlerts() {
        var rules = AlertRules()
        let t0 = Date()
        _ = rules.evaluate(snapshot(cpu: 90, at: t0))                                                  // one spike
        for step in [10.0, 31, 60, 120] {                                                              // then 80-84% for minutes
            #expect(rules.evaluate(snapshot(cpu: 82, at: t0.addingTimeInterval(step))).isEmpty)
        }
    }

    @Test func test_longTimeInBandThenOneSpikeDoesNotAlert() {
        var rules = AlertRules()
        let t0 = Date()
        _ = rules.evaluate(snapshot(cpu: 90, at: t0))
        _ = rules.evaluate(snapshot(cpu: 82, at: t0.addingTimeInterval(10)))
        #expect(rules.evaluate(snapshot(cpu: 86, at: t0.addingTimeInterval(600))).isEmpty)
    }

    @Test func test_storageDoesNotRemindWhileInBand() {
        var rules = AlertRules()
        let t0 = Date()
        #expect(ids(rules.evaluate(snapshot(storageUsedPercent: 90, at: t0))) == ["storage"])
        #expect(rules.evaluate(snapshot(storageUsedPercent: 82, at: t0.addingTimeInterval(25 * 3600))).isEmpty)
    }

    @Test func test_significantSwapPercentMatchesTheAlertCondition() {
        var m = MemoryStats()
        m.swapUsed = 900 << 20; m.swapTotal = 1 << 30
        #expect(m.significantSwapPercent == 0)                      // tiny swap never shows red or alerts
        m.swapUsed = 8 << 30; m.swapTotal = 9 << 30
        #expect(m.significantSwapPercent >= Threshold.alert)
    }

    @Test func test_trackedAlertsAreNotSuppressedByEngineCooldown() {
        let now = Date()
        let cpu = PulseAlert(id: "cpu", title: "t", body: "b")                // cooldown nil: the rule already limits it
        #expect(AlertEngine.shouldDeliver(cpu, lastDelivered: now.addingTimeInterval(-60), now: now))
    }

    @Test func test_thermalKeepsItsTenMinuteCooldown() {
        var rules = AlertRules()
        var s = snapshot()
        s.thermal = .serious
        let thermal = rules.evaluate(s).first { $0.id == "thermal" }
        #expect(thermal?.cooldown == 600)
        let now = Date()
        #expect(thermal.map { AlertEngine.shouldDeliver($0, lastDelivered: now.addingTimeInterval(-60), now: now) } == false)
        #expect(thermal.map { AlertEngine.shouldDeliver($0, lastDelivered: now.addingTimeInterval(-601), now: now) } == true)
    }

    @Test func test_swapAndCriticalPressureAreLeftToFreezeRisk() {
        var rules = AlertRules()
        #expect(rules.evaluate(snapshot(pressure: .critical, swapUsed: 8 << 30, swapTotal: 9 << 30)).isEmpty)
    }

    @Test func test_newCrossingAfterRecoveryIsStillDeliveredWithin10Minutes() {
        var rules = AlertRules()
        let t0 = Date()
        _ = rules.evaluate(snapshot(cpu: 90, at: t0))
        let first = rules.evaluate(snapshot(cpu: 90, at: t0.addingTimeInterval(31)))
        _ = rules.evaluate(snapshot(cpu: 70, at: t0.addingTimeInterval(60)))                           // recovered
        _ = rules.evaluate(snapshot(cpu: 90, at: t0.addingTimeInterval(70)))
        let second = rules.evaluate(snapshot(cpu: 90, at: t0.addingTimeInterval(101)))                 // < 600 s after the first
        #expect(ids(first) == ["cpu"] && ids(second) == ["cpu"])
        let delivered = second.filter { AlertEngine.shouldDeliver($0, lastDelivered: t0.addingTimeInterval(31), now: t0.addingTimeInterval(101)) }
        #expect(ids(delivered) == ["cpu"])                                                        // engine must not swallow it
    }

    @Test func test_gpuAndMemoryUseTheSameRule() {
        var rules = AlertRules()
        let t0 = Date()
        _ = rules.evaluate(snapshot(gpu: 90, memUsedPercent: 90, at: t0))
        let alerts = rules.evaluate(snapshot(gpu: 90, memUsedPercent: 90, at: t0.addingTimeInterval(31)))
        #expect(ids(alerts) == ["gpu", "memory"])
        #expect(alerts.first { $0.id == "memory" }?.body.contains("Hog") == true)
        #expect(rules.evaluate(snapshot(gpu: nil)).isEmpty)                  // no GPU stats: nothing to alert
    }

    @Test func test_storageFiresImmediatelyThenRemindsDaily() {
        var rules = AlertRules()
        let t0 = Date()
        #expect(ids(rules.evaluate(snapshot(storageUsedPercent: 93, at: t0))) == ["storage"])
        #expect(rules.evaluate(snapshot(storageUsedPercent: 93, at: t0.addingTimeInterval(3600))).isEmpty)
        #expect(ids(rules.evaluate(snapshot(storageUsedPercent: 93, at: t0.addingTimeInterval(24 * 3600 + 1))))
                      == ["storage"])
        // Freed space below 80% re-arms it.
        _ = rules.evaluate(snapshot(storageUsedPercent: 70, at: t0.addingTimeInterval(25 * 3600)))
        #expect(ids(rules.evaluate(snapshot(storageUsedPercent: 90, at: t0.addingTimeInterval(26 * 3600)))) == ["storage"])
    }

    @Test func test_batteryMeansEightyFivePercentDrainedAndUnplugged() {
        var rules = AlertRules()
        #expect(rules.evaluate(snapshot(batteryPercent: 20)).isEmpty)                    // 80% drained
        #expect(ids(rules.evaluate(snapshot(batteryPercent: 15))) == ["battery"])        // 85% drained
        #expect(rules.evaluate(snapshot(batteryPercent: 10)).isEmpty)                    // already alerted
        var plugged = AlertRules()
        #expect(plugged.evaluate(snapshot(batteryPercent: 5, onAC: true)).isEmpty)       // on AC never alerts
    }

    @Test func test_thresholdLevelsAreOrdered() {
        #expect(Threshold.warn < Threshold.alert && Threshold.rearm < Threshold.alert)
    }
}

struct SpeedTestParsingTests {
    private func data(_ json: String) -> Data { Data(json.utf8) }

    @Test func test_parsesThroughputToMbps() {
        let json = #"{"dl_throughput": 71639424, "ul_throughput": 52989304, "base_rtt": 80.7, "responsiveness": 223.3}"#
        let r = try? SpeedTest.parse(data(json))
        #expect(r != nil)
        #expect(abs((r?.downMbps ?? 0) - 71.639424) < 0.0001)
        #expect(abs((r?.upMbps ?? 0) - 52.989304) < 0.0001)
        #expect(r?.latencyMs == 80.7)
        #expect(r?.responsivenessLabel == "Low")
    }

    @Test func test_optionalFieldsMayBeMissing() {
        let r = try? SpeedTest.parse(data(#"{"dl_throughput": 1000000, "ul_throughput": 2000000}"#))
        #expect(r?.latencyMs == nil)
        #expect(r?.responsivenessLabel == nil)
    }

    @Test func test_rejectsGarbageAndMissingThroughput() {
        #expect((try? SpeedTest.parse(data("not json"))) == nil)
        #expect((try? SpeedTest.parse(data("{}"))) == nil)
    }

    @Test func test_reportsToolErrors() {
        do {
            _ = try SpeedTest.parse(data(#"{"error_code": 6, "error_domain": "NSURLErrorDomain"}"#))
            Issue.record("expected an error")
        } catch let error as SpeedTestError {
            #expect(error.message.contains("NSURLErrorDomain"))
        } catch { Issue.record("expected an error") }
    }

    @Test func test_responsivenessBuckets() {
        func label(_ rpm: Double) -> String? {
            SpeedResult(downMbps: 1, upMbps: 1, latencyMs: nil, responsivenessRPM: rpm, date: Date()).responsivenessLabel
        }
        #expect(label(100) == "Low")
        #expect(label(500) == "Medium")
        #expect(label(1500) == "High")
    }

    @Test func test_formatMbps() {
        #expect(formatMbps(250.4) == "250 Mbps")
        #expect(formatMbps(12.34) == "12.3 Mbps")
        #expect(formatMbps(0.85) == "850 Kbps")
        #expect(formatMbps(0) == "0 bps")
    }
}

struct FreezeRiskTests {
    private let gb: UInt64 = 1 << 30
    private let mb: UInt64 = 1 << 20

    private func snap(swap: UInt64, pressure: MemoryPressure = .normal, compressedFraction: Double = 0.1,
                      at t: TimeInterval, from t0: Date) -> Snapshot {
        var mem = MemoryStats()
        mem.total = 16 << 30
        mem.used = 12 << 30
        mem.compressed = UInt64(Double(mem.total) * compressedFraction)
        mem.swapUsed = swap
        mem.swapTotal = 8 << 30
        mem.pressure = pressure
        return Snapshot(date: t0.addingTimeInterval(t), cpu: 10, memory: mem, storage: nil, battery: nil,
                        thermal: .nominal, groups: [])
    }

    @Test func test_lowWhenSwapIsSteady() {
        var risk = FreezeRisk()
        let t0 = Date()
        for t in stride(from: 0.0, through: 300, by: 5) {
            #expect(risk.update(snap(swap: 3 * gb, at: t, from: t0)).level == .low)
        }
    }

    @Test func test_risingWhenSwapGrowsHalfAGigabyteInTwoMinutes() {
        var risk = FreezeRisk()
        let t0 = Date()
        _ = risk.update(snap(swap: 1 * gb, at: 0, from: t0))
        let r = risk.update(snap(swap: 1 * gb + 600 * mb, at: 100, from: t0))
        #expect(r.level == .rising)
        #expect(r.swapGrowth == 600 * mb)
        #expect(r.alert == false)
    }

    @Test func test_growthOutsideTheWindowDoesNotCount() {
        var risk = FreezeRisk()
        let t0 = Date()
        _ = risk.update(snap(swap: 1 * gb, at: 0, from: t0))
        _ = risk.update(snap(swap: 2 * gb, at: 10, from: t0))           // grew, then stayed flat
        #expect(risk.update(snap(swap: 2 * gb, at: 140, from: t0)).level == .low)
    }

    @Test func test_risingOnWarningPressureAlone() {
        var risk = FreezeRisk()
        #expect(risk.update(snap(swap: 0, pressure: .warning, at: 0, from: Date())).level == .rising)
    }

    @Test func test_fastGrowthAloneIsOnlyRising() {
        var risk = FreezeRisk()
        let t0 = Date()
        _ = risk.update(snap(swap: 0, at: 0, from: t0))
        for t in stride(from: 5.0, through: 60, by: 5) {               // +2 GB but normal pressure, little compression
            #expect(risk.update(snap(swap: 2 * gb, at: t, from: t0)).level == .rising)
        }
    }

    @Test func test_highNeedsGrowthPlusPressureHeldTwentySecondsThenAlertsOnce() {
        var risk = FreezeRisk()
        let t0 = Date()
        _ = risk.update(snap(swap: 0, at: 0, from: t0))
        #expect(risk.update(snap(swap: 1200 * mb, pressure: .warning, at: 30, from: t0)).level == .rising)   // hold starts
        #expect(risk.update(snap(swap: 1300 * mb, pressure: .warning, at: 45, from: t0)).level == .rising)   // 15 s
        let high = risk.update(snap(swap: 1400 * mb, pressure: .warning, at: 50, from: t0))                    // 20 s
        #expect(high.level == .high)
        #expect(high.alert)
        #expect(risk.update(snap(swap: 1500 * mb, pressure: .warning, at: 55, from: t0)).alert == false)     // once
    }

    @Test func test_highOnGrowthPlusHeavyCompression() {
        var risk = FreezeRisk()
        let t0 = Date()
        _ = risk.update(snap(swap: 0, at: 0, from: t0))
        _ = risk.update(snap(swap: 1100 * mb, compressedFraction: 0.35, at: 10, from: t0))
        #expect(risk.update(snap(swap: 1100 * mb, compressedFraction: 0.35, at: 30, from: t0)).level == .high)
    }

    @Test func test_brokenHoldRestarts() {
        var risk = FreezeRisk()
        let t0 = Date()
        _ = risk.update(snap(swap: 0, at: 0, from: t0))
        _ = risk.update(snap(swap: 1100 * mb, pressure: .warning, at: 10, from: t0))
        _ = risk.update(snap(swap: 1100 * mb, pressure: .normal, at: 20, from: t0))        // pressure eased: hold broken
        #expect(risk.update(snap(swap: 1100 * mb, pressure: .warning, at: 30, from: t0)).level == .rising)
        #expect(risk.update(snap(swap: 1100 * mb, pressure: .warning, at: 50, from: t0)).level == .high)
    }

    @Test func test_criticalPressureIsHighImmediately() {
        var risk = FreezeRisk()
        let r = risk.update(snap(swap: 0, pressure: .critical, at: 0, from: Date()))
        #expect(r.level == .high)
        #expect(r.alert)
    }

    @Test func test_rearmsOnlyAfterTwoMinutesLowAndRespectsCooldown() {
        var risk = FreezeRisk()
        let t0 = Date()
        #expect(risk.update(snap(swap: 0, pressure: .critical, at: 0, from: t0)).alert)
        _ = risk.update(snap(swap: 0, at: 10, from: t0))                                    // low from 10 s
        #expect(risk.update(snap(swap: 0, pressure: .critical, at: 100, from: t0)).alert == false)   // low only 90 s
        _ = risk.update(snap(swap: 0, at: 110, from: t0))                                   // low again from 110 s
        _ = risk.update(snap(swap: 0, at: 240, from: t0))                                   // low 130 s: re-armed
        #expect(risk.update(snap(swap: 0, pressure: .critical, at: 300, from: t0)).alert == false)   // but < 10 min cooldown
        _ = risk.update(snap(swap: 0, at: 310, from: t0))
        _ = risk.update(snap(swap: 0, at: 500, from: t0))
        #expect(risk.update(snap(swap: 0, pressure: .critical, at: 700, from: t0)).alert)            // > 10 min, re-armed
    }

    @Test func test_risingInBetweenKeepsItDisarmed() {
        var risk = FreezeRisk()
        let t0 = Date()
        _ = risk.update(snap(swap: 0, pressure: .critical, at: 0, from: t0))
        for t in stride(from: 10.0, through: 900, by: 10) {                                 // stays Rising for 15 min
            _ = risk.update(snap(swap: 0, pressure: .warning, at: t, from: t0))
        }
        #expect(risk.update(snap(swap: 0, pressure: .critical, at: 910, from: t0)).alert == false)
    }
}

@MainActor
struct TreeControlTests {
    /// A fake process table: pid -> start time, plus every signal sent.
    final class FakeOS {
        var starts: [Int32: UInt64] = [:]
        var owners: [Int32: uid_t] = [:]
        var sent: [(pid: Int32, sig: Int32)] = []
        var ops: ProcessOps {
            ProcessOps(startTime: { [unowned self] in starts[$0] },
                       owner: { [unowned self] in owners[$0] ?? getuid() },
                       signal: { [unowned self] pid, sig in sent.append((pid, sig)) })
        }
        func signals(_ sig: Int32) -> Set<Int32> { Set(sent.filter { $0.sig == sig }.map(\.pid)) }
    }

    private func store() -> UserDefaults {
        let name = "macpulse.tests.\(UUID().uuidString)"
        return UserDefaults(suiteName: name)!
    }

    private func tree(_ root: Int32, _ pids: [Int32]) -> ProcGroup {
        ProcGroup(id: "tree:\(root)", name: "claude", bundlePath: nil, pids: pids, memBytes: 6 << 30,
                  cpuPercent: 0, topChild: "node", rootPid: root, folder: "SandboxForBrains")
    }

    @Test func test_onlyCLITreesAndOwnNonAppProcessesCanBePaused() {
        let os = FakeOS()
        os.owners[50] = 0                                             // root-owned daemon
        let control = TreeControl(ops: os.ops, store: store())
        #expect(control.canPause(tree(12, [12, 13])))
        let app = ProcGroup(id: "/Applications/Slack.app", name: "Slack", bundlePath: "/Applications/Slack.app",
                            pids: [40], memBytes: 1, cpuPercent: 0, topChild: "Slack")
        #expect(control.canPause(app) == false)                       // GUI apps: Quit only
        let mine = ProcGroup(id: "proc:node", name: "node", bundlePath: nil, pids: [60], memBytes: 1, cpuPercent: 0, topChild: "node")
        #expect(control.canPause(mine))
        let daemon = ProcGroup(id: "proc:mds", name: "mds", bundlePath: nil, pids: [50], memBytes: 1, cpuPercent: 0, topChild: "mds")
        #expect(control.canPause(daemon) == false)                    // not ours
        let me = ProcGroup(id: "proc:MacPulse", name: "MacPulse", bundlePath: nil, pids: [getpid()], memBytes: 1, cpuPercent: 0, topChild: "MacPulse")
        #expect(control.canPause(me) == false)                        // never ourselves
    }

    @Test func test_pauseStopsEveryProcessAndRemembersIt() {
        let os = FakeOS()
        os.starts = [12: 100, 13: 101]
        let control = TreeControl(ops: os.ops, store: store())
        control.pause(tree(12, [12, 13]))
        #expect(os.signals(SIGSTOP) == [12, 13])
        #expect(control.paused.count == 1)
        #expect(control.paused.first?.name == "claude — SandboxForBrains")
        #expect(control.isPaused("tree:12"))
    }

    @Test func test_resumeContinuesOnlyTheSameProcessesNotReusedPids() {
        let os = FakeOS()
        os.starts = [12: 100, 13: 101]
        let control = TreeControl(ops: os.ops, store: store())
        control.pause(tree(12, [12, 13]))
        os.starts[13] = 999                                           // 13 exited and the pid was reused
        control.resume("tree:12")
        #expect(os.signals(SIGCONT) == [12])
        #expect(control.paused.isEmpty)
    }

    @Test func test_resumeAlsoContinuesCurrentMembers() {
        let os = FakeOS()
        os.starts = [12: 100, 13: 101, 14: 102]
        let control = TreeControl(ops: os.ops, store: store())
        control.pause(tree(12, [12, 13]))
        control.resume("tree:12", currentPids: [12, 13, 14])
        #expect(os.signals(SIGCONT) == [12, 13, 14])
    }

    @Test func test_currentMembersAreSkippedWhenTheRootWasReused() {
        let os = FakeOS()
        os.starts = [12: 100, 13: 101]
        let control = TreeControl(ops: os.ops, store: store())
        control.pause(tree(12, [13, 12]))                             // root not first
        os.starts[12] = 777                                           // root pid reused by another process
        control.resume("tree:12", currentPids: [12, 13, 14])
        #expect(os.signals(SIGCONT) == [13])
    }

    @Test func test_quitTerminatesThenContinuesSoStoppedProcessesCanExit() {
        let os = FakeOS()
        os.starts = [12: 100, 13: 101]
        let control = TreeControl(ops: os.ops, store: store())
        control.pause(tree(12, [12, 13]))
        let stamps = control.quit(tree(12, [12, 13]))
        #expect(os.signals(SIGTERM) == [12, 13])
        #expect(os.signals(SIGCONT) == [12, 13])                      // a stopped process only handles SIGTERM once continued
        #expect(control.paused.isEmpty)
        os.starts[12] = nil                                           // 12 exited, 13 ignored SIGTERM
        control.killSurvivors(stamps)
        #expect(os.signals(SIGKILL) == [13])
    }

    @Test func test_pausedTreesSurviveACrashAndAreResumedOnLaunch() {
        let os = FakeOS()
        os.starts = [12: 100, 13: 101]
        let defaults = store()
        TreeControl(ops: os.ops, store: defaults).pause(tree(12, [12, 13]))   // then "crash"
        os.starts[13] = 555                                                   // reused while we were down
        let relaunched = TreeControl(ops: os.ops, store: defaults)
        relaunched.recoverAfterLaunch()
        #expect(os.signals(SIGCONT) == [12])
        #expect(relaunched.paused.isEmpty)
        #expect(TreeControl(ops: os.ops, store: defaults).paused.isEmpty)    // cleared from storage too
    }

    @Test func test_resumeAllOnQuit() {
        let os = FakeOS()
        os.starts = [12: 100, 20: 200]
        let control = TreeControl(ops: os.ops, store: store())
        control.pause(tree(12, [12]))
        control.pause(tree(20, [20]))
        control.resumeAll()
        #expect(os.signals(SIGCONT) == [12, 20])
        #expect(control.paused.isEmpty)
    }

    @Test func test_reminderAfterFifteenMinutesOnlyOnce() {
        let os = FakeOS()
        os.starts = [12: 100]
        let control = TreeControl(ops: os.ops, store: store())
        let t0 = Date()
        control.pause(tree(12, [12]), at: t0)
        #expect(control.dueReminders(now: t0.addingTimeInterval(14 * 60)).isEmpty)
        #expect(control.dueReminders(now: t0.addingTimeInterval(15 * 60)).map(\.id) == ["tree:12"])
        #expect(control.dueReminders(now: t0.addingTimeInterval(30 * 60)).isEmpty)
    }

    @Test func test_goneTreesAreDropped() {
        let os = FakeOS()
        os.starts = [12: 100]
        let control = TreeControl(ops: os.ops, store: store())
        control.pause(tree(12, [12]))
        os.starts[12] = nil                                           // killed elsewhere
        control.dropExited()
        #expect(control.paused.isEmpty)
    }
}

struct FreezeAlertTests {
    private let tree = ProcGroup(id: "tree:12", name: "claude", bundlePath: nil, pids: [12, 13], memBytes: 6 << 30,
                                 cpuPercent: 0, topChild: "node", rootPid: 12, folder: "SandboxForBrains")

    @Test func test_namesTheCulpritAndOffersPauseForATree() {
        let a = FreezeAlert.make(swapGrowth: 1400 << 20, culprit: tree, canPause: true)
        #expect(a.title == "Your Mac may freeze soon")
        #expect(a.body.contains("Swap grew \(formatBytes(1400 << 20)) in 2 min"))
        #expect(a.body.contains("claude — SandboxForBrains is using \(formatBytes(6 << 30))"))
        #expect(a.category == FreezeAlert.treeCategory)
        #expect(a.groupId == "tree:12")
    }

    @Test func test_appCulpritOnlyGetsQuit() {
        let app = ProcGroup(id: "/Applications/Edge.app", name: "Microsoft Edge", bundlePath: "/Applications/Edge.app",
                            pids: [40], memBytes: 3 << 30, cpuPercent: 0, topChild: "Edge")
        #expect(FreezeAlert.make(swapGrowth: 0, culprit: app, canPause: false).category == FreezeAlert.quitCategory)
    }

    @Test func test_noCulpritNoButtons() {
        let a = FreezeAlert.make(swapGrowth: 0, culprit: nil, canPause: false)
        #expect(a.category == nil)
        #expect(a.groupId == nil)
    }

    @Test func test_pausedReminder() {
        let paused = PausedTree(id: "tree:12", name: "claude — SandboxForBrains", rootPid: 12, stamps: [], pausedAt: Date())
        let a = FreezeAlert.reminder(paused)
        #expect(a.title == "claude — SandboxForBrains is still paused")
        #expect(a.category == FreezeAlert.pausedCategory)
        #expect(a.groupId == "tree:12")
    }
}

@MainActor
struct PausedLabelTests {
    @Test func test_elapsedLabel() {
        let t0 = Date()
        #expect(PausedSection.elapsed(from: t0, to: t0.addingTimeInterval(20)) == "just now")
        #expect(PausedSection.elapsed(from: t0, to: t0.addingTimeInterval(4 * 60)) == "4 min")
        #expect(PausedSection.elapsed(from: t0, to: t0.addingTimeInterval(75 * 60)) == "1 h 15 min")
    }

    @Test func test_menuBarDotFollowsRisk() {
        #expect(StatusIcon.color(for: .low) == .systemGreen)
        #expect(StatusIcon.color(for: .rising) == .systemYellow)
        #expect(StatusIcon.color(for: .high) == .systemRed)
    }
}
