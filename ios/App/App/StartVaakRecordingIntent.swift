import AppIntents
import Foundation

extension Notification.Name {
    static let vaakStartRecording = Notification.Name("VaakStartRecording")
}

enum VaakStart {
    static let pendingKey = "vaak.pendingStart"
}

@available(iOS 16.0, *)
struct StartVaakRecordingIntent: AppIntent {
    static var title: LocalizedStringResource = "Start Vaak recording"
    static var description = IntentDescription("Starts a Vaak microphone recording.")
    static var openAppWhenRun = true

    func perform() async throws -> some IntentResult {
        UserDefaults.standard.set(true, forKey: VaakStart.pendingKey)
        NotificationCenter.default.post(name: .vaakStartRecording, object: nil)
        return .result()
    }
}

@available(iOS 16.0, *)
struct VaakShortcuts: AppShortcutsProvider {
    static var appShortcuts: [AppShortcut] {
        AppShortcut(
            intent: StartVaakRecordingIntent(),
            phrases: [
                "Start \(.applicationName) recording",
                "Start recording with \(.applicationName)",
            ],
            shortTitle: "Start Vaak recording",
            systemImageName: "mic"
        )
    }
}
