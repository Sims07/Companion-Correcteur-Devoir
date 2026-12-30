import Foundation

@main
struct CoreTests {
    static func main() throws {
        let tag = "scan-auto-32-" + String(repeating: "a", count: 40)
        precondition(LocalPaths.buildNumber(tag) == 32)
        precondition(!LocalPaths.validTag("../../../etc/passwd"))
        let digest = "sha256:" + String(repeating: "b", count: 64)
        let asset = ReleaseAsset(name: "companion-scan-server", size: 2_000, digest: digest,
          browser_download_url: "https://github.com/Sims07/Companion-Correcteur-Devoir/releases/download/\(tag)/companion-scan-server")
        precondition(ScanUpdater.validAsset(asset, tag: tag))
        let hostile = ReleaseAsset(name: asset.name, size: asset.size, digest: digest, browser_download_url: "https://evil.example/companion-scan-server")
        precondition(!ScanUpdater.validAsset(hostile, tag: tag))
        let unsigned = ReleaseAsset(name: asset.name, size: asset.size, digest: nil, browser_download_url: asset.browser_download_url)
        precondition(!ScanUpdater.validAsset(unsigned, tag: tag))
        let oversized = ReleaseAsset(name: asset.name, size: 30_000_000, digest: digest, browser_download_url: asset.browser_download_url)
        precondition(!ScanUpdater.validAsset(oversized, tag: tag))
        let bytes = Data(#"{"filesReceived":18,"pdfsReceived":17,"bytesReceived":24800000,"activeBatches":2,"activeSessions":1}"#.utf8)
        let metrics = try JSONDecoder().decode(ScanMetrics.self, from: bytes)
        precondition(metrics.filesReceived == 18 && metrics.activeTransfers == 3)
        let mac32 = GpuLimitSnapshot(appleSilicon: true, physicalMiB: 32_768, currentMiB: 0)
        precondition(mac32.canApplyPreset)
        precondition(GpuMemoryPolicy.allows(0, on: mac32))
        precondition(!GpuMemoryPolicy.allows(32_768, on: mac32))
        precondition(!GpuMemoryPolicy.allows(-1, on: mac32))
        precondition(!GpuMemoryPolicy.allows(28_673, on: mac32))
        let script = GpuMemoryPolicy.administratorScript(target: 28_000, on: mac32)
        precondition(script == "do shell script \"/usr/sbin/sysctl -w iogpu.wired_limit_mb=28000\" with administrator privileges")
        let smallMac = GpuLimitSnapshot(appleSilicon: true, physicalMiB: 16_384, currentMiB: 0)
        precondition(!smallMac.canApplyPreset && GpuMemoryPolicy.administratorScript(target: 28_000, on: smallMac) == nil)
        let intel = GpuLimitSnapshot(appleSilicon: false, physicalMiB: 32_768, currentMiB: 0)
        precondition(!intel.supported && !intel.canApplyPreset)
        let unsupported = GpuLimitSnapshot(appleSilicon: true, physicalMiB: 32_768, currentMiB: nil)
        precondition(!unsupported.canApplyPreset)
        precondition(WhisperModel.preference(nil) == .small)
        precondition(WhisperModel.preference("medium") == .medium)
        precondition(WhisperModel.preference("../model") == .small)
        precondition(WhisperModel.allCases.map(\.rawValue) == ["small", "medium", "large-v3-turbo", "large-v3"])
        print("Core tests passed")
    }
}
