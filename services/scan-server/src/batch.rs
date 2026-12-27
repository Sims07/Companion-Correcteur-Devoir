//! Bounded, local-only batch transport; v1 laboratory sessions remain unchanged.
use super::*;

pub(super) const BATCH_TTL: Duration = Duration::from_secs(900);
const MAX_BATCH_FILES: usize = 100;
const MAX_BATCH_BYTES: usize = 128 * 1024 * 1024;

#[derive(Default)]
pub(super) struct Batch {
    phone_token: String,
    expires: Option<Instant>,
    files: Vec<Received>,
    bytes: usize,
    finished: bool,
}

fn find_batch<'a>(batches: &'a mut HashMap<String, Batch>, id: &str) -> ApiResult<&'a mut Batch> {
    prune_batches(batches);
    batches
        .get_mut(id)
        .ok_or((StatusCode::GONE, "Session expirée ou fermée."))
}
pub(super) fn prune_batches(batches: &mut HashMap<String, Batch>) {
    let now = Instant::now();
    batches.retain(|_, batch| batch.expires.is_some_and(|expires| expires > now));
}

pub(super) async fn pair(State(app): State<App>, headers: HeaderMap) -> ApiResult<Json<Pairing>> {
    authorize(&headers, &app.admin)?;
    let mut batches = app.batches.lock().unwrap();
    prune_batches(&mut batches);
    if batches.len() >= MAX_SESSIONS {
        return Err((StatusCode::TOO_MANY_REQUESTS, "Trop de sessions actives."));
    }
    let id = token();
    let phone_token = token();
    let phone_url = format!("{}/batch#{}.{}", app.public_url, id, phone_token);
    let qr_svg = QrCode::new(phone_url.as_bytes())
        .map_err(|_| (StatusCode::INTERNAL_SERVER_ERROR, "QR indisponible."))?
        .render::<svg::Color>()
        .min_dimensions(256, 256)
        .build();
    batches.insert(
        id.clone(),
        Batch {
            phone_token,
            expires: Some(Instant::now() + BATCH_TTL),
            ..Default::default()
        },
    );
    Ok(Json(Pairing {
        id,
        phone_url,
        qr_svg,
        expires_in_seconds: BATCH_TTL.as_secs(),
    }))
}

#[derive(Serialize)]
pub(super) struct BatchStatus {
    files: Vec<FileInfo>,
    finished: bool,
}

pub(super) async fn status(
    State(app): State<App>,
    Path(id): Path<String>,
    headers: HeaderMap,
) -> ApiResult<Json<BatchStatus>> {
    authorize(&headers, &app.admin)?;
    let mut batches = app.batches.lock().unwrap();
    let batch = find_batch(&mut batches, &id)?;
    Ok(Json(BatchStatus {
        files: batch.files.iter().map(|file| file.info.clone()).collect(),
        finished: batch.finished,
    }))
}

pub(super) async fn upload(
    State(app): State<App>,
    Path((id, index)): Path<(String, usize)>,
    request: Request,
) -> ApiResult<StatusCode> {
    {
        let mut batches = app.batches.lock().unwrap();
        let batch = find_batch(&mut batches, &id)?;
        authorize(request.headers(), &batch.phone_token)?;
        if batch.finished || index >= MAX_BATCH_FILES || index > batch.files.len() {
            return Err((
                StatusCode::CONFLICT,
                "Ordre des fichiers invalide ou lot déjà terminé.",
            ));
        }
    }
    let name = request
        .headers()
        .get("x-scan-filename")
        .and_then(|v| v.to_str().ok())
        .filter(|v| {
            !v.is_empty() && v.len() <= 768 && v.bytes().all(|b| (0x21..=0x7e).contains(&b))
        })
        .ok_or((StatusCode::BAD_REQUEST, "Nom de fichier invalide."))?
        .to_owned();
    // The batch contract is one PDF per copy, including all of its pages.
    if request
        .headers()
        .get(header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        != Some("application/pdf")
    {
        return Err((StatusCode::UNSUPPORTED_MEDIA_TYPE, "PDF requis."));
    }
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
    if !valid_signature("application/pdf", &bytes) {
        return Err((
            StatusCode::UNSUPPORTED_MEDIA_TYPE,
            "Le contenu ne correspond pas au format PDF.",
        ));
    }
    let size = bytes.len();
    let mut batches = app.batches.lock().unwrap();
    let batch = find_batch(&mut batches, &id)?;
    authorize(&parts.headers, &batch.phone_token)?;
    if let Some(previous) = batch.files.get(index) {
        return if previous.info.name == name && previous.bytes == bytes {
            Ok(StatusCode::NO_CONTENT)
        } else {
            Err((
                StatusCode::CONFLICT,
                "Un autre fichier occupe déjà cette position.",
            ))
        };
    }
    if batch.finished || batch.files.len() != index {
        return Err((
            StatusCode::CONFLICT,
            "Ordre des fichiers invalide ou lot déjà terminé.",
        ));
    }
    if batch.bytes + size > MAX_BATCH_BYTES {
        return Err((
            StatusCode::PAYLOAD_TOO_LARGE,
            "Lot trop volumineux (128 Mio maximum).",
        ));
    }
    app.metrics.lock().unwrap().record("application/pdf", size);
    batch.bytes += size;
    batch.files.push(Received {
        bytes,
        info: FileInfo {
            name,
            mime: "application/pdf".into(),
            size,
        },
    });
    Ok(StatusCode::CREATED)
}

pub(super) async fn finish(
    State(app): State<App>,
    Path((id, count)): Path<(String, usize)>,
    headers: HeaderMap,
) -> ApiResult<StatusCode> {
    let mut batches = app.batches.lock().unwrap();
    let batch = find_batch(&mut batches, &id)?;
    authorize(&headers, &batch.phone_token)?;
    if count == 0 || count != batch.files.len() {
        return Err((StatusCode::CONFLICT, "Il manque des fichiers."));
    }
    batch.finished = true;
    Ok(StatusCode::NO_CONTENT)
}

pub(super) async fn receive(
    State(app): State<App>,
    Path((id, index)): Path<(String, usize)>,
    headers: HeaderMap,
) -> ApiResult<Response> {
    authorize(&headers, &app.admin)?;
    let mut batches = app.batches.lock().unwrap();
    let batch = find_batch(&mut batches, &id)?;
    if !batch.finished {
        return Err((StatusCode::CONFLICT, "Envoi du lot en cours."));
    }
    let file = batch
        .files
        .get(index)
        .ok_or((StatusCode::NOT_FOUND, "Fichier introuvable."))?;
    Ok((
        [
            (header::CONTENT_TYPE, "application/pdf"),
            (header::X_CONTENT_TYPE_OPTIONS, "nosniff"),
        ],
        file.bytes.clone(),
    )
        .into_response())
}

pub(super) async fn close(
    State(app): State<App>,
    Path(id): Path<String>,
    headers: HeaderMap,
) -> ApiResult<StatusCode> {
    authorize(&headers, &app.admin)?;
    app.batches.lock().unwrap().remove(&id);
    Ok(StatusCode::NO_CONTENT)
}

pub(super) async fn page() -> Html<&'static str> {
    Html(include_str!("batch.html"))
}
pub(super) async fn script() -> impl IntoResponse {
    (
        [(header::CONTENT_TYPE, "text/javascript; charset=utf-8")],
        include_str!("batch.js"),
    )
}
