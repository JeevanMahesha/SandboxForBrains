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

    @Test func test_criticalPressureNamesTheHog() {
        var rules = AlertRules()
        let alerts = rules.evaluate(snapshot(pressure: .critical))
        #expect(alerts.first?.id == "memory-pressure")
        #expect(alerts.first?.body.contains("Hog") == true)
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

    @Test func test_swapReArmsOnlyWhenItEmptiesNotWhenTheFileGrows() {
        var rules = AlertRules()
        #expect(ids(rules.evaluate(snapshot(swapUsed: 18 << 29, swapTotal: 2 << 30))) == ["swap"])   // 9 of 10 GB-ish: 90%
        #expect(rules.evaluate(snapshot(swapUsed: 18 << 29, swapTotal: 3 << 30)).isEmpty)           // file grew: 60%, no re-arm
        #expect(rules.evaluate(snapshot(swapUsed: 27 << 29, swapTotal: 3 << 30)).isEmpty)           // 90% again: still the same episode
        _ = rules.evaluate(snapshot(swapUsed: 0, swapTotal: 3 << 30))                                     // swap emptied
        #expect(ids(rules.evaluate(snapshot(swapUsed: 8 << 30, swapTotal: 9 << 30))) == ["swap"])   // new episode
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

    @Test func test_levelAlertsKeepTheirTenMinuteCooldown() {
        var rules = AlertRules()
        let alerts = rules.evaluate(snapshot(pressure: .critical))
        let pressure = alerts.first { $0.id == "memory-pressure" }
        #expect(pressure?.cooldown == 600)
        let now = Date()
        #expect(pressure.map { AlertEngine.shouldDeliver($0, lastDelivered: nil, now: now) } == true)
        #expect(pressure.map { AlertEngine.shouldDeliver($0, lastDelivered: now.addingTimeInterval(-60), now: now) } == false)
        #expect(pressure.map { AlertEngine.shouldDeliver($0, lastDelivered: now.addingTimeInterval(-601), now: now) } == true)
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

    @Test func test_swapNeedsBothPercentAndSizeAndFiresImmediately() {
        var rules = AlertRules()
        #expect(rules.evaluate(snapshot(swapUsed: 900 << 20, swapTotal: 1 << 30)).isEmpty)          // 88% but tiny
        #expect(ids(rules.evaluate(snapshot(swapUsed: 8 << 30, swapTotal: 9 << 30))) == ["swap"])   // 89% and 8 GB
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
