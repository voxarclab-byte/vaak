import AVFoundation
import Capacitor
import Foundation
import Speech
import UIKit
import UserNotifications

@objc(VaakIosPlugin)
public class VaakIosPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "VaakIosPlugin"
    public let jsName = "VaakIos"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "startRecording", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "stopRecording", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "stageAudio", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "transcribe", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "exportDocument", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "notifyFinished", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "consumeStartRequest", returnType: CAPPluginReturnPromise),
    ]

    private var speechTask: SFSpeechRecognitionTask?

    override public func load() {
        NotificationCenter.default.addObserver(
            self,
            selector: #selector(onStartRequest),
            name: .vaakStartRecording,
            object: nil
        )
    }

    @objc func onStartRequest() {
        UserDefaults.standard.set(false, forKey: VaakStart.pendingKey)
        notifyListeners("startRecording", data: [String: Any](), retainUntilConsumed: true)
    }

    @objc func consumeStartRequest(_ call: CAPPluginCall) {
        let pending = UserDefaults.standard.bool(forKey: VaakStart.pendingKey)
        if pending {
            UserDefaults.standard.set(false, forKey: VaakStart.pendingKey)
        }
        call.resolve(["start": pending])
    }

    @objc func startRecording(_ call: CAPPluginCall) {
        VaakRecorder.requestMicrophone { granted in
            guard granted else {
                DispatchQueue.main.async {
                    call.reject("Microphone permission was denied. Allow the microphone for Vaak in Settings, then tap Record again.")
                }
                return
            }
            // The recorder does its audio work on its own queue and calls back on main.
            VaakRecorder.shared.start(onLevel: { [weak self] level in
                self?.notifyListeners("level", data: ["value": Double(level)])
            }) { error in
                if let error {
                    call.reject(error.localizedDescription)
                } else {
                    call.resolve(["started": true])
                }
            }
        }
    }

    @objc func stopRecording(_ call: CAPPluginCall) {
        VaakRecorder.shared.stop { result in
            switch result {
            case .success(let recording):
                call.resolve([
                    "path": recording.url.path,
                    "durationSec": recording.duration,
                ])
            case .failure(let error):
                call.reject(error.localizedDescription)
            }
        }
    }

    @objc func stageAudio(_ call: CAPPluginCall) {
        guard let base64 = call.getString("base64"), let data = Data(base64Encoded: base64) else {
            call.reject("The audio could not be read.")
            return
        }
        let original = call.getString("filename") ?? "audio.wav"
        let ext = (original as NSString).pathExtension
        let suffix = ext.isEmpty ? ".audio" : ".\(ext)"
        let url = FileManager.default.temporaryDirectory.appendingPathComponent("vaak-stage-\(UUID().uuidString)\(suffix)")
        do {
            try data.write(to: url, options: .atomic)
            call.resolve(["path": url.path])
        } catch {
            call.reject("The audio could not be saved on this iPhone.")
        }
    }

    @objc func transcribe(_ call: CAPPluginCall) {
        let path = call.getString("path") ?? ""
        let language = call.getString("language") ?? "auto"
        let url = URL(fileURLWithPath: path)
        guard FileManager.default.fileExists(atPath: path) else {
            call.resolve(emptySpeech(reason: "The recording file is missing."))
            return
        }
        SFSpeechRecognizer.requestAuthorization { [weak self] status in
            guard let self else { return }
            guard status == .authorized else {
                call.resolve(self.emptySpeech(reason: "Speech recognition permission was denied."))
                return
            }
            let supported = VaakSpeech.supportedIdentifiers()
            guard let identifier = VaakSpeech.localeIdentifier(for: language, supported: supported) else {
                call.resolve(self.emptySpeech(reason: "On-device speech recognition does not support that language."))
                return
            }
            guard let recognizer = SFSpeechRecognizer(locale: Locale(identifier: identifier)), recognizer.isAvailable else {
                call.resolve(self.emptySpeech(reason: "Speech recognition is not available right now."))
                return
            }
            guard recognizer.supportsOnDeviceRecognition else {
                call.resolve(self.emptySpeech(reason: "On-device recognition is not available for \(identifier)."))
                return
            }
            let request = SFSpeechURLRecognitionRequest(url: url)
            request.requiresOnDeviceRecognition = true
            request.shouldReportPartialResults = false
            self.speechTask?.cancel()
            let once = SpeechOnce()
            DispatchQueue.main.asyncAfter(deadline: .now() + 120) { [weak self] in
                once.finish {
                    self?.speechTask?.cancel()
                    call.resolve(self?.emptySpeech(reason: "On-device recognition took too long.") ?? [
                        "ok": false,
                        "text": "",
                        "language": "",
                        "reason": "On-device recognition took too long.",
                        "segments": [[String: Any]](),
                    ])
                }
            }
            self.speechTask = recognizer.recognitionTask(with: request) { result, error in
                if let result, result.isFinal {
                    once.finish {
                        let segments: [[String: Any]] = result.bestTranscription.segments.map { segment in
                            [
                                "text": segment.substring,
                                "start": segment.timestamp,
                                "duration": segment.duration,
                            ]
                        }
                        call.resolve([
                            "ok": true,
                            "text": result.bestTranscription.formattedString,
                            "language": identifier,
                            "segments": segments,
                        ])
                    }
                    return
                }
                if error != nil && result == nil {
                    once.finish {
                        call.resolve(self.emptySpeech(reason: "On-device recognition could not read this audio."))
                    }
                }
            }
        }
    }

    @objc func exportDocument(_ call: CAPPluginCall) {
        let text = call.getString("text") ?? ""
        let format = call.getString("format") ?? "txt"
        let filename = call.getString("filename") ?? "Vaak notes.\(format)"
        let title = call.getString("title")
        let base64 = call.getString("base64")
        DispatchQueue.main.async {
            do {
                let url: URL
                if let base64 {
                    guard let data = Data(base64Encoded: base64) else {
                        call.reject("Vaak could not prepare that file.")
                        return
                    }
                    url = try VaakExport.write(data: data, filename: filename, format: format)
                } else {
                    url = try VaakExport.write(text: text, filename: filename, format: format)
                }
                guard let presenter = self.bridge?.viewController else {
                    call.reject("Vaak could not open the share sheet.")
                    return
                }
                let item = VaakShareItem(url: url, title: title, format: format)
                let controller = UIActivityViewController(activityItems: [item], applicationActivities: nil)
                if let popover = controller.popoverPresentationController {
                    popover.sourceView = presenter.view
                    let bounds = presenter.view.bounds
                    popover.sourceRect = CGRect(x: bounds.midX, y: bounds.midY, width: 1, height: 1)
                    popover.permittedArrowDirections = []
                }
                controller.completionWithItemsHandler = { _, completed, _, error in
                    if let error {
                        call.reject(error.localizedDescription)
                    } else {
                        // Closing the sheet is not an error; the web side stays quiet.
                        call.resolve(["shared": completed])
                    }
                }
                presenter.present(controller, animated: true)
            } catch {
                call.reject("Vaak could not prepare that file.")
            }
        }
    }

    @objc func notifyFinished(_ call: CAPPluginCall) {
        let title = call.getString("title") ?? "Transcript ready"
        let body = call.getString("body") ?? "Your Vaak transcript is ready."
        let center = UNUserNotificationCenter.current()
        center.requestAuthorization(options: [.alert, .sound]) { granted, _ in
            guard granted else {
                call.resolve()
                return
            }
            let content = UNMutableNotificationContent()
            content.title = title
            content.body = body
            content.sound = .default
            let request = UNNotificationRequest(identifier: UUID().uuidString, content: content, trigger: nil)
            center.add(request) { _ in
                call.resolve()
            }
        }
    }

    private func emptySpeech(reason: String) -> [String: Any] {
        [
            "ok": false,
            "text": "",
            "language": "",
            "reason": reason,
            "segments": [[String: Any]](),
        ]
    }
}

private final class SpeechOnce {
    private var finished = false
    func finish(_ body: () -> Void) {
        if finished { return }
        finished = true
        body()
    }
}
