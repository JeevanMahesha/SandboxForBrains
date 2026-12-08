import AppKit
import Charts
import SwiftUI

struct ContentView: View {
    @EnvironmentObject var monitor: Monitor
    @AppStorage("compactMenuBar") private var compactMenuBar = true

    /// Tallest the popover may be: the visible screen height minus some breathing room.
    private var maxHeight: CGFloat {
        (NSScreen.main?.visibleFrame.height ?? 800) - 40
    }

    /// False renders the bare content (used for offscreen previews; ScrollView can't be snapshotted).
    var scrollable = true

    var body: some View {
        if scrollable {
            // Scrolls only when the content is taller than the screen allows (small displays).
            ScrollView(.vertical, showsIndicators: false) {
                content
                    .background(GeometryReader { proxy in
                        Color.clear.preference(key: ContentHeightKey.self, value: proxy.size.height)
                    })
            }
            // Height is kept on the Monitor: the @State macro isn't available with Command Line Tools only.
            .onPreferenceChange(ContentHeightKey.self) { monitor.contentHeight = $0 }
            .frame(width: 360, height: min(monitor.contentHeight, maxHeight))
        } else {
            content
        }
    }

    private var content: some View {
        VStack(alignment: .leading, spacing: 12) {
            header
            if let s = monitor.snapshot {
                cpuCard(s)
                gpuCard(s)
                memoryCard(s)
                networkCard(s)
                HStack(alignment: .top, spacing: 12) {
                    storageCard(s)
                    batteryCard(s)
                }
                topAppsCard
            } else {
                ProgressView("Reading system stats…")
                    .frame(maxWidth: .infinity, minHeight: 200)
            }
            footer
        }
        .padding(14)
        .frame(width: 360)
    }

    // MARK: Header / footer

    private var header: some View {
        HStack {
            Text("MacPulse").font(.headline)
            Spacer()
            if let s = monitor.snapshot, s.thermal != .nominal {
                Label(s.thermal == .fair ? "Warm" : "Throttling",
                      systemImage: "thermometer.high")
                    .font(.caption.bold())
                    .foregroundStyle(s.thermal == .fair ? .orange : .red)
            }
        }
    }

    private var footer: some View {
        VStack(alignment: .leading, spacing: 6) {
            Divider()
            HStack {
                Toggle("Launch at login", isOn: Binding(
                    get: { monitor.launchAtLogin },
                    set: { monitor.setLaunchAtLogin($0) }
                ))
                .toggleStyle(.switch)
                .controlSize(.small)
                Spacer()
                Button("Quit MacPulse") { NSApp.terminate(nil) }
                    .controlSize(.small)
            }
            Toggle("Compact menu bar item (CPU·RAM%)", isOn: $compactMenuBar)
                .toggleStyle(.switch)
                .controlSize(.small)
            if let error = monitor.launchError {
                Text(error).font(.caption2).foregroundStyle(.secondary)
            }
        }
    }

    // MARK: Cards

    private func cpuCard(_ s: Snapshot) -> some View {
        Card(title: "CPU", value: "\(Int(s.cpu.rounded()))%") {
            Meter(fraction: s.cpu / 100, color: tint(s.cpu / 100))
            Text(monitor.cpuInfo.summary).font(.caption2).foregroundStyle(.secondary)
            CoreBars(usage: s.coreUsage, info: monitor.cpuInfo)
            Sparkline(points: monitor.history, keyPath: \.cpu, color: .blue)
        }
    }

    private func gpuCard(_ s: Snapshot) -> some View {
        Card(title: "GPU", value: s.gpu.map { "\(Int($0.utilization.rounded()))%" } ?? "—") {
            if let g = s.gpu {
                Meter(fraction: g.utilization / 100, color: tint(g.utilization / 100))
                Text(g.summary).font(.caption2).foregroundStyle(.secondary)
                Text(gpuDetail(g)).font(.caption2).foregroundStyle(.secondary)
                Sparkline(points: monitor.history, keyPath: \.gpu, color: .pink)
            } else {
                Text("No GPU statistics available").font(.caption).foregroundStyle(.secondary)
            }
        }
    }

    private func gpuDetail(_ g: GPUStats) -> String {
        var parts: [String] = []
        if let r = g.renderer { parts.append("Renderer \(Int(r.rounded()))%") }
        if let t = g.tiler { parts.append("Tiler \(Int(t.rounded()))%") }
        if let m = g.memoryInUse { parts.append("Memory \(formatBytes(m))") }
        return parts.joined(separator: " · ")
    }

    private func memoryCard(_ s: Snapshot) -> some View {
        let m = s.memory
        return Card(title: "Memory", value: "\(formatBytes(m.used)) of \(formatBytes(m.total))") {
            Meter(fraction: m.usedFraction, color: pressureColor(m.pressure))
            HStack {
                PressurePill(pressure: m.pressure)
                Spacer()
                Text("Swap \(formatBytes(m.swapUsed)) / \(formatBytes(m.swapTotal))")
                    .font(.caption)
                    .foregroundStyle(m.swapFraction > 0.8 ? .red : .secondary)
            }
            Text("App \(formatBytes(m.app))  ·  Wired \(formatBytes(m.wired))  ·  Compressed \(formatBytes(m.compressed))")
                .font(.caption2).foregroundStyle(.secondary)
            Sparkline(points: monitor.history, keyPath: \.memory, color: .purple)
        }
    }

    private func networkCard(_ s: Snapshot) -> some View {
        let down = s.network.map { formatMbps($0.downMbps) } ?? "—"
        let up = s.network.map { formatMbps($0.upMbps) } ?? "—"
        return Card(title: "Network", value: "↓ \(down)  ↑ \(up)") {
            Sparkline(points: monitor.history, keyPath: \.down, color: .teal, domain: nil)
            SpeedTestSection(test: monitor.speedTest)
        }
    }

    private func storageCard(_ s: Snapshot) -> some View {
        Card(title: "Storage", value: s.storage.map { "\(formatDisk($0.available)) free" } ?? "—") {
            if let st = s.storage {
                Meter(fraction: st.usedFraction, color: st.available < 15_000_000_000 ? .red : .blue)
                Text("\(formatDisk(st.used)) of \(formatDisk(st.total))")
                    .font(.caption2).foregroundStyle(.secondary)
            }
        }
    }

    private func batteryCard(_ s: Snapshot) -> some View {
        Card(title: "Battery", value: s.battery.map { "\($0.percent)%" } ?? "No battery") {
            if let b = s.battery {
                Meter(fraction: Double(b.percent) / 100, color: b.percent <= 15 && !b.onACPower ? .red : .green)
                Text(batteryDetail(b)).font(.caption2).foregroundStyle(.secondary)
            }
        }
    }

    private func batteryDetail(_ b: BatteryStats) -> String {
        var parts: [String] = [b.isCharging ? "Charging" : (b.onACPower ? "Plugged in" : "On battery")]
        if let m = b.minutesRemaining { parts.append("\(m / 60)h \(m % 60)m") }
        if let h = b.healthPercent { parts.append("Health \(h)%") }
        return parts.joined(separator: " · ")
    }

    private var topAppsCard: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack {
                Text("Top 5 apps").font(.subheadline.bold())
                Spacer()
                Picker("", selection: $monitor.sortByMemory) {
                    Text("Memory").tag(true)
                    Text("CPU").tag(false)
                }
                .pickerStyle(.segmented)
                .labelsHidden()
                .frame(width: 140)
            }
            ForEach(monitor.topGroups) { group in
                ProcessRow(group: group, showMemory: monitor.sortByMemory)
            }
        }
        .padding(10)
        .background(.quaternary.opacity(0.5), in: RoundedRectangle(cornerRadius: 10))
    }

    private func tint(_ f: Double) -> Color { f > 0.9 ? .red : (f > 0.7 ? .orange : .blue) }

    private func pressureColor(_ p: MemoryPressure) -> Color {
        switch p {
        case .normal: return .green
        case .warning: return .yellow
        case .critical: return .red
        }
    }
}

// MARK: - Components

struct ContentHeightKey: PreferenceKey {
    static var defaultValue: CGFloat = 0
    static func reduce(value: inout CGFloat, nextValue: () -> CGFloat) { value = max(value, nextValue()) }
}

struct Card<Content: View>: View {
    let title: String
    let value: String
    @ViewBuilder var content: Content

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack {
                Text(title).font(.subheadline.bold())
                Spacer()
                Text(value).font(.subheadline.monospacedDigit()).foregroundStyle(.secondary)
            }
            content
        }
        .padding(10)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(.quaternary.opacity(0.5), in: RoundedRectangle(cornerRadius: 10))
    }
}

struct Meter: View {
    let fraction: Double
    let color: Color

    var body: some View {
        GeometryReader { geo in
            ZStack(alignment: .leading) {
                Capsule().fill(.quaternary)
                Capsule().fill(color).frame(width: geo.size.width * min(1, max(0, fraction)))
            }
        }
        .frame(height: 6)
    }
}

/// One vertical bar per logical core: efficiency cores first (teal), then performance cores (orange).
struct CoreBars: View {
    let usage: [Double]
    let info: CPUInfo

    var body: some View {
        if usage.isEmpty {
            EmptyView()
        } else {
            VStack(alignment: .leading, spacing: 3) {
                HStack(alignment: .bottom, spacing: 4) {
                    ForEach(Array(usage.enumerated()), id: \.offset) { index, value in
                        VStack(spacing: 2) {
                            ZStack(alignment: .bottom) {
                                RoundedRectangle(cornerRadius: 2).fill(.quaternary)
                                RoundedRectangle(cornerRadius: 2)
                                    .fill(info.isPerformanceCore(index) ? Color.orange : Color.teal)
                                    .frame(height: max(1, 34 * min(1, value / 100)))
                            }
                            .frame(height: 34)
                            Text("\(Int(value.rounded()))")
                                .font(.system(size: 8, design: .monospaced))
                                .foregroundStyle(.secondary)
                        }
                        .frame(maxWidth: .infinity)
                    }
                }
                HStack(spacing: 10) {
                    Label("Efficiency", systemImage: "square.fill").foregroundStyle(.teal)
                    Label("Performance", systemImage: "square.fill").foregroundStyle(.orange)
                }
                .font(.system(size: 9))
                .labelStyle(.titleAndIcon)
                .imageScale(.small)
            }
        }
    }
}

/// Button plus last result for the on-demand speed test.
struct SpeedTestSection: View {
    @ObservedObject var test: SpeedTest

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            HStack {
                Button(test.isRunning ? "Testing…" : "Run speed test") { test.start() }
                    .controlSize(.small)
                    .disabled(test.isRunning)
                if test.isRunning { ProgressView().controlSize(.small) }
                Spacer()
                Text("~20 s · uses 100+ MB")
                    .font(.caption2).foregroundStyle(.tertiary)
            }
            switch test.state {
            case .idle, .running:
                EmptyView()
            case .done(let r):
                Text("↓ \(formatMbps(r.downMbps))  ↑ \(formatMbps(r.upMbps))")
                    .font(.subheadline.monospacedDigit().bold())
                Text(detail(r)).font(.caption2).foregroundStyle(.secondary)
            case .failed(let message):
                Text(message).font(.caption).foregroundStyle(.red)
            }
        }
    }

    private func detail(_ r: SpeedResult) -> String {
        var parts: [String] = []
        if let ms = r.latencyMs { parts.append("Latency \(Int(ms.rounded())) ms") }
        if let label = r.responsivenessLabel { parts.append("Responsiveness \(label)") }
        parts.append(r.date.formatted(date: .omitted, time: .shortened))
        return parts.joined(separator: " · ")
    }
}

struct PressurePill: View {
    let pressure: MemoryPressure

    var body: some View {
        let color: Color = pressure == .normal ? .green : (pressure == .warning ? .yellow : .red)
        Text("Pressure: \(pressure.label)")
            .font(.caption.bold())
            .padding(.horizontal, 8).padding(.vertical, 2)
            .background(color.opacity(0.2), in: Capsule())
            .foregroundStyle(color)
    }
}

struct Sparkline: View {
    let points: [HistoryPoint]
    let keyPath: KeyPath<HistoryPoint, Double>
    let color: Color
    /// Fixed y range (percentages use 0...100); nil auto-scales from zero (network speed).
    var domain: ClosedRange<Double>? = 0...100

    var body: some View {
        let top = domain?.upperBound ?? max(1, (points.map { $0[keyPath: keyPath] }.max() ?? 1) * 1.1)
        Chart(points) { p in
            AreaMark(x: .value("t", p.date), y: .value("v", p[keyPath: keyPath]))
                .foregroundStyle(color.opacity(0.15))
            LineMark(x: .value("t", p.date), y: .value("v", p[keyPath: keyPath]))
                .foregroundStyle(color)
        }
        .chartYScale(domain: (domain?.lowerBound ?? 0)...top)
        .chartXAxis(.hidden)
        .chartYAxis(.hidden)
        .frame(height: 34)
    }
}

struct ProcessRow: View {
    let group: ProcGroup
    let showMemory: Bool

    var body: some View {
        HStack(spacing: 8) {
            icon.frame(width: 22, height: 22)
            VStack(alignment: .leading, spacing: 1) {
                Text(group.name).lineLimit(1)
                Text(subtitle).font(.caption2).foregroundStyle(.secondary).lineLimit(1)
            }
            Spacer()
            Text(showMemory ? formatBytes(group.memBytes) : "\(Int(group.cpuPercent.rounded()))%")
                .font(.body.monospacedDigit().bold())
            Button("Quit") { QuitActions.confirmAndQuit(group) }
                .controlSize(.small)
                .disabled(!QuitActions.canQuit(group))
        }
    }

    private var subtitle: String {
        let count = group.pids.count
        if count == 1 { return showMemory ? "\(Int(group.cpuPercent.rounded()))% CPU" : formatBytes(group.memBytes) }
        return "\(count) processes · biggest: \(group.topChild)"
    }

    @ViewBuilder private var icon: some View {
        if let path = group.bundlePath {
            Image(nsImage: IconCache.icon(forPath: path))
                .resizable()
        } else {
            Image(systemName: "gearshape.2").foregroundStyle(.secondary)
        }
    }
}

@MainActor
enum IconCache {
    private static var cache: [String: NSImage] = [:]

    static func icon(forPath path: String) -> NSImage {
        if let cached = cache[path] { return cached }
        let image = NSWorkspace.shared.icon(forFile: path)
        cache[path] = image
        return image
    }
}
