import Foundation
import AVFoundation
import MediaPlayer
import UIKit
import Capacitor

@objc(FeimaoPlaybackPlugin)
public class FeimaoPlaybackPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "FeimaoPlaybackPlugin"
    public let jsName = "FeimaoPlayback"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "play", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "pause", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "stop", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "resume", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "seek", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setVolume", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "openBatterySettings", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "saveLocalAudio", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "checkLocalAudio", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "deleteLocalAudio", returnType: CAPPluginReturnPromise)
    ]

    private var player: AVPlayer?
    private var timeObserverToken: Any?
    private var itemEndObserver: NSObjectProtocol?
    private var itemFailObserver: NSObjectProtocol?
    private var itemStatusObservation: NSKeyValueObservation?
    private var timeControlObservation: NSKeyValueObservation?
    private var interruptionObserver: NSObjectProtocol?
    private var routeChangeObserver: NSObjectProtocol?
    private var remoteCommandsRegistered = false

    private var currentVolume: Float = 1.0
    private var expectedDurationSec: Double = 0.0
    private var wasPlayingBeforeInterruption = false
    private var trackToken: Int = 0
    private var currentPlayToken: String = ""
    private var playingReportedForToken = false
    private var nowPlayingInfo: [String: Any] = [:]

    public override func load() {
        super.load()
        DispatchQueue.main.async { [weak self] in
            self?.setupAudioSessionObservers()
            self?.setupRemoteCommandCenter()
        }
    }

    deinit {
        if let token = timeObserverToken, let p = player {
            p.removeTimeObserver(token)
        }
        clearItemObservers()
        timeControlObservation?.invalidate()
        if let obs = interruptionObserver {
            NotificationCenter.default.removeObserver(obs)
        }
        if let obs = routeChangeObserver {
            NotificationCenter.default.removeObserver(obs)
        }
    }

    private func clearItemObservers() {
        if let obs = itemEndObserver {
            NotificationCenter.default.removeObserver(obs)
            itemEndObserver = nil
        }
        if let obs = itemFailObserver {
            NotificationCenter.default.removeObserver(obs)
            itemFailObserver = nil
        }
        itemStatusObservation?.invalidate()
        itemStatusObservation = nil
    }

    private func configureAudioSession() -> Error? {
        let session = AVAudioSession.sharedInstance()
        do {
            try session.setCategory(.playback, mode: .default, options: [])
            try session.setActive(true)
            return nil
        } catch {
            CAPLog.print("FeimaoPlayback: audio session error: \(error.localizedDescription)")
            return error
        }
    }

    private func setupAudioSessionObservers() {
        let center = NotificationCenter.default
        if interruptionObserver == nil {
            interruptionObserver = center.addObserver(
                forName: AVAudioSession.interruptionNotification,
                object: AVAudioSession.sharedInstance(),
                queue: .main
            ) { [weak self] notification in
                self?.handleAudioInterruption(notification)
            }
        }
        if routeChangeObserver == nil {
            routeChangeObserver = center.addObserver(
                forName: AVAudioSession.routeChangeNotification,
                object: AVAudioSession.sharedInstance(),
                queue: .main
            ) { [weak self] notification in
                self?.handleRouteChange(notification)
            }
        }
    }

    private func handleAudioInterruption(_ notification: Notification) {
        guard let userInfo = notification.userInfo,
              let typeRaw = userInfo[AVAudioSessionInterruptionTypeKey] as? UInt,
              let type = AVAudioSession.InterruptionType(rawValue: typeRaw) else {
            return
        }
        switch type {
        case .began:
            wasPlayingBeforeInterruption = (player?.rate ?? 0) > 0
            player?.pause()
            updateNowPlayingRate(0.0)
            if !currentPlayToken.isEmpty {
                notifyListeners("paused", data: ["playToken": currentPlayToken, "resume": false])
            }
        case .ended:
            let optionsRaw = userInfo[AVAudioSessionInterruptionOptionKey] as? UInt ?? 0
            let options = AVAudioSession.InterruptionOptions(rawValue: optionsRaw)
            if options.contains(.shouldResume) && wasPlayingBeforeInterruption {
                if configureAudioSession() == nil {
                    player?.play()
                    updateNowPlayingRate(1.0)
                }
            }
            wasPlayingBeforeInterruption = false
        @unknown default:
            break
        }
    }

    private func handleRouteChange(_ notification: Notification) {
        guard let userInfo = notification.userInfo,
              let reasonRaw = userInfo[AVAudioSessionRouteChangeReasonKey] as? UInt,
              let reason = AVAudioSession.RouteChangeReason(rawValue: reasonRaw) else {
            return
        }
        if reason == .oldDeviceUnavailable {
            player?.pause()
            updateNowPlayingRate(0.0)
            if !currentPlayToken.isEmpty {
                notifyListeners("paused", data: ["playToken": currentPlayToken, "resume": false])
            }
        }
    }

    private func setupRemoteCommandCenter() {
        guard !remoteCommandsRegistered else { return }
        remoteCommandsRegistered = true

        let commandCenter = MPRemoteCommandCenter.shared()

        commandCenter.playCommand.isEnabled = true
        commandCenter.playCommand.addTarget { [weak self] _ in
            guard let self = self, let player = self.player else { return .noActionableNowPlayingItem }
            if self.configureAudioSession() != nil { return .commandFailed }
            player.play()
            self.updateNowPlayingRate(1.0)
            return .success
        }

        commandCenter.pauseCommand.isEnabled = true
        commandCenter.pauseCommand.addTarget { [weak self] _ in
            guard let self = self, let player = self.player else { return .noActionableNowPlayingItem }
            player.pause()
            self.updateNowPlayingRate(0.0)
            if !self.currentPlayToken.isEmpty {
                self.notifyListeners("paused", data: ["playToken": self.currentPlayToken, "resume": false])
            }
            return .success
        }

        commandCenter.togglePlayPauseCommand.isEnabled = true
        commandCenter.togglePlayPauseCommand.addTarget { [weak self] _ in
            guard let self = self, let player = self.player else { return .noActionableNowPlayingItem }
            if player.rate > 0 {
                player.pause()
                self.updateNowPlayingRate(0.0)
                if !self.currentPlayToken.isEmpty {
                    self.notifyListeners("paused", data: ["playToken": self.currentPlayToken, "resume": false])
                }
            } else {
                if self.configureAudioSession() != nil { return .commandFailed }
                player.play()
                self.updateNowPlayingRate(1.0)
            }
            return .success
        }

        commandCenter.nextTrackCommand.isEnabled = true
        commandCenter.nextTrackCommand.addTarget { [weak self] _ in
            self?.notifyListeners("skip", data: ["direction": "next"])
            return .success
        }

        commandCenter.previousTrackCommand.isEnabled = true
        commandCenter.previousTrackCommand.addTarget { [weak self] _ in
            self?.notifyListeners("skip", data: ["direction": "prev"])
            return .success
        }

        commandCenter.changePlaybackPositionCommand.isEnabled = true
        commandCenter.changePlaybackPositionCommand.addTarget { [weak self] event in
            guard let self = self,
                  let player = self.player,
                  let posEvent = event as? MPChangePlaybackPositionCommandEvent else {
                return .commandFailed
            }
            let targetSec = max(0.0, posEvent.positionTime)
            let cmTime = CMTime(seconds: targetSec, preferredTimescale: 600)
            player.seek(to: cmTime, toleranceBefore: .zero, toleranceAfter: .zero)
            self.updateNowPlayingElapsed(targetSec, duration: self.resolvedDuration())
            if !self.currentPlayToken.isEmpty {
                self.notifyListeners("time", data: [
                    "playToken": self.currentPlayToken,
                    "seconds": targetSec,
                    "duration": self.resolvedDuration()
                ])
            }
            return .success
        }
    }

    private func ensurePlayer() -> AVPlayer {
        if let existing = player {
            return existing
        }
        let created = AVPlayer()
        created.automaticallyWaitsToMinimizeStalling = true
        created.volume = currentVolume
        let interval = CMTime(seconds: 0.5, preferredTimescale: 600)
        timeObserverToken = created.addPeriodicTimeObserver(forInterval: interval, queue: .main) { [weak self] time in
            guard let self = self, let p = self.player, !self.currentPlayToken.isEmpty else { return }
            guard p.rate > 0 || p.timeControlStatus == .playing else { return }
            let sec = CMTimeGetSeconds(time)
            guard sec.isFinite && sec >= 0 else { return }
            let dur = self.resolvedDuration()
            self.updateNowPlayingElapsed(sec, duration: dur)
            self.notifyListeners("time", data: [
                "playToken": self.currentPlayToken,
                "seconds": sec,
                "duration": dur
            ])
        }
        timeControlObservation = created.observe(\.timeControlStatus, options: [.new]) { [weak self] p, _ in
            DispatchQueue.main.async {
                guard let self = self, !self.currentPlayToken.isEmpty else { return }
                if p.timeControlStatus == .playing && !self.playingReportedForToken {
                    self.playingReportedForToken = true
                    let sec = max(0.0, CMTimeGetSeconds(p.currentTime()))
                    let dur = self.resolvedDuration()
                    self.notifyListeners("playing", data: [
                        "playToken": self.currentPlayToken,
                        "seconds": sec.isFinite ? sec : 0.0,
                        "duration": dur
                    ])
                }
            }
        }
        player = created
        return created
    }

    private func resolvedDuration() -> Double {
        if let item = player?.currentItem {
            let itemDur = CMTimeGetSeconds(item.duration)
            if itemDur.isFinite && itemDur > 0 {
                return itemDur
            }
        }
        return expectedDurationSec
    }

    private func updateNowPlayingRate(_ rate: Double) {
        nowPlayingInfo[MPNowPlayingInfoPropertyPlaybackRate] = rate
        if let p = player {
            let sec = CMTimeGetSeconds(p.currentTime())
            if sec.isFinite && sec >= 0 {
                nowPlayingInfo[MPNowPlayingInfoPropertyElapsedPlaybackTime] = sec
            }
        }
        MPNowPlayingInfoCenter.default().nowPlayingInfo = nowPlayingInfo
    }

    private func updateNowPlayingElapsed(_ seconds: Double, duration: Double) {
        nowPlayingInfo[MPNowPlayingInfoPropertyElapsedPlaybackTime] = seconds
        if duration > 0 {
            nowPlayingInfo[MPMediaItemPropertyPlaybackDuration] = duration
        }
        MPNowPlayingInfoCenter.default().nowPlayingInfo = nowPlayingInfo
    }

    private func fetchArtwork(urlString: String, token: Int) {
        guard let url = URL(string: urlString),
              let scheme = url.scheme?.lowercased(),
              scheme == "http" || scheme == "https" else {
            return
        }
        URLSession.shared.dataTask(with: url) { [weak self] data, _, _ in
            guard let data = data, let image = UIImage(data: data) else { return }
            let artwork = MPMediaItemArtwork(boundsSize: image.size) { _ in image }
            DispatchQueue.main.async {
                guard let self = self, self.trackToken == token else { return }
                self.nowPlayingInfo[MPMediaItemPropertyArtwork] = artwork
                MPNowPlayingInfoCenter.default().nowPlayingInfo = self.nowPlayingInfo
            }
        }.resume()
    }

    @objc func play(_ call: CAPPluginCall) {
        let urlString = call.getString("url") ?? ""
        guard !urlString.isEmpty, let mediaURL = URL(string: urlString) else {
            call.reject("播放地址无效，请重新关联本地文件")
            return
        }
        let scheme = mediaURL.scheme?.lowercased() ?? ""
        guard scheme == "file" || scheme == "http" || scheme == "https" else {
            call.reject("原生播放器不支持此地址协议（\(scheme)）")
            return
        }
        if scheme == "file" && !FileManager.default.fileExists(atPath: mediaURL.path) {
            call.reject("本地音频文件不存在或权限已失效，请重新关联")
            return
        }

        let title = call.getString("title") ?? "Afterglow"
        let artist = call.getString("artist") ?? ""
        let album = call.getString("album") ?? ""
        let cover = call.getString("cover") ?? ""
        let durationMs = call.getDouble("durationMs") ?? 0.0
        let playToken = call.getString("playToken") ?? ""

        DispatchQueue.main.async { [weak self] in
            guard let self = self else {
                call.reject("播放器已释放")
                return
            }
            if let sessionErr = self.configureAudioSession() {
                call.reject("无法激活音频会话（可能有其他应用占用音频）：\(sessionErr.localizedDescription)")
                return
            }
            self.trackToken += 1
            let token = self.trackToken
            self.currentPlayToken = playToken
            self.playingReportedForToken = false
            self.expectedDurationSec = max(0.0, durationMs / 1000.0)

            self.clearItemObservers()

            let item = AVPlayerItem(url: mediaURL)
            let p = self.ensurePlayer()
            p.replaceCurrentItem(with: item)
            p.volume = self.currentVolume

            self.itemEndObserver = NotificationCenter.default.addObserver(
                forName: .AVPlayerItemDidPlayToEndTime,
                object: item,
                queue: .main
            ) { [weak self] _ in
                guard let self = self, self.trackToken == token, !self.currentPlayToken.isEmpty else { return }
                self.notifyListeners("ended", data: ["playToken": self.currentPlayToken])
            }

            self.itemFailObserver = NotificationCenter.default.addObserver(
                forName: .AVPlayerItemFailedToPlayToEndTime,
                object: item,
                queue: .main
            ) { [weak self] note in
                guard let self = self, self.trackToken == token, !self.currentPlayToken.isEmpty else { return }
                let err = note.userInfo?[AVPlayerItemFailedToPlayToEndTimeErrorKey] as? Error
                let tok = self.currentPlayToken
                self.currentPlayToken = ""
                self.notifyListeners("error", data: [
                    "playToken": tok,
                    "code": "IOS_PLAY_FAILED",
                    "message": "原生播放失败，请重试或重新关联文件",
                    "detail": err?.localizedDescription ?? ""
                ])
            }

            self.itemStatusObservation = item.observe(\.status, options: [.new]) { [weak self] observed, _ in
                DispatchQueue.main.async {
                    guard let self = self, self.trackToken == token, !self.currentPlayToken.isEmpty else { return }
                    if observed.status == .failed {
                        let tok = self.currentPlayToken
                        self.currentPlayToken = ""
                        self.notifyListeners("error", data: [
                            "playToken": tok,
                            "code": "IOS_ITEM_FAILED",
                            "message": "音频文件加载失败或格式不受支持，请重新关联文件",
                            "detail": observed.error?.localizedDescription ?? ""
                        ])
                    }
                }
            }

            p.play()

            self.nowPlayingInfo = [
                MPMediaItemPropertyTitle: title,
                MPMediaItemPropertyArtist: artist,
                MPMediaItemPropertyAlbumTitle: album,
                MPMediaItemPropertyPlaybackDuration: self.expectedDurationSec,
                MPNowPlayingInfoPropertyElapsedPlaybackTime: 0.0,
                MPNowPlayingInfoPropertyPlaybackRate: 1.0
            ]
            MPNowPlayingInfoCenter.default().nowPlayingInfo = self.nowPlayingInfo

            if !cover.isEmpty {
                self.fetchArtwork(urlString: cover, token: token)
            }

            call.resolve()
        }
    }

    @objc func pause(_ call: CAPPluginCall) {
        DispatchQueue.main.async { [weak self] in
            self?.player?.pause()
            self?.updateNowPlayingRate(0.0)
            call.resolve()
        }
    }

    @objc func stop(_ call: CAPPluginCall) {
        DispatchQueue.main.async { [weak self] in
            guard let self = self else {
                call.resolve()
                return
            }
            self.currentPlayToken = ""
            self.playingReportedForToken = false
            self.clearItemObservers()
            self.player?.pause()
            self.player?.replaceCurrentItem(with: nil)
            self.nowPlayingInfo = [:]
            MPNowPlayingInfoCenter.default().nowPlayingInfo = nil
            call.resolve()
        }
    }

    @objc func resume(_ call: CAPPluginCall) {
        DispatchQueue.main.async { [weak self] in
            guard let self = self else {
                call.reject("播放器已释放")
                return
            }
            if let err = self.configureAudioSession() {
                call.reject("无法激活音频会话：\(err.localizedDescription)")
                return
            }
            self.player?.play()
            self.updateNowPlayingRate(1.0)
            call.resolve()
        }
    }

    @objc func seek(_ call: CAPPluginCall) {
        let seconds = max(0.0, call.getDouble("seconds") ?? 0.0)
        DispatchQueue.main.async { [weak self] in
            guard let self = self else {
                call.resolve()
                return
            }
            let cmTime = CMTime(seconds: seconds, preferredTimescale: 600)
            self.player?.seek(to: cmTime, toleranceBefore: .zero, toleranceAfter: .zero)
            self.updateNowPlayingElapsed(seconds, duration: self.resolvedDuration())
            call.resolve()
        }
    }

    @objc func setVolume(_ call: CAPPluginCall) {
        let raw = call.getFloat("volume") ?? 1.0
        let clamped = max(0.0, min(1.0, raw))
        DispatchQueue.main.async { [weak self] in
            self?.currentVolume = clamped
            self?.player?.volume = clamped
            call.resolve()
        }
    }

    @objc func openBatterySettings(_ call: CAPPluginCall) {
        call.resolve()
    }

    private func localAudioDirectory() throws -> URL {
        let base = try FileManager.default.url(for: .applicationSupportDirectory, in: .userDomainMask, appropriateFor: nil, create: true)
        let dir = base.appendingPathComponent("local_audio", isDirectory: true)
        if !FileManager.default.fileExists(atPath: dir.path) {
            try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        }
        return dir
    }

    @objc func saveLocalAudio(_ call: CAPPluginCall) {
        let rawId = call.getString("trackId") ?? ""
        let safeId = rawId.replacingOccurrences(of: "[^a-zA-Z0-9_-]", with: "_", options: .regularExpression)
        let fileName = call.getString("fileName") ?? "audio.mp3"
        let base64 = call.getString("base64") ?? ""
        let append = call.getBool("append") ?? false
        guard let data = Data(base64Encoded: base64), !data.isEmpty else {
            call.reject("音频数据无效")
            return
        }
        DispatchQueue.global(qos: .userInitiated).async {
            do {
                let dir = try self.localAudioDirectory()
                let ext = URL(fileURLWithPath: fileName).pathExtension.lowercased()
                let safeExt = ["mp3", "flac", "m4a", "ogg", "wav", "aac", "opus"].contains(ext) ? ".\(ext)" : ".audio"
                let target = dir.appendingPathComponent("\(safeId.isEmpty ? "track" : safeId)\(safeExt)")
                if append && FileManager.default.fileExists(atPath: target.path) {
                    let handle = try FileHandle(forWritingTo: target)
                    defer { try? handle.close() }
                    try handle.seekToEnd()
                    try handle.write(contentsOf: data)
                } else {
                    try data.write(to: target, options: .atomic)
                }
                let attrs = try FileManager.default.attributesOfItem(atPath: target.path)
                let size = (attrs[.size] as? NSNumber)?.int64Value ?? Int64(data.count)
                call.resolve([
                    "uri": target.absoluteString,
                    "nativePath": target.path,
                    "size": size
                ])
            } catch {
                call.reject("保存本地音频失败：\(error.localizedDescription)")
            }
        }
    }

    @objc func checkLocalAudio(_ call: CAPPluginCall) {
        let uriStr = call.getString("uri") ?? ""
        guard let url = URL(string: uriStr), url.isFileURL else {
            call.resolve(["exists": false, "size": 0])
            return
        }
        let exists = FileManager.default.fileExists(atPath: url.path)
        let size = (try? FileManager.default.attributesOfItem(atPath: url.path)[.size] as? NSNumber)?.int64Value ?? 0
        call.resolve(["exists": exists && size > 0, "size": size])
    }

    @objc func deleteLocalAudio(_ call: CAPPluginCall) {
        let uriStr = call.getString("uri") ?? ""
        if let url = URL(string: uriStr), url.isFileURL {
            try? FileManager.default.removeItem(at: url)
        }
        call.resolve()
    }
}
