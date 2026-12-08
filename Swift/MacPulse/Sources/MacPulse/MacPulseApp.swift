import AppKit
import SwiftUI

@main
struct MacPulseApp: App {
    @StateObject private var monitor = Monitor()

    var body: some Scene {
        MenuBarExtra {
            ContentView()
                .environmentObject(monitor)
        } label: {
            StatusLabel(monitor: monitor)
        }
        .menuBarExtraStyle(.window)
    }
}

/// Menu bar item: a colored status dot (by memory pressure) plus live CPU and RAM %.
struct StatusLabel: View {
    @ObservedObject var monitor: Monitor

    var body: some View {
        // Text adopts the menu bar's own tint (light/dark); only the dot is a fixed-color image.
        HStack(spacing: 4) {
            Image(nsImage: StatusIcon.dot(color: StatusIcon.color(for: monitor.snapshot?.memory.pressure)))
            Text(StatusIcon.text(for: monitor.snapshot))
                .monospacedDigit()
        }
    }
}

enum StatusIcon {
    static func color(for pressure: MemoryPressure?) -> NSColor {
        switch pressure {
        case .warning: return .systemYellow
        case .critical: return .systemRed
        default: return .systemGreen
        }
    }

    static func text(for snapshot: Snapshot?) -> String {
        guard let s = snapshot else { return "MacPulse" }
        return "CPU \(Int(s.cpu.rounded()))%  RAM \(Int((s.memory.usedFraction * 100).rounded()))%"
    }

    /// A small filled circle that keeps its color in the menu bar (not a template image).
    static func dot(color: NSColor) -> NSImage {
        let image = NSImage(size: NSSize(width: 9, height: 9), flipped: false) { rect in
            color.setFill()
            NSBezierPath(ovalIn: rect.insetBy(dx: 0.5, dy: 0.5)).fill()
            return true
        }
        image.isTemplate = false
        return image
    }
}
