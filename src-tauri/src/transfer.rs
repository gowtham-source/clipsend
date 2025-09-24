use std::{
    net::SocketAddr,
    path::{Path, PathBuf},
    sync::Arc,
    time::{SystemTime, UNIX_EPOCH},
};

use anyhow::{anyhow, Context, Result};
use base64::{engine::general_purpose::STANDARD as BASE64, Engine as _};
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter};
use tokio::{
    fs::File,
    io::{AsyncBufReadExt, AsyncReadExt, AsyncWriteExt, BufReader},
    net::{TcpListener, TcpStream},
    sync::RwLock,
};
use uuid::Uuid;

use crate::{
    history::{HistoryStore, InsertTransferRecord},
    identity::DeviceIdentity,
};

const TRANSFER_PROTOCOL_VERSION: u8 = 1;
const CHUNK_SIZE: usize = 64 * 1024;

#[derive(Clone)]
pub struct TransferService {
    inner: Arc<TransferInner>,
}

struct TransferInner {
    identity: Arc<RwLock<DeviceIdentity>>,
    history: HistoryStore,
    downloads_dir: PathBuf,
    app_handle: AppHandle,
}

#[derive(Debug, Serialize, Clone)]
struct TransferProgressEvent {
    transfer_id: String,
    status: TransferStatus,
    direction: TransferDirection,
    kind: TransferKind,
    peer_id: Option<String>,
    peer_name: Option<String>,
    address: Option<String>,
    current: u64,
    total: u64,
    file_name: Option<String>,
    saved_path: Option<String>,
}

#[derive(Debug, Serialize, Clone, Copy)]
#[serde(rename_all = "snake_case")]
enum TransferStatus {
    Progress,
    Completed,
    Failed,
}

#[derive(Debug, Serialize, Clone, Copy)]
#[serde(rename_all = "snake_case")]
pub enum TransferDirection {
    Incoming,
    Outgoing,
}

#[derive(Debug, Serialize, Clone, Copy)]
#[serde(rename_all = "snake_case")]
pub enum TransferKind {
    Text,
    File,
}

#[derive(Debug, Serialize, Deserialize)]
struct TransferFrame {
    version: u8,
    transfer_id: String,
    sender_id: String,
    sender_name: String,
    timestamp: u64,
    #[serde(flatten)]
    payload: TransferPayload,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
enum TransferPayload {
    Text {
        content: String,
    },
    FileHeader {
        name: String,
        size: u64,
        mime_type: Option<String>,
    },
    FileChunk {
        offset: u64,
        data: String,
    },
    FileComplete,
}

struct IncomingFile {
    display_name: String,
    stored_name: String,
    path: PathBuf,
    file: File,
    mime_type: Option<String>,
    expected_size: u64,
    received: u64,
}

impl TransferService {
    pub fn new(
        identity: Arc<RwLock<DeviceIdentity>>,
        history: HistoryStore,
        downloads_dir: PathBuf,
        app_handle: AppHandle,
    ) -> Self {
        Self {
            inner: Arc::new(TransferInner {
                identity,
                history,
                downloads_dir,
                app_handle,
            }),
        }
    }

    pub fn start(&self, port: u16) {
        let history = self.inner.history.clone();
        let downloads_dir = self.inner.downloads_dir.clone();
        let app_handle = self.inner.app_handle.clone();

        if let Err(err) = std::fs::create_dir_all(&downloads_dir) {
            eprintln!("[transfer] failed to prepare downloads directory: {err:?}");
        }

        tauri::async_runtime::spawn(async move {
            if let Err(err) = listen(port, history, downloads_dir, app_handle).await {
                eprintln!("[transfer] listener error: {err:?}");
            }
        });
    }
    pub fn downloads_dir(&self) -> PathBuf {
        self.inner.downloads_dir.clone()
    }

    pub async fn send_text(
        &self,
        target: SocketAddr,
        content: String,
        peer_id: Option<String>,
        peer_name: Option<String>,
    ) -> Result<String> {
        let trimmed = content.trim();
        if trimmed.is_empty() {
            anyhow::bail!("Message cannot be empty");
        }

        let identity = self.inner.identity.read().await.clone();
        let transfer_id = Uuid::new_v4().to_string();
        let frame = TransferFrame {
            version: TRANSFER_PROTOCOL_VERSION,
            transfer_id: transfer_id.clone(),
            sender_id: identity.id.clone(),
            sender_name: identity.name.clone(),
            timestamp: current_millis(),
            payload: TransferPayload::Text {
                content: trimmed.to_string(),
            },
        };

        let total = trimmed.len() as u64;
        emit_progress(
            &self.inner.app_handle,
            TransferProgressEvent {
                transfer_id: transfer_id.clone(),
                status: TransferStatus::Progress,
                direction: TransferDirection::Outgoing,
                kind: TransferKind::Text,
                peer_id: peer_id.clone(),
                peer_name: peer_name.clone(),
                address: Some(target.to_string()),
                current: 0,
                total,
                file_name: None,
                saved_path: None,
            },
        );

        let mut stream = TcpStream::connect(target)
            .await
            .context("failed to connect to peer")?;
        write_frame(&mut stream, &frame).await?;
        stream
            .shutdown()
            .await
            .context("failed to shutdown transfer stream")?;

        emit_progress(
            &self.inner.app_handle,
            TransferProgressEvent {
                transfer_id: transfer_id.clone(),
                status: TransferStatus::Completed,
                direction: TransferDirection::Outgoing,
                kind: TransferKind::Text,
                peer_id: peer_id.clone(),
                peer_name: peer_name.clone(),
                address: Some(target.to_string()),
                current: total,
                total,
                file_name: None,
                saved_path: None,
            },
        );

        self.inner.history.insert(InsertTransferRecord {
            transfer_id: transfer_id.clone(),
            direction: "outgoing".into(),
            peer_id,
            peer_name,
            address: Some(target.to_string()),
            payload_kind: "text".into(),
            file_name: None,
            mime_type: Some("text/plain".into()),
            size: Some(total as i64),
            text_preview: Some(trimmed.chars().take(512).collect()),
            created_at: current_millis() as i64,
        })?;

        Ok(transfer_id)
    }

    pub async fn send_file(
        &self,
        target: SocketAddr,
        path: &Path,
        file_name: String,
        mime_type: Option<String>,
        peer_id: Option<String>,
        peer_name: Option<String>,
    ) -> Result<String> {
        let identity = self.inner.identity.read().await.clone();
        let metadata = tokio::fs::metadata(path)
            .await
            .with_context(|| format!("failed to read metadata for {:?}", path))?;
        if !metadata.is_file() {
            return Err(anyhow!("selected path is not a file"));
        }

        let total = metadata.len();
        let transfer_id = Uuid::new_v4().to_string();

        let mut stream = TcpStream::connect(target)
            .await
            .with_context(|| format!("failed to connect to peer at {target}"))?;

        let header = TransferFrame {
            version: TRANSFER_PROTOCOL_VERSION,
            transfer_id: transfer_id.clone(),
            sender_id: identity.id.clone(),
            sender_name: identity.name.clone(),
            timestamp: current_millis(),
            payload: TransferPayload::FileHeader {
                name: file_name.clone(),
                size: total,
                mime_type: mime_type.clone(),
            },
        };
        write_frame(&mut stream, &header).await?;

        let mut file = File::open(path).await?;
        let mut buffer = vec![0u8; CHUNK_SIZE];
        let mut sent: u64 = 0;

        loop {
            let bytes_read = file.read(&mut buffer).await?;
            if bytes_read == 0 {
                break;
            }
            let chunk = &buffer[..bytes_read];
            let encoded = BASE64.encode(chunk);
            let frame = TransferFrame {
                version: TRANSFER_PROTOCOL_VERSION,
                transfer_id: transfer_id.clone(),
                sender_id: identity.id.clone(),
                sender_name: identity.name.clone(),
                timestamp: current_millis(),
                payload: TransferPayload::FileChunk {
                    offset: sent,
                    data: encoded,
                },
            };
            write_frame(&mut stream, &frame).await?;
            sent += bytes_read as u64;

            emit_progress(
                &self.inner.app_handle,
                TransferProgressEvent {
                    transfer_id: transfer_id.clone(),
                    status: TransferStatus::Progress,
                    direction: TransferDirection::Outgoing,
                    kind: TransferKind::File,
                    peer_id: peer_id.clone(),
                    peer_name: peer_name.clone(),
                    address: Some(target.to_string()),
                    current: sent,
                    total,
                    file_name: Some(file_name.clone()),
                    saved_path: None,
                },
            );
        }

        let complete = TransferFrame {
            version: TRANSFER_PROTOCOL_VERSION,
            transfer_id: transfer_id.clone(),
            sender_id: identity.id.clone(),
            sender_name: identity.name.clone(),
            timestamp: current_millis(),
            payload: TransferPayload::FileComplete,
        };
        write_frame(&mut stream, &complete).await?;
        stream
            .shutdown()
            .await
            .context("failed to shutdown transfer stream")?;

        emit_progress(
            &self.inner.app_handle,
            TransferProgressEvent {
                transfer_id: transfer_id.clone(),
                status: TransferStatus::Completed,
                direction: TransferDirection::Outgoing,
                kind: TransferKind::File,
                peer_id: peer_id.clone(),
                peer_name: peer_name.clone(),
                address: Some(target.to_string()),
                current: total,
                total,
                file_name: Some(file_name.clone()),
                saved_path: None,
            },
        );

        self.inner.history.insert(InsertTransferRecord {
            transfer_id: transfer_id.clone(),
            direction: "outgoing".into(),
            peer_id,
            peer_name,
            address: Some(target.to_string()),
            payload_kind: "file".into(),
            file_name: Some(
                path.file_name()
                    .map(|n| n.to_string_lossy().to_string())
                    .unwrap_or(file_name.clone()),
            ),
            mime_type,
            size: Some(total as i64),
            text_preview: Some(file_name),
            created_at: current_millis() as i64,
        })?;

        Ok(transfer_id)
    }
}

async fn listen(
    port: u16,
    history: HistoryStore,
    downloads_dir: PathBuf,
    app_handle: AppHandle,
) -> Result<()> {
    let listener = TcpListener::bind(("0.0.0.0", port))
        .await
        .with_context(|| format!("failed to bind transfer listener on port {port}"))?;

    loop {
        let (stream, addr) = listener.accept().await?;
        let history = history.clone();
        let downloads_dir = downloads_dir.clone();
        let app_handle = app_handle.clone();

        tauri::async_runtime::spawn(async move {
            if let Err(err) =
                handle_connection(stream, addr, history, downloads_dir, app_handle).await
            {
                eprintln!("[transfer] failed to handle connection from {addr}: {err:?}");
            }
        });
    }
}

async fn handle_connection(
    stream: TcpStream,
    addr: SocketAddr,
    history: HistoryStore,
    downloads_dir: PathBuf,
    app_handle: AppHandle,
) -> Result<()> {
    let mut reader = BufReader::new(stream);
    let mut line = String::new();
    let mut current_file: Option<IncomingFile> = None;
    let mut current_peer_id: Option<String> = None;
    let mut current_peer_name: Option<String> = None;
    let mut transfer_id: Option<String> = None;
    let mut transfer_kind: Option<TransferKind> = None;

    while reader.read_line(&mut line).await? > 0 {
        let trimmed = line.trim_end();
        if trimmed.is_empty() {
            line.clear();
            continue;
        }
        let frame: TransferFrame = match serde_json::from_str(trimmed) {
            Ok(frame) => frame,
            Err(err) => {
                eprintln!("[transfer] invalid frame from {addr}: {err}");
                line.clear();
                continue;
            }
        };
        line.clear();

        transfer_id = Some(frame.transfer_id.clone());
        current_peer_id = Some(frame.sender_id.clone());
        current_peer_name = Some(frame.sender_name.clone());

        match frame.payload {
            TransferPayload::Text { content } => {
                transfer_kind = Some(TransferKind::Text);
                let size = content.len() as u64;
                emit_progress(
                    &app_handle,
                    TransferProgressEvent {
                        transfer_id: frame.transfer_id.clone(),
                        status: TransferStatus::Progress,
                        direction: TransferDirection::Incoming,
                        kind: TransferKind::Text,
                        peer_id: current_peer_id.clone(),
                        peer_name: current_peer_name.clone(),
                        address: Some(addr.to_string()),
                        current: size,
                        total: size,
                        file_name: None,
                        saved_path: None,
                    },
                );

                history.insert(InsertTransferRecord {
                    transfer_id: frame.transfer_id.clone(),
                    direction: "incoming".into(),
                    peer_id: current_peer_id.clone(),
                    peer_name: current_peer_name.clone(),
                    address: Some(addr.to_string()),
                    payload_kind: "text".into(),
                    file_name: None,
                    mime_type: Some("text/plain".into()),
                    size: Some(size as i64),
                    text_preview: Some(content.chars().take(512).collect()),
                    created_at: current_millis() as i64,
                })?;

                emit_progress(
                    &app_handle,
                    TransferProgressEvent {
                        transfer_id: frame.transfer_id,
                        status: TransferStatus::Completed,
                        direction: TransferDirection::Incoming,
                        kind: TransferKind::Text,
                        peer_id: current_peer_id.clone(),
                        peer_name: current_peer_name.clone(),
                        address: Some(addr.to_string()),
                        current: size,
                        total: size,
                        file_name: None,
                        saved_path: None,
                    },
                );
            }
            TransferPayload::FileHeader {
                name,
                size,
                mime_type,
            } => {
                transfer_kind = Some(TransferKind::File);
                let safe_name = sanitize_file_name(&name);
                let stored_name = format!("{}-{}", current_millis(), safe_name);
                let path = downloads_dir.join(&stored_name);
                let file = File::create(&path).await?;
                current_file = Some(IncomingFile {
                    display_name: name.clone(),
                    stored_name: stored_name.clone(),
                    path,
                    file,
                    mime_type,
                    expected_size: size,
                    received: 0,
                });

                emit_progress(
                    &app_handle,
                    TransferProgressEvent {
                        transfer_id: frame.transfer_id,
                        status: TransferStatus::Progress,
                        direction: TransferDirection::Incoming,
                        kind: TransferKind::File,
                        peer_id: current_peer_id.clone(),
                        peer_name: current_peer_name.clone(),
                        address: Some(addr.to_string()),
                        current: 0,
                        total: size,
                        file_name: Some(name),
                        saved_path: Some(stored_name),
                    },
                );
            }
            TransferPayload::FileChunk { data, .. } => {
                if let Some(ref mut incoming) = current_file {
                    let bytes = BASE64
                        .decode(data.as_bytes())
                        .map_err(|err| anyhow!("failed to decode chunk: {err}"))?;
                    incoming.file.write_all(&bytes).await?;
                    incoming.received += bytes.len() as u64;
                    emit_progress(
                        &app_handle,
                        TransferProgressEvent {
                            transfer_id: transfer_id.clone().unwrap_or_default(),
                            status: TransferStatus::Progress,
                            direction: TransferDirection::Incoming,
                            kind: TransferKind::File,
                            peer_id: current_peer_id.clone(),
                            peer_name: current_peer_name.clone(),
                            address: Some(addr.to_string()),
                            current: incoming.received,
                            total: incoming.expected_size,
                            file_name: Some(incoming.display_name.clone()),
                            saved_path: Some(incoming.stored_name.clone()),
                        },
                    );
                }
            }
            TransferPayload::FileComplete => {
                if let Some(mut incoming) = current_file.take() {
                    incoming.file.flush().await?;
                    emit_progress(
                        &app_handle,
                        TransferProgressEvent {
                            transfer_id: transfer_id.clone().unwrap_or_default(),
                            status: TransferStatus::Completed,
                            direction: TransferDirection::Incoming,
                            kind: TransferKind::File,
                            peer_id: current_peer_id.clone(),
                            peer_name: current_peer_name.clone(),
                            address: Some(addr.to_string()),
                            current: incoming.received,
                            total: incoming.expected_size,
                            file_name: Some(incoming.display_name.clone()),
                            saved_path: Some(incoming.stored_name.clone()),
                        },
                    );

                    history.insert(InsertTransferRecord {
                        transfer_id: transfer_id
                            .clone()
                            .unwrap_or_else(|| Uuid::new_v4().to_string()),
                        direction: "incoming".into(),
                        peer_id: current_peer_id.clone(),
                        peer_name: current_peer_name.clone(),
                        address: Some(addr.to_string()),
                        payload_kind: "file".into(),
                        file_name: Some(incoming.stored_name.clone()),
                        mime_type: incoming.mime_type.clone(),
                        size: Some(incoming.received as i64),
                        text_preview: Some(incoming.display_name.clone()),
                        created_at: current_millis() as i64,
                    })?;
                }
            }
        }
    }

    if let Some(file) = current_file {
        let _ = tokio::fs::remove_file(&file.path).await;
        emit_progress(
            &app_handle,
            TransferProgressEvent {
                transfer_id: transfer_id.unwrap_or_else(|| Uuid::new_v4().to_string()),
                status: TransferStatus::Failed,
                direction: TransferDirection::Incoming,
                kind: transfer_kind.unwrap_or(TransferKind::File),
                peer_id: current_peer_id,
                peer_name: current_peer_name,
                address: Some(addr.to_string()),
                current: file.received,
                total: file.expected_size,
                file_name: Some(file.display_name),
                saved_path: None,
            },
        );
    }

    Ok(())
}

fn sanitize_file_name(name: &str) -> String {
    let fallback = "received.bin";
    let clean: String = name
        .chars()
        .map(|c| {
            if matches!(c, '/' | '\\' | ':' | '?' | '"' | '<' | '>' | '|') {
                '_'
            } else {
                c
            }
        })
        .collect();
    if clean.trim().is_empty() {
        fallback.into()
    } else {
        clean
    }
}

async fn write_frame(stream: &mut TcpStream, frame: &TransferFrame) -> Result<()> {
    let payload = serde_json::to_vec(frame)?;
    stream.write_all(&payload).await?;
    stream
        .write_all(
            b"
",
        )
        .await?;
    Ok(())
}

fn emit_progress(app: &AppHandle, event: TransferProgressEvent) {
    if let Err(err) = app.emit("transfer-progress", event) {
        eprintln!("[transfer] failed to emit progress event: {err:?}");
    }
}

fn current_millis() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as u64
}
