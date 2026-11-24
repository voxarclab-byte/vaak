import Foundation
import LinkPresentation
import UIKit

enum VaakExport {
    static func safeFilename(_ raw: String, format: String) -> String {
        let ext: String
        switch format {
        case "md", "txt", "pdf", "srt", "vaak", "docx":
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

    static func write(data: Data, filename: String, format: String) throws -> URL {
        let url = FileManager.default.temporaryDirectory.appendingPathComponent(safeFilename(filename, format: format))
        try data.write(to: url, options: .atomic)
        return url
    }

    static func kindName(for format: String) -> String {
        switch format {
        case "pdf":
            return "PDF"
        case "md":
            return "Markdown notes"
        case "srt":
            return "Subtitles"
        case "docx":
            return "Word document"
        case "vaak":
            return "Encrypted Vaak backup"
        default:
            return "Text notes"
        }
    }
}

/// Shares an exported file with a readable title and icon in the share sheet
/// header, and uses the meeting title as the subject in Mail.
final class VaakShareItem: NSObject, UIActivityItemSource {
    private let url: URL
    private let title: String
    private let format: String

    init(url: URL, title: String?, format: String) {
        self.url = url
        let fallback = url.deletingPathExtension().lastPathComponent
        let trimmed = title?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        self.title = trimmed.isEmpty ? fallback : trimmed
        self.format = format
        super.init()
    }

    func activityViewControllerPlaceholderItem(_ activityViewController: UIActivityViewController) -> Any {
        url
    }

    func activityViewController(_ activityViewController: UIActivityViewController, itemForActivityType activityType: UIActivity.ActivityType?) -> Any? {
        url
    }

    func activityViewController(_ activityViewController: UIActivityViewController, subjectForActivityType activityType: UIActivity.ActivityType?) -> String {
        title
    }

    func activityViewControllerLinkMetadata(_ activityViewController: UIActivityViewController) -> LPLinkMetadata? {
        let metadata = LPLinkMetadata()
        metadata.title = "\(title) · \(VaakExport.kindName(for: format))"
        metadata.originalURL = url
        metadata.url = url
        let symbol = format == "pdf" ? "doc.richtext" : (format == "vaak" ? "lock.doc" : "doc.text")
        if let image = UIImage(systemName: symbol) {
            metadata.iconProvider = NSItemProvider(object: image)
        }
        return metadata
    }
}
