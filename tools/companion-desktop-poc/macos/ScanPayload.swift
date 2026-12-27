import AppKit
import PDFKit
import CryptoKit
import CoreGraphics

enum ScanError: LocalizedError {
    case message(String)
    var errorDescription: String? {
        switch self { case .message(let value): return value }
    }
}

struct ScanPayload {
    static let maxBytes = 20 * 1024 * 1024
    static let chunkBytes = 256 * 1024
    let id = UUID().uuidString.lowercased()
    let bytes: Data
    let pages: Int
    let sha256: String
    init(bytes: Data) throws {
        guard bytes.count <= Self.maxBytes, bytes.starts(with: Data("%PDF-".utf8)) else {
            throw ScanError.message("Le scanner n’a pas fourni un PDF valide (20 Mio maximum).")
        }
        guard let document = PDFDocument(data: bytes), !document.isLocked,
              (1...20).contains(document.pageCount) else {
            throw ScanError.message("PDF illisible, protégé ou dépassant 20 pages.")
        }
        self.bytes = bytes
        pages = document.pageCount
        sha256 = SHA256.hash(data: bytes).map { String(format: "%02x", $0) }.joined()
    }

    var meta: [String: Any] { ["id": id, "size": bytes.count, "pages": pages, "sha256": sha256] }

    static func canReceive(_ type: NSPasteboard.PasteboardType) -> Bool {
        type == .pdf || type == .fileURL || NSImage.imageTypes.contains(type.rawValue)
    }

    // Preserve native PDF bytes, not a flattened rasterization of the first page.
    static func read(from pasteboard: NSPasteboard) throws -> ScanPayload {
        if let pdf = pasteboard.data(forType: .pdf) { return try ScanPayload(bytes: pdf) }
        let urls = pasteboard.readObjects(forClasses: [NSURL.self], options: [.urlReadingFileURLsOnly: true]) as? [NSURL] ?? []
        if urls.count == 1, let raw = urls.first {
            let url = raw as URL
            guard url.isFileURL,
                  let size = try? url.resourceValues(forKeys: [.fileSizeKey]).fileSize,
                  size <= Self.maxBytes else { throw ScanError.message("Fichier local absent ou trop volumineux.") }
            return try ScanPayload(bytes: Data(contentsOf: url, options: [.mappedIfSafe]))
        }
        let types = pasteboard.types?.map(\.rawValue).joined(separator: ", ") ?? "aucun type"
        throw ScanError.message("Aucun PDF multipage reçu. Sélectionnez Scanner des documents, pas Prendre une photo. Formats : " + types)
    }

    static func fixture() throws -> ScanPayload {
        let data = NSMutableData()
        guard let consumer = CGDataConsumer(data: data as CFMutableData) else { throw ScanError.message("Échantillon impossible.") }
        var box = CGRect(x: 0, y: 0, width: 595, height: 842)
        guard let context = CGContext(consumer: consumer, mediaBox: &box, nil) else { throw ScanError.message("PDF de test impossible.") }
        for index in 0..<2 {
            context.beginPDFPage(nil)
            context.setFillColor(red: 0.1, green: 0.4, blue: 0.3, alpha: 1)
            context.fill(CGRect(x: CGFloat(40 + index * 30), y: 600, width: 250, height: 60))
            context.endPDFPage()
        }
        context.closePDF()
        return try ScanPayload(bytes: data as Data)
    }
}
