import Foundation
import Network

// A stable WebKit origin (only loopback) for IndexedDB. This host serves one
// immutable, bundled HTML page, never files, PDF bytes, API calls or credentials.
final class LoopbackWebHost {
    static let port: UInt16 = 49153
    static let hostHeader = "127.0.0.1:\(port)"
    let url: URL
    private let path: String
    private let html: Data
    private let queue = DispatchQueue(label: "fr.compagnon.continuity.poc.loopback")
    private let listener: NWListener
    private var connections: [ObjectIdentifier: NWConnection] = [:]
    private var startupCompleted = false

    init(html: Data) throws {
        self.html = html
        let route = "/poc-\(UUID().uuidString.lowercased())/index.html"
        path = route
        url = URL(string: "http://\(Self.hostHeader)\(route)")!
        let parameters = NWParameters.tcp
        // Explicit IPv4 loopback endpoint and interface: cannot listen on LAN.
        let port = NWEndpoint.Port(rawValue: Self.port)!
        parameters.requiredLocalEndpoint = .hostPort(host: .ipv4(IPv4Address("127.0.0.1")!), port: port)
        parameters.requiredInterfaceType = .loopback
        parameters.includePeerToPeer = false
        // Never allow another app to share the port or provide our page.
        listener = try NWListener(using: parameters)
    }

    func start(completion: @escaping (Result<Void, Error>) -> Void) {
        listener.newConnectionHandler = { [weak self] connection in
            guard let self else { connection.cancel(); return }
            self.accept(connection)
        }
        listener.stateUpdateHandler = { [weak self] state in
            guard let self else { return }
            if self.startupCompleted { return }
            switch state {
            case .ready:
                self.startupCompleted = true
                guard self.listener.port?.rawValue == Self.port else {
                    self.listener.cancel()
                    completion(.failure(ScanError.message("Port local incorrect ; le POC n’a pas démarré.")))
                    return
                }
                completion(.success(()))
            case .failed(let error):
                self.startupCompleted = true
                completion(.failure(error))
            case .cancelled:
                self.startupCompleted = true
                completion(.failure(ScanError.message("Origine locale annulée.")))
            default: break
            }
        }
        listener.start(queue: queue)
        queue.asyncAfter(deadline: .now() + 5) { [weak self] in
            guard let self, !self.startupCompleted else { return }
            self.startupCompleted = true
            self.listener.cancel()
            completion(.failure(ScanError.message("Origine locale indisponible sur le port \(Self.port).")))
        }
    }

    func stop() {
        listener.cancel()
        queue.async { [weak self] in
            guard let self else { return }
            for connection in self.connections.values { connection.cancel() }
            self.connections.removeAll()
        }
    }

    private func accept(_ connection: NWConnection) {
        guard connections.count < 8,
              case let .hostPort(host, _) = connection.endpoint,
              case let .ipv4(address) = host,
              address == IPv4Address("127.0.0.1")! else {
            connection.cancel()
            return
        }
        let id = ObjectIdentifier(connection)
        connections[id] = connection
        connection.stateUpdateHandler = { [weak self, weak connection] state in
            guard let self, let connection else { return }
            switch state {
            case .ready: self.read(connection, prior: Data())
            case .failed, .cancelled: self.close(connection)
            default: break
            }
        }
        connection.start(queue: queue)
        queue.asyncAfter(deadline: .now() + 5) { [weak self, weak connection] in
            if let connection { self?.close(connection) }
        }
    }

    private func close(_ connection: NWConnection) {
        connections.removeValue(forKey: ObjectIdentifier(connection))
        connection.stateUpdateHandler = nil
        connection.cancel()
    }

    private func read(_ connection: NWConnection, prior: Data) {
        connection.receive(minimumIncompleteLength: 1, maximumLength: 4_096) { [weak self, weak connection] chunk, _, complete, error in
            guard let self, let connection else { return }
            guard error == nil, !complete || chunk != nil else { self.close(connection); return }
            var buffer = prior
            if let chunk { buffer.append(chunk) }
            guard buffer.count <= 16_384 else { self.respond(connection, allowed: false); return }
            if let range = buffer.range(of: Data("\r\n\r\n".utf8)) {
                let headers = Data(buffer[..<range.upperBound])
                self.respond(connection, allowed: Self.accepts(headers: headers, path: self.path))
            } else if complete { self.close(connection) }
            else { self.read(connection, prior: buffer) }
        }
    }

    private func respond(_ connection: NWConnection, allowed: Bool) {
        let body = allowed ? html : Data("Not found".utf8)
        let status = allowed ? "200 OK" : "404 Not Found"
        let contentType = allowed ? "text/html; charset=utf-8" : "text/plain; charset=utf-8"
        let headers = "HTTP/1.1 \(status)\r\nContent-Type: \(contentType)\r\nContent-Length: \(body.count)\r\nCache-Control: no-store\r\nX-Content-Type-Options: nosniff\r\nX-Frame-Options: DENY\r\nReferrer-Policy: no-referrer\r\nConnection: close\r\n\r\n"
        connection.send(content: Data(headers.utf8) + body,
                        completion: .contentProcessed { [weak self, weak connection] _ in
            if let connection { self?.close(connection) }
        })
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
