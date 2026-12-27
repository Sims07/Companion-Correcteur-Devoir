import Foundation
import Darwin

// Stable WebKit origin; strictly IPv4 loopback, one immutable HTML page.
final class LoopbackWebHost {
    static let port: UInt16 = 18764
    static let hostHeader = "127.0.0.1:\(port)"
    let url: URL
    private let path: String
    private let html: Data
    private let queue = DispatchQueue(label: "fr.compagnon.continuity.poc.loopback")
    private let workers = DispatchQueue(label: "fr.compagnon.continuity.poc.connections", attributes: .concurrent)
    private let slots = DispatchSemaphore(value: 8)
    private let listener: DispatchSourceRead
    private let fd: Int32

    init(html: Data) throws {
        self.html = html
        let route = "/poc-\(UUID().uuidString.lowercased())/index.html"
        path = route
        url = URL(string: "http://\(Self.hostHeader)\(route)")!
        // POSIX bind makes the precise address/port explicit. SO_REUSEADDR
        // allows restart after TIME_WAIT; never enable SO_REUSEPORT.
        let socketFD = Darwin.socket(AF_INET, SOCK_STREAM, 0)
        guard socketFD >= 0 else { throw Self.socketError() }
        var keep: Int32 = 1
        var address = sockaddr_in()
        address.sin_len = UInt8(MemoryLayout<sockaddr_in>.size)
        address.sin_family = sa_family_t(AF_INET)
        address.sin_port = Self.port.bigEndian
        address.sin_addr.s_addr = inet_addr("127.0.0.1")
        do {
            guard setsockopt(socketFD, SOL_SOCKET, SO_REUSEADDR, &keep, socklen_t(MemoryLayout<Int32>.size)) == 0 else {
                throw Self.socketError()
            }
            let bound = withUnsafePointer(to: &address) { pointer in
                pointer.withMemoryRebound(to: sockaddr.self, capacity: 1) {
                    Darwin.bind(socketFD, $0, socklen_t(MemoryLayout<sockaddr_in>.size))
                }
            }
            guard bound == 0, Darwin.listen(socketFD, 8) == 0 else { throw Self.socketError() }
            guard fcntl(socketFD, F_SETFL, O_NONBLOCK) == 0 else { throw Self.socketError() }
        } catch {
            Darwin.close(socketFD)
            throw error
        }
        fd = socketFD
        listener = DispatchSource.makeReadSource(fileDescriptor: socketFD, queue: queue)
        listener.setCancelHandler { Darwin.close(socketFD) }
        listener.setEventHandler { [weak self] in self?.accept() }
        listener.activate()
    }

    private static func socketError() -> Error {
        NSError(domain: NSPOSIXErrorDomain, code: Int(errno), userInfo: nil)
    }

    func start(completion: @escaping (Result<Void, Error>) -> Void) {
        // Binding already succeeded before the WebView can load anything.
        completion(.success(()))
    }

    func stop() { listener.cancel() }
    deinit { listener.cancel() }

    private func accept() {
        var address = sockaddr_in()
        var length = socklen_t(MemoryLayout<sockaddr_in>.size)
        let client = withUnsafeMutablePointer(to: &address) { pointer in
            pointer.withMemoryRebound(to: sockaddr.self, capacity: 1) {
                Darwin.accept(fd, $0, &length)
            }
        }
        guard client >= 0 else { return }
        guard address.sin_family == sa_family_t(AF_INET),
              address.sin_addr.s_addr == inet_addr("127.0.0.1"),
              slots.wait(timeout: .now()) == .success else {
            Darwin.close(client); return
        }
        let html = self.html
        let path = self.path
        let slots = self.slots
        workers.async {
            defer { Darwin.close(client); slots.signal() }
            var timeout = timeval(tv_sec: 3, tv_usec: 0)
            var noSignal: Int32 = 1
            guard fcntl(client, F_SETFL, 0) == 0,
                  setsockopt(client, SOL_SOCKET, SO_RCVTIMEO, &timeout, socklen_t(MemoryLayout<timeval>.size)) == 0,
                  setsockopt(client, SOL_SOCKET, SO_SNDTIMEO, &timeout, socklen_t(MemoryLayout<timeval>.size)) == 0,
                  setsockopt(client, SOL_SOCKET, SO_NOSIGPIPE, &noSignal, socklen_t(MemoryLayout<Int32>.size)) == 0 else { return }
            var buffer = Data()
            var chunk = [UInt8](repeating: 0, count: 4096)
            let deadline = Date().addingTimeInterval(5)
            let delimiter = Data("\r\n\r\n".utf8)
            while buffer.count <= 16_384, Date() < deadline {
                let read = chunk.withUnsafeMutableBytes { Darwin.recv(client, $0.baseAddress, $0.count, 0) }
                guard read > 0 else { return }
                buffer.append(contentsOf: chunk.prefix(read))
                if buffer.count > 16_384 { return }
                if let range = buffer.range(of: delimiter) {
                    Self.respond(client, html: html, allowed: Self.accepts(headers: Data(buffer[..<range.upperBound]), path: path))
                    return
                }
            }
        }
    }

    private static func respond(_ client: Int32, html: Data, allowed: Bool) {
        let body = allowed ? html : Data("Not found".utf8)
        let status = allowed ? "200 OK" : "404 Not Found"
        let contentType = allowed ? "text/html; charset=utf-8" : "text/plain; charset=utf-8"
        let headers = "HTTP/1.1 \(status)\r\nContent-Type: \(contentType)\r\nContent-Length: \(body.count)\r\nCache-Control: no-store\r\nX-Content-Type-Options: nosniff\r\nX-Frame-Options: DENY\r\nReferrer-Policy: no-referrer\r\nConnection: close\r\n\r\n"
        let response = Data(headers.utf8) + body
        response.withUnsafeBytes { bytes in
            guard let base = bytes.baseAddress else { return }
            var sent = 0
            let deadline = Date().addingTimeInterval(5)
            while sent < bytes.count, Date() < deadline {
                let count = Darwin.send(client, base.advanced(by: sent), bytes.count - sent, 0)
                guard count > 0 else { return }
                sent += count
            }
        }
        _ = Darwin.shutdown(client, SHUT_WR)
    }

    static func accepts(headers: Data, path: String) -> Bool {
        guard let value = String(data: headers, encoding: .utf8) else { return false }
        let lines = value.components(separatedBy: "\r\n")
        guard lines.first == "GET \(path) HTTP/1.1" || lines.first == "GET \(path) HTTP/1.0" else { return false }
        let hosts = lines.dropFirst().filter { $0.lowercased().hasPrefix("host:") }
        guard hosts.count == 1, let host = hosts.first else { return false }
        return host.dropFirst(5).trimmingCharacters(in: .whitespaces).lowercased() == Self.hostHeader
    }
}
