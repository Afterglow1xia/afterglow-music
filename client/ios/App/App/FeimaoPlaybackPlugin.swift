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
        CAPPluginMethod(name: "resume", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "seek", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setVolume", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "openBatterySettings", returnType: CAPPluginReturnPromise)
    ]

    private var player: AVPlayer?
    private var timeObserverToken: Any?
    private var itemEndObserver: NSObjectProtocol?
    private var interruptionObserver: NSObjectProtocol?
    private var routeChangeObserver: NSObjectProtocol?
    private var remoteCommandsRegistered = false

    private var currentVolume: Float = 1.0
    private var expectedDurationSec: Double = 0.0
    private var wasPlayingBeforeInterruption = false
    private var trackToken: Int = 0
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
        if let obs = itemEndObserver {
            NotificationCenter.default.removeObserver(obs)
        }
        if let obs = interruptionObserver {
            NotificationCenter.default.removeObserver(obs)
        }
        if let obs = routeChangeObserver {
            NotificationCenter.default.removeObserver(obs)
        }
    }

    private func configureAudioSession() {
        let session = AVAudioSession.sharedInstance()
        do {
            try session.setCategory(.playback, mode: .default, options: [])
            try session.setActive(true)
        } catch {
            CAPLog.print("FeimaoPlayback: audio session error: \(error.localizedDescription)")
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
            notifyListeners("paused", data: ["resume": false])
        case .ended:
            let optionsRaw = userInfo[AVAudioSessionInterruptionOptionKey] as? UInt ?? 0
            let options = AVAudioSession.InterruptionOptions(rawValue: optionsRaw)
            if options.contains(.shouldResume) && wasPlayingBeforeInterruption {
                configureAudioSession()
                player?.play()
                updateNowPlayingRate(1.0)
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
            notifyListeners("paused", data: ["resume": false])
        }
    }

    private func setupRemoteCommandCenter() {
        guard !remoteCommandsRegistered else { return }
        remoteCommandsRegistered = true

        let commandCenter = MPRemoteCommandCenter.shared()

        commandCenter.playCommand.isEnabled = true
        commandCenter.playCommand.addTarget { [weak self] _ in
            guard let self = self, let player = self.player else { return .noActionableNowPlayingItem }
            self.configureAudioSession()
            player.play()
            self.updateNowPlayingRate(1.0)
            return .success
        }

        commandCenter.pauseCommand.isEnabled = true
        commandCenter.pauseCommand.addTarget { [weak self] _ in
            guard let self = self, let player = self.player else { return .noActionableNowPlayingItem }
            player.pause()
            self.updateNowPlayingRate(0.0)
            self.notifyListeners("paused", data: ["resume": false])
            return .success
        }

        commandCenter.togglePlayPauseCommand.isEnabled = true
        commandCenter.togglePlayPauseCommand.addTarget { [weak self] _ in
            guard let self = self, let player = self.player else { return .noActionableNowPlayingItem }
            if player.rate > 0 {
                player.pause()
                self.updateNowPlayingRate(0.0)
                self.notifyListeners("paused", data: ["resume": false])
            } else {
                self.configureAudioSession()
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
            self.notifyListeners("time", data: [
                "seconds": targetSec,
                "duration": self.resolvedDuration()
            ])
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
            guard let self = self, let p = self.player else { return }
            guard p.rate > 0 || p.timeControlStatus == .playing else { return }
            let sec = CMTimeGetSeconds(time)
            guard sec.isFinite && sec >= 0 else { return }
            let dur = self.resolvedDuration()
            self.updateNowPlayingElapsed(sec, duration: dur)
            self.notifyListeners("time", data: [
                "seconds": sec,
                "duration": dur
            ])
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
            call.reject("Invalid playback URL")
            return
        }
        let title = call.getString("title") ?? "Afterglow"
        let artist = call.getString("artist") ?? ""
        let album = call.getString("album") ?? ""
        let cover = call.getString("cover") ?? ""
        let durationMs = call.getDouble("durationMs") ?? 0.0

        DispatchQueue.main.async { [weak self] in
            guard let self = self else {
                call.resolve()
                return
            }
            self.configureAudioSession()
            self.setupAudioSessionObservers()
            self.setupRemoteCommandCenter()

            if let obs = self.itemEndObserver {
                NotificationCenter.default.removeObserver(obs)
                self.itemEndObserver = nil
            }

            self.trackToken += 1
            let token = self.trackToken
            self.expectedDurationSec = max(0.0, durationMs / 1000.0)

            let item = AVPlayerItem(url: mediaURL)
            self.itemEndObserver = NotificationCenter.default.addObserver(
                forName: .AVPlayerItemDidPlayToEndTime,
                object: item,
                queue: .main
            ) { [weak self] _ in
                guard let self = self, self.trackToken == token else { return }
                self.updateNowPlayingRate(0.0)
                self.notifyListeners("ended", data: [:])
            }

            let p = self.ensurePlayer()
            p.replaceCurrentItem(with: item)
            p.volume = self.currentVolume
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

    @objc func resume(_ call: CAPPluginCall) {
        DispatchQueue.main.async { [weak self] in
            guard let self = self else {
                call.resolve()
                return
            }
            self.configureAudioSession()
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
}
