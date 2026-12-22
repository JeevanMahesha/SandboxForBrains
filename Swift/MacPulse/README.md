# MacPulse

A tiny native macOS menu bar app that shows why your Mac is slow: CPU, memory
(with **pressure** and **swap**), storage, battery, thermal state, and the top 5
apps hogging memory or CPU. Built because many sub-agent processes on a
fanless MacBook Air push it into swap and it freezes, so it watches for that
freeze coming and lets you **pause** the process tree causing it before it lands.

Requires **macOS 26** or later (the popover uses Liquid Glass).

## What it shows

- **Menu bar:** `CPU 23%  RAM 71%` plus a dot colored by **freeze risk** (green Low / yellow Rising / red High).
- **Popover:** collapsible metric cards, each a pane of Liquid Glass that reacts to a press and springs open.
  Each card shows a progress bar plus a line of basics; click its header to expand the details (open/closed
  state is remembered). Bars turn orange from 70% and red from 85%, and a collapsed card shows a red glass
  warning badge once it reaches 85%.
  - **Freeze risk** banner at the top, only while risk is Rising or High: the reason (swap growth, pressure)
    and **Pause** / **Quit tree** for the biggest tree that can be paused.
  - **CPU:** chip, performance / efficiency core counts; expanded: a live bar per core and a history sparkline.
  - **GPU:** utilization and core count; expanded: renderer / tiler load, GPU memory, history.
  - **Memory:** used of total, pressure and swap; expanded: app / wired / compressed, history.
  - **Network:** live speed; expanded: history and the speed test.
  - **Storage / Battery:** side by side while collapsed, full width when either is expanded.
  - **Top 5 apps** is always visible.
  - **Paused** lists trees MacPulse has paused, how long ago, with **Resume** and **Quit**.
  The popover scrolls if it is ever taller than the screen.
- **Network:** live download / upload speed with a 5 minute sparkline (read from interface counters,
  so it costs nothing and sends no traffic), plus a **Run speed test** button that uses Apple's built-in
  `networkQuality` tool to measure download, upload, latency and responsiveness. The test saturates the
  link for up to 20 s and transfers 100+ MB, so it only runs when you click it.
- **Top 5 apps** by Memory (default) or CPU. Child and helper processes are grouped under the app that
  owns them, so 40 Edge helpers show as one row. A **command-line tree** (a process started by an app or a
  shell, plus everything under it) is its own row, named after its root and working folder:
  `claude — SandboxForBrains · 15 processes`, so sub-agents no longer hide inside the Code or Terminal row.
  Shells stay with their app, and daemons still group by name. Each row has **Quit** (graceful) /
  **Force Quit**, with a confirmation; command-line trees also get **Pause**.
- **Freeze risk**, worked out every sample from swap growth over the last 2 minutes:
  - **Rising:** swap grew 512 MB or more, or memory pressure is at warning.
  - **High:** swap grew 1 GB or more **and** (pressure is warning or worse, or compressed memory is 30% of RAM
    or more), held for 20 s. Critical pressure is High at once.
  - All thresholds live in `FreezeRisk.Config`.
- **Pause** stops a whole tree with `SIGSTOP`: its memory stops growing at once and no work is lost.
  **Resume** sends `SIGCONT`; **Quit tree** sends `SIGTERM` (plus `SIGCONT`, so a paused process can exit) and
  `SIGKILL` 5 s later to anything left. Safety rules:
  - only command-line trees and your own non-app processes can be paused, never a GUI app;
  - every signal is checked against the process start time recorded at pause time, so a reused pid is never touched;
  - quitting MacPulse resumes everything it paused, and paused trees are saved so a relaunch after a crash resumes them;
  - nothing is paused or quit automatically.
- **Native notifications**:
  - **Freeze risk High** ("Your Mac may freeze soon"): names the biggest process group and has **Pause tree**
    and **Quit tree** buttons (just **Quit** for an app). It fires once, re-arms after 2 minutes at Low, and
    never within 10 minutes of the last one. It replaces the old swap-full and critical-pressure alerts.
  - **Still paused**: one reminder after a tree has been paused for 15 minutes, with **Resume** and **Quit tree**.
  - At **85%**, each naming the top offender where one exists:
    - **CPU, GPU, memory:** 85% or more for 30 s
    - **Storage:** 85% full, then a reminder every 24 hours while it stays full
    - **Battery:** 85% drained (15% left) and not plugged in
  - **Thermal** state serious or critical, with a 10 minute cooldown.
  - **Network** has no alert: a connection has no fixed maximum to take a percentage of.

  Each 85% metric alerts once per crossing and only re-arms after dropping below 80%, so it won't repeat
  while it stays high. The 30 s hold must be continuous at 85% or more: dipping under 85% restarts it.
  To see the notification buttons without hovering, set MacPulse to **Alerts** in System Settings → Notifications.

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
| `Sources/MacPulse/ProcessSampler.swift` | libproc sampling, app and command-line tree grouping, working folder |
| `Sources/MacPulse/FreezeRisk.swift` | pure freeze-risk state machine (Low / Rising / High) and its `Config` |
| `Sources/MacPulse/TreeControl.swift` | pause / resume / quit whole trees, pid-reuse guard, crash recovery |
| `Sources/MacPulse/NetworkMetrics.swift` | live up/down throughput from `getifaddrs` byte counters |
| `Sources/MacPulse/SpeedTest.swift` | on-demand speed test via `/usr/bin/networkQuality -c` and JSON parsing |
| `Sources/MacPulse/Alerts.swift` | pure alert rules, freeze-risk notification text, delivery and buttons |
| `Sources/MacPulse/Monitor.swift` | sampling loop, history, freeze risk, tree actions, launch-at-login |
| `Sources/MacPulse/ContentView.swift` | popover UI |
| `Sources/MacPulse/QuitActions.swift` | Quit / Force Quit with protected-app list |
| `Scripts/make-icon.swift` | regenerates `Resources/AppIcon.icns` (`swift Scripts/make-icon.swift`) |

## Tests

`Tests/MacPulseTests` uses Swift Testing (`@Test`, `#expect`) and runs with the Command Line Tools alone:

```bash
swift test
```

## Notes

- Not sandboxed: reading other apps' process stats is blocked by the App Sandbox. Personal use only, not App Store.
- Can only quit processes owned by your user. Finder, Dock, WindowServer and system apps are protected.
- macOS grows swap dynamically, so "swap % full" is relative to the current swap file size.
