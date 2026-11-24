import Foundation
import UIKit

enum VaakExport {
    static func safeFilename(_ raw: String, format: String) -> String {
        let ext: String
        switch format {
        case "md", "txt", "pdf":
            ext = format
        default:
            ext = "txt"
        }
        var stem = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        let suffix = ".\(ext)"
        if stem.lowercased().hasSuffix(suffix) {
            stem = String(stem.dropLast(suffix.count))
        }
        let allowed = CharacterSet.alphanumerics.union(CharacterSet(charactersIn: " -_"))
        let cleaned = String(stem.unicodeScalars.map { scalar in
            allowed.contains(scalar) ? Character(scalar) : "-"
        }).trimmingCharacters(in: .whitespaces)
        let base = cleaned.isEmpty ? "Vaak notes" : String(cleaned.prefix(80))
        return "\(base).\(ext)"
    }

    static func pdfData(from text: String) -> Data {
        let page = CGRect(x: 0, y: 0, width: 612, height: 792)
        let renderer = UIGraphicsPDFRenderer(bounds: page)
        let font = UIFont.systemFont(ofSize: 11)
        let margin: CGFloat = 48
        let maxWidth = page.width - margin * 2
        let attributes: [NSAttributedString.Key: Any] = [.font: font]
        return renderer.pdfData { context in
            var y = margin
            context.beginPage()
            let lines = text.isEmpty ? [" "] : text.components(separatedBy: "\n")
            for rawLine in lines {
                let line = rawLine.isEmpty ? " " : rawLine
                let bounds = (line as NSString).boundingRect(
                    with: CGSize(width: maxWidth, height: .greatestFiniteMagnitude),
                    options: [.usesLineFragmentOrigin, .usesFontLeading],
                    attributes: attributes,
                    context: nil
                )
                let height = max(font.lineHeight, ceil(bounds.height))
                if y + height > page.height - margin {
                    context.beginPage()
                    y = margin
                }
                (line as NSString).draw(
                    in: CGRect(x: margin, y: y, width: maxWidth, height: height),
                    withAttributes: attributes
                )
                y += height
            }
        }
    }

    static func write(text: String, filename: String, format: String) throws -> URL {
        let url = FileManager.default.temporaryDirectory.appendingPathComponent(safeFilename(filename, format: format))
        if format == "pdf" {
            try pdfData(from: text).write(to: url, options: .atomic)
        } else {
            try Data(text.utf8).write(to: url, options: .atomic)
        }
        return url
    }
}
