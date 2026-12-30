import AppKit
import Foundation
import Combine

struct ServiceStatus {
    var phase: RelayPhase = .stopped
    var started: Date?
    var message = ""
    var externallyRunning = false
}

@MainActor
final class LocalServiceModel: ObservableObject {
    @Published private(set) var voice = ServiceStatus()
    @Published private(set) var scan = ServiceStatus()
    @Published private(set) var host = localHost()
    @Published private(set) var voiceHTTPS = false
    @Published private(set) var whisper = false
    @Published private(set) var whisperModel = WhisperModel.preference(UserDefaults.standard.string(forKey: "whisperModel"))
    @Published private(set) var whisperAutoUpdate = UserDefaults.standard.object(forKey: "whisperAutoUpdate") as? Bool ?? true
    @Published private(set) var whisperUpdateMessage = "Vérification au prochain démarrage."
    @Published private(set) var whisperUpdateBusy = false
    @Published private(set) var llm = false
    @Published private(set) var scanHTTPS = false
    @Published private(set) var rust = false
    @Published private(set) var metrics: ScanMetrics?
    @Published private(set) var release: ScanRelease?
    @Published private(set) var updateBusy = false
    @Published private(set) var updateMessage = ""
    @Published private(set) var copied = ""
    @Published private(set) var logs: [String] = []
    @Published private(set) var installedTag = UserDefaults.standard.string(forKey: "installedScanTag")
    private var processes: [LocalService: Process] = [:]
    private var stopping: Set<LocalService> = []
    private var scanToken: String?
    private var started = false
    private var whisperOutcome = ""
    private var pollTask: Task<Void, Never>?
    private var stdoutRemainder: [LocalService: String] = [:]
    private let bundledBuild = (Bundle.main.object(forInfoDictionaryKey: "ScanBuildNumber") as? String).flatMap(Int.init) ?? 0

    var voiceAddress: String { "https://\(host):8443" }
    var scanAddress: String { "https://\(host):9443" }
    var installedBuild: Int {
        installedTag.flatMap(LocalPaths.buildNumber) ?? bundledBuild
    }
    var availableUpdate: Bool { (release?.build ?? -1) > installedBuild }
    var updateBlocked: Bool {
        scan.phase == .starting || scan.phase == .stopping ||
        scan.externallyRunning ||
        (processes[.scan] != nil && (metrics == nil || (metrics?.activeTransfers ?? 0) > 0))
    }

    func status(_ kind: LocalService) -> ServiceStatus { kind == .voice ? voice : scan }
    private func set(_ kind: LocalService, _ value: ServiceStatus) {
        if kind == .voice { voice = value } else { scan = value }
    }
    func isOn(_ kind: LocalService) -> Bool {
        processes[kind] != nil || status(kind).externallyRunning
    }
    func canToggle(_ kind: LocalService) -> Bool {
        let value = status(kind)
        guard !updateBusy, !value.externallyRunning, value.phase != .stopping else { return false }
        // Never interrupt received but unacknowledged files just to flip a switch.
        if kind == .scan && isOn(.scan) && ((metrics?.activeTransfers ?? 0) > 0) { return false }
        return true
    }

    func activate(autoStart: Bool) {
        guard !started else { return }
        started = true
        if let installedTag, LocalPaths.binary(installedTag) == LocalPaths.binary(nil) {
            self.installedTag = nil
            UserDefaults.standard.removeObject(forKey: "installedScanTag")
        }
        do {
            scanToken = try ScanToken.loadOrCreate()
        } catch { set(.scan, ServiceStatus(phase: .failed, message: error.localizedDescription)) }
        pollTask = Task { [weak self] in
            guard let self else { return }
            await refresh()
            if autoStart {
                if !voice.externallyRunning { start(.voice) }
                if !scan.externallyRunning { start(.scan) }
            }
            Task { [weak self] in await self?.checkVersion() }
            while !Task.isCancelled {
                try? await Task.sleep(nanoseconds: 2_000_000_000)
                if !Task.isCancelled { await refresh() }
            }
        }
    }

    func setWhisperModel(_ value: WhisperModel) {
        guard !isOn(.voice) else { return }
        whisperModel = value
        UserDefaults.standard.set(value.rawValue, forKey: "whisperModel")
        whisperUpdateMessage = "\(value.title) sélectionné pour le prochain démarrage."
    }

    func setWhisperAutoUpdate(_ enabled: Bool) {
        whisperAutoUpdate = enabled
        UserDefaults.standard.set(enabled, forKey: "whisperAutoUpdate")
        if !isOn(.voice) { whisperUpdateMessage = enabled ? "Vérification au prochain démarrage." : "Mise à jour automatique désactivée." }
    }

    func start(_ kind: LocalService) {
        guard processes[kind] == nil, !status(kind).externallyRunning else { return }
        var env = ProcessInfo.processInfo.environment
        env["PATH"] = "/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin"
        let script: URL
        var arguments: [String] = []
        if kind == .voice {
            script = LocalPaths.resource("Voice/Demarrer-Companion-LMStudio-HTTPS-Avec-Whisper.command")
            arguments = ["--session"]
            env["COMPANION_MANAGED_LAUNCH"] = "1"
            env["COMPANION_UPDATE_WHISPER"] = whisperAutoUpdate ? "1" : "0"
            env["COMPANION_WHISPER_MODEL"] = whisperModel.rawValue
        } else {
            guard let token = scanToken else {
                set(kind, ServiceStatus(phase: .failed, message: "Jeton Scan indisponible."))
                return
            }
            script = LocalPaths.resource("Scan/Demarrer-Companion-Scan.command")
            env["SCAN_ADMIN_TOKEN"] = token
            env["SCAN_BINARY"] = LocalPaths.binary(installedTag).path
            env["SCAN_HOST"] = host
        }
        guard FileManager.default.fileExists(atPath: script.path) else {
            set(kind, ServiceStatus(phase: .failed, message: "Lanceur absent de l’application."))
            return
        }
        let process = Process()
        process.executableURL = URL(fileURLWithPath: "/bin/bash")
        process.arguments = [script.path] + arguments
        process.currentDirectoryURL = script.deletingLastPathComponent()
        process.environment = env
        process.standardInput = FileHandle.nullDevice
        let pipe = Pipe()
        process.standardOutput = pipe; process.standardError = pipe
        pipe.fileHandleForReading.readabilityHandler = { [weak self] handle in
            let bytes = handle.availableData
            if bytes.isEmpty { handle.readabilityHandler = nil; return }
            let value = String(decoding: bytes, as: UTF8.self)
            Task { @MainActor in
                guard let self, self.processes[kind] === process else { return }
                self.consume(value, kind: kind)
            }
        }
        process.terminationHandler = { [weak self] p in
            pipe.fileHandleForReading.readabilityHandler = nil
            let code = p.terminationStatus
            Task { @MainActor in
                guard let self, self.processes[kind] === p else { return }
                self.processes[kind] = nil
                self.stdoutRemainder[kind] = nil
                let expected = self.stopping.remove(kind) != nil
                if kind == .voice {
                    if self.whisperUpdateBusy {
                        self.whisperUpdateMessage = expected ? "Démarrage interrompu. Modèles locaux conservés." :
                            "Démarrage non terminé. Consultez les journaux ou choisissez Small."
                    }
                    self.whisperUpdateBusy = false
                }
                let previous = self.status(kind)
                let message = expected ? "" : (previous.message.isEmpty ? "Le service s’est arrêté (code \(code)). Consultez les journaux." : previous.message)
                self.set(kind, ServiceStatus(phase: expected ? .stopped : .failed, message: message))
            }
        }
        if kind == .voice {
            whisperOutcome = ""
            whisperUpdateBusy = true
            whisperUpdateMessage = "Vérification au démarrage…"
        }
        set(kind, ServiceStatus(phase: .starting, started: Date(), message: "Vérification des services…"))
        stdoutRemainder[kind] = ""
        processes[kind] = process
        do { try process.run() } catch {
            processes[kind] = nil
            if kind == .voice { whisperUpdateBusy = false; whisperUpdateMessage = "Vérification non exécutée." }
            pipe.fileHandleForReading.readabilityHandler = nil
            set(kind, ServiceStatus(phase: .failed, message: error.localizedDescription))
        }
    }

    func stop(_ kind: LocalService) {
        guard let process = processes[kind], process.isRunning else { return }
        stopping.insert(kind)
        var value = status(kind); value.phase = .stopping; value.message = "Fermeture des services…"
        set(kind, value)
        process.terminate() // Both launchers trap SIGTERM and stop only the children they launched.
    }

    func stopAll() {
        pollTask?.cancel()
        for kind in LocalService.allCases { stop(kind) }
    }

    private func consume(_ chunk: String, kind: LocalService) {
        // Only retain complete lines. Tokens, paths and ordinary request logs are not persisted.
        let combined = (stdoutRemainder[kind] ?? "") + chunk
        var lines = combined.components(separatedBy: .newlines)
        stdoutRemainder[kind] = String((lines.popLast() ?? "").suffix(4096))
        for line in lines {
            if kind == .voice, line.hasPrefix("WHISPER_UPDATE:") {
                let fields = line.split(separator: ":", maxSplits: 2, omittingEmptySubsequences: false)
                if fields.count == 3, ["MODEL", "CHECK", "UPGRADE", "INFO", "START", "READY", "ERROR"].contains(String(fields[1])) {
                    let stage = String(fields[1])
                    let message = String(fields[2].prefix(250))
                    if stage == "INFO" { whisperOutcome = message }
                    if stage == "UPGRADE" { whisperOutcome = "" }
                    whisperUpdateMessage = stage == "READY" && !whisperOutcome.isEmpty && !message.hasPrefix("Version précédente")
                        ? message + " · " + whisperOutcome : message
                    whisperUpdateBusy = !["READY", "ERROR"].contains(stage)
                    if stage == "ERROR" {
                        var value = status(.voice); value.message = whisperUpdateMessage; set(.voice, value)
                    }
                }
                continue
            }
            let lower = line.lowercased()
            guard !lower.contains("jeton"), !lower.contains("token"), !lower.contains("authorization") else { continue }
            let important = ["arrêt","erreur","absent","introuvable","impossible","sigkill","occupé","interrompu","échec","invalid","démarrez","requis"]
            guard important.contains(where: { lower.contains($0) }) else { continue }
            let safe = String(line.replacingOccurrences(of: #"\b[a-fA-F0-9]{32,}\b"#, with: "[masqué]", options: .regularExpression).prefix(400))
            logs.append((kind == .voice ? "IA : " : "Scan : ") + safe)
            if logs.count > 30 { logs.removeFirst(logs.count - 30) }
            if status(kind).phase == .starting {
                var value = status(kind); value.message = safe; set(kind, value)
            }
        }
    }

    private func refresh() async {
        let result = await probeServices(host: host, token: scanToken)
        voiceHTTPS = result.voiceHTTPS; whisper = result.whisper; llm = result.llm
        scanHTTPS = result.scanHTTPS; rust = result.rust; metrics = result.metrics
        updatePhase(.voice, healthy: voiceHTTPS && whisper && llm, external: voiceHTTPS || whisper)
        updatePhase(.scan, healthy: scanHTTPS && rust, external: scanHTTPS || rust)
    }
    private func updatePhase(_ kind: LocalService, healthy: Bool, external: Bool) {
        var value = status(kind)
        if processes[kind] != nil {
            value.externallyRunning = false
            if value.phase == .stopping { return }
            if healthy {
                value.phase = .ready; value.message = ""
                if kind == .voice { whisperUpdateBusy = false }
            } else if kind == .voice && whisperUpdateBusy && value.phase == .starting {
                // A bounded Homebrew update/Whisper model load may exceed the ordinary 90s startup window.
                value.message = whisperUpdateMessage
            } else if value.phase == .ready || value.phase == .degraded ||
                      Date().timeIntervalSince(value.started ?? Date()) > 90 {
                value.phase = .degraded; value.message = "Un contrôle de disponibilité ne répond pas."
            }
        } else if external {
            value.externallyRunning = true
            value.phase = .degraded
            value.message = "Service lancé ailleurs. Arrêtez l’ancien lanceur pour le piloter ici."
        } else if value.externallyRunning {
            value = ServiceStatus()
        }
        set(kind, value)
    }

    func copyAddress(_ kind: LocalService) {
        clipboard(kind == .voice ? voiceAddress : scanAddress)
    }
    func copyWhisperAddress() { clipboard(voiceAddress + "/v1/audio/transcriptions") }
    func copyToken(_ kind: LocalService) {
        let value: String?
        if kind == .scan { value = scanToken }
        else { value = try? String(contentsOf: LocalPaths.voiceData.appendingPathComponent("relay-token"), encoding: .utf8).trimmingCharacters(in: .whitespacesAndNewlines) }
        guard let value, !value.isEmpty else { copied = "Jeton indisponible. Démarrez le service."; return }
        clipboard(value)
    }
    private func clipboard(_ value: String) {
        NSPasteboard.general.clearContents()
        NSPasteboard.general.setString(value, forType: .string)
        copied = "Copié"
        Task { [weak self] in
            try? await Task.sleep(nanoseconds: 2_000_000_000)
            self?.copied = ""
        }
    }

    func checkVersion() async {
        do {
            release = try await ScanUpdater.latest()
            updateMessage = availableUpdate ? "Nouvelle version disponible" : "Relais à jour"
        } catch { updateMessage = "Vérification indisponible. Vous pouvez réessayer." }
    }

    private func waitForScanStopped() async -> Bool {
        for _ in 0..<20 {
            if processes[.scan] == nil {
                await refresh()
                if !rust && !scanHTTPS && !scan.externallyRunning { return true }
            }
            try? await Task.sleep(nanoseconds: 500_000_000)
        }
        return false
    }

    func update() async {
        guard let release, availableUpdate, !updateBusy, !updateBlocked else { return }
        updateBusy = true; defer { updateBusy = false }
        updateMessage = "Téléchargement et vérification…"
        let previous = installedTag
        let wasRunning = processes[.scan] != nil
        do {
            try await ScanUpdater.stage(release)
            // Recheck because a phone may have started a transfer during download.
            await refresh()
            if updateBlocked { throw LocalError.message("Un transfert est actif. Réessayez une fois terminé.") }
            if wasRunning {
                stop(.scan)
                guard await waitForScanStopped() else { throw LocalError.message("Le relais ne s’est pas arrêté. Réessayez après sa fermeture.") }
            }
            installedTag = release.tag_name
            // Smoke-test even if previously stopped, then restore the stopped state.
            do {
                updateMessage = "Vérification du nouveau relais…"
                start(.scan)
                var ready = false
                for _ in 0..<30 {
                    try await Task.sleep(nanoseconds: 500_000_000)
                    await refresh()
                    if scan.phase == .ready { ready = true; break }
                    if processes[.scan] == nil { break }
                }
                guard ready else {
                    throw LocalError.message("Le nouveau relais ne démarre pas. Si macOS le bloque, autorisez-le dans Confidentialité et sécurité.")
                }
                if !wasRunning { stop(.scan) }
            }
            UserDefaults.standard.set(installedTag, forKey: "installedScanTag")
            updateMessage = "Mise à jour vérifiée"
        } catch {
            if installedTag != previous {
                if processes[.scan] != nil {
                    stop(.scan)
                }
                let stopped = await waitForScanStopped()
                installedTag = previous
                if wasRunning && stopped { start(.scan) }
                updateMessage = error.localizedDescription + " Version précédente conservée."
            } else {
                updateMessage = error.localizedDescription
            }
        }
    }
}
