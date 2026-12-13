import AVFoundation
import ExpoModulesCore

private let wireRate: Double = 24_000

struct LiveVoiceStatus: Record {
  @Field var sampleRate: Double = 0
  @Field var voiceProcessing: Bool = false
}

internal final class LiveVoiceException: GenericException<String> {
  override var reason: String {
    param
  }
}

/// One AVAudioEngine for the mic and the speaker.
/// Voice processing uses this engine's output as the echo reference, so the
/// assistant's voice is cancelled before it is uploaded. Playback has to be
/// scheduled on the player node — a separate AVPlayer is not in the graph.
final class LiveVoice: SharedObject {
  private let lock = NSLock()
  private let audioQueue = DispatchQueue(label: "pearl.live-voice.audio")
  private var engine: AVAudioEngine?
  private var player: AVAudioPlayerNode?
  private var hardwareFormat: AVAudioFormat?
  private var wireFormat: AVAudioFormat?
  private var converter: AVAudioConverter?
  private var tapInstalled = false
  private var started = false
  private var pending = 0
  private var generation = 0
  private var status = LiveVoiceStatus()
  private var interruptionObserver: NSObjectProtocol?
  private var routeChangeObserver: NSObjectProtocol?

  private func installAudioSessionObservers() {
    removeAudioSessionObservers()
    let center = NotificationCenter.default
    interruptionObserver = center.addObserver(
      forName: AVAudioSession.interruptionNotification,
      object: AVAudioSession.sharedInstance(),
      queue: .main
    ) { [weak self] notification in
      guard let self else { return }
      guard
        let userInfo = notification.userInfo,
        let rawType = userInfo[AVAudioSessionInterruptionTypeKey] as? UInt,
        let type = AVAudioSession.InterruptionType(rawValue: rawType)
      else {
        return
      }
      if type == .began {
        self.handleSessionInterrupted(reason: "interruption")
      }
    }

    routeChangeObserver = center.addObserver(
      forName: AVAudioSession.routeChangeNotification,
      object: AVAudioSession.sharedInstance(),
      queue: .main
    ) { [weak self] notification in
      guard let self else { return }
      guard
        let userInfo = notification.userInfo,
        let rawReason = userInfo[AVAudioSessionRouteChangeReasonKey] as? UInt,
        let reason = AVAudioSession.RouteChangeReason(rawValue: rawReason)
      else {
        return
      }
      if reason == .oldDeviceUnavailable {
        self.handleSessionInterrupted(reason: "routeChange")
      }
    }
  }

  private func removeAudioSessionObservers() {
    let center = NotificationCenter.default
    if let interruptionObserver {
      center.removeObserver(interruptionObserver)
      self.interruptionObserver = nil
    }
    if let routeChangeObserver {
      center.removeObserver(routeChangeObserver)
      self.routeChangeObserver = nil
    }
  }

  private func handleSessionInterrupted(reason: String) {
    lock.lock()
    let wasStarted = started
    lock.unlock()
    guard wasStarted else { return }
    stop()
    emit(event: "interrupted", payload: ["reason": reason])
  }

  func start() throws -> LiveVoiceStatus {
    lock.lock()
    if started {
      let existingStatus = status
      lock.unlock()
      return existingStatus
    }
    lock.unlock()

    let session = AVAudioSession.sharedInstance()
    guard session.recordPermission == .granted else {
      throw LiveVoiceException("Microphone access is required for a live conversation.")
    }

    var options: AVAudioSession.CategoryOptions = [.defaultToSpeaker]
    #if compiler(>=6.2)
    options.insert(.allowBluetoothHFP)
    #else
    options.insert(.allowBluetooth)
    #endif
    try session.setCategory(.playAndRecord, mode: .voiceChat, options: options)
    try? session.setPreferredSampleRate(48_000)
    try? session.setPreferredIOBufferDuration(0.02)
    try session.setActive(true)

    let engine = AVAudioEngine()
    let player = AVAudioPlayerNode()
    let input = engine.inputNode

    // Voice processing must be enabled while the engine is stopped. Enabling
    // it first remaps both I/O nodes onto VoiceProcessingIO; connecting the
    // player afterward puts playback on that same duplex unit so its output
    // is the echo reference. Connecting first with a pre-VP format, then
    // enabling VP, leaves a broken graph (engine.start fails on device).
    do {
      try input.setVoiceProcessingEnabled(true)
    } catch {
      throw LiveVoiceException("Voice processing failed: \(error.localizedDescription)")
    }
    input.isVoiceProcessingBypassed = false
    if #available(iOS 17.0, *) {
      input.voiceProcessingOtherAudioDuckingConfiguration =
        AVAudioVoiceProcessingOtherAudioDuckingConfiguration(
          enableAdvancedDucking: false,
          duckingLevel: .min
        )
    }

    // Format after VP is on — tap and playback must share this Voice I/O rate.
    var format = input.outputFormat(forBus: 0)
    if format.sampleRate == 0 || format.channelCount == 0 {
      try session.setActive(true)
      format = input.outputFormat(forBus: 0)
    }
    guard format.sampleRate > 0, format.channelCount > 0 else {
      try? input.setVoiceProcessingEnabled(false)
      throw LiveVoiceException("The microphone format is unavailable.")
    }

    guard let monoHardware = AVAudioFormat(
      commonFormat: .pcmFormatFloat32,
      sampleRate: format.sampleRate,
      channels: 1,
      interleaved: false
    ) else {
      try? input.setVoiceProcessingEnabled(false)
      throw LiveVoiceException("The microphone format is unavailable.")
    }
    guard let wire = AVAudioFormat(
      commonFormat: .pcmFormatFloat32,
      sampleRate: wireRate,
      channels: 1,
      interleaved: false
    ) else {
      try? input.setVoiceProcessingEnabled(false)
      throw LiveVoiceException("The microphone format is unavailable.")
    }

    engine.attach(player)
    engine.connect(player, to: engine.mainMixerNode, format: monoHardware)
    // Complete the duplex path: VP needs a formatted output bus or the input
    // side stays silent / fails to start.
    engine.connect(engine.mainMixerNode, to: engine.outputNode, format: monoHardware)

    let bufferSize = AVAudioFrameCount(max(256.0, format.sampleRate * 0.02))
    input.installTap(onBus: 0, bufferSize: bufferSize, format: format) { [weak self] buffer, _ in
      guard let self else { return }
      // Copy off the realtime thread before allocating / crossing into JS.
      let frames = Int(buffer.frameLength)
      guard frames > 0 else { return }
      guard let copy = AVAudioPCMBuffer(pcmFormat: buffer.format, frameCapacity: buffer.frameCapacity) else {
        return
      }
      copy.frameLength = buffer.frameLength
      if let src = buffer.floatChannelData, let dst = copy.floatChannelData {
        let channels = Int(buffer.format.channelCount)
        for channel in 0..<channels {
          memcpy(dst[channel], src[channel], frames * MemoryLayout<Float>.size)
        }
      } else if let src = buffer.int16ChannelData, let dst = copy.int16ChannelData {
        let channels = Int(buffer.format.channelCount)
        for channel in 0..<channels {
          memcpy(dst[channel], src[channel], frames * MemoryLayout<Int16>.size)
        }
      } else {
        return
      }
      self.audioQueue.async { [weak self] in
        self?.emitMic(copy)
      }
    }

    engine.prepare()
    do {
      try engine.start()
    } catch {
      input.removeTap(onBus: 0)
      try? input.setVoiceProcessingEnabled(false)
      engine.detach(player)
      throw LiveVoiceException("Audio engine failed: \(error.localizedDescription)")
    }
    player.play()

    guard input.isVoiceProcessingEnabled else {
      input.removeTap(onBus: 0)
      player.stop()
      try? input.setVoiceProcessingEnabled(false)
      engine.stop()
      throw LiveVoiceException("Voice processing did not stay enabled.")
    }

    let nextConverter = AVAudioConverter(from: wire, to: monoHardware)
    lock.lock()
    self.engine = engine
    self.player = player
    self.hardwareFormat = monoHardware
    self.wireFormat = wire
    self.converter = nextConverter
    self.tapInstalled = true
    self.started = true
    self.status.sampleRate = format.sampleRate
    self.status.voiceProcessing = true
    let outStatus = self.status
    lock.unlock()

    installAudioSessionObservers()
    return outStatus
  }

  func stop() {
    removeAudioSessionObservers()

    lock.lock()
    generation += 1
    pending = 0
    started = false
    let localEngine = engine
    let localPlayer = player
    let hadTap = tapInstalled
    tapInstalled = false
    engine = nil
    player = nil
    hardwareFormat = nil
    wireFormat = nil
    converter = nil
    lock.unlock()

    if hadTap, let localEngine {
      localEngine.inputNode.removeTap(onBus: 0)
    }
    localPlayer?.stop()
    // Disable voice processing before stopping the engine — reverse order
    // can crash AURemoteIO teardown on iOS 18+.
    if let localEngine {
      try? localEngine.inputNode.setVoiceProcessingEnabled(false)
    }
    localEngine?.stop()
    try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
  }

  func enqueue(base64: String) {
    lock.lock()
    let isRunning = started
    lock.unlock()
    guard isRunning else { return }
    audioQueue.async { [weak self] in
      self?.scheduleDecoded(base64: base64)
    }
  }

  private func scheduleDecoded(base64: String) {
    lock.lock()
    guard
      started,
      let player,
      let hardwareFormat,
      let wireFormat
    else {
      lock.unlock()
      return
    }
    let converter = self.converter
    let token = generation
    lock.unlock()

    guard let data = Data(base64Encoded: base64, options: .ignoreUnknownCharacters) else { return }
    let frames = data.count / 2
    guard frames > 0 else { return }
    guard let wireBuffer = AVAudioPCMBuffer(
      pcmFormat: wireFormat,
      frameCapacity: AVAudioFrameCount(frames)
    ) else { return }
    wireBuffer.frameLength = AVAudioFrameCount(frames)
    guard let destination = wireBuffer.floatChannelData?[0] else { return }

    data.withUnsafeBytes { raw in
      guard let bytes = raw.baseAddress?.assumingMemoryBound(to: UInt8.self) else { return }
      for index in 0..<frames {
        let sample = Int16(bitPattern: UInt16(bytes[index * 2]) | (UInt16(bytes[index * 2 + 1]) << 8))
        destination[index] = Float(sample) / 32768.0
      }
    }

    let scheduled: AVAudioPCMBuffer
    if abs(hardwareFormat.sampleRate - wireRate) < 0.5 {
      scheduled = wireBuffer
    } else {
      guard let converter else { return }
      let ratio = hardwareFormat.sampleRate / wireRate
      let capacity = AVAudioFrameCount(ceil(Double(frames) * ratio) + 32)
      guard let out = AVAudioPCMBuffer(pcmFormat: hardwareFormat, frameCapacity: capacity) else {
        return
      }
      var error: NSError?
      var consumed = false
      let status = converter.convert(to: out, error: &error) { _, outStatus in
        if consumed {
          outStatus.pointee = .noDataNow
          return nil
        }
        consumed = true
        outStatus.pointee = .haveData
        return wireBuffer
      }
      if status == .error || out.frameLength == 0 { return }
      scheduled = out
    }

    lock.lock()
    guard started, generation == token else {
      lock.unlock()
      return
    }
    pending += 1
    lock.unlock()

    // scheduleBuffer is thread-safe; keep decode off the main / realtime paths.
    player.scheduleBuffer(scheduled, completionCallbackType: .dataPlayedBack) { [weak self] _ in
      guard let self else { return }
      self.lock.lock()
      let matches = self.generation == token
      if matches { self.pending -= 1 }
      let done = matches && self.pending == 0
      self.lock.unlock()
      guard done else { return }
      self.emit(event: "playbackDrained")
    }
  }

  func stopPlayback() {
    lock.lock()
    guard started, let player else {
      lock.unlock()
      return
    }
    let localEngine = engine
    generation += 1
    pending = 0
    lock.unlock()

    player.stop()
    if localEngine?.isRunning == true {
      player.play()
    }
  }

  private func emitMic(_ buffer: AVAudioPCMBuffer) {
    lock.lock()
    let isRunning = started
    lock.unlock()
    guard isRunning else { return }

    let frames = Int(buffer.frameLength)
    guard frames > 0 else { return }
    let channels = Int(buffer.format.channelCount)
    guard channels > 0 else { return }

    var pcm = [Int16](repeating: 0, count: frames)
    if let floatData = buffer.floatChannelData {
      let interleaved = buffer.format.isInterleaved
      for index in 0..<frames {
        var sum: Float = 0
        if interleaved {
          let samples = floatData[0]
          for channel in 0..<channels {
            sum += samples[index * channels + channel]
          }
        } else {
          for channel in 0..<channels {
            sum += floatData[channel][index]
          }
        }
        let sample = max(-1, min(1, sum / Float(channels)))
        pcm[index] = Int16(sample < 0 ? sample * 32768 : sample * 32767)
      }
    } else if let intData = buffer.int16ChannelData {
      let interleaved = buffer.format.isInterleaved
      for index in 0..<frames {
        var sum = 0
        if interleaved {
          let samples = intData[0]
          for channel in 0..<channels {
            sum += Int(samples[index * channels + channel])
          }
        } else {
          for channel in 0..<channels {
            sum += Int(intData[channel][index])
          }
        }
        pcm[index] = Int16(clamping: sum / channels)
      }
    } else {
      return
    }

    let sampleRate = buffer.format.sampleRate
    let data: NativeArrayBuffer? = pcm.withUnsafeBytes { raw in
      guard let base = raw.baseAddress else { return nil }
      return NativeArrayBuffer.copy(of: base, count: raw.count)
    }
    guard let data, data.byteLength > 0 else { return }
    emit(event: "buffer", payload: [
      "data": data,
      "sampleRate": sampleRate,
      "channels": 1,
    ])
  }

  deinit {
    removeAudioSessionObservers()
    if tapInstalled {
      engine?.inputNode.removeTap(onBus: 0)
    }
    player?.stop()
    if let engine {
      try? engine.inputNode.setVoiceProcessingEnabled(false)
    }
    engine?.stop()
  }
}

public class LiveVoiceModule: Module {
  public func definition() -> ModuleDefinition {
    Name("LiveVoice")

    Class(LiveVoice.self) {
      Constructor {
        LiveVoice()
      }

      AsyncFunction("start") { (voice: LiveVoice) -> LiveVoiceStatus in
        try voice.start()
      }
      .runOnQueue(.main)

      AsyncFunction("stop") { (voice: LiveVoice) in
        voice.stop()
      }
      .runOnQueue(.main)

      AsyncFunction("enqueuePcm16Base64") { (voice: LiveVoice, audio: String) in
        voice.enqueue(base64: audio)
      }

      AsyncFunction("stopPlayback") { (voice: LiveVoice) in
        voice.stopPlayback()
      }
      .runOnQueue(.main)
    }
  }
}
