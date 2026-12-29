import AppKit
import WebKit
import Foundation
import Darwin

@MainActor
final class DesktopScanReceiver: NSView, @preconcurrency NSServicesMenuRequestor {
    var enabled: () -> Bool = { false }
    var received: ((Result<ScanPayload, Error>) -> Void)?
    override var acceptsFirstResponder: Bool { true }
    override func validRequestor(forSendType sendType: NSPasteboard.PasteboardType?,
                                 returnType: NSPasteboard.PasteboardType?) -> Any? {
        if enabled(), let returnType, ScanPayload.canReceive(returnType) { return self }
        return super.validRequestor(forSendType: sendType, returnType: returnType)
    }
    @objc func readSelection(from pasteboard: NSPasteboard) -> Bool {
        guard enabled() else { return false }
        do { received?(.success(try ScanPayload.read(from: pasteboard))); return true }
        catch { received?(.failure(error)); return false }
    }
    @objc func writeSelection(to pboard: NSPasteboard, types: [NSPasteboard.PasteboardType]) -> Bool { false }
}

@main
@MainActor
final class DesktopApp: NSObject, NSApplicationDelegate, WKScriptMessageHandler, WKNavigationDelegate, WKUIDelegate, WKDownloadDelegate {
    static func main() {
        let app = NSApplication.shared
        let delegate = DesktopApp()
        app.delegate = delegate
        app.setActivationPolicy(.regular)
        app.run()
        withExtendedLifetime(delegate) {}
    }
    #if DESKTOP_SMOKE
    private let appPage = URL(string: "http://127.0.0.1:4173/Companion-Correcteur-Devoir/")!
    private var smokeStage = 0
    #else
    private let appPage = URL(string: "https://sims07.github.io/Companion-Correcteur-Devoir/")!
    #endif
    private var window: NSWindow!
    private var receiver: DesktopScanReceiver!
    private var web: WKWebView!
    private var request: String?
    private var transferring = false
    private let fileMenu = NSMenu(title: "Fichier")
    private var downloads: [WKDownload] = []

    func applicationWillFinishLaunching(_ notification: Notification) {
        let bar = NSMenu()
        let appItem = NSMenuItem(title: "Compagnon", action: nil, keyEquivalent: "")
        let appMenu = NSMenu(title: "Compagnon")
        appMenu.addItem(NSMenuItem(title: "Quitter Compagnon", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q"))
        appItem.submenu = appMenu; bar.addItem(appItem)
        let fileItem = NSMenuItem(title: "Fichier", action: nil, keyEquivalent: "")
        let camera = NSMenuItem(title: "Importer depuis l’iPhone", action: nil, keyEquivalent: "")
        camera.identifier = NSMenuItem.importFromDeviceIdentifier
        fileMenu.addItem(camera)
        fileItem.submenu = fileMenu; bar.addItem(fileItem)
        let edit = NSMenuItem(title: "Édition", action: nil, keyEquivalent: "")
        let editMenu = NSMenu(title: "Édition")
        for (title, action, key) in [("Annuler", "undo:", "z"), ("Couper", "cut:", "x"), ("Copier", "copy:", "c"), ("Coller", "paste:", "v"), ("Tout sélectionner", "selectAll:", "a")] {
            editMenu.addItem(NSMenuItem(title: title, action: NSSelectorFromString(action), keyEquivalent: key))
        }
        edit.submenu = editMenu; bar.addItem(edit)
        NSApplication.shared.mainMenu = bar
    }
    func applicationDidFinishLaunching(_ notification: Notification) {
        let config = WKWebViewConfiguration()
        config.websiteDataStore = .default()
        config.userContentController.add(self, name: "compagnonScanV1")
        config.userContentController.add(self, name: "compagnonScanMenuV1")
        web = WKWebView(frame: .zero, configuration: config)
        web.navigationDelegate = self; web.uiDelegate = self
        receiver = DesktopScanReceiver(frame: .zero)
        receiver.enabled = { [weak self] in self?.request != nil && self?.transferring == false }
        receiver.received = { [weak self] result in self?.receive(result) }
        web.translatesAutoresizingMaskIntoConstraints = false
        receiver.addSubview(web)
        NSLayoutConstraint.activate([
            web.leadingAnchor.constraint(equalTo: receiver.leadingAnchor), web.trailingAnchor.constraint(equalTo: receiver.trailingAnchor),
            web.topAnchor.constraint(equalTo: receiver.topAnchor), web.bottomAnchor.constraint(equalTo: receiver.bottomAnchor)
        ])
        window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 1200, height: 850),
                          styleMask: [.titled, .closable, .miniaturizable, .resizable], backing: .buffered, defer: false)
        window.title = "Compagnon"
        window.minSize = NSSize(width: 720, height: 560); window.contentView = receiver
        window.center(); window.makeKeyAndOrderFront(nil)
        NSApplication.shared.activate(ignoringOtherApps: true)
        web.load(URLRequest(url: appPage))
        #if DESKTOP_SMOKE
        DispatchQueue.main.asyncAfter(deadline: .now() + 100) {
            fputs("Desktop smoke timed out\n", stderr); exit(1)
        }
        #endif
    }
    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { true }
    func applicationWillTerminate(_ notification: Notification) {
        request = nil
        web?.configuration.userContentController.removeScriptMessageHandler(forName: "compagnonScanMenuV1")
        web?.configuration.userContentController.removeScriptMessageHandler(forName: "compagnonScanV1")
    }
    private func allowed(_ url: URL?) -> Bool {
        guard let url, url.scheme == appPage.scheme, url.host == appPage.host,
              url.port == appPage.port, url.user == nil, url.password == nil, url.query == nil else { return false }
        let path = URLComponents(url: url, resolvingAgainstBaseURL: false)?.percentEncodedPath
        return path == "/Companion-Correcteur-Devoir/" || path == "/Companion-Correcteur-Devoir/index.html"
    }
    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        if action.shouldPerformDownload {
            // Only page-created downloads from our own document.
            decisionHandler(allowed(action.sourceFrame.request.url) && action.sourceFrame.isMainFrame ? .download : .cancel)
        } else if allowed(action.request.url), action.targetFrame?.isMainFrame == true {
            decisionHandler(.allow)
        } else {
            if action.navigationType == .linkActivated, let url = action.request.url,
               ["https", "http"].contains(url.scheme ?? "") { NSWorkspace.shared.open(url) }
            decisionHandler(.cancel)
        }
    }
    func webView(_ webView: WKWebView, didStartProvisionalNavigation navigation: WKNavigation!) {
        request = nil; transferring = false
    }
    func webView(_ webView: WKWebView, runOpenPanelWith parameters: WKOpenPanelParameters,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping ([URL]?) -> Void) {
        guard frame.isMainFrame, allowed(frame.request.url) else { completionHandler(nil); return }
        let panel = NSOpenPanel()
        panel.allowsMultipleSelection = parameters.allowsMultipleSelection
        panel.canChooseDirectories = parameters.allowsDirectories
        panel.canChooseFiles = true
        panel.beginSheetModal(for: window) { response in completionHandler(response == .OK ? panel.urls : nil) }
    }
    func webView(_ webView: WKWebView, navigationAction: WKNavigationAction, didBecome download: WKDownload) { track(download) }
    func webView(_ webView: WKWebView, navigationResponse: WKNavigationResponse, didBecome download: WKDownload) { track(download) }
    private func track(_ download: WKDownload) { downloads.append(download); download.delegate = self }
    func download(_ download: WKDownload, decideDestinationUsing response: URLResponse, suggestedFilename: String,
                  completionHandler: @escaping (URL?) -> Void) {
        let panel = NSSavePanel()
        panel.nameFieldStringValue = URL(fileURLWithPath: suggestedFilename).lastPathComponent
        panel.beginSheetModal(for: window) { result in completionHandler(result == .OK ? panel.url : nil) }
    }
    func downloadDidFinish(_ download: WKDownload) { downloads.removeAll { $0 === download } }
    func download(_ download: WKDownload, didFailWithError error: Error, resumeData: Data?) {
        downloads.removeAll { $0 === download }
        let alert = NSAlert(); alert.messageText = "Téléchargement impossible"; alert.informativeText = error.localizedDescription
        alert.beginSheetModal(for: window)
    }
    // Reuse AppKit's own actions and targets, including the device selection.
    // The File menu contains only Continuity and is the fallback for a lazy submenu.
    private func scanMenu(in parent: NSMenu) -> NSMenu {
        parent.update()
        guard let actions = parent.items.first(where: {
            $0.identifier == NSMenuItem.importFromDeviceIdentifier && !$0.isHidden
        })?.submenu else { return parent }
        actions.update()
        return actions.items.contains(where: { !$0.isHidden && !$0.isSeparatorItem }) ? actions : parent
    }

    private func menuPoint(_ body: [String: String]) -> NSPoint? {
        guard let x = Double(body["x"] ?? ""), let y = Double(body["y"] ?? ""),
              (0.0...1.0).contains(x), (0.0...1.0).contains(y) else { return nil }
        let bounds = web.bounds
        return NSPoint(x: bounds.minX + x * bounds.width,
                       y: bounds.minY + (web.isFlipped ? y : 1 - y) * bounds.height)
    }

    private func showScanMenu(at point: NSPoint, id: String) {
        guard request == id, !transferring, allowed(web.url) else { return }
        let menu = scanMenu(in: fileMenu)
        let selected = menu.popUp(positioning: nil, at: point, in: web)
        if !selected, request == id, !transferring {
            request = nil
            fail(id, "Menu fermé sans numérisation. Vous pouvez réessayer.")
        }
    }

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        let wantsMenu = message.name == "compagnonScanMenuV1"
        guard wantsMenu || message.name == "compagnonScanV1", message.frameInfo.isMainFrame,
              allowed(message.frameInfo.request.url), allowed(web.url),
              let body = message.body as? [String: String], body.count == (wantsMenu ? 4 : 2),
              let id = body["requestId"], UUID(uuidString: id) != nil else { return }
        switch body["action"] {
        case "prepare":
            guard request == nil, !transferring else { fail(id, "Le scanner est occupé, réessayez."); return }
            let point = menuPoint(body)
            guard !wantsMenu || point != nil else { fail(id, "Position du bouton invalide."); return }
            request = id; window.makeFirstResponder(receiver)
            #if DESKTOP_SMOKE
            do {
                // Exercise the real React click, then substitute only the device UI.
                guard let point, web.bounds.contains(point), menuPoint(["x":"2", "y":"0"]) == nil
                else { throw ScanError.message("Invalid scan anchor") }
                let parent = NSMenu()
                let entry = parent.addItem(withTitle: "Device", action: nil, keyEquivalent: "")
                entry.identifier = NSMenuItem.importFromDeviceIdentifier
                let actions = NSMenu()
                entry.submenu = actions
                guard scanMenu(in: parent) === parent else { throw ScanError.message("Missing fallback") }
                actions.addItem(withTitle: "Scan", action: nil, keyEquivalent: "")
                guard scanMenu(in: parent) === actions else { throw ScanError.message("Nested scan menu") }
                let fixture = try ScanPayload.fixture()
                let board = NSPasteboard.withUniqueName()
                board.declareTypes([.pdf], owner: nil)
                board.setData(fixture.bytes, forType: .pdf)
                guard receiver.readSelection(from: board) else { throw ScanError.message("Native fixture refused") }
                board.releaseGlobally()
            } catch { fputs(error.localizedDescription + "\n", stderr); exit(1) }
            #else
            if let point {
                DispatchQueue.main.async { [weak self] in self?.showScanMenu(at: point, id: id) }
            }
            #endif
            DispatchQueue.main.asyncAfter(deadline: .now() + 15 * 60) { [weak self] in
                guard let self, self.request == id else { return }
                self.request = nil
                self.fail(id, "Session de scan expirée.")
            }
        case "cancel":
            if request == id { request = nil }
        default: break
        }
    }
    #if DESKTOP_SMOKE
    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        if smokeStage == 0 {
            smokeStage = 1
            Task { @MainActor in
                do {
                    // A clean native installation starts in the default teacher notebook,
                    // unlike the advanced-browser fixtures that enable Laboratory.
                    try await clickWhenReady("Nouvelle correction", exact: false)
                    try await checkModal("Nouvelle correction", selector: "#gb-title", action: "Créer la correction")
                    try await clickWhenReady("Supprimer")
                    try await checkModal("Supprimer ce devoir ?", selector: ".ds-dialog__body p", action: "Annuler")
                    try await checkGeneralSettings()
                    try await clickWhenReady("Devoir de biologie")
                    try await clickWhenReady("Corriger avec l’IA")
                    try await clickWhenReady("Ajouter des copies", exact: false)
                    try await clickWhenReady("Scanner depuis l’iPhone")
                    try await waitForCopy()
                    print("Native scanner → real React assignment: one copy, two pages")
                    smokeStage = 2
                    web.reload()
                } catch { fputs(error.localizedDescription + "\n", stderr); exit(1) }
            }
        } else if smokeStage == 2 {
            smokeStage = 3
            Task { @MainActor in
                do {
                    try await waitForCopy()
                    print("Real assignment recovered one two-page copy after WebView reload")
                    fflush(stdout); NSApplication.shared.terminate(nil)
                } catch { fputs(error.localizedDescription + "\n", stderr); exit(1) }
            }
        }
    }
    private func clickWhenReady(_ label: String, exact: Bool = true) async throws {
        for _ in 0..<100 {
            let result = try? await web.callAsyncJavaScript("""
              const b = [...document.querySelectorAll('button,[role=tab]')].find(e => {
                const text = (e.textContent || '').trim();
                const aria = e.getAttribute('aria-label') || '';
                return !e.disabled && e.getClientRects().length && (exact ? text === label || aria === label : text.includes(label) || aria.includes(label));
              });
              if (!b) return false;
              b.scrollIntoView({ block: 'center', behavior: 'instant' });
              b.click();
              return true;
              """, arguments: ["label":label,"exact":exact], contentWorld: .page)
            if result as? Bool == true { return }
            try await Task.sleep(nanoseconds: 200_000_000)
        }
        let diagnostic = try? await web.callAsyncJavaScript("""
            return { url: location.href, ready: document.readyState,
                     buttons: [...document.querySelectorAll('button,[role=tab]')].map(e => ({ text: (e.textContent || '').trim(), aria: e.getAttribute('aria-label') })),
                     visibleText: document.body?.innerText.slice(0, 1500) };
            """, contentWorld: .page)
        fputs("Synthetic UI diagnostic: " + String(describing: diagnostic) + "\n", stderr)
        throw ScanError.message("Missing UI action: " + label)
    }
    private func checkModal(_ label: String, selector: String, action: String) async throws {
        for _ in 0..<100 {
            let result = try? await web.callAsyncJavaScript("""
                const dialog = document.querySelector('dialog[open].ds-dialog');
                const title = dialog?.querySelector('h2');
                const target = dialog?.querySelector(selector);
                const button = [...(dialog?.querySelectorAll('button') || [])].find(e => e.textContent.trim() === action);
                const close = dialog?.querySelector('button[aria-label="Fermer la fenêtre"]');
                if (!dialog || title?.textContent !== label || !target || !button || !close) return false;
                const bounds = dialog.getBoundingClientRect();
                const surface = dialog.querySelector('.ds-dialog__surface').getBoundingClientRect();
                function contained(element) {
                    const r = element.getBoundingClientRect();
                    return r.height > 10 && r.top >= bounds.top - 1 && r.bottom <= bounds.bottom + 1;
                }
                if (bounds.height < 120 || surface.height < 115 || bounds.top < -1 || bounds.bottom > innerHeight + 1) return false;
                target.scrollIntoView({block: 'center'});
                if (!contained(target) || !contained(title)) return false;
                button.scrollIntoView({block: 'center'});
                if (!contained(button) || !contained(title)) return false;
                close.click();
                return true;
                """, arguments: ["label": label, "selector": selector, "action": action], contentWorld: .page)
            if result as? Bool == true {
                print("Native WebView modal: " + label + " visible, control and action reachable")
                return
            }
            try await Task.sleep(nanoseconds: 200_000_000)
        }
        throw ScanError.message("Native modal collapsed or inaccessible: " + label)
    }
    private func checkGeneralSettings() async throws {
        try await clickWhenReady("Paramètres généraux")
        for _ in 0..<100 {
            let result = try? await web.callAsyncJavaScript("""
                const dialog = document.querySelector('dialog[open].ds-dialog');
                const title = dialog?.querySelector('h2');
                const close = dialog?.querySelector('button[aria-label="Fermer la fenêtre"]');
                const backup = dialog?.querySelector('#general-backup-restore-file');
                if (!dialog || !title || !close || !backup) return false;
                const bounds = dialog.getBoundingClientRect();
                if (bounds.height < 200 || bounds.top < 0 || bounds.bottom > innerHeight + 1) return false;
                backup.scrollIntoView({block: 'center'});
                const control = backup.getBoundingClientRect();
                const header = title.getBoundingClientRect();
                if (control.height < 10 || control.top < bounds.top || control.bottom > bounds.bottom ||
                    header.height < 10 || header.top < bounds.top || header.bottom > bounds.bottom) return false;
                close.click();
                return true;
                """, contentWorld: .page)
            if result as? Bool == true {
                print("Native WebView settings: visible header and reachable backup field")
                return
            }
            try await Task.sleep(nanoseconds: 200_000_000)
        }
        throw ScanError.message("General settings collapsed or inaccessible in native WebView")
    }
    private func waitForCopy() async throws {
        for _ in 0..<150 {
            let result = try? await web.callAsyncJavaScript("""
                const cards = [...document.querySelectorAll('.copy-overview-grid .correction-series-card')];
                return cards.length === 1 && cards[0].textContent.includes('2 pages');
                """, contentWorld: .page)
            if result as? Bool == true { return }
            try await Task.sleep(nanoseconds: 200_000_000)
        }
        throw ScanError.message("Two-page copy not found in real assignment")
    }
    #endif
    private func fail(_ id: String, _ reason: String) {
        Task { @MainActor in
            _ = try? await web.callAsyncJavaScript("window.compagnonNativeScanV1?.fail(id, reason)",
                arguments: ["id": id, "reason": reason], contentWorld: .page)
        }
    }
    private func receive(_ result: Result<ScanPayload, Error>) {
        guard let id = request, !transferring, allowed(web.url) else { return }
        switch result {
        case .failure(let error): request = nil; fail(id, error.localizedDescription)
        case .success(let payload):
            transferring = true
            Task { @MainActor in
                defer { if request == id { request = nil }; transferring = false }
                do {
                    let meta: [String: Any] = ["requestId":id, "size":payload.bytes.count, "pages":payload.pages, "sha256":payload.sha256]
                    _ = try await web.callAsyncJavaScript("return window.compagnonNativeScanV1.begin(meta)",
                        arguments: ["meta":meta], contentWorld: .page)
                    for (index, offset) in stride(from: 0, to: payload.bytes.count, by: ScanPayload.chunkBytes).enumerated() {
                        guard request == id, allowed(web.url) else { throw ScanError.message("Session annulée.") }
                        let end = min(offset + ScanPayload.chunkBytes, payload.bytes.count)
                        let encoded = payload.bytes.subdata(in: offset..<end).base64EncodedString()
                        _ = try await web.callAsyncJavaScript("return window.compagnonNativeScanV1.push(id, index, encoded)",
                            arguments: ["id":id, "index":index, "encoded":encoded], contentWorld: .page)
                    }
                    guard request == id, allowed(web.url) else { throw ScanError.message("Session annulée.") }
                    let received = try await web.callAsyncJavaScript("return await window.compagnonNativeScanV1.finish(id)",
                        arguments: ["id":id], contentWorld: .page)
                    guard let report = received as? [String:Any], report["requestId"] as? String == id,
                          report["sha256"] as? String == payload.sha256,
                          report["size"] as? Int == payload.bytes.count else { throw ScanError.message("Intégrité non confirmée.") }
                } catch { fail(id, error.localizedDescription) }
            }
        }
    }
}
