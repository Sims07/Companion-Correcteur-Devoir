import AppKit
import WebKit
import PDFKit
import Foundation
import Darwin

// Public AppKit Services responder: macOS owns discovery, scanner UI and pasteboard return.
@MainActor
final class ScanReceiver: NSView, @preconcurrency NSServicesMenuRequestor {
    var received: ((ScanPayload) -> Void)?
    var rejected: ((String) -> Void)?
    var receivingEnabled: () -> Bool = { false }
    override var acceptsFirstResponder: Bool { true }

    override func validRequestor(forSendType sendType: NSPasteboard.PasteboardType?,
                                 returnType: NSPasteboard.PasteboardType?) -> Any? {
        if receivingEnabled(), let returnType, ScanPayload.canReceive(returnType) { return self }
        return super.validRequestor(forSendType: sendType, returnType: returnType)
    }

    @objc func readSelection(from pasteboard: NSPasteboard) -> Bool {
        guard receivingEnabled() else { return false }
        do {
            received?(try ScanPayload.read(from: pasteboard))
            return true
        } catch {
            rejected?(error.localizedDescription)
            return false
        }
    }

    @objc func writeSelection(to pboard: NSPasteboard, types: [NSPasteboard.PasteboardType]) -> Bool {
        // This is an import-only receiver, never send any content out via Services.
        return false
    }
}

@main
@MainActor
final class ContinuityApp: NSObject, NSApplicationDelegate, WKScriptMessageHandler, WKNavigationDelegate {
    static func main() {
        let app = NSApplication.shared
        let delegate = ContinuityApp()
        app.delegate = delegate
        app.setActivationPolicy(.regular)
        app.run()
        withExtendedLifetime(delegate) {}
    }
    private var window: NSWindow!
    private var receiver: ScanReceiver!
    private var web: WKWebView!
    private var allowedPage: URL!
    private var localHost: LoopbackWebHost?
    private var ready = false
    private var transferring = false
    private var current: ScanPayload?
    private var preview: NSWindow?
    private let testWrite = CommandLine.arguments.contains("--self-test-write")
    private let testRead = CommandLine.arguments.contains("--self-test-read")
    private var selfTest: Bool { testWrite || testRead }
    private var expectedPath: URL? {
        guard selfTest, let argument = CommandLine.arguments.last,
              argument.hasPrefix("/") else { return nil }
        return URL(fileURLWithPath: argument)
    }
    private var fixtureStarted = false

    func applicationWillFinishLaunching(_ notification: Notification) {
        let bar = NSMenu()
        let appItem = NSMenuItem(title: "Compagnon", action: nil, keyEquivalent: "")
        let appMenu = NSMenu(title: "Compagnon")
        appMenu.addItem(NSMenuItem(title: "Quitter Compagnon POC", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q"))
        appItem.submenu = appMenu
        bar.addItem(appItem)
        let fileItem = NSMenuItem(title: "Fichier", action: nil, keyEquivalent: "")
        let fileMenu = NSMenu(title: "Fichier")
        let camera = NSMenuItem(title: "Importer depuis l’iPhone", action: nil, keyEquivalent: "")
        camera.identifier = NSMenuItem.importFromDeviceIdentifier
        fileMenu.addItem(camera)
        fileItem.submenu = fileMenu
        bar.addItem(fileItem)
        NSApplication.shared.mainMenu = bar
    }

    func applicationDidFinishLaunching(_ notification: Notification) {
        let resources = Bundle.main.resourceURL!.appendingPathComponent("Web")
        do {
            let html = try Data(contentsOf: resources.appendingPathComponent("index.html"))
            let localHost = try LoopbackWebHost(html: html)
            self.localHost = localHost
            allowedPage = localHost.url
        } catch {
            failStartup("Impossible de préparer la page locale : " + error.localizedDescription)
            return
        }
        let config = WKWebViewConfiguration()
        // The isolated app uses the durable WebKit store. The smoke test
        // restarts the very same signed bundle and verifies IndexedDB.
        config.websiteDataStore = .default()
        config.userContentController.add(self, name: "compagnonPOC")
        web = WKWebView(frame: .zero, configuration: config)
        web.navigationDelegate = self
        receiver = ScanReceiver(frame: .zero)
        receiver.receivingEnabled = { [weak self] in self?.ready == true && self?.transferring == false }
        receiver.received = { [weak self] payload in self?.accept(payload) }
        receiver.rejected = { [weak self] text in self?.notice(text) }
        web.translatesAutoresizingMaskIntoConstraints = false
        receiver.addSubview(web)
        NSLayoutConstraint.activate([
            web.leadingAnchor.constraint(equalTo: receiver.leadingAnchor),
            web.trailingAnchor.constraint(equalTo: receiver.trailingAnchor),
            web.topAnchor.constraint(equalTo: receiver.topAnchor),
            web.bottomAnchor.constraint(equalTo: receiver.bottomAnchor)
        ])
        window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 900, height: 730),
                          styleMask: [.titled, .closable, .miniaturizable, .resizable], backing: .buffered, defer: false)
        window.title = "Compagnon · POC Continuité"
        window.minSize = NSSize(width: 650, height: 540)
        window.contentView = receiver
        window.center()
        window.makeKeyAndOrderFront(nil)
        window.makeFirstResponder(receiver)
        NSApplication.shared.activate(ignoringOtherApps: true)
        localHost?.start { [weak self] result in
            Task { @MainActor in
                guard let self else { return }
                switch result {
                case .success:
                    self.web.load(URLRequest(url: self.allowedPage, cachePolicy: .reloadIgnoringLocalCacheData))
                case .failure(let error):
                    self.failStartup("Impossible d’ouvrir l’origine locale du POC : " + error.localizedDescription)
                }
            }
        }
        if selfTest {
            DispatchQueue.main.asyncAfter(deadline: .now() + 40) {
                fputs("POC WebView smoke test timed out\n", stderr)
                exit(1)
            }
        }
    }

    private func failStartup(_ error: String) {
        if selfTest {
            fputs(error + "\n", stderr); exit(1)
        }
        let alert = NSAlert()
        alert.messageText = "Compagnon Continuité"
        alert.informativeText = error
        alert.runModal()
        NSApplication.shared.terminate(nil)
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { true }
    func applicationWillTerminate(_ notification: Notification) {
        web?.configuration.userContentController.removeScriptMessageHandler(forName: "compagnonPOC")
        localHost?.stop()
    }

    func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard let url = navigationAction.request.url,
              url.absoluteString == allowedPage.absoluteString,
              navigationAction.targetFrame?.isMainFrame == true else {
            decisionHandler(.cancel); return
        }
        decisionHandler(.allow)
    }

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.name == "compagnonPOC", message.frameInfo.isMainFrame,
              let url = message.frameInfo.request.url,
              url.absoluteString == allowedPage.absoluteString,
              let action = message.body as? String else { return }
        switch action {
        case "ready":
            ready = true
            window.makeFirstResponder(receiver)
            if testRead && !fixtureStarted {
                fixtureStarted = true
                verifyRestored()
            } else if testWrite && !fixtureStarted {
                fixtureStarted = true
                do {
                    // Security check of the minimal local host request policy.
                    let ok = Data("GET /test HTTP/1.1\r\nHost: \(LoopbackWebHost.hostHeader)\r\n\r\n".utf8)
                    let bad = Data("GET /test HTTP/1.1\r\nHost: bad.example\r\n\r\n".utf8)
                    guard LoopbackWebHost.accepts(headers: ok, path: "/test"),
                          !LoopbackWebHost.accepts(headers: bad, path: "/test"),
                          !LoopbackWebHost.accepts(headers: ok, path: "/other") else {
                        throw ScanError.message("Loopback request validation failed")
                    }
                    var rejectedSecondBind = false
                    do {
                        let conflicting = try LoopbackWebHost(html: Data())
                        conflicting.stop()
                    } catch { rejectedSecondBind = true }
                    guard rejectedSecondBind else { throw ScanError.message("Loopback port unexpectedly shared") }
                    let sample = try ScanPayload.fixture()
                    let pasteboard = NSPasteboard.withUniqueName()
                    pasteboard.declareTypes([.pdf], owner: nil)
                    pasteboard.setData(sample.bytes, forType: .pdf)
                    guard receiver.readSelection(from: pasteboard) else { throw ScanError.message("Pasteboard fixture rejected") }
                    pasteboard.releaseGlobally()
                } catch {
                    fputs("Fixture failed: \(error.localizedDescription)\n", stderr)
                    exit(1)
                }
            }
        case "prepareScan":
            guard !transferring else { return }
            window.makeFirstResponder(receiver)
            notice("Dans le menu Fichier, choisissez Importer depuis l’iPhone puis Scanner des documents.")
        case "preview":
            guard let current, !transferring else { return }
            openPreview(current)
        case "clear":
            current = nil
            preview?.close(); preview = nil
        default: break
        }
    }

    private func notice(_ value: String) {
        guard ready else { return }
        Task { @MainActor in
            _ = try? await web.callAsyncJavaScript("window.compagnonPOC.notice(message)",
                                                  arguments: ["message": value], contentWorld: .page)
        }
    }

    private func accept(_ payload: ScanPayload) {
        guard ready, !transferring else { return }
        transferring = true
        preview?.close(); preview = nil
        Task { @MainActor in
            defer { transferring = false; window.makeFirstResponder(receiver) }
            do {
                _ = try await web.callAsyncJavaScript("return window.compagnonPOC.begin(meta)",
                                                      arguments: ["meta": payload.meta], contentWorld: .page)
                var index = 0
                for offset in stride(from: 0, to: payload.bytes.count, by: ScanPayload.chunkBytes) {
                    let end = min(offset + ScanPayload.chunkBytes, payload.bytes.count)
                    let encoded = payload.bytes.subdata(in: offset..<end).base64EncodedString()
                    _ = try await web.callAsyncJavaScript("return window.compagnonPOC.push(id, index, encoded)",
                        arguments: ["id": payload.id, "index": index, "encoded": encoded], contentWorld: .page)
                    index += 1
                }
                let result = try await web.callAsyncJavaScript("return await window.compagnonPOC.finish(id)",
                    arguments: ["id": payload.id], contentWorld: .page)
                guard let report = result as? [String: Any],
                      report["id"] as? String == payload.id,
                      report["size"] as? Int == payload.bytes.count,
                      report["pages"] as? Int == payload.pages,
                      report["sha256"] as? String == payload.sha256 else {
                    throw ScanError.message("Le pont React n’a pas confirmé le PDF exact.")
                }
                current = payload
                if selfTest {
                    guard report["storage"] as? String == "Écriture et relecture IndexedDB vérifiées",
                          let expectedPath else { throw ScanError.message("IndexedDB write/read failed") }
                    let expected = ["id": payload.id, "size": payload.bytes.count, "pages": payload.pages, "sha256": payload.sha256] as [String: Any]
                    try JSONSerialization.data(withJSONObject: expected).write(to: expectedPath, options: [.atomic])
                    print("Native pasteboard → WKWebView → React: \(payload.pages) pages, SHA-256 and IndexedDB write/read verified")
                    fflush(stdout)
                    NSApplication.shared.terminate(nil)
                }
            } catch {
                _ = try? await web.callAsyncJavaScript("window.compagnonPOC.abort()", contentWorld: .page)
                notice("Transfert échoué : " + error.localizedDescription)
                if selfTest { fputs("Bridge failed: \(error.localizedDescription)\n", stderr); exit(1) }
            }
        }
    }

    private func verifyRestored() {
        Task { @MainActor in
            do {
                guard let expectedPath,
                      let expected = try JSONSerialization.jsonObject(with: Data(contentsOf: expectedPath)) as? [String: Any] else {
                    throw ScanError.message("Missing expected fixture")
                }
                let result = try await web.callAsyncJavaScript("return await window.compagnonPOC.reportRestored()",
                                                               contentWorld: .page)
                guard let report = result as? [String: Any],
                      report["id"] as? String == expected["id"] as? String,
                      report["size"] as? Int == expected["size"] as? Int,
                      report["pages"] as? Int == expected["pages"] as? Int,
                      report["sha256"] as? String == expected["sha256"] as? String,
                      report["storage"] as? String == "Copie retrouvée dans IndexedDB" else {
                    throw ScanError.message("IndexedDB restore failed after full app restart")
                }
                print("Independent app restart: same two-page PDF restored from IndexedDB with exact SHA-256")
                fflush(stdout)
                NSApplication.shared.terminate(nil)
            } catch {
                fputs(error.localizedDescription + "\n", stderr)
                exit(1)
            }
        }
    }

    private func openPreview(_ payload: ScanPayload) {
        guard let document = PDFDocument(data: payload.bytes) else { return }
        preview?.close()
        let pdfView = PDFView()
        pdfView.document = document
        pdfView.autoScales = true
        pdfView.displayMode = .singlePageContinuous
        let panel = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 700, height: 760),
                             styleMask: [.titled, .closable, .resizable], backing: .buffered, defer: false)
        panel.title = "Aperçu du PDF reçu"
        panel.isReleasedWhenClosed = false
        panel.contentView = pdfView
        panel.center()
        panel.makeKeyAndOrderFront(nil)
        preview = panel
    }
}
