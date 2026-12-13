// Generates Resources/AppIcon.icns: a rounded square with a pulse waveform.
// Usage: swift Scripts/make-icon.swift   (run from Swift/MacPulse)
import AppKit

func render(pixels: Int) -> Data {
    let rep = NSBitmapImageRep(
        bitmapDataPlanes: nil, pixelsWide: pixels, pixelsHigh: pixels,
        bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true, isPlanar: false,
        colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)!
    NSGraphicsContext.saveGraphicsState()
    NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: rep)
    let ctx = NSGraphicsContext.current!.cgContext
    let s = CGFloat(pixels)

    // macOS icon grid: artwork fills ~80% of the canvas, rest is transparent margin.
    let inset = s * 0.098
    let rect = CGRect(x: inset, y: inset, width: s - inset * 2, height: s - inset * 2)
    let radius = rect.width * 0.2237
    let shape = CGPath(roundedRect: rect, cornerWidth: radius, cornerHeight: radius, transform: nil)

    // Soft drop shadow under the tile.
    ctx.saveGState()
    ctx.setShadow(offset: CGSize(width: 0, height: -s * 0.012), blur: s * 0.03,
                  color: NSColor.black.withAlphaComponent(0.35).cgColor)
    ctx.addPath(shape)
    ctx.setFillColor(NSColor(red: 0.05, green: 0.10, blue: 0.20, alpha: 1).cgColor)
    ctx.fillPath()
    ctx.restoreGState()

    // Background gradient (deep indigo to teal).
    ctx.saveGState()
    ctx.addPath(shape)
    ctx.clip()
    let colors = [NSColor(red: 0.10, green: 0.16, blue: 0.42, alpha: 1).cgColor,
                  NSColor(red: 0.04, green: 0.55, blue: 0.62, alpha: 1).cgColor] as CFArray
    let gradient = CGGradient(colorsSpace: CGColorSpaceCreateDeviceRGB(), colors: colors, locations: [0, 1])!
    ctx.drawLinearGradient(gradient, start: CGPoint(x: rect.minX, y: rect.maxY),
                           end: CGPoint(x: rect.maxX, y: rect.minY), options: [])
    // Subtle top highlight.
    let sheen = [NSColor.white.withAlphaComponent(0.18).cgColor, NSColor.white.withAlphaComponent(0).cgColor] as CFArray
    let sheenGradient = CGGradient(colorsSpace: CGColorSpaceCreateDeviceRGB(), colors: sheen, locations: [0, 1])!
    ctx.drawLinearGradient(sheenGradient, start: CGPoint(x: rect.midX, y: rect.maxY),
                           end: CGPoint(x: rect.midX, y: rect.midY), options: [])
    ctx.restoreGState()

    // Pulse waveform.
    func point(_ x: CGFloat, _ y: CGFloat) -> CGPoint {
        CGPoint(x: rect.minX + rect.width * x, y: rect.minY + rect.height * y)
    }
    let path = CGMutablePath()
    path.move(to: point(0.10, 0.50))
    path.addLine(to: point(0.33, 0.50))
    path.addLine(to: point(0.42, 0.72))
    path.addLine(to: point(0.53, 0.24))
    path.addLine(to: point(0.62, 0.58))
    path.addLine(to: point(0.67, 0.50))
    path.addLine(to: point(0.90, 0.50))

    let lineWidth = rect.width * 0.055
    ctx.saveGState()
    ctx.setLineCap(.round)
    ctx.setLineJoin(.round)
    ctx.setShadow(offset: .zero, blur: s * 0.035, color: NSColor(red: 0.5, green: 1, blue: 0.9, alpha: 0.9).cgColor)
    ctx.addPath(path)
    ctx.setLineWidth(lineWidth)
    ctx.setStrokeColor(NSColor.white.cgColor)
    ctx.strokePath()
    ctx.restoreGState()

    // Status dot at the end of the line (green = healthy), echoing the menu bar dot.
    let dotRadius = rect.width * 0.045
    let center = point(0.90, 0.50)
    ctx.setFillColor(NSColor(red: 0.30, green: 0.90, blue: 0.45, alpha: 1).cgColor)
    ctx.fillEllipse(in: CGRect(x: center.x - dotRadius, y: center.y - dotRadius, width: dotRadius * 2, height: dotRadius * 2))

    NSGraphicsContext.restoreGraphicsState()
    return rep.representation(using: .png, properties: [:])!
}

let fm = FileManager.default
let iconset = "build/AppIcon.iconset"
try? fm.removeItem(atPath: iconset)
try fm.createDirectory(atPath: iconset, withIntermediateDirectories: true)

let sizes: [(name: String, px: Int)] = [
    ("icon_16x16", 16), ("icon_16x16@2x", 32),
    ("icon_32x32", 32), ("icon_32x32@2x", 64),
    ("icon_128x128", 128), ("icon_128x128@2x", 256),
    ("icon_256x256", 256), ("icon_256x256@2x", 512),
    ("icon_512x512", 512), ("icon_512x512@2x", 1024),
]
for (name, px) in sizes {
    try render(pixels: px).write(to: URL(fileURLWithPath: "\(iconset)/\(name).png"))
}

let task = Process()
task.executableURL = URL(fileURLWithPath: "/usr/bin/iconutil")
task.arguments = ["-c", "icns", iconset, "-o", "Resources/AppIcon.icns"]
try task.run()
task.waitUntilExit()
guard task.terminationStatus == 0 else { fatalError("iconutil failed") }
try? fm.copyItem(atPath: "\(iconset)/icon_512x512@2x.png", toPath: "build/AppIcon-preview.png")
print("Wrote Resources/AppIcon.icns")
