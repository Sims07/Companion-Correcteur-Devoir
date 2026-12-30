import SwiftUI
import AppKit

private let paper = Color(red: 0.976, green: 0.969, blue: 0.949)
private let card = Color(red: 0.998, green: 0.994, blue: 0.982)
private let ink = Color(red: 0.14, green: 0.20, blue: 0.21)
private let secondary = Color(red: 0.40, green: 0.44, blue: 0.42)
private let green = Color(red: 0.15, green: 0.48, blue: 0.34)
private let terracotta = Color(red: 0.631, green: 0.302, blue: 0.216)

@main
@MainActor
struct CompagnonServicesApp: App {
    @StateObject private var model = LocalServiceModel()
    @StateObject private var serverMode = ServerModeModel()
    @AppStorage("autoStart") private var autoStart = true
    var body: some Scene {
        Window("Compagnon · Services locaux", id: "services") {
            ControlView(model: model, serverMode: serverMode, autoStart: $autoStart)
                .onAppear {
                    model.activate(autoStart: autoStart)
                    serverMode.activate()
                }
                .onReceive(NotificationCenter.default.publisher(for: NSApplication.willTerminateNotification)) { _ in
                    model.stopAll()
                    serverMode.shutdown()
                }
                .preferredColorScheme(.light)
        }
        .defaultSize(width: 940, height: 650)
        .windowResizability(.contentMinSize)
    }
}

@MainActor
struct ControlView: View {
    @ObservedObject var model: LocalServiceModel
    @ObservedObject var serverMode: ServerModeModel
    @Binding var autoStart: Bool
    @State private var showLogs = false

    private var bothReady: Bool { model.voice.phase == .ready && model.scan.phase == .ready }
    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 20) {
                HStack(alignment: .center) {
                    VStack(alignment: .leading, spacing: 5) {
                        Text("Services locaux").font(.system(size: 32, weight: .semibold)).foregroundStyle(ink)
                        Label(bothReady ? "Tous les services répondent" : "État des services du Compagnon",
                              systemImage: bothReady ? "checkmark.circle.fill" : "circle.dotted")
                            .foregroundStyle(bothReady ? green : secondary)
                    }
                    Spacer()
                    Toggle("Démarrer à l’ouverture", isOn: $autoStart)
                        .toggleStyle(.switch).tint(green)
                }
                HStack(alignment: .top, spacing: 20) {
                    serviceCard(.voice)
                    serviceCard(.scan)
                }
                serverModeCard
                whisperUpdateCard
                updateCard
                HStack {
                    DisclosureGroup("Journaux techniques", isExpanded: $showLogs) {
                        VStack(alignment: .leading, spacing: 5) {
                            if model.logs.isEmpty {
                                Text("Aucun incident enregistré.").foregroundStyle(secondary)
                            } else {
                                ForEach(Array(model.logs.enumerated()), id: \.offset) { _, line in
                                    Text(line).font(.system(.caption, design: .monospaced))
                                        .textSelection(.enabled).frame(maxWidth: .infinity, alignment: .leading)
                                }
                            }
                        }.padding(.top, 8)
                    }
                    if !model.copied.isEmpty { Text(model.copied).foregroundStyle(green) }
                }
            }
            .padding(28)
            .frame(maxWidth: 1200)
        }
        .frame(minWidth: 860, minHeight: 575)
        .background(paper)
        .foregroundStyle(ink)
    }

    private func serviceCard(_ kind: LocalService) -> some View {
        let status = model.status(kind)
        return VStack(alignment: .leading, spacing: 15) {
            HStack(alignment: .center, spacing: 12) {
                Image(systemName: kind == .voice ? "waveform" : "iphone.gen3")
                    .font(.system(size: 22, weight: .semibold)).foregroundStyle(green)
                    .frame(width: 44, height: 44)
                    .background(green.opacity(0.10), in: RoundedRectangle(cornerRadius: 12))
                VStack(alignment: .leading, spacing: 3) {
                    Text(kind == .voice ? "IA locale et dictée" : "Import iPhone")
                        .font(.system(size: 21, weight: .semibold))
                    Text(kind == .voice ? "HTTPS · Whisper" : "Rust · HTTPS")
                        .font(.subheadline).foregroundStyle(secondary)
                }
                Spacer()
                Toggle("", isOn: Binding(get: { model.isOn(kind) }, set: {
                    if $0 { model.start(kind) } else { model.stop(kind) }
                }))
                    .labelsHidden().toggleStyle(.switch).tint(green)
                    .disabled(!model.canToggle(kind))
                    .accessibilityLabel(kind == .voice ? "Activer IA locale et dictée" : "Activer le relais Scan")
            }
            HStack {
                statusBadge(status.phase)
                Spacer()
                if status.phase == .starting || status.phase == .stopping { ProgressView().controlSize(.small) }
            }
            // Identical placement in both cards, immediately below the status.
            HStack {
                Text("Passerelle HTTPS").fontWeight(.semibold)
                Spacer()
                Image(systemName: (kind == .voice ? model.voiceHTTPS : model.scanHTTPS) ? "checkmark.circle.fill" : "circle")
                    .foregroundStyle((kind == .voice ? model.voiceHTTPS : model.scanHTTPS) ? green : secondary)
                Text(kind == .voice ? ":8443" : ":9443").monospacedDigit().foregroundStyle(secondary)
            }
            Divider()
            Group {
                if kind == .voice {
                    VStack(spacing: 12) {
                        healthRow("Whisper", active: model.whisper, readyLabel: "Prêt")
                        Divider()
                        healthRow("Moteur LLM", active: model.llm, readyLabel: "Accessible")
                    }
                } else {
                    HStack(alignment: .top, spacing: 12) {
                        statistic(model.metrics.map { String($0.filesReceived) }, label: "Fichiers reçus")
                        statistic(model.metrics.map { String($0.activeTransfers) }, label: "Sessions")
                        statistic(model.metrics.map { String(format: "%.1f", Double($0.bytesReceived) / 1_000_000) }, label: "Mo reçus")
                    }
                    .accessibilityElement(children: .contain)
                }
            }.frame(height: 76, alignment: .top)
            Divider()
            Text(kind == .voice ? model.voiceAddress : model.scanAddress)
                .font(.system(.caption, design: .monospaced))
                .foregroundStyle(secondary).textSelection(.enabled).lineLimit(1)
            HStack(spacing: 8) {
                if kind == .voice {
                    Menu {
                        Button("Adresse IA") { model.copyAddress(.voice) }
                        Button("Adresse Whisper") { model.copyWhisperAddress() }
                    } label: { Label("Adresse", systemImage: "doc.on.doc") }
                } else {
                    Button { model.copyAddress(kind) } label: { Label("Adresse", systemImage: "doc.on.doc") }
                }
                Button { model.copyToken(kind) } label: { Label("Jeton", systemImage: "key") }
            }
            .buttonStyle(.bordered)
            if !status.message.isEmpty || (kind == .scan && (model.metrics?.activeTransfers ?? 0) > 0) {
                Text(!status.message.isEmpty ? status.message : "Transfert actif : arrêt et mise à jour suspendus.")
                    .font(.caption).foregroundStyle(secondary)
                    .fixedSize(horizontal: false, vertical: true)
            }
            Spacer(minLength: 0)
        }
        .padding(20)
        .frame(maxWidth: .infinity, minHeight: 340, alignment: .topLeading)
        .background(card, in: RoundedRectangle(cornerRadius: 16))
        .overlay(RoundedRectangle(cornerRadius: 16).stroke(Color.black.opacity(0.11), lineWidth: 1))
    }

    private func statusBadge(_ phase: RelayPhase) -> some View {
        let color = phase == .ready ? green : phase == .failed ? Color.red : secondary
        return Label(phase.rawValue, systemImage: phase == .ready ? "circle.fill" : "circle")
            .font(.system(size: 12, weight: .semibold)).foregroundStyle(color)
            .padding(.horizontal, 12).padding(.vertical, 7)
            .background(color.opacity(0.10), in: Capsule())
    }
    private func healthRow(_ label: String, active: Bool, readyLabel: String) -> some View {
        HStack {
            Text(label).fontWeight(.medium)
            Spacer()
            Label(active ? readyLabel : "Indisponible", systemImage: active ? "circle.fill" : "circle")
                .font(.subheadline).foregroundStyle(active ? green : secondary)
        }
    }
    private func statistic(_ value: String?, label: String) -> some View {
        VStack(alignment: .leading, spacing: 5) {
            Text(value ?? "—").font(.system(size: 29, weight: .semibold)).monospacedDigit()
            Text(label).font(.caption).foregroundStyle(secondary).lineLimit(1)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
    private var serverModeCard: some View {
        VStack(alignment: .leading, spacing: 14) {
            Label("Mode serveur", systemImage: "desktopcomputer")
                .font(.system(size: 19, weight: .semibold))
            HStack(alignment: .top, spacing: 20) {
                VStack(alignment: .leading, spacing: 8) {
                    HStack {
                        Text("Maintenir le Mac éveillé").fontWeight(.semibold)
                        Spacer()
                        Toggle("", isOn: Binding(get: { serverMode.keepAwake }, set: serverMode.setKeepAwake))
                            .labelsHidden().toggleStyle(.switch).tint(green)
                            .accessibilityLabel("Maintenir le Mac éveillé")
                    }
                    Label(serverMode.awakeRunning ? "Actif · l’écran peut s’éteindre" : "Inactif",
                          systemImage: serverMode.awakeRunning ? "circle.fill" : "circle")
                        .foregroundStyle(serverMode.awakeRunning ? green : secondary)
                        .font(.subheadline)
                    if !serverMode.awakeMessage.isEmpty {
                        Text(serverMode.awakeMessage).font(.caption).foregroundStyle(secondary)
                    }
                    Text("Tant que le Compagnon Services est ouvert.")
                        .font(.caption).foregroundStyle(secondary)
                }.frame(maxWidth: .infinity, alignment: .leading)
                Divider()
                VStack(alignment: .leading, spacing: 8) {
                    HStack {
                        Text("Plafond mémoire GPU").fontWeight(.semibold)
                        Spacer()
                        Text(serverMode.currentLabel).foregroundStyle(secondary).monospacedDigit()
                    }
                    HStack(spacing: 8) {
                        Button("Appliquer 28 000 Mio") { Task { await serverMode.applyPreset() } }
                            .buttonStyle(.borderedProminent).tint(terracotta)
                            .disabled(!serverMode.canApply)
                        Button(serverMode.restoreTarget == 0 ? "Réglage macOS" : "Rétablir") { Task { await serverMode.restore() } }
                            .buttonStyle(.bordered)
                            .disabled(!serverMode.canRestore)
                        if serverMode.gpuBusy { ProgressView().controlSize(.small) }
                    }
                    Toggle("Réappliquer à l’ouverture", isOn: Binding(get: { serverMode.reapply }, set: serverMode.setReapply))
                        .toggleStyle(.checkbox)
                        .disabled(serverMode.gpuBusy || serverMode.gpu?.canApplyPreset != true)
                    Text(serverMode.reserveLabel)
                        .font(.caption).foregroundStyle(secondary)
                        .fixedSize(horizontal: false, vertical: true)
                    if !serverMode.gpuMessage.isEmpty {
                        Text(serverMode.gpuMessage).font(.caption).foregroundStyle(secondary)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                }.frame(maxWidth: .infinity, alignment: .leading)
            }
        }
        .padding(18)
        .background(card, in: RoundedRectangle(cornerRadius: 14))
        .overlay(RoundedRectangle(cornerRadius: 14).stroke(Color.black.opacity(0.11), lineWidth: 1))
    }

    private var whisperUpdateCard: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack(alignment: .center, spacing: 16) {
                VStack(alignment: .leading, spacing: 6) {
                    Text("Whisper · transcription").font(.system(size: 19, weight: .semibold))
                    Text(model.whisperUpdateMessage)
                        .font(.subheadline).foregroundStyle(secondary).fixedSize(horizontal: false, vertical: true)
                }
                Spacer()
                if model.whisperUpdateBusy { ProgressView().controlSize(.small) }
                Toggle("Mise à jour au démarrage", isOn: Binding(get: { model.whisperAutoUpdate }, set: model.setWhisperAutoUpdate))
                    .toggleStyle(.switch).tint(green)
                    .disabled(model.whisperUpdateBusy)
                    .accessibilityLabel("Mettre à jour Whisper au démarrage")
            }
            Divider()
            HStack(alignment: .top, spacing: 16) {
                VStack(alignment: .leading, spacing: 5) {
                    Picker("Modèle de transcription", selection: Binding(get: { model.whisperModel }, set: model.setWhisperModel)) {
                        ForEach(WhisperModel.allCases, id: \.self) { item in
                            Text(item.title).tag(item)
                        }
                    }
                    .disabled(model.isOn(.voice))
                    .accessibilityLabel("Modèle de transcription Whisper")
                    Text(model.whisperModel.detail)
                        .font(.caption).foregroundStyle(secondary)
                }
                Spacer()
                VStack(alignment: .trailing, spacing: 5) {
                    if model.voice.externallyRunning {
                        Text("Modèle externe non vérifié")
                    } else if model.voice.phase == .ready {
                        Label("\(model.whisperModel.title) en service", systemImage: "checkmark.circle.fill")
                            .foregroundStyle(green)
                    } else {
                        Text("Au prochain démarrage : \(model.whisperModel.title)")
                    }
                    Text(model.isOn(.voice) ? "Arrêtez IA locale et dictée pour changer de modèle." :
                         "Téléchargement si nécessaire au démarrage. Small est conservé.")
                        .font(.caption).foregroundStyle(secondary).fixedSize(horizontal: false, vertical: true)
                }
                .font(.subheadline)
            }
        }
        .padding(18)
        .background(card, in: RoundedRectangle(cornerRadius: 14))
        .overlay(RoundedRectangle(cornerRadius: 14).stroke(Color.black.opacity(0.11), lineWidth: 1))
    }

    private var updateCard: some View {
        HStack(alignment: .center, spacing: 16) {
            VStack(alignment: .leading, spacing: 6) {
                Text("Mise à jour du relais Scan").font(.system(size: 19, weight: .semibold))
                Text("Build installé : \(model.installedBuild) · \(model.updateMessage.isEmpty ? "Vérification…" : model.updateMessage)")
                    .font(.subheadline).foregroundStyle(secondary).fixedSize(horizontal: false, vertical: true)
            }
            Spacer()
            if model.updateBusy { ProgressView().controlSize(.small) }
            if model.availableUpdate {
                Button("Mettre à jour") { Task { await model.update() } }
                    .buttonStyle(.borderedProminent).tint(terracotta)
                    .disabled(model.updateBusy || model.updateBlocked)
            } else {
                Button("Vérifier") { Task { await model.checkVersion() } }
                    .buttonStyle(.bordered).disabled(model.updateBusy)
            }
        }
        .padding(18)
        .background(Color(red: 0.94, green: 0.91, blue: 0.87), in: RoundedRectangle(cornerRadius: 14))
    }
}
