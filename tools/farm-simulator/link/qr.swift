// The pairing code as a picture: swift link/qr.swift <text> <file.png>
import CoreImage; import AppKit
let a = CommandLine.arguments, f = CIFilter(name: "CIQRCodeGenerator")!; f.setValue(a[1].data(using: .utf8)!, forKey: "inputMessage"); f.setValue("M", forKey: "inputCorrectionLevel")
let big = f.outputImage!.transformed(by: CGAffineTransform(scaleX: 8, y: 8)), rep = NSBitmapImageRep(ciImage: big); try! rep.representation(using: .png, properties: [:])!.write(to: URL(fileURLWithPath: a[2]))
