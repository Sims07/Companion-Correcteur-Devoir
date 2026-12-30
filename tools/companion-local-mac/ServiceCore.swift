import Foundation
import Security
import CryptoKit

enum LocalService: String, CaseIterable {
    case voice, scan
}

enum WhisperModel: String, CaseIterable {
    case small, medium
    case turbo = "large-v3-turbo"
    case large = "large-v3"

    var title: String {
        switch self {
        case .small: return "Small"
        case .medium: return "Medium"
        case .turbo: return "Large-v3 Turbo"
        case .large: return "Large-v3"
        }
    }

    var detail: String {
        switch self {
        case .small: return "0,49 Go sur disque · environ 0,85 Go de RAM"
        case .medium: return "1,53 Go sur disque · environ 2,1 Go de RAM"
        case .turbo: return "1,62 Go sur disque · mémoire à mesurer"
        case .large: return "3,10 Go sur disque · environ 3,9 Go de RAM"
        }
    }

    static func preference(_ value: String?) -> Self {
        value.flatMap { Self(rawValue: $0) } ?? .small
    }
}

enum RelayPhase: String {
    case stopped = "Arrêté"
    case starting = "Démarrage…"
    case ready = "En service"
    case degraded = "À vérifier"
    case stopping = "Arrêt…"
    case failed = "Arrêt inattendu"
}

struct ScanMetrics: Decodable, Equatable {
    let filesReceived: UInt64
    let pdfsReceived: UInt64
    let bytesReceived: UInt64
    let activeBatches: Int
    let activeSessions: Int
    var activeTransfers: Int { activeBatches + activeSessions }
}

struct CommandResult {
    let status: Int32
    let output: String
}

enum LocalError: LocalizedError {
    case message(String)
    var errorDescription: String? {
        switch self { case .message(let text): return text }
    }
}

enum LocalPaths {
    static let home = FileManager.default.homeDirectoryForCurrentUser
    static let support = home.appendingPathComponent("Library/Application Support")
    static let scanData = support.appendingPathComponent("Companion Scan")
    static let voiceData = support.appendingPathComponent("Companion-Voice")
    static let scanCA = scanData.appendingPathComponent("data/caddy/pki/authorities/local/root.crt")
    static let voiceCA = support.appendingPathComponent("Caddy/pki/authorities/local/root.crt")
    static let versions = scanData.appendingPathComponent("versions")
    static func resource(_ path: String) -> URL {
        Bundle.main.resourceURL!.appendingPathComponent(path)
    }
    static func validTag(_ tag: String) -> Bool {
        tag.range(of: #"^scan-auto-[0-9]+-[a-f0-9]{40}$"#, options: .regularExpression) != nil
    }
    static func buildNumber(_ tag: String) -> Int? {
        guard validTag(tag) else { return nil }
        return Int(tag.split(separator: "-")[2])
    }
    static func binary(_ version: String?) -> URL {
        if let version, validTag(version) {
            let path = versions.appendingPathComponent(version).appendingPathComponent("companion-scan-server")
            if FileManager.default.isExecutableFile(atPath: path.path) { return path }
        }
        return resource("Scan/companion-scan-server")
    }
}

// Bounded, read-only command probes. Never pass an authentication token as a command argument.
func command(_ executable: String, _ arguments: [String]) -> CommandResult {
    let process = Process()
    process.executableURL = URL(fileURLWithPath: executable)
    process.arguments = arguments
    let pipe = Pipe()
    process.standardOutput = pipe; process.standardError = pipe
    do { try process.run() } catch { return CommandResult(status: -1, output: error.localizedDescription) }
    let output = pipe.fileHandleForReading.readDataToEndOfFile()
    process.waitUntilExit()
    return CommandResult(status: process.terminationStatus, output: String(decoding: output, as: UTF8.self))
}

func localHost() -> String {
    let result = command("/usr/sbin/scutil", ["--get", "LocalHostName"])
    let name = result.output.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
    if result.status == 0, name.range(of: #"^[a-z0-9][a-z0-9.-]*$"#, options: .regularExpression) != nil {
        return name + ".local"
    }
    return "localhost"
}

func localHTTP(_ url: String, ca: URL? = nil, options: [String] = [], codes: [String] = ["200", "204"]) -> Bool {
    var args = ["--noproxy", "*", "--silent", "--show-error", "--max-time", "2", "--output", "/dev/null", "--write-out", "%{http_code}"]
    if let ca { args += ["--cacert", ca.path] }
    args += options + [url]
    let r = command("/usr/bin/curl", args)
    return r.status == 0 && codes.contains(r.output)
}

func scanHealth(_ url: String, ca: URL? = nil) -> Bool {
    var args = ["--noproxy", "*", "--silent", "--show-error", "--fail", "--max-time", "2"]
    if let ca { args += ["--cacert", ca.path] }
    let response = command("/usr/bin/curl", args + [url])
    guard response.status == 0,
          let object = try? JSONSerialization.jsonObject(with: Data(response.output.utf8)) as? [String: Any]
    else { return false }
    return object["service"] as? String == "companion-scan-server" &&
        object["api"] as? Int == 1 && object["batchApi"] as? Int == 2
}

func voiceHealth(host: String) -> Bool {
    let result = command("/usr/bin/curl", [
        "--noproxy", "*", "--silent", "--show-error", "--fail", "--max-time", "2",
        "--cacert", LocalPaths.voiceCA.path, "-D", "-", "-o", "/dev/null",
        "-X", "OPTIONS", "-H", "Origin: https://sims07.github.io",
        "-H", "Access-Control-Request-Method: POST", "https://\(host):8443/v1/audio/transcriptions"
    ])
    let headers = result.output.lowercased()
    return result.status == 0 && headers.contains("access-control-allow-methods: post") &&
        headers.contains("access-control-allow-origin: https://sims07.github.io")
}

struct Probe {
    let voiceHTTPS: Bool
    let whisper: Bool
    let llm: Bool
    let scanHTTPS: Bool
    let rust: Bool
    let metrics: ScanMetrics?
}

func probeServices(host: String, token: String?) async -> Probe {
    let voice = Task.detached {
        let https = voiceHealth(host: host)
        let whisper = localHTTP("http://127.0.0.1:8081/health")
        let llm = localHTTP("http://127.0.0.1:1234/v1/models", codes: ["200", "401"])
        return (https, whisper, llm)
    }
    let scan = Task.detached {
        let rust = scanHealth("http://127.0.0.1:8766/health")
        let https = scanHealth("https://\(host):9443/health", ca: LocalPaths.scanCA)
        return (rust, https)
    }
    let config = URLSessionConfiguration.ephemeral
    config.timeoutIntervalForRequest = 2
    config.connectionProxyDictionary = [:]
    let session = URLSession(configuration: config)
    var metrics: ScanMetrics?
    if let token, let url = URL(string: "http://127.0.0.1:8766/v2/metrics") {
        var request = URLRequest(url: url)
        request.setValue("Bearer " + token, forHTTPHeaderField: "Authorization")
        if let (bytes, response) = try? await session.data(for: request),
           (response as? HTTPURLResponse)?.statusCode == 200 {
            metrics = try? JSONDecoder().decode(ScanMetrics.self, from: bytes)
        }
    }
    session.invalidateAndCancel()
    let v = await voice.value, s = await scan.value
    return Probe(voiceHTTPS: v.0, whisper: v.1, llm: v.2, scanHTTPS: s.1, rust: s.0, metrics: metrics)
}

enum ScanToken {
    static func loadOrCreate() throws -> String {
        let key: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: "fr.compagnon.services-locaux",
            kSecAttrAccount as String: "scan-relay"
        ]
        var query = key
        query[kSecReturnData as String] = true
        var item: CFTypeRef?
        let status = SecItemCopyMatching(query as CFDictionary, &item)
        if status == errSecSuccess {
            guard let data = item as? Data, let value = String(data: data, encoding: .utf8),
                  value.range(of: #"^[a-f0-9]{64}$"#, options: .regularExpression) != nil else {
                throw LocalError.message("Jeton Scan enregistré invalide.")
            }
            return value
        }
        guard status == errSecItemNotFound else { throw LocalError.message("Trousseau indisponible (\(status)).") }
        var random = [UInt8](repeating: 0, count: 32)
        guard SecRandomCopyBytes(kSecRandomDefault, random.count, &random) == errSecSuccess else {
            throw LocalError.message("Impossible de générer le jeton Scan.")
        }
        let value = random.map { String(format: "%02x", $0) }.joined()
        var insert = key
        insert[kSecValueData as String] = Data(value.utf8)
        let added = SecItemAdd(insert as CFDictionary, nil)
        if added == errSecDuplicateItem { return try loadOrCreate() }
        guard added == errSecSuccess else { throw LocalError.message("Impossible d’enregistrer le jeton Scan.") }
        return value
    }
}

struct ReleaseAsset: Decodable {
    let name: String
    let size: Int
    let digest: String?
    let browser_download_url: String
}
struct ScanRelease: Decodable {
    let tag_name: String
    let draft: Bool
    let prerelease: Bool
    let assets: [ReleaseAsset]
    var build: Int { LocalPaths.buildNumber(tag_name) ?? -1 }
    var binary: ReleaseAsset? { assets.first { $0.name == "companion-scan-server" } }
}

enum ScanUpdater {
    static let repo = "Sims07/Companion-Correcteur-Devoir"
    static func latest() async throws -> ScanRelease? {
        let url = URL(string: "https://api.github.com/repos/\(repo)/releases?per_page=50")!
        var request = URLRequest(url: url, timeoutInterval: 15)
        request.setValue("application/vnd.github+json", forHTTPHeaderField: "Accept")
        let (data, response) = try await URLSession.shared.data(for: request)
        guard (response as? HTTPURLResponse)?.statusCode == 200 else {
            throw LocalError.message("Vérification GitHub indisponible.")
        }
        let releases = try JSONDecoder().decode([ScanRelease].self, from: data)
        return releases.filter {
            !$0.draft && !$0.prerelease && $0.build >= 0 && $0.binary != nil
        }.max { $0.build < $1.build }
    }
    static func validAsset(_ asset: ReleaseAsset, tag: String) -> Bool {
        guard LocalPaths.validTag(tag),
              asset.name == "companion-scan-server",
              asset.size > 0 && asset.size <= 25 * 1024 * 1024,
              let digest = asset.digest,
              digest.range(of: #"^sha256:[a-f0-9]{64}$"#, options: .regularExpression) != nil,
              let url = URL(string: asset.browser_download_url) else { return false }
        return url.scheme == "https" && url.host == "github.com" &&
            url.path == "/\(repo)/releases/download/\(tag)/companion-scan-server" &&
            url.query == nil && url.fragment == nil && url.user == nil
    }
    static func stage(_ release: ScanRelease) async throws {
        guard let asset = release.binary, validAsset(asset, tag: release.tag_name),
              let url = URL(string: asset.browser_download_url) else {
            throw LocalError.message("Publication Scan invalide.")
        }
        let (temporary, response) = try await URLSession.shared.download(from: url)
        guard (response as? HTTPURLResponse)?.statusCode == 200 else {
            throw LocalError.message("Téléchargement du relais impossible.")
        }
        let fm = FileManager.default
        let actualSize = try temporary.resourceValues(forKeys: [.fileSizeKey]).fileSize
        guard actualSize == asset.size else { throw LocalError.message("Taille du binaire incorrecte.") }
        let digest = SHA256.hash(data: try Data(contentsOf: temporary)).map { String(format: "%02x", $0) }.joined()
        guard "sha256:" + digest == asset.digest else { throw LocalError.message("Empreinte SHA-256 incorrecte.") }
        try fm.createDirectory(at: LocalPaths.versions, withIntermediateDirectories: true, attributes: [.posixPermissions: 0o700])
        let staging = LocalPaths.versions.appendingPathComponent(".staging-" + UUID().uuidString)
        let destination = LocalPaths.versions.appendingPathComponent(release.tag_name)
        try fm.createDirectory(at: staging, withIntermediateDirectories: false, attributes: [.posixPermissions: 0o700])
        defer { try? fm.removeItem(at: staging) }
        let binary = staging.appendingPathComponent("companion-scan-server")
        try fm.copyItem(at: temporary, to: binary)
        try fm.setAttributes([.posixPermissions: 0o700], ofItemAtPath: binary.path)
        let signature = command("/usr/bin/codesign", ["--verify", "--strict", "--all-architectures", binary.path])
        guard signature.status == 0 else { throw LocalError.message("Signature du binaire invalide.") }
        let arch = command("/usr/bin/lipo", ["-verify_arch", "arm64", "x86_64", binary.path])
        guard arch.status == 0 else { throw LocalError.message("Architecture du binaire invalide.") }
        // Never overwrite an installed Mach-O in place. A fresh inode avoids stale code-signing caches.
        if fm.fileExists(atPath: destination.path) {
            let existing = destination.appendingPathComponent("companion-scan-server")
            let existingDigest = SHA256.hash(data: try Data(contentsOf: existing)).map { String(format: "%02x", $0) }.joined()
            guard existingDigest == digest else { throw LocalError.message("Une version différente utilise déjà cette référence.") }
            return
        }
        try fm.moveItem(at: staging, to: destination)
    }
}

// The GPU wired limit is a ceiling, not an allocation or a synthetic amount of RAM.
struct GpuLimitSnapshot: Equatable {
    let appleSilicon: Bool
    let physicalMiB: UInt64
    let currentMiB: Int?
    var supported: Bool { appleSilicon && currentMiB != nil }
    var canApplyPreset: Bool { GpuMemoryPolicy.allows(GpuMemoryPolicy.presetMiB, on: self) }
}

enum GpuMemoryPolicy {
    static let presetMiB = 28_000
    static let minimumReserveMiB: UInt64 = 4_096

    static func allows(_ target: Int, on snapshot: GpuLimitSnapshot) -> Bool {
        guard snapshot.supported, target >= 0 else { return false }
        if target == 0 { return true } // macOS default policy.
        return UInt64(target) <= snapshot.physicalMiB &&
            snapshot.physicalMiB - UInt64(target) >= minimumReserveMiB
    }

    static func read() -> GpuLimitSnapshot {
        let arch = command("/usr/sbin/sysctl", ["-n", "hw.optional.arm64"])
        let isArm = arch.status == 0 && arch.output.trimmingCharacters(in: .whitespacesAndNewlines) == "1"
        let current = command("/usr/sbin/sysctl", ["-n", "iogpu.wired_limit_mb"])
        let raw = current.status == 0 ? Int(current.output.trimmingCharacters(in: .whitespacesAndNewlines)) : nil
        return GpuLimitSnapshot(appleSilicon: isArm,
                                physicalMiB: ProcessInfo.processInfo.physicalMemory / 1_048_576,
                                currentMiB: raw.flatMap { $0 >= 0 ? $0 : nil })
    }

    // Only numeric, validated arguments can reach the privileged system prompt.
    // No password is collected by the app and no persistent privilege is installed.
    static func administratorScript(target: Int, on snapshot: GpuLimitSnapshot) -> String? {
        guard allows(target, on: snapshot) else { return nil }
        return "do shell script \"/usr/sbin/sysctl -w iogpu.wired_limit_mb=\(target)\" with administrator privileges"
    }
}
