import AppKit
import Foundation

@MainActor
enum QuitActions {
    /// Apps that should never be offered a Quit button.
    private static let protectedNames: Set<String> = [
        "Finder", "Dock", "loginwindow", "WindowServer", "SystemUIServer",
        "kernel_task", "launchd", "MacPulse",
    ]

    static func canQuit(_ group: ProcGroup) -> Bool {
        if protectedNames.contains(group.name) || protectedNames.contains(group.topChild) { return false }
        if let path = group.bundlePath, path.hasPrefix("/System/") { return false }
        return true
    }

    /// Asks for confirmation, then quits (or force quits) the whole group.
    static func confirmAndQuit(_ group: ProcGroup) {
        guard canQuit(group) else { return }

        let alert = NSAlert()
        alert.messageText = "Quit \(group.displayName)?"
        let count = group.pids.count
        alert.informativeText = "This will close \(count) process\(count == 1 ? "" : "es") using "
            + "\(formatBytes(group.memBytes)). Unsaved work may be lost."
        alert.alertStyle = .warning
        alert.addButton(withTitle: "Quit")
        alert.addButton(withTitle: "Force Quit")
        alert.addButton(withTitle: "Cancel")

        NSApp.activate(ignoringOtherApps: true)
        switch alert.runModal() {
        case .alertFirstButtonReturn: terminate(group, force: false)
        case .alertSecondButtonReturn: terminate(group, force: true)
        default: break
        }
    }

    static func terminate(_ group: ProcGroup, force: Bool) {
        if let bundle = group.bundlePath {
            let matches = NSWorkspace.shared.runningApplications.filter { $0.bundleURL?.path == bundle }
            if !matches.isEmpty {
                for app in matches { _ = force ? app.forceTerminate() : app.terminate() }
                return
            }
        }
        // Not a GUI app (e.g. a group of node processes): signal each pid we own.
        // SIGCONT too, so a paused process can act on the SIGTERM.
        let signal = force ? SIGKILL : SIGTERM
        for pid in group.pids {
            kill(pid, signal)
            kill(pid, SIGCONT)
        }
    }
}
