# MacPulse

A tiny native macOS menu bar app that shows why your Mac is slow: CPU, memory
(with **pressure** and **swap**), storage, battery, thermal state, and the top 5
apps hogging memory or CPU. Built because many sub-agent processes on a
fanless MacBook Air push it into swap and it freezes.

## What it shows

- **Menu bar:** `CPU 23%  RAM 71%` plus a dot colored by memory pressure (green / yellow / red).
- **Popover:** collapsible metric cards. Each card shows a progress bar plus a line of basics; click its
  header to expand the details (open/closed state is remembered). Bars turn orange from 70% and red from
  85%, and a collapsed card shows a warning badge once it reaches 85%.
  - **CPU:** chip, performance / efficiency core counts; expanded: a live bar per core and a history sparkline.
  - **GPU:** utilization and core count; expanded: renderer / tiler load, GPU memory, history.
  - **Memory:** used of total, pressure and swap; expanded: app / wired / compressed, history.
  - **Network:** live speed; expanded: history and the speed test.
  - **Storage / Battery:** side by side while collapsed, full width when either is expanded.
  - **Top 5 apps** is always visible.
  The popover scrolls if it is ever taller than the screen.
- **Network:** live download / upload speed with a 5 minute sparkline (read from interface counters,
  so it costs nothing and sends no traffic), plus a **Run speed test** button that uses Apple's built-in
  `networkQuality` tool to measure download, upload, latency and responsiveness. The test saturates the
  link for up to 20 s and transfers 100+ MB, so it only runs when you click it.
- **Top 5 apps** by Memory (default) or CPU. Child and helper processes are grouped under the app that
  owns them, so 40 Edge helpers show as one row. Each row has **Quit** (graceful) / **Force Quit**, with a confirmation.
- **Native notifications** at **85%**, each naming the top offender where one exists:
  - **CPU, GPU, memory:** 85% or more for 30 s
  - **Swap:** 85% full and at least 2 GB. macOS grows the swap file in steps, so swap only re-arms once it
    has emptied below 2 GB, not when the percentage dips
  - **Storage:** 85% full, then a reminder every 24 hours while it stays full
  - **Battery:** 85% drained (15% left) and not plugged in
  - **Memory pressure** critical and **thermal** state serious or critical (separate signals, unchanged)
  - **Network** has no alert: a connection has no fixed maximum to take a percentage of.

  Each metric alerts once per crossing and only re-arms after dropping below 80%, so it won't repeat
  while it stays high. The 30 s hold must be continuous at 85% or more: dipping under 85% restarts it.
  Memory pressure and thermal alerts, which would otherwise repeat every sample, have a 10 minute cooldown.

Sampling is every 2 s while the popover is open and every 5 s otherwise
(about 0.7% CPU and about 17 MB footprint when idle).

## Build and run

Only the Swift toolchain / Command Line Tools are needed (no Xcode).

```bash
cd Swift/MacPulse
Scripts/build-app.sh          # builds build/MacPulse.app (ad-hoc signed)
open build/MacPulse.app
```

For **Launch at login**, copy the app to `/Applications` first:

```bash
cp -R build/MacPulse.app /Applications/
```

First launch: right-click the app, then Open, and allow notifications when asked.

## Layout

| File | Purpose |
|---|---|
| `Sources/MacPulse/SystemMetrics.swift` | CPU, memory, swap, pressure, storage, battery via Mach / sysctl / IOKit |
| `Sources/MacPulse/ProcessSampler.swift` | libproc sampling and app grouping |
| `Sources/MacPulse/NetworkMetrics.swift` | live up/down throughput from `getifaddrs` byte counters |
| `Sources/MacPulse/SpeedTest.swift` | on-demand speed test via `/usr/bin/networkQuality -c` and JSON parsing |
| `Sources/MacPulse/Alerts.swift` | pure alert rules plus notification delivery |
| `Sources/MacPulse/Monitor.swift` | sampling loop, history, launch-at-login |
| `Sources/MacPulse/ContentView.swift` | popover UI |
| `Sources/MacPulse/QuitActions.swift` | Quit / Force Quit with protected-app list |
| `Scripts/make-icon.swift` | regenerates `Resources/AppIcon.icns` (`swift Scripts/make-icon.swift`) |

## Tests

`Tests/MacPulseTests` is XCTest and needs full Xcode (`swift test`). The Command Line
Tools alone ship neither XCTest nor the Swift Testing macros.

## Notes

- Not sandboxed: reading other apps' process stats is blocked by the App Sandbox. Personal use only, not App Store.
- Can only quit processes owned by your user. Finder, Dock, WindowServer and system apps are protected.
- macOS grows swap dynamically, so "swap % full" is relative to the current swap file size.
