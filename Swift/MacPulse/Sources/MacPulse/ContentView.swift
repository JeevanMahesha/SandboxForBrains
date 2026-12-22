import AppKit
import Charts
import SwiftUI

struct ContentView: View {
    @EnvironmentObject var monitor: Monitor
    @AppStorage("compactMenuBar") private var compactMenuBar = true
    /// Measured popover content height. Local to this view so a resize doesn't republish the whole Monitor.
    @StateObject private var sizing = PopoverSizing()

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
            // Kept in a small ObservableObject: the @State macro isn't available with Command Line Tools only.
            .onPreferenceChange(ContentHeightKey.self) { sizing.height = $0 }
            .frame(width: 360, height: min(sizing.height, maxHeight))
        } else {
            content
        }
    }

    @AppStorage("expanded.storage") private var storageOpen = false
    @AppStorage("expanded.battery") private var batteryOpen = false
    /// Lets the Storage and Battery glass morph smoothly when they switch between side by side and stacked.
    @Namespace private var glassSpace

    private var content: some View {
        // One container for every glass card: they render together, and the 4 pt blend distance is
        // smaller than the 8 pt gap, so neighbouring cards never melt into each other.
        GlassEffectContainer(spacing: 4) { cards }
            .padding(14)
            .frame(width: 360)
    }

    private var cards: some View {
        VStack(alignment: .leading, spacing: 8) {
            header
            if monitor.risk.level != .low {
                FreezeRiskBanner()
            }
            if let s = monitor.snapshot {
                cpuCard(s)
                gpuCard(s)
                memoryCard(s)
                networkCard(s)
                // Side by side while both are collapsed; stacked full width as soon as either one is open.
                // AnyLayout keeps both cards' identity across the switch, so the change animates.
                let pair = (storageOpen || batteryOpen)
                    ? AnyLayout(VStackLayout(alignment: .leading, spacing: 8))
                    : AnyLayout(HStackLayout(alignment: .top, spacing: 8))
                pair {
                    storageCard(s).glassEffectID("storage", in: glassSpace)
                    batteryCard(s).glassEffectID("battery", in: glassSpace)
                }
                topAppsCard
                if !monitor.trees.paused.isEmpty {
                    PausedSection()
                }
            } else {
                ProgressView("Reading system stats…")
                    .frame(maxWidth: .infinity, minHeight: 200)
            }
            footer
        }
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
                    .buttonStyle(.glass)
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

    // MARK: Cards (collapsed: bar + basics, expanded: full details)

    private func cpuCard(_ s: Snapshot) -> some View {
        CollapsibleCard(id: "cpu", title: "CPU", icon: "cpu", value: "\(Int(s.cpu.rounded()))%", percent: s.cpu) {
            Meter(fraction: s.cpu / 100, color: levelColor(s.cpu, base: .blue))
            Text(monitor.cpuInfo.summary).font(.caption2).foregroundStyle(.secondary)
        } details: {
            CoreBars(usage: s.coreUsage, info: monitor.cpuInfo)
            Sparkline(points: monitor.history, keyPath: \.cpu, color: .blue)
        }
    }

    private func gpuCard(_ s: Snapshot) -> some View {
        CollapsibleCard(id: "gpu", title: "GPU", icon: "display",
                        value: s.gpu.map { "\(Int($0.utilization.rounded()))%" } ?? "—",
                        percent: s.gpu?.utilization) {
            if let g = s.gpu {
                Meter(fraction: g.utilization / 100, color: levelColor(g.utilization, base: .blue))
                Text(g.summary).font(.caption2).foregroundStyle(.secondary)
            } else {
                Text("No GPU statistics available").font(.caption2).foregroundStyle(.secondary)
            }
        } details: {
            if let g = s.gpu {
                Text(gpuDetail(g)).font(.caption2).foregroundStyle(.secondary)
                Sparkline(points: monitor.history, keyPath: \.gpu, color: .pink)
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
        let percent = m.usedFraction * 100
        let base: Color = m.pressure == .normal ? .green : (m.pressure == .warning ? .yellow : .red)
        return CollapsibleCard(id: "memory", title: "Memory", icon: "memorychip",
                               value: "\(formatBytes(m.used)) of \(formatBytes(m.total))", percent: percent) {
            Meter(fraction: m.usedFraction, color: levelColor(percent, base: base))
            HStack {
                PressurePill(pressure: m.pressure)
                Spacer()
                Text("Swap \(formatBytes(m.swapUsed)) / \(formatBytes(m.swapTotal))")
                    .font(.caption)
                    .foregroundStyle(m.significantSwapPercent >= Threshold.alert ? .red : .secondary)
            }
        } details: {
            Text("App \(formatBytes(m.app))  ·  Wired \(formatBytes(m.wired))  ·  Compressed \(formatBytes(m.compressed))")
                .font(.caption2).foregroundStyle(.secondary)
            Sparkline(points: monitor.history, keyPath: \.memory, color: .purple)
        }
    }

    private func networkCard(_ s: Snapshot) -> some View {
        let down = s.network.map { formatMbps($0.downMbps) } ?? "—"
        let up = s.network.map { formatMbps($0.upMbps) } ?? "—"
        // No bar: a connection has no fixed maximum to measure a percentage against.
        return CollapsibleCard(id: "network", title: "Network", icon: "wifi", value: "↓ \(down)  ↑ \(up)") {
            Sparkline(points: monitor.history, keyPath: \.down, color: .teal, domain: nil)
            SpeedTestSection(test: monitor.speedTest)
        }
    }

    private func storageCard(_ s: Snapshot) -> some View {
        let st = s.storage
        let percent = st.map { $0.usedFraction * 100 }
        return CollapsibleCard(id: "storage", title: "Storage", icon: "internaldrive", valueInHeader: false,
                               value: st.map { "\(formatDisk($0.available)) free" } ?? "—", percent: percent) {
            if let st {
                Meter(fraction: st.usedFraction, color: levelColor(st.usedFraction * 100, base: .blue))
                Text("\(formatDisk(st.available)) free").font(.caption2).foregroundStyle(.secondary)
            }
        } details: {
            if let st {
                Text("\(formatDisk(st.used)) of \(formatDisk(st.total)) used")
                    .font(.caption2).foregroundStyle(.secondary)
                if st.usedFraction * 100 >= Threshold.alert {
                    Text("Over \(Int(Threshold.alert))%: you get one alert, then a reminder every day.")
                        .font(.caption2).foregroundStyle(.secondary)
                }
            }
        }
    }

    private func batteryCard(_ s: Snapshot) -> some View {
        let b = s.battery
        // For a battery the 85% line means 85% drained; plugged in never counts.
        let drained: Double? = b.map { $0.onACPower ? 0 : Double(100 - $0.percent) }
        return CollapsibleCard(id: "battery", title: "Battery", icon: "battery.100",
                               value: b.map { "\($0.percent)%" } ?? "No battery", percent: drained,
                               badgeLabel: b.map { "\($0.percent)%" }) {
            if let b {
                Meter(fraction: Double(b.percent) / 100, color: levelColor(drained ?? 0, base: .green))
                Text(b.isCharging ? "Charging" : (b.onACPower ? "Plugged in" : "On battery"))
                    .font(.caption2).foregroundStyle(.secondary)
            }
        } details: {
            if let b {
                Text(batteryDetail(b)).font(.caption2).foregroundStyle(.secondary)
                Text("Alert when \(100 - Int(Threshold.alert))% or less is left and unplugged.")
                    .font(.caption2).foregroundStyle(.secondary)
            }
        }
    }

    private func batteryDetail(_ b: BatteryStats) -> String {
        var parts: [String] = []
        if let m = b.minutesRemaining { parts.append("\(m / 60)h \(m % 60)m \(b.isCharging ? "to full" : "left")") }
        if let h = b.healthPercent { parts.append("Health \(h)%") }
        if let c = b.cycleCount { parts.append("\(c) cycles") }
        return parts.isEmpty ? "No extra battery details" : parts.joined(separator: " · ")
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
                    .environmentObject(monitor)
            }
        }
        .padding(.horizontal, 12).padding(.vertical, 11)
        .glassEffect(.regular, in: .rect(cornerRadius: 16))
    }

    /// Bars turn orange from 70% and red from 85%; below that they keep their own color.
    private func levelColor(_ percent: Double, base: Color) -> Color {
        percent >= Threshold.alert ? .red : (percent >= Threshold.warn ? .orange : base)
    }
}

// MARK: - Components

final class PopoverSizing: ObservableObject {
    /// Seeded near the real collapsed height (about 695 pt) so the first frame isn't visibly wrong.
    @Published var height: CGFloat = 700
}

struct ContentHeightKey: PreferenceKey {
    static var defaultValue: CGFloat = 0
    static func reduce(value: inout CGFloat, nextValue: () -> CGFloat) { value = max(value, nextValue()) }
}

/// A metric card: header (title, value, chevron) plus a summary that is always shown.
/// Tapping the header expands the details. Open/closed state is remembered per card.
struct CollapsibleCard<Summary: View, Details: View>: View {
    let title: String
    let icon: String
    let value: String
    var percent: Double?                 // usage level; shows a warning badge at the alert threshold
    var valueInHeader = true             // narrow half-width cards move the value out of the header
    var badgeLabel: String?              // overrides the badge text (default: the percent)
    @AppStorage private var expanded: Bool
    private let summary: Summary
    private let details: Details

    init(id: String, title: String, icon: String, valueInHeader: Bool = true, value: String, percent: Double? = nil,
         badgeLabel: String? = nil,
         @ViewBuilder summary: () -> Summary, @ViewBuilder details: () -> Details) {
        self.title = title
        self.icon = icon
        self.value = value
        self.percent = percent
        self.valueInHeader = valueInHeader
        self.badgeLabel = badgeLabel
        // @State is a macro that isn't available with Command Line Tools only, so persist with @AppStorage.
        _expanded = AppStorage(wrappedValue: false, "expanded.\(id)")
        self.summary = summary()
        self.details = details()
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            Button {
                withAnimation(.spring(duration: 0.4, bounce: 0.2)) { expanded.toggle() }
            } label: {
                header
            }
            .buttonStyle(.plain)
            .accessibilityLabel("\(title), \(value)")
            .accessibilityHint(expanded ? "Collapse details" : "Expand details")
            summary
            if expanded {
                Divider()
                details
            }
        }
        .padding(.horizontal, 12).padding(.vertical, 11)
        .frame(maxWidth: .infinity, alignment: .leading)
        .glassEffect(.regular.interactive(), in: .rect(cornerRadius: 16))
    }

    private var header: some View {
        let showsBadge = (percent ?? 0) >= Threshold.alert
        return HStack(spacing: 4) {
            Image(systemName: icon).foregroundStyle(.secondary).frame(width: 16)
            Text(title).font(.subheadline.bold()).lineLimit(1).fixedSize(horizontal: true, vertical: false)
            if showsBadge, let percent {
                Label(badgeLabel ?? "\(Int(percent.rounded()))%", systemImage: "exclamationmark.triangle.fill")
                    .font(.caption2.bold())
                    .lineLimit(1)
                    .padding(.horizontal, 6).padding(.vertical, 1)
                    .foregroundStyle(.white)
                    .glassEffect(.regular.tint(.red), in: .capsule)
            }
            Spacer(minLength: 4)
            // The badge takes the value's place while a card is at the alert level, so narrow cards still fit.
            if valueInHeader && !showsBadge {
                Text(value).font(.subheadline.monospacedDigit()).foregroundStyle(.secondary).lineLimit(1)
            }
            Image(systemName: "chevron.down")
                .font(.caption.bold())
                .foregroundStyle(.secondary)
                .rotationEffect(.degrees(expanded ? 180 : 0))
        }
        .contentShape(Rectangle())
    }
}

extension CollapsibleCard where Summary == EmptyView {
    /// A card with no always-visible summary (header only while collapsed).
    init(id: String, title: String, icon: String, value: String, percent: Double? = nil,
         @ViewBuilder details: () -> Details) {
        self.init(id: id, title: title, icon: icon, value: value, percent: percent,
                  summary: { EmptyView() }, details: details)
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
                    .buttonStyle(.glass)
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
            .foregroundStyle(color)
            .glassEffect(.regular.tint(color.opacity(0.25)), in: .capsule)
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

/// Shown while freeze risk is Rising or High: why, who, and one-click Pause / Quit tree for the biggest pausable tree.
struct FreezeRiskBanner: View {
    @EnvironmentObject var monitor: Monitor

    var body: some View {
        let high = monitor.risk.level == .high
        let color: Color = high ? .red : .orange
        VStack(alignment: .leading, spacing: 6) {
            HStack(spacing: 6) {
                Image(systemName: high ? "exclamationmark.octagon.fill" : "exclamationmark.triangle.fill")
                Text("Freeze risk: \(monitor.risk.level.label)").font(.subheadline.bold())
                Spacer()
            }
            .foregroundStyle(color)
            Text(reason).font(.caption).foregroundStyle(.secondary)
            if let culprit = monitor.pausableCulprit {
                HStack(spacing: 6) {
                    Text("\(culprit.displayName) · \(formatBytes(culprit.memBytes))")
                        .font(.caption.bold()).lineLimit(1).truncationMode(.middle)
                    Spacer(minLength: 4)
                    Button("Pause") { monitor.pause(culprit) }
                        .buttonStyle(.glass).controlSize(.small)
                    Button("Quit tree") { monitor.quit(culprit) }
                        .buttonStyle(.glass).controlSize(.small)
                }
            }
        }
        .padding(.horizontal, 12).padding(.vertical, 11)
        .frame(maxWidth: .infinity, alignment: .leading)
        .glassEffect(.regular.tint(color.opacity(0.3)), in: .rect(cornerRadius: 16))
        .accessibilityElement(children: .contain)
    }

    private var reason: String {
        var parts: [String] = []
        if monitor.risk.swapGrowth > 0 { parts.append("Swap +\(formatBytes(monitor.risk.swapGrowth)) in 2 min") }
        if let pressure = monitor.snapshot?.memory.pressure, pressure != .normal { parts.append("pressure \(pressure.label.lowercased())") }
        return parts.isEmpty ? "Memory is getting tight" : parts.joined(separator: " · ")
    }
}

/// Trees MacPulse has paused, with how long ago, Resume and Quit.
struct PausedSection: View {
    @EnvironmentObject var monitor: Monitor

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Label("Paused", systemImage: "pause.circle.fill").font(.subheadline.bold())
            // Refresh "paused 4 min" twice a minute even when nothing else changes.
            TimelineView(.periodic(from: .now, by: 30)) { context in
                VStack(alignment: .leading, spacing: 6) {
                    ForEach(monitor.trees.paused) { tree in
                        HStack(spacing: 8) {
                            Image(systemName: "pause.fill").foregroundStyle(.secondary).frame(width: 22)
                            VStack(alignment: .leading, spacing: 1) {
                                Text(tree.name).lineLimit(1).truncationMode(.middle)
                                Text("paused \(Self.elapsed(from: tree.pausedAt, to: context.date))")
                                    .font(.caption2).foregroundStyle(.secondary)
                            }
                            Spacer()
                            Button("Resume") { monitor.resume(tree.id) }
                                .buttonStyle(.glass).controlSize(.small)
                            Button("Quit") { quit(tree) }
                                .buttonStyle(.glass).controlSize(.small)
                        }
                    }
                }
            }
        }
        .padding(.horizontal, 12).padding(.vertical, 11)
        .frame(maxWidth: .infinity, alignment: .leading)
        .glassEffect(.regular, in: .rect(cornerRadius: 16))
    }

    private func quit(_ tree: PausedTree) {
        let group = monitor.group(tree.id) ?? ProcGroup(id: tree.id, name: tree.name, bundlePath: nil, pids: [],
                                                       memBytes: 0, cpuPercent: 0, topChild: "")
        monitor.quit(group)
    }

    static func elapsed(from start: Date, to now: Date) -> String {
        let minutes = Int(now.timeIntervalSince(start) / 60)
        if minutes < 1 { return "just now" }
        if minutes < 60 { return "\(minutes) min" }
        return "\(minutes / 60) h \(minutes % 60) min"
    }
}

struct ProcessRow: View {
    @EnvironmentObject var monitor: Monitor
    let group: ProcGroup
    let showMemory: Bool

    var body: some View {
        HStack(spacing: 8) {
            icon.frame(width: 22, height: 22)
            VStack(alignment: .leading, spacing: 1) {
                Text(group.displayName).lineLimit(1)
                Text(subtitle).font(.caption2).foregroundStyle(.secondary).lineLimit(1)
            }
            Spacer()
            Text(showMemory ? formatBytes(group.memBytes) : "\(Int(group.cpuPercent.rounded()))%")
                .font(.body.monospacedDigit().bold())
            if monitor.trees.isPaused(group.id) {
                Text("Paused").font(.caption.bold()).foregroundStyle(.secondary)
            } else if monitor.trees.canPause(group) {
                Button("Pause") { monitor.pause(group) }
                    .buttonStyle(.glass)
                    .controlSize(.small)
            }
            Button("Quit") { QuitActions.confirmAndQuit(group) }
                .buttonStyle(.glass)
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
