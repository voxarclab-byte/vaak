import ActivityKit
import AVFoundation
import Foundation

enum VaakRecorderError: LocalizedError {
    case alreadyRecording
    case notRecording
    case noInput
    case permissionDenied
    case sessionFailed
    case engineFailed
    case fileFailed

    var errorDescription: String? {
        switch self {
        case .alreadyRecording:
            return "Vaak is already recording."
        case .notRecording:
            return "Vaak is not recording."
        case .noInput:
            return "No microphone is available right now. Check that nothing else is using it, then tap Record again."
        case .permissionDenied:
            return "Microphone permission was denied. Allow the microphone for Vaak in Settings, then tap Record again."
        case .sessionFailed:
            return "Vaak could not get the microphone. Another app may be using it. Try again in a moment."
        case .engineFailed:
            return "The microphone could not be started. Try again, or upload an audio file instead."
        case .fileFailed:
            return "Vaak could not create the recording file on this iPhone."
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
///
/// All AVAudioSession and AVAudioEngine work runs on `queue`, never on the
/// main thread. Touching `AVAudioEngine.inputNode` makes a synchronous call
/// into the audio server; if that call stalls, CoreAudio aborts the process
/// from inside `AURemoteIO::Initialize`, and a stalled main thread also
/// freezes the WebView. Every precondition that can be checked without that
/// call (permission, input availability, channel count, sample rate) is
/// checked first so a missing microphone ends in an error message instead.
final class VaakRecorder {
    static let shared = VaakRecorder()

    private let queue = DispatchQueue(label: "io.voxarc.vaak.recorder", qos: .userInitiated)
    private let lock = NSLock()

    // Owned by `queue`.
    private var engine: AVAudioEngine?
    private var tapInstalled = false
    private var observers: [NSObjectProtocol] = []
    private var simulatedTimer: DispatchSourceTimer?

    // Shared with the audio render thread; guarded by `lock`.
    private var writing = false
    private var handle: FileHandle?
    private var url: URL?
    private var fileFormat: AVAudioFormat?
    private var converter: AVAudioConverter?
    private var dataBytes: UInt32 = 0
    private var startedAt: Date?
    private var levelHandler: ((Float) -> Void)?
    private var lastLevelAt = Date.distantPast
    private var levelOverride: Float?

    /// UI tests on the iOS Simulator pass `-VaakSimulatedMicrophone`. A CI Mac
    /// often has no audio input and cannot answer the host microphone prompt,
    /// so the simulator's audio server never answers and CoreAudio aborts the
    /// app. This feeds generated input through the same file and level path
    /// instead. It is compiled out of device builds.
    static var useSimulatedMicrophone: Bool {
        #if targetEnvironment(simulator)
        return ProcessInfo.processInfo.arguments.contains("-VaakSimulatedMicrophone")
        #else
        return false
        #endif
    }

    static func requestMicrophone(_ done: @escaping (Bool) -> Void) {
        if #available(iOS 17.0, *) {
            AVAudioApplication.requestRecordPermission { granted in
                done(granted)
            }
        } else {
            AVAudioSession.sharedInstance().requestRecordPermission { granted in
                done(granted)
            }
        }
    }

    private static func microphoneGranted() -> Bool {
        if #available(iOS 17.0, *) {
            return AVAudioApplication.shared.recordPermission == .granted
        }
        return AVAudioSession.sharedInstance().recordPermission == .granted
    }

    /// Starts recording off the main thread. `completion` runs on the main thread.
    /// `onLevel` is called on the main thread about 12 times a second.
    func start(onLevel: @escaping (Float) -> Void, completion: @escaping (Error?) -> Void) {
        queue.async {
            var failure: Error?
            do {
                try self.startOnQueue(onLevel: onLevel)
            } catch {
                self.abandonOnQueue()
                failure = error
            }
            let outcome = failure
            DispatchQueue.main.async {
                completion(outcome)
            }
        }
    }

    /// Stops recording off the main thread. `completion` runs on the main thread.
    func stop(completion: @escaping (Result<VaakRecordingFile, Error>) -> Void) {
        queue.async {
            let result: Result<VaakRecordingFile, Error>
            do {
                result = .success(try self.stopOnQueue())
            } catch {
                result = .failure(error)
            }
            DispatchQueue.main.async {
                completion(result)
            }
        }
    }

    // MARK: - Start and stop (on `queue`)

    private func startOnQueue(onLevel: @escaping (Float) -> Void) throws {
        lock.lock()
        let busy = writing
        lock.unlock()
        if busy || engine != nil || simulatedTimer != nil { throw VaakRecorderError.alreadyRecording }

        let simulated = VaakRecorder.useSimulatedMicrophone
        if !simulated && !VaakRecorder.microphoneGranted() { throw VaakRecorderError.permissionDenied }

        let session = AVAudioSession.sharedInstance()
        do {
            try session.setCategory(.playAndRecord, mode: .spokenAudio, options: [.defaultToSpeaker, .allowBluetooth])
        } catch {
            do {
                try session.setCategory(.playAndRecord, mode: .default, options: [.defaultToSpeaker])
            } catch {
                throw VaakRecorderError.sessionFailed
            }
        }
        do {
            try session.setActive(true)
        } catch {
            throw VaakRecorderError.sessionFailed
        }

        if simulated {
            guard let format = AVAudioFormat(commonFormat: .pcmFormatFloat32, sampleRate: 44_100, channels: 1, interleaved: false) else {
                throw VaakRecorderError.engineFailed
            }
            let started = try beginFile(format: format, onLevel: onLevel)
            startSimulatedInput(format: format)
            VaakActivity.start(at: started)
            return
        }

        // These checks only ask the audio session, not the I/O unit, so they
        // cannot trigger the audio server stall described above.
        guard session.isInputAvailable else { throw VaakRecorderError.noInput }
        if let inputs = session.availableInputs, inputs.isEmpty { throw VaakRecorderError.noInput }
        guard session.inputNumberOfChannels > 0, session.sampleRate > 0 else { throw VaakRecorderError.noInput }

        let engine = AVAudioEngine()
        self.engine = engine
        let input = engine.inputNode
        let hardware = input.inputFormat(forBus: 0)
        let tapFormat = input.outputFormat(forBus: 0)
        guard hardware.sampleRate > 0, hardware.channelCount > 0, tapFormat.sampleRate > 0, tapFormat.channelCount > 0 else {
            throw VaakRecorderError.noInput
        }
        guard let fileFormat = AVAudioFormat(commonFormat: .pcmFormatFloat32, sampleRate: tapFormat.sampleRate, channels: 1, interleaved: false) else {
            throw VaakRecorderError.engineFailed
        }
        let started = try beginFile(format: fileFormat, onLevel: onLevel)
        // A nil format makes the tap use the bus's own format, so it can never
        // mismatch the hardware rate (which raises an Objective-C exception).
        input.installTap(onBus: 0, bufferSize: 4096, format: nil) { [weak self] buffer, _ in
            self?.consume(buffer)
        }
        tapInstalled = true
        engine.prepare()
        do {
            try engine.start()
        } catch {
            throw VaakRecorderError.engineFailed
        }
        observe(engine: engine)
        VaakActivity.start(at: started)
    }

    private func stopOnQueue() throws -> VaakRecordingFile {
        lock.lock()
        let active = writing
        writing = false
        let dest = url
        let fileHandle = handle
        let bytes = dataBytes
        let rate = fileFormat?.sampleRate ?? 44_100
        let started = startedAt
        handle = nil
        url = nil
        startedAt = nil
        levelHandler = nil
        levelOverride = nil
        fileFormat = nil
        converter = nil
        lock.unlock()

        teardownAudio()
        guard active, let dest, let fileHandle, let started else { throw VaakRecorderError.notRecording }
        VaakActivity.stop()
        try? AVAudioSession.sharedInstance().setActive(false, options: [.notifyOthersOnDeactivation])
        do {
            try fileHandle.seek(toOffset: 0)
            try fileHandle.write(contentsOf: wavHeader(dataBytes: bytes, sampleRate: UInt32(rate.rounded())))
            try fileHandle.close()
        } catch {
            try? fileHandle.close()
            throw VaakRecorderError.fileFailed
        }
        return VaakRecordingFile(url: dest, duration: Date().timeIntervalSince(started))
    }

    /// Undo a start that failed part way, leaving nothing running.
    private func abandonOnQueue() {
        lock.lock()
        let wasWriting = writing
        writing = false
        let fileHandle = handle
        let dest = url
        handle = nil
        url = nil
        startedAt = nil
        levelHandler = nil
        levelOverride = nil
        fileFormat = nil
        converter = nil
        lock.unlock()
        teardownAudio()
        if wasWriting { VaakActivity.stop() }
        try? fileHandle?.close()
        if let dest { try? FileManager.default.removeItem(at: dest) }
        try? AVAudioSession.sharedInstance().setActive(false, options: [.notifyOthersOnDeactivation])
    }

    private func beginFile(format: AVAudioFormat, onLevel: @escaping (Float) -> Void) throws -> Date {
        let dest = FileManager.default.temporaryDirectory.appendingPathComponent("vaak-\(UUID().uuidString).wav")
        let placeholder = wavHeader(dataBytes: 0, sampleRate: UInt32(format.sampleRate.rounded()))
        guard FileManager.default.createFile(atPath: dest.path, contents: placeholder) else {
            throw VaakRecorderError.fileFailed
        }
        let fileHandle: FileHandle
        do {
            fileHandle = try FileHandle(forWritingTo: dest)
            // Audio goes after the 44-byte header, which is rewritten on stop.
            _ = try fileHandle.seekToEnd()
        } catch {
            try? FileManager.default.removeItem(at: dest)
            throw VaakRecorderError.fileFailed
        }
        let started = Date()
        lock.lock()
        handle = fileHandle
        url = dest
        fileFormat = format
        converter = nil
        dataBytes = 0
        startedAt = started
        levelHandler = onLevel
        lastLevelAt = .distantPast
        levelOverride = nil
        writing = true
        lock.unlock()
        return started
    }

    private func teardownAudio() {
        for observer in observers {
            NotificationCenter.default.removeObserver(observer)
        }
        observers = []
        simulatedTimer?.cancel()
        simulatedTimer = nil
        if let engine {
            if tapInstalled {
                engine.inputNode.removeTap(onBus: 0)
            }
            engine.stop()
        }
        tapInstalled = false
        engine = nil
    }

    // MARK: - Interruptions and route changes (on `queue`)

    private func observe(engine: AVAudioEngine) {
        let center = NotificationCenter.default
        observers.append(center.addObserver(forName: .AVAudioEngineConfigurationChange, object: engine, queue: nil) { [weak self] _ in
            guard let self else { return }
            self.queue.async { self.restartAfterConfigurationChange() }
        })
        observers.append(center.addObserver(forName: AVAudioSession.interruptionNotification, object: nil, queue: nil) { [weak self] note in
            guard
                let raw = note.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt,
                let type = AVAudioSession.InterruptionType(rawValue: raw),
                type == .ended
            else { return }
            guard let self else { return }
            self.queue.async { self.resumeAfterInterruption() }
        })
        observers.append(center.addObserver(forName: AVAudioSession.mediaServicesWereResetNotification, object: nil, queue: nil) { [weak self] _ in
            // The engine is dead after a reset, so do not touch its input node.
            // Keep what was recorded; Stop still saves it.
            guard let self else { return }
            self.queue.async {
                self.tapInstalled = false
                self.teardownAudio()
            }
        })
    }

    /// The input route or hardware format changed (for example AirPods were
    /// connected) and the engine stopped itself. Re-tap with the new format;
    /// `consume` converts it to the file's format.
    private func restartAfterConfigurationChange() {
        guard isWriting(), let engine else { return }
        let input = engine.inputNode
        if tapInstalled {
            input.removeTap(onBus: 0)
            tapInstalled = false
        }
        let format = input.outputFormat(forBus: 0)
        guard format.sampleRate > 0, format.channelCount > 0 else { return }
        input.installTap(onBus: 0, bufferSize: 4096, format: nil) { [weak self] buffer, _ in
            self?.consume(buffer)
        }
        tapInstalled = true
        engine.prepare()
        try? engine.start()
    }

    private func resumeAfterInterruption() {
        guard isWriting(), let engine, !engine.isRunning else { return }
        try? AVAudioSession.sharedInstance().setActive(true)
        engine.prepare()
        try? engine.start()
    }

    private func isWriting() -> Bool {
        lock.lock()
        defer { lock.unlock() }
        return writing
    }

    /// Writes digital silence so the web app finishes the take quickly with its
    /// "No speech was picked up" message instead of starting a transcription,
    /// and drives the level meter with a moving value so screenshots show it.
    private func startSimulatedInput(format: AVAudioFormat) {
        let frames: AVAudioFrameCount = 4_410
        var tick = 0
        let timer = DispatchSource.makeTimerSource(queue: queue)
        timer.schedule(deadline: .now() + 0.1, repeating: 0.1)
        timer.setEventHandler { [weak self] in
            guard let self, let buffer = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: frames), let channels = buffer.floatChannelData else { return }
            buffer.frameLength = frames
            for index in 0..<Int(frames) {
                channels[0][index] = 0
            }
            tick += 1
            self.lock.lock()
            self.levelOverride = Float(0.25 + 0.3 * abs(sin(Double(tick) / 4)))
            self.lock.unlock()
            self.consume(buffer)
        }
        simulatedTimer = timer
        timer.resume()
    }

    // MARK: - Audio thread

    private func consume(_ buffer: AVAudioPCMBuffer) {
        guard buffer.frameLength > 0 else { return }
        lock.lock()
        let target = fileFormat
        let active = writing
        lock.unlock()
        guard active, let target else { return }
        let source = buffer.format
        if source.commonFormat == .pcmFormatFloat32 && source.sampleRate == target.sampleRate && (!source.isInterleaved || source.channelCount == 1) {
            append(buffer)
        } else if let converted = convert(buffer, to: target) {
            append(converted)
        }
    }

    private func convert(_ buffer: AVAudioPCMBuffer, to target: AVAudioFormat) -> AVAudioPCMBuffer? {
        lock.lock()
        var current = converter
        if current == nil || current?.inputFormat != buffer.format {
            current = AVAudioConverter(from: buffer.format, to: target)
            converter = current
        }
        lock.unlock()
        guard let active = current, buffer.format.sampleRate > 0 else { return nil }
        let ratio = target.sampleRate / buffer.format.sampleRate
        let capacity = AVAudioFrameCount((Double(buffer.frameLength) * ratio).rounded(.up)) + 64
        guard let output = AVAudioPCMBuffer(pcmFormat: target, frameCapacity: capacity) else { return nil }
        var supplied = false
        var error: NSError?
        let status = active.convert(to: output, error: &error) { _, inputStatus in
            if supplied {
                inputStatus.pointee = .noDataNow
                return nil
            }
            supplied = true
            inputStatus.pointee = .haveData
            return buffer
        }
        if status == .error || error != nil || output.frameLength == 0 { return nil }
        return output
    }

    private func append(_ buffer: AVAudioPCMBuffer) {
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
        guard writing else {
            lock.unlock()
            return
        }
        do {
            try handle?.write(contentsOf: pcm)
            dataBytes &+= UInt32(pcm.count)
        } catch {
            // A full disk drops this buffer; the recording keeps what it has.
        }
        let handler = levelHandler
        let forced = levelOverride
        let shouldEmit = Date().timeIntervalSince(lastLevelAt) > 0.08
        if shouldEmit { lastLevelAt = Date() }
        lock.unlock()
        if shouldEmit, let handler {
            let level = forced ?? min(1, sqrt(sum / Float(frames)) * 4)
            DispatchQueue.main.async {
                handler(level)
            }
        }
    }

    private func wavHeader(dataBytes: UInt32, sampleRate: UInt32) -> Data {
        let channels: UInt16 = 1
        let bits: UInt16 = 16
        let byteRate = sampleRate * UInt32(channels) * UInt32(bits / 8)
        let blockAlign = channels * (bits / 8)
        var data = Data()
        data.append(contentsOf: [0x52, 0x49, 0x46, 0x46])
        data.append(little32(36 &+ dataBytes))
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
