import AppKit
import Combine
import Foundation

@MainActor
final class ServerModeModel: ObservableObject {
    @Published private(set) var keepAwake = UserDefaults.standard.object(forKey: "serverKeepAwake") as? Bool ?? true
    @Published private(set) var awakeRunning = false
    @Published private(set) var awakeMessage = ""
    @Published private(set) var gpu: GpuLimitSnapshot?
    @Published private(set) var gpuBusy = false
    @Published private(set) var gpuMessage = ""
    @Published private(set) var reapply = UserDefaults.standard.bool(forKey: "serverReapplyGpu")
    @Published private(set) var previousLimit: Int? = UserDefaults.standard.object(forKey: "serverPreviousGpuLimit") as? Int

    private var caffeine: Process?
    private var started = false
    private var pollTask: Task<Void, Never>?

    var currentLabel: String {
        guard let gpu, gpu.supported, let current = gpu.currentMiB else {
            return gpu == nil ? "Lecture…" : "Indisponible"
        }
        return current == 0 ? "Réglage macOS" : "\(current.formatted(.number.locale(Locale(identifier: "fr_FR")))) Mio"
    }
    var reserveLabel: String {
        guard let gpu, gpu.canApplyPreset else { return "Le préréglage nécessite suffisamment de mémoire physique." }
        let reserve = Double(gpu.physicalMiB - UInt64(GpuMemoryPolicy.presetMiB)) / 1024.0
        return String(format: "Plafond GPU, laisse %.1f Gio au système. À appliquer hors correction.", locale: Locale(identifier: "fr_FR"), reserve)
    }
    var canApply: Bool { !gpuBusy && gpu?.canApplyPreset == true && gpu?.currentMiB != GpuMemoryPolicy.presetMiB }
    var restoreTarget: Int {
        guard let gpu, let previousLimit, previousLimit != GpuMemoryPolicy.presetMiB,
              GpuMemoryPolicy.allows(previousLimit, on: gpu) else { return 0 }
        return previousLimit
    }
    var canRestore: Bool { !gpuBusy && gpu?.supported == true && gpu?.currentMiB != nil && gpu?.currentMiB != restoreTarget }

    func activate() {
        guard !started else { return }
        started = true
        if keepAwake { startAwake() }
        pollTask = Task { [weak self] in
            guard let self else { return }
            await refreshGPU()
            if reapply && canApply { await applyPreset() }
            while !Task.isCancelled {
                try? await Task.sleep(nanoseconds: 10_000_000_000)
                if !Task.isCancelled && !gpuBusy { await refreshGPU() }
            }
        }
    }

    func setKeepAwake(_ enabled: Bool) {
        keepAwake = enabled
        UserDefaults.standard.set(enabled, forKey: "serverKeepAwake")
        if enabled { startAwake() } else { stopAwake() }
    }

    private func startAwake() {
        guard caffeine == nil else { return }
        let process = Process()
        process.executableURL = URL(fileURLWithPath: "/usr/bin/caffeinate")
        // -i prevents idle system sleep; -s applies on AC power. Do not use
        // -d or -u: the screen can sleep. -w ties the assertion to this app.
        process.arguments = ["-i", "-s", "-w", String(ProcessInfo.processInfo.processIdentifier)]
        process.standardOutput = FileHandle.nullDevice
        process.standardError = FileHandle.nullDevice
        process.terminationHandler = { [weak self] p in
            Task { @MainActor in
                guard let self, self.caffeine === p else { return }
                self.caffeine = nil
                self.awakeRunning = false
                if self.keepAwake {
                    self.awakeMessage = "Le maintien éveillé s’est arrêté. Réactivez l’interrupteur."
                    self.keepAwake = false
                }
            }
        }
        caffeine = process
        do {
            try process.run()
            awakeRunning = process.isRunning
            awakeMessage = awakeRunning ? "" : "Le maintien éveillé n’a pas démarré."
        } catch {
            caffeine = nil; awakeRunning = false; keepAwake = false
            awakeMessage = "Impossible de démarrer caffeinate."
        }
    }

    private func stopAwake() {
        // Detach the callback before stopping, so an intentional stop is not an incident.
        let running = caffeine
        caffeine = nil
        awakeRunning = false
        awakeMessage = ""
        if let running, running.isRunning { running.terminate() }
    }

    func shutdown() {
        pollTask?.cancel()
        stopAwake()
    }

    func setReapply(_ enabled: Bool) {
        reapply = enabled
        UserDefaults.standard.set(enabled, forKey: "serverReapplyGpu")
    }

    private func refreshGPU() async {
        let result = await Task.detached { GpuMemoryPolicy.read() }.value
        if !gpuBusy { gpu = result }
    }

    func applyPreset() async {
        await writeLimit(target: GpuMemoryPolicy.presetMiB, rememberPrevious: true)
    }

    func restore() async {
        await writeLimit(target: restoreTarget, rememberPrevious: false)
    }

    private func writeLimit(target: Int, rememberPrevious: Bool) async {
        guard !gpuBusy else { return }
        gpuBusy = true
        defer { gpuBusy = false }
        gpuMessage = "Vérification du réglage macOS…"
        let before = await Task.detached { GpuMemoryPolicy.read() }.value
        gpu = before
        guard let current = before.currentMiB,
              let source = GpuMemoryPolicy.administratorScript(target: target, on: before) else {
            gpuMessage = "Réglage non disponible ou réserve de mémoire insuffisante."
            return
        }
        if current == target {
            gpuMessage = "Réglage déjà appliqué."
            return
        }
        gpuMessage = "Autorisation administrateur macOS…"
        _ = await Task.detached { command("/usr/bin/osascript", ["-e", source]) }.value
        // Never infer success from the command alone: read the actual kernel setting.
        let after = await Task.detached { GpuMemoryPolicy.read() }.value
        gpu = after
        guard after.currentMiB == target else {
            gpuMessage = "Réglage non appliqué (annulé, refusé ou indisponible)."
            return
        }
        if rememberPrevious {
            previousLimit = current
            UserDefaults.standard.set(current, forKey: "serverPreviousGpuLimit")
        } else {
            previousLimit = nil
            UserDefaults.standard.removeObject(forKey: "serverPreviousGpuLimit")
            setReapply(false)
        }
        gpuMessage = "Valeur confirmée par macOS. Rechargez le modèle si nécessaire."
    }
}
