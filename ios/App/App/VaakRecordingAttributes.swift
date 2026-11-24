import ActivityKit
import Foundation

@available(iOS 16.1, *)
struct VaakRecordingAttributes: ActivityAttributes {
    struct ContentState: Codable, Hashable {
        var startedAt: Date
    }

    var title: String
}
