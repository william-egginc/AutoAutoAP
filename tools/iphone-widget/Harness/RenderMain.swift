import SwiftUI
import AppKit

@MainActor func render(_ view: some View, to path: String) {
    let r = ImageRenderer(content: view)
    r.scale = 3
    guard let img = r.nsImage, let tiff = img.tiffRepresentation, let rep = NSBitmapImageRep(data: tiff), let png = rep.representation(using: .png, properties: [:]) else { print("no image for \(path)"); return }
    try? png.write(to: URL(fileURLWithPath: path))
}

@MainActor func run() {
    let out = CommandLine.arguments[1]
    let now = Date().timeIntervalSince1970
    let samples = PreviewSamples.all(now: now)
    let comp = PreviewSamples.companion(now: now)
    func st(_ s: PreviewSample) -> AccountState { AccountState(account: Account(id: s.title), label: s.label, loaded: s.loaded, checkedAt: s.checkedAt) }
    // Design (19 Dec): the review sheets are on a plain background with the opaque card, so the rings can be judged without a wallpaper; the translucent ones are kept apart.
    // A close-up (the first nine states, small and medium, big) to judge the rings' details.
    for dark in [false, true] {
        let close = VStack(alignment: .leading, spacing: 10) {
            ForEach(Array(samples.prefix(2).enumerated()), id: \.offset) { _, s in
                HStack(alignment: .top, spacing: 10) {
                    PreviewCard(family: .systemSmall, accounts: [st(s)], dark: dark, large: false, fill: .solid)
                    PreviewCard(family: .systemMedium, accounts: [st(s), st(comp)], dark: dark, large: false, fill: .solid)
                }
            }
            HStack(alignment: .top, spacing: 10) {
                PreviewCard(family: .systemSmall, accounts: [st(samples[5])], dark: dark, large: false, fill: .solid)
                PreviewCard(family: .systemSmall, accounts: [st(samples[6])], dark: dark, large: false, fill: .solid)
                PreviewCard(family: .systemSmall, accounts: [st(samples[10])], dark: dark, large: false, fill: .solid)
            }
        }
        .padding(12)
        .background(dark ? Color.black : Color.white)
        render(close, to: out + "/closeup-" + (dark ? "dark" : "light") + ".png")
    }
    for fill in [CardFill.solid, CardFill.translucent] {
        for dark in [false, true] {
            let sheet = VStack(alignment: .leading, spacing: 12) {
                ForEach(Array(samples.enumerated()), id: \.offset) { _, s in
                    VStack(alignment: .leading, spacing: 4) {
                        Text(s.title).font(.system(size: 11)).foregroundColor(.gray)
                        HStack(alignment: .top, spacing: 12) {
                            PreviewCard(family: .systemSmall, accounts: [st(s)], dark: dark, large: false, fill: fill)
                            PreviewCard(family: .systemMedium, accounts: [st(s), st(comp)], dark: dark, large: false, fill: fill)
                        }
                    }
                }
            }
            .padding(16)
            .background(dark ? Color.black : Color.white)
            render(sheet, to: out + "/" + (dark ? "dark" : "light") + (fill == .solid ? "" : "-translucent") + ".png")
        }
    }
}
@main struct Runner { @MainActor static func main() { run() } }
