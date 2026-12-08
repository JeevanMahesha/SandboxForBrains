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
    private func snapshot(cpu: Double = 10, pressure: MemoryPressure = .normal,
                          swapUsed: UInt64 = 0, swapTotal: UInt64 = 0,
                          free: UInt64 = 100_000_000_000, battery: Int = 80, onAC: Bool = false,
                          at date: Date = Date()) -> Snapshot {
        var mem = MemoryStats()
        mem.total = 16 << 30
        mem.pressure = pressure
        mem.swapUsed = swapUsed
        mem.swapTotal = swapTotal
        let group = ProcGroup(id: "x", name: "Hog", bundlePath: nil, pids: [1], memBytes: 5 << 30, cpuPercent: 150, topChild: "hog")
        return Snapshot(
            date: date, cpu: cpu, memory: mem,
            storage: StorageStats(total: 200_000_000_000, available: free),
            battery: BatteryStats(percent: battery, isCharging: false, onACPower: onAC, minutesRemaining: nil, healthPercent: nil, cycleCount: nil),
            thermal: .nominal, groups: [group]
        )
    }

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

    func test_swapNeedsBothFractionAndSize() {
        var rules = AlertRules()
        XCTAssertTrue(rules.evaluate(snapshot(swapUsed: 900 << 20, swapTotal: 1 << 30)).isEmpty) // tiny swap
        XCTAssertTrue(rules.evaluate(snapshot(swapUsed: 8 << 30, swapTotal: 9 << 30)).contains { $0.id == "swap" })
    }

    func test_cpuMustBeSustained() {
        var rules = AlertRules()
        let t0 = Date()
        XCTAssertTrue(rules.evaluate(snapshot(cpu: 95, at: t0)).isEmpty)
        XCTAssertTrue(rules.evaluate(snapshot(cpu: 95, at: t0.addingTimeInterval(31))).contains { $0.id == "cpu" })
        XCTAssertTrue(rules.evaluate(snapshot(cpu: 10, at: t0.addingTimeInterval(40))).isEmpty)
        XCTAssertTrue(rules.evaluate(snapshot(cpu: 95, at: t0.addingTimeInterval(41))).isEmpty) // timer restarted
    }

    func test_lowDiskAndBattery() {
        var rules = AlertRules()
        let ids = Set(rules.evaluate(snapshot(free: 5_000_000_000, battery: 10)).map(\.id))
        XCTAssertTrue(ids == ["disk", "battery"])
        XCTAssertTrue(rules.evaluate(snapshot(battery: 10, onAC: true)).isEmpty)
    }
}
