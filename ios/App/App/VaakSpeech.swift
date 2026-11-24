import Foundation
import Speech

enum VaakSpeech {
    /// en-IN and hi-IN are the no-key defaults. ta-IN is used only when the device lists it.
    static func localeIdentifier(for language: String, supported: Set<String>) -> String? {
        let normalized = Set(supported.map(normalize))
        let requested: String
        switch language {
        case "en":
            requested = "en-IN"
        case "hi":
            requested = "hi-IN"
        case "ta":
            requested = "ta-IN"
        case "auto":
            requested = "en-IN"
        default:
            requested = normalize(language)
        }
        if normalized.contains(requested) {
            return requested
        }
        if language == "auto" || language == "en" {
            if normalized.contains("en-IN") { return "en-IN" }
            if normalized.contains("hi-IN") { return "hi-IN" }
            if normalized.contains("ta-IN") { return "ta-IN" }
        }
        return nil
    }

    static func supportedIdentifiers() -> Set<String> {
        Set(SFSpeechRecognizer.supportedLocales().map { normalize($0.identifier) })
    }

    static func normalize(_ identifier: String) -> String {
        identifier.replacingOccurrences(of: "_", with: "-")
    }
}
