use axum::{
    Json, Router,
    body::{Bytes, to_bytes},
    extract::{Path, Request, State},
    http::{HeaderMap, HeaderValue, Method, StatusCode, header},
    response::{Html, IntoResponse, Response},
    routing::{delete, get, post},
};
use qrcode::{QrCode, render::svg};
use rand::{RngCore, rngs::OsRng};
use serde::Serialize;
use std::{
    collections::HashMap,
    net::SocketAddr,
    sync::{Arc, Mutex},
    time::{Duration, Instant},
};
use subtle::ConstantTimeEq;
use tower::limit::ConcurrencyLimitLayer;
use tower_http::{cors::CorsLayer, set_header::SetResponseHeaderLayer};
use url::Url;

mod batch;

const TTL: Duration = Duration::from_secs(300);
const MAX_FILE: usize = 20 * 1024 * 1024;
const MAX_SESSIONS: usize = 4;
const MAX_UPLOAD_WAIT: Duration = Duration::from_secs(60);
type ApiError = (StatusCode, &'static str);
type ApiResult<T> = Result<T, ApiError>;

#[derive(Clone)]
struct App {
    sessions: Arc<Mutex<HashMap<String, Session>>>,
    batches: Arc<Mutex<HashMap<String, batch::Batch>>>,
    admin: Arc<String>,
    public_url: Arc<String>,
    ttl: Duration,
    metrics: Arc<Mutex<TransferMetrics>>,
}
#[derive(Default, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct TransferMetrics {
    files_received: u64,
    pdfs_received: u64,
    bytes_received: u64,
}
impl TransferMetrics {
    fn record(&mut self, mime: &str, size: usize) {
        self.files_received += 1;
        if mime == "application/pdf" {
            self.pdfs_received += 1;
        }
        self.bytes_received += size as u64;
    }
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct MetricsSnapshot {
    #[serde(flatten)]
    transfers: TransferMetrics,
    active_batches: usize,
    active_sessions: usize,
}
async fn metrics(State(app): State<App>, headers: HeaderMap) -> ApiResult<Json<MetricsSnapshot>> {
    authorize(&headers, &app.admin)?;
    let active_sessions = {
        let mut sessions = app.sessions.lock().unwrap();
        prune(&mut sessions);
        sessions.len()
    };
    let active_batches = {
        let mut batches = app.batches.lock().unwrap();
        batch::prune_batches(&mut batches);
        batches.len()
    };
    Ok(Json(MetricsSnapshot {
        transfers: app.metrics.lock().unwrap().clone(),
        active_batches,
        active_sessions,
    }))
}
struct Session {
    phone_token: String,
    expires: Instant,
    file: Option<Received>,
}
struct Received {
    bytes: Bytes,
    info: FileInfo,
}
#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct FileInfo {
    name: String,
    mime: String,
    size: usize,
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Pairing {
    id: String,
    phone_url: String,
    qr_svg: String,
    expires_in_seconds: u64,
}
#[derive(Serialize)]
struct SessionStatus {
    file: Option<FileInfo>,
}

fn token() -> String {
    let mut random = [0u8; 32];
    OsRng.fill_bytes(&mut random);
    random.iter().map(|b| format!("{b:02x}")).collect()
}
fn authorize(headers: &HeaderMap, secret: &str) -> ApiResult<()> {
    let supplied = headers
        .get(header::AUTHORIZATION)
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.strip_prefix("Bearer "))
        .unwrap_or("");
    if bool::from(supplied.as_bytes().ct_eq(secret.as_bytes())) {
        Ok(())
    } else {
        Err((StatusCode::UNAUTHORIZED, "Jeton invalide."))
    }
}
fn prune(sessions: &mut HashMap<String, Session>) {
    let now = Instant::now();
    sessions.retain(|_, session| session.expires > now);
}
fn find_session<'a>(
    sessions: &'a mut HashMap<String, Session>,
    id: &str,
) -> ApiResult<&'a mut Session> {
    prune(sessions);
    sessions
        .get_mut(id)
        .ok_or((StatusCode::GONE, "Session expirée ou fermée."))
}
async fn health() -> Json<serde_json::Value> {
    Json(serde_json::json!({"service":"companion-scan-server","api":1,"batchApi":2}))
}
async fn create_session(State(app): State<App>, headers: HeaderMap) -> ApiResult<Json<Pairing>> {
    authorize(&headers, &app.admin)?;
    let mut sessions = app.sessions.lock().unwrap();
    prune(&mut sessions);
    if sessions.len() >= MAX_SESSIONS {
        return Err((StatusCode::TOO_MANY_REQUESTS, "Trop de sessions actives."));
    }
    let id = token();
    let phone_token = token();
    // Token in the fragment: it is not part of the HTTP GET request.
    let phone_url = format!("{}/phone#{}.{}", app.public_url, id, phone_token);
    let qr_svg = QrCode::new(phone_url.as_bytes())
        .map_err(|_| (StatusCode::INTERNAL_SERVER_ERROR, "QR indisponible."))?
        .render::<svg::Color>()
        .min_dimensions(256, 256)
        .build();
    sessions.insert(
        id.clone(),
        Session {
            phone_token,
            expires: Instant::now() + app.ttl,
            file: None,
        },
    );
    Ok(Json(Pairing {
        id,
        phone_url,
        qr_svg,
        expires_in_seconds: app.ttl.as_secs(),
    }))
}
async fn status(
    State(app): State<App>,
    Path(id): Path<String>,
    headers: HeaderMap,
) -> ApiResult<Json<SessionStatus>> {
    authorize(&headers, &app.admin)?;
    let mut sessions = app.sessions.lock().unwrap();
    let session = find_session(&mut sessions, &id)?;
    Ok(Json(SessionStatus {
        file: session.file.as_ref().map(|file| file.info.clone()),
    }))
}
fn valid_signature(mime: &str, bytes: &[u8]) -> bool {
    match mime {
        "application/pdf" => bytes.starts_with(b"%PDF-"),
        "image/jpeg" => bytes.starts_with(&[0xff, 0xd8, 0xff]),
        "image/png" => bytes.starts_with(b"\x89PNG\r\n\x1a\n"),
        "image/webp" => bytes.starts_with(b"RIFF") && bytes.get(8..12) == Some(b"WEBP"),
        _ => false,
    }
}
async fn upload(
    State(app): State<App>,
    Path(id): Path<String>,
    request: Request,
) -> ApiResult<StatusCode> {
    let headers = request.headers();
    {
        let mut sessions = app.sessions.lock().unwrap();
        let session = find_session(&mut sessions, &id)?;
        authorize(headers, &session.phone_token)?;
        if session.file.is_some() {
            return Err((StatusCode::CONFLICT, "Fichier déjà reçu."));
        }
    }
    // Encoded by encodeURIComponent in the phone page. Never used as a path.
    let name = headers
        .get("x-scan-filename")
        .and_then(|v| v.to_str().ok())
        .filter(|v| {
            !v.is_empty() && v.len() <= 768 && v.bytes().all(|b| (0x21..=0x7e).contains(&b))
        })
        .ok_or((StatusCode::BAD_REQUEST, "Nom de fichier invalide."))?
        .to_owned();
    let mime = headers
        .get(header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .filter(|v| {
            matches!(
                *v,
                "application/pdf" | "image/jpeg" | "image/png" | "image/webp"
            )
        })
        .ok_or((
            StatusCode::UNSUPPORTED_MEDIA_TYPE,
            "Format PDF, JPEG, PNG ou WebP requis.",
        ))?
        .to_owned();
    let (parts, body) = request.into_parts();
    let bytes = tokio::time::timeout(MAX_UPLOAD_WAIT, to_bytes(body, MAX_FILE))
        .await
        .map_err(|_| (StatusCode::REQUEST_TIMEOUT, "Transfert trop lent."))?
        .map_err(|_| {
            (
                StatusCode::PAYLOAD_TOO_LARGE,
                "Fichier trop volumineux (20 Mio maximum).",
            )
        })?;
    if !valid_signature(&mime, &bytes) {
        return Err((
            StatusCode::UNSUPPORTED_MEDIA_TYPE,
            "Le contenu ne correspond pas au format annoncé.",
        ));
    }
    let size = bytes.len();
    let mut sessions = app.sessions.lock().unwrap();
    let session = find_session(&mut sessions, &id)?;
    authorize(&parts.headers, &session.phone_token)?;
    if session.file.is_some() {
        return Err((StatusCode::CONFLICT, "Fichier déjà reçu."));
    }
    app.metrics.lock().unwrap().record(&mime, size);
    session.file = Some(Received {
        bytes,
        info: FileInfo { name, mime, size },
    });
    Ok(StatusCode::CREATED)
}
async fn receive(
    State(app): State<App>,
    Path(id): Path<String>,
    headers: HeaderMap,
) -> ApiResult<Response> {
    authorize(&headers, &app.admin)?;
    let mut sessions = app.sessions.lock().unwrap();
    let session = find_session(&mut sessions, &id)?;
    let file = session
        .file
        .as_ref()
        .ok_or((StatusCode::NOT_FOUND, "Aucun fichier reçu."))?;
    Ok((
        [
            (header::CONTENT_TYPE, file.info.mime.as_str()),
            (header::X_CONTENT_TYPE_OPTIONS, "nosniff"),
        ],
        file.bytes.clone(),
    )
        .into_response())
}
async fn close_session(
    State(app): State<App>,
    Path(id): Path<String>,
    headers: HeaderMap,
) -> ApiResult<StatusCode> {
    authorize(&headers, &app.admin)?;
    let mut sessions = app.sessions.lock().unwrap();
    sessions.remove(&id);
    Ok(StatusCode::NO_CONTENT)
}
async fn phone() -> Html<&'static str> {
    Html(include_str!("phone.html"))
}
async fn phone_script() -> impl IntoResponse {
    (
        [(header::CONTENT_TYPE, "text/javascript; charset=utf-8")],
        include_str!("phone.js"),
    )
}
async fn design_tokens() -> impl IntoResponse {
    (
        [(header::CONTENT_TYPE, "text/css; charset=utf-8")],
        include_str!("../../../src/shared/ui/design-system/tokens.css"),
    )
}
async fn design_controls() -> impl IntoResponse {
    (
        [(header::CONTENT_TYPE, "text/css; charset=utf-8")],
        include_str!("../../../src/shared/ui/design-system/controls.css"),
    )
}
async fn scan_layout() -> impl IntoResponse {
    (
        [(header::CONTENT_TYPE, "text/css; charset=utf-8")],
        include_str!("scan-layout.css"),
    )
}
async fn design_icon() -> impl IntoResponse {
    (
        [(header::CONTENT_TYPE, "image/png")],
        include_bytes!("../../../public/icons/icon-192.png").as_slice(),
    )
}
fn router(app: App, origin: HeaderValue) -> Router {
    Router::new()
        .route("/health", get(health))
        .route("/v2/metrics", get(metrics))
        .route("/design-tokens.css", get(design_tokens))
        .route("/design-controls.css", get(design_controls))
        .route("/scan-layout.css", get(scan_layout))
        .route("/design-icon.png", get(design_icon))
        .route("/batch", get(batch::page))
        .route("/batch.js", get(batch::script))
        .route("/v2/batches", post(batch::pair))
        .route("/v2/batches/{id}", get(batch::status).delete(batch::close))
        .route("/v2/batches/{id}/files/{index}", get(batch::receive).post(batch::upload))
        .route("/v2/batches/{id}/finish/{count}", post(batch::finish))
        .route("/phone", get(phone))
        .route("/phone.js", get(phone_script))
        .route("/v1/sessions", post(create_session))
        .route("/v1/sessions/{id}", get(status).delete(close_session))
        .route("/v1/sessions/{id}/file", get(receive).post(upload))
        .route("/v1/sessions/{id}/ack", delete(close_session))
        .layer(ConcurrencyLimitLayer::new(8))
        .layer(SetResponseHeaderLayer::overriding(header::CACHE_CONTROL, HeaderValue::from_static("no-store")))
        .layer(SetResponseHeaderLayer::overriding(header::REFERRER_POLICY, HeaderValue::from_static("no-referrer")))
        .layer(SetResponseHeaderLayer::overriding(header::X_CONTENT_TYPE_OPTIONS, HeaderValue::from_static("nosniff")))
        .layer(SetResponseHeaderLayer::overriding(header::CONTENT_SECURITY_POLICY, HeaderValue::from_static("default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; form-action 'none'; frame-ancestors 'none'")))
        .layer(CorsLayer::new()
            .allow_origin(origin)
            .allow_methods([Method::GET, Method::POST, Method::DELETE])
            .allow_headers([header::AUTHORIZATION, header::CONTENT_TYPE, header::HeaderName::from_static("x-scan-filename")])
            .allow_private_network(true))
        .with_state(app)
}

fn parse_public_url(value: &str) -> Result<String, &'static str> {
    let url = Url::parse(value).map_err(|_| "URL publique invalide.")?;
    if url.scheme() != "https"
        || url.host_str().is_none()
        || !url.username().is_empty()
        || url.password().is_some()
        || url.query().is_some()
        || url.fragment().is_some()
        || url.path() != "/"
    {
        return Err("SCAN_PUBLIC_URL doit être une origine HTTPS sans chemin.");
    }
    Ok(url.origin().ascii_serialization())
}

#[tokio::main]
async fn main() {
    let public_url = parse_public_url(
        &std::env::var("SCAN_PUBLIC_URL").expect("SCAN_PUBLIC_URL (origine HTTPS) requis"),
    )
    .expect("Adresse du relais invalide");
    let origin = std::env::var("SCAN_ALLOWED_ORIGIN")
        .unwrap_or_else(|_| "https://sims07.github.io".into())
        .parse::<HeaderValue>()
        .expect("Origine Companion invalide");
    let addr: SocketAddr = std::env::var("SCAN_BIND")
        .unwrap_or_else(|_| "127.0.0.1:8766".into())
        .parse()
        .expect("Adresse d'écoute invalide");
    assert!(
        addr.ip().is_loopback(),
        "Le serveur doit écouter sur loopback derrière HTTPS."
    );
    let admin = std::env::var("SCAN_ADMIN_TOKEN").unwrap_or_else(|_| token());
    assert!(
        admin.len() >= 32
            && admin
                .bytes()
                .all(|c| c.is_ascii_alphanumeric() || c == b'-' || c == b'_'),
        "Jeton administrateur aléatoire requis (32 caractères minimum)."
    );
    let app = App {
        sessions: Arc::new(Mutex::new(HashMap::new())),
        batches: Arc::new(Mutex::new(HashMap::new())),
        admin: Arc::new(admin),
        public_url: Arc::new(public_url),
        ttl: TTL,
        metrics: Arc::new(Mutex::new(TransferMetrics::default())),
    };
    let sessions = app.sessions.clone();
    let batches = app.batches.clone();
    tokio::spawn(async move {
        let mut interval = tokio::time::interval(Duration::from_secs(5));
        loop {
            interval.tick().await;
            prune(&mut sessions.lock().unwrap());
            batch::prune_batches(&mut batches.lock().unwrap());
        }
    });
    let listener = tokio::net::TcpListener::bind(addr)
        .await
        .expect("Port local occupé.");
    println!(
        "Companion Scan 0.1 — URL HTTPS : {}\nJeton à copier dans Companion : {}",
        app.public_url, app.admin
    );
    axum::serve(listener, router(app, origin))
        .with_graceful_shutdown(async {
            let _ = tokio::signal::ctrl_c().await;
        })
        .await
        .expect("Serveur interrompu");
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::body::Body;
    use tower::ServiceExt;

    fn test_app(ttl: Duration) -> (App, Router) {
        let app = App {
            sessions: Arc::new(Mutex::new(HashMap::new())),
            batches: Arc::new(Mutex::new(HashMap::new())),
            admin: Arc::new(token()),
            public_url: Arc::new("https://mac-mini.local:8443".into()),
            ttl,
            metrics: Arc::new(Mutex::new(TransferMetrics::default())),
        };
        (
            app.clone(),
            router(app, HeaderValue::from_static("https://sims07.github.io")),
        )
    }
    async fn call(
        router: &Router,
        method: Method,
        path: &str,
        secret: &str,
        body: &'static [u8],
    ) -> Response {
        router
            .clone()
            .oneshot(
                Request::builder()
                    .method(method)
                    .uri(path)
                    .header(header::AUTHORIZATION, format!("Bearer {secret}"))
                    .header(header::CONTENT_TYPE, "application/pdf")
                    .header("x-scan-filename", "essai.pdf")
                    .body(Body::from(body))
                    .unwrap(),
            )
            .await
            .unwrap()
    }
    async fn pair(app: &App, router: &Router) -> (String, String) {
        let r = call(router, Method::POST, "/v1/sessions", &app.admin, b"").await;
        assert_eq!(r.status(), StatusCode::OK);
        let v: serde_json::Value =
            serde_json::from_slice(&to_bytes(r.into_body(), 100_000).await.unwrap()).unwrap();
        let id = v["id"].as_str().unwrap().to_string();
        let phone = v["phoneUrl"]
            .as_str()
            .unwrap()
            .rsplit('.')
            .next()
            .unwrap()
            .to_string();
        (id, phone)
    }
    #[tokio::test]
    async fn batch_is_ordered_retry_safe_and_admin_only() {
        let (app, router) = test_app(TTL);
        let result = call(&router, Method::POST, "/v2/batches", &app.admin, b"").await;
        assert_eq!(result.status(), StatusCode::OK);
        let pairing: serde_json::Value =
            serde_json::from_slice(&to_bytes(result.into_body(), 100_000).await.unwrap()).unwrap();
        let id = pairing["id"].as_str().unwrap();
        let phone = pairing["phoneUrl"]
            .as_str()
            .unwrap()
            .rsplit('.')
            .next()
            .unwrap();
        let base = format!("/v2/batches/{id}");
        let first = format!("{base}/files/0");
        let second = format!("{base}/files/1");
        assert_eq!(
            call(&router, Method::POST, &second, phone, b"%PDF-two")
                .await
                .status(),
            StatusCode::CONFLICT
        );
        assert_eq!(
            call(&router, Method::POST, &first, phone, b"%PDF-one")
                .await
                .status(),
            StatusCode::CREATED
        );
        assert_eq!(
            call(&router, Method::POST, &first, phone, b"%PDF-one")
                .await
                .status(),
            StatusCode::NO_CONTENT
        );
        assert_eq!(
            call(&router, Method::POST, &first, phone, b"%PDF-other")
                .await
                .status(),
            StatusCode::CONFLICT
        );
        assert_eq!(
            call(
                &router,
                Method::POST,
                &format!("{base}/finish/2"),
                phone,
                b""
            )
            .await
            .status(),
            StatusCode::CONFLICT
        );
        assert_eq!(
            call(&router, Method::GET, &first, &app.admin, b"")
                .await
                .status(),
            StatusCode::CONFLICT
        );
        assert_eq!(
            call(&router, Method::POST, &second, phone, b"%PDF-two")
                .await
                .status(),
            StatusCode::CREATED
        );
        assert_eq!(
            call(
                &router,
                Method::POST,
                &format!("{base}/finish/2"),
                phone,
                b""
            )
            .await
            .status(),
            StatusCode::NO_CONTENT
        );
        assert_eq!(
            call(&router, Method::GET, &first, phone, b"")
                .await
                .status(),
            StatusCode::UNAUTHORIZED
        );
        let result = call(&router, Method::GET, &base, &app.admin, b"").await;
        let status: serde_json::Value =
            serde_json::from_slice(&to_bytes(result.into_body(), 100_000).await.unwrap()).unwrap();
        assert_eq!(status["finished"], true);
        assert_eq!(status["files"].as_array().unwrap().len(), 2);
        let result = call(&router, Method::GET, &second, &app.admin, b"").await;
        assert_eq!(
            to_bytes(result.into_body(), 100).await.unwrap(),
            Bytes::from_static(b"%PDF-two")
        );
        assert_eq!(
            call(&router, Method::DELETE, &base, phone, b"")
                .await
                .status(),
            StatusCode::UNAUTHORIZED
        );
        assert_eq!(
            call(&router, Method::DELETE, &base, &app.admin, b"")
                .await
                .status(),
            StatusCode::NO_CONTENT
        );
        assert!(app.batches.lock().unwrap().is_empty());
        assert_eq!(
            call(&router, Method::GET, "/v2/metrics", phone, b"")
                .await
                .status(),
            StatusCode::UNAUTHORIZED
        );
        let report = call(&router, Method::GET, "/v2/metrics", &app.admin, b"").await;
        assert_eq!(report.status(), StatusCode::OK);
        let report: serde_json::Value =
            serde_json::from_slice(&to_bytes(report.into_body(), 4096).await.unwrap()).unwrap();
        assert_eq!(report["filesReceived"], 2);
        assert_eq!(report["pdfsReceived"], 2);
        assert_eq!(report["bytesReceived"], 16);
        assert_eq!(report["activeBatches"], 0);
        assert_eq!(report["activeSessions"], 0);
    }

    #[tokio::test]
    async fn round_trip_and_cleanup() {
        let (app, router) = test_app(TTL);
        let (id, phone) = pair(&app, &router).await;
        let p = format!("/v1/sessions/{id}/file");
        assert_eq!(
            call(&router, Method::POST, &p, &app.admin, b"%PDF-fake")
                .await
                .status(),
            StatusCode::UNAUTHORIZED
        );
        assert_eq!(
            call(&router, Method::POST, &p, &phone, b"not a pdf")
                .await
                .status(),
            StatusCode::UNSUPPORTED_MEDIA_TYPE
        );
        assert_eq!(
            call(&router, Method::POST, &p, &phone, b"%PDF-fake")
                .await
                .status(),
            StatusCode::CREATED
        );
        assert_eq!(
            call(&router, Method::POST, &p, &phone, b"%PDF-fake")
                .await
                .status(),
            StatusCode::CONFLICT
        );
        assert_eq!(
            call(&router, Method::GET, &p, &phone, b"").await.status(),
            StatusCode::UNAUTHORIZED
        );
        let r = call(&router, Method::GET, &p, &app.admin, b"").await;
        assert_eq!(
            to_bytes(r.into_body(), 100).await.unwrap(),
            Bytes::from_static(b"%PDF-fake")
        );
        assert_eq!(
            call(
                &router,
                Method::DELETE,
                &format!("/v1/sessions/{id}/ack"),
                &app.admin,
                b""
            )
            .await
            .status(),
            StatusCode::NO_CONTENT
        );
        assert_eq!(
            call(&router, Method::GET, &p, &app.admin, b"")
                .await
                .status(),
            StatusCode::GONE
        );
        assert!(app.sessions.lock().unwrap().is_empty());
    }
    #[tokio::test]
    async fn expiry_and_capacity() {
        let (app, router) = test_app(Duration::from_millis(50));
        let (id, phone) = pair(&app, &router).await;
        tokio::time::sleep(Duration::from_millis(80)).await;
        assert_eq!(
            call(
                &router,
                Method::POST,
                &format!("/v1/sessions/{id}/file"),
                &phone,
                b"%PDF-fake"
            )
            .await
            .status(),
            StatusCode::GONE
        );
        let (app, router) = test_app(TTL);
        for _ in 0..MAX_SESSIONS {
            pair(&app, &router).await;
        }
        assert_eq!(
            call(&router, Method::POST, "/v1/sessions", &app.admin, b"")
                .await
                .status(),
            StatusCode::TOO_MANY_REQUESTS
        );
        assert_eq!(
            call(&router, Method::POST, "/v1/sessions", "wrong", b"")
                .await
                .status(),
            StatusCode::UNAUTHORIZED
        );
    }
    #[tokio::test]
    async fn upload_bounds_and_cors() {
        let (app, router) = test_app(TTL);
        let (id, phone) = pair(&app, &router).await;
        let path = format!("/v1/sessions/{id}/file");
        let body = vec![0; MAX_FILE + 1];
        let r = router
            .clone()
            .oneshot(
                Request::builder()
                    .method(Method::POST)
                    .uri(&path)
                    .header(header::AUTHORIZATION, format!("Bearer {phone}"))
                    .header(header::CONTENT_TYPE, "application/pdf")
                    .header("x-scan-filename", "essai.pdf")
                    .body(Body::from(body))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(r.status(), StatusCode::PAYLOAD_TOO_LARGE);
        let preflight = |origin: &'static str| {
            Request::builder()
                .method(Method::OPTIONS)
                .uri("/v1/sessions")
                .header(header::ORIGIN, origin)
                .header(header::ACCESS_CONTROL_REQUEST_METHOD, "POST")
                .header(header::ACCESS_CONTROL_REQUEST_HEADERS, "authorization")
                .header("access-control-request-private-network", "true")
                .body(Body::empty())
                .unwrap()
        };
        let allowed = router
            .clone()
            .oneshot(preflight("https://sims07.github.io"))
            .await
            .unwrap();
        assert_eq!(
            allowed
                .headers()
                .get(header::ACCESS_CONTROL_ALLOW_ORIGIN)
                .unwrap(),
            "https://sims07.github.io"
        );
        let blocked = router
            .clone()
            .oneshot(preflight("https://example.com"))
            .await
            .unwrap();
        // A non-matching ACAO value prevents the requesting browser from reading the response.
        assert_ne!(
            blocked
                .headers()
                .get(header::ACCESS_CONTROL_ALLOW_ORIGIN)
                .and_then(|v| v.to_str().ok()),
            Some("https://example.com")
        );
        let invalid = call(
            &router,
            Method::DELETE,
            &format!("/v1/sessions/{id}"),
            &phone,
            b"",
        )
        .await;
        assert_eq!(invalid.status(), StatusCode::UNAUTHORIZED);
        let closed = call(
            &router,
            Method::DELETE,
            &format!("/v1/sessions/{id}"),
            &app.admin,
            b"",
        )
        .await;
        assert_eq!(closed.status(), StatusCode::NO_CONTENT);
    }
    #[test]
    fn only_https_origins() {
        assert!(parse_public_url("http://mac-mini.local:8766").is_err());
        assert!(parse_public_url("https://mac-mini.local:8443/path").is_err());
        assert_eq!(
            parse_public_url("https://mac-mini.local:8443/").unwrap(),
            "https://mac-mini.local:8443"
        );
    }
}
