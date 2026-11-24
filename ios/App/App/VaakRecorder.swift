import ActivityKit
import AVFoundation
import Foundation

enum VaakRecorderError: LocalizedError {
    case alreadyRecording
    case notRecording
    case noInput

    var errorDescription: String? {
        switch self {
        case .alreadyRecording:
            return "Vaak is already recording."
        case .notRecording:
            return "Vaak is not recording."
        case .noInput:
            return "This iPhone has no microphone input."
        }
    }
}

struct VaakRecordingFile {
    let url: URL
    let duration: Double
}

/// Records with AVAudioEngine while the audio session is active.
/// The session is deactivated as soon as the user stops, so the audio
/// background mode does not keep Vaak alive after the recording ends.
final class VaakRecorder {
    static let shared = VaakRecorder()

    private let engine = AVAudioEngine()
    private let lock = NSLock()
    private var writing = false
    private var handle: FileHandle?
    private var url: URL?
    private var sampleRate: Double = 44_100
    private var dataBytes: UInt32 = 0
    private var startedAt: Date?
    private var levelHandler: ((Float) -> Void)?
    private var lastLevelAt = Date.distantPast

    func start(onLevel: @escaping (Float) -> Void) throws {
        if writing { throw VaakRecorderError.alreadyRecording }
        let session = AVAudioSession.sharedInstance()
        try session.setCategory(.playAndRecord, mode: .spokenAudio, options: [.defaultToSpeaker, .allowBluetooth])
        try session.setActive(true)
        let input = engine.inputNode
        let format = input.outputFormat(forBus: 0)
        guard format.sampleRate > 0, format.channelCount > 0 else { throw VaakRecorderError.noInput }
        sampleRate = format.sampleRate
        let dest = FileManager.default.temporaryDirectory.appendingPathComponent("vaak-\(UUID().uuidString).wav")
        FileManager.default.createFile(atPath: dest.path, contents: Data(count: 44))
        let fileHandle = try FileHandle(forWritingTo: dest)
        handle = fileHandle
        url = dest
        dataBytes = 0
        let started = Date()
        startedAt = started
        levelHandler = onLevel
        writing = true
        input.installTap(onBus: 0, bufferSize: 4096, format: format) { [weak self] buffer, _ in
            self?.consume(buffer)
        }
        do {
            engine.prepare()
            try engine.start()
        } catch {
            writing = false
            input.removeTap(onBus: 0)
            try? fileHandle.close()
            try? session.setActive(false, options: [.notifyOthersOnDeactivation])
            throw error
        }
        VaakActivity.start(at: started)
    }

    func stop() throws -> VaakRecordingFile {
        lock.lock()
        let active = writing
        writing = false
        let dest = url
        let fileHandle = handle
        let bytes = dataBytes
        let rate = sampleRate
        let started = startedAt
        handle = nil
        url = nil
        startedAt = nil
        levelHandler = nil
        lock.unlock()
        guard active, let dest, let fileHandle, let started else { throw VaakRecorderError.notRecording }
        engine.inputNode.removeTap(onBus: 0)
        engine.stop()
        try fileHandle.seek(toOffset: 0)
        try fileHandle.write(contentsOf: wavHeader(dataBytes: bytes, sampleRate: UInt32(rate.rounded())))
        try fileHandle.close()
        VaakActivity.stop()
        try? AVAudioSession.sharedInstance().setActive(false, options: [.notifyOthersOnDeactivation])
        return VaakRecordingFile(url: dest, duration: Date().timeIntervalSince(started))
    }

    private func consume(_ buffer: AVAudioPCMBuffer) {
        guard let channels = buffer.floatChannelData else { return }
        let frames = Int(buffer.frameLength)
        guard frames > 0 else { return }
        var pcm = Data()
        pcm.reserveCapacity(frames * 2)
        let samples = channels[0]
        var sum: Float = 0
        for index in 0..<frames {
            let sample = max(-1, min(1, samples[index]))
            sum += sample * sample
            var value = Int16(sample < 0 ? sample * 32_768 : sample * 32_767).littleEndian
            withUnsafeBytes(of: &value) { pcm.append(contentsOf: $0) }
        }
        lock.lock()
        if writing {
            try? handle?.write(contentsOf: pcm)
            dataBytes += UInt32(pcm.count)
        }
        let handler = levelHandler
        let shouldEmit = Date().timeIntervalSince(lastLevelAt) > 0.08
        if shouldEmit { lastLevelAt = Date() }
        lock.unlock()
        if shouldEmit {
            handler?(min(1, sqrt(sum / Float(frames)) * 4))
        }
    }

    private func wavHeader(dataBytes: UInt32, sampleRate: UInt32) -> Data {
        let channels: UInt16 = 1
        let bits: UInt16 = 16
        let byteRate = sampleRate * UInt32(channels) * UInt32(bits / 8)
        let blockAlign = channels * (bits / 8)
        var data = Data()
        data.append(contentsOf: [0x52, 0x49, 0x46, 0x46])
        data.append(little32(36 + dataBytes))
        data.append(contentsOf: [0x57, 0x41, 0x56, 0x45])
        data.append(contentsOf: [0x66, 0x6D, 0x74, 0x20])
        data.append(little32(16))
        data.append(little16(1))
        data.append(little16(channels))
        data.append(little32(sampleRate))
        data.append(little32(byteRate))
        data.append(little16(blockAlign))
        data.append(little16(bits))
        data.append(contentsOf: [0x64, 0x61, 0x74, 0x61])
        data.append(little32(dataBytes))
        return data
    }

    private func little16(_ value: UInt16) -> Data {
        var little = value.littleEndian
        return withUnsafeBytes(of: &little) { Data($0) }
    }

    private func little32(_ value: UInt32) -> Data {
        var little = value.littleEndian
        return withUnsafeBytes(of: &little) { Data($0) }
    }
}

enum VaakActivity {
    static func start(at date: Date) {
        if #available(iOS 16.1, *) {
            VaakActivityBox.shared.start(at: date)
        }
    }

    static func stop() {
        if #available(iOS 16.1, *) {
            VaakActivityBox.shared.stop()
        }
    }
}

@available(iOS 16.1, *)
final class VaakActivityBox {
    static let shared = VaakActivityBox()
    private var activity: Activity<VaakRecordingAttributes>?

    func start(at date: Date) {
        guard ActivityAuthorizationInfo().areActivitiesEnabled else { return }
        let attributes = VaakRecordingAttributes(title: "Vaak")
        let state = VaakRecordingAttributes.ContentState(startedAt: date)
        if #available(iOS 16.2, *) {
            activity = try? Activity.request(
                attributes: attributes,
                content: ActivityContent(state: state, staleDate: nil),
                pushType: nil
            )
        } else {
            activity = try? Activity.request(attributes: attributes, contentState: state, pushType: nil)
        }
    }

    func stop() {
        let current = activity
        activity = nil
        let state = VaakRecordingAttributes.ContentState(startedAt: Date())
        Task {
            if #available(iOS 16.2, *) {
                let content: ActivityContent<VaakRecordingAttributes.ContentState>? = nil
                await current?.end(content, dismissalPolicy: .immediate)
            } else {
                await current?.end(using: state, dismissalPolicy: .immediate)
            }
        }
    }
}
