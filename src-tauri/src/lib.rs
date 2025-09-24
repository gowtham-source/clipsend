mod config;
mod discovery;
mod history;
mod identity;
mod transfer;

use std::{env, net::SocketAddr, path::PathBuf, sync::Arc};

use config::TRANSFER_PORT;
use discovery::{DiscoveryService, PeerInfo};
use history::{HistoryStore, TransferRecord};
use identity::{load_or_create, DeviceIdentity};
use tauri::Manager;
use tokio::sync::RwLock;
use transfer::TransferService;

#[tauri::command]
async fn get_peers(service: tauri::State<'_, DiscoveryService>) -> Result<Vec<PeerInfo>, String> {
    Ok(service.list_peers().await)
}

#[tauri::command]
async fn get_identity(
    service: tauri::State<'_, DiscoveryService>,
) -> Result<DeviceIdentity, String> {
    Ok(service.identity().await)
}

#[tauri::command]
async fn set_device_name(
    name: String,
    service: tauri::State<'_, DiscoveryService>,
) -> Result<DeviceIdentity, String> {
    service
        .update_name(name)
        .await
        .map_err(|err| err.to_string())
}

#[tauri::command]
async fn send_text(
    address: String,
    content: String,
    peer_id: Option<String>,
    peer_name: Option<String>,
    transfer: tauri::State<'_, TransferService>,
) -> Result<String, String> {
    let addr: SocketAddr = address
        .parse()
        .map_err(|err| format!("invalid peer address: {err}"))?;
    transfer
        .send_text(addr, content, peer_id, peer_name)
        .await
        .map_err(|err| err.to_string())
}

#[tauri::command]
async fn send_file(
    address: String,
    path: String,
    file_name: Option<String>,
    mime_type: Option<String>,
    peer_id: Option<String>,
    peer_name: Option<String>,
    transfer: tauri::State<'_, TransferService>,
) -> Result<String, String> {
    let addr: SocketAddr = address
        .parse()
        .map_err(|err| format!("invalid peer address: {err}"))?;
    let file_path = PathBuf::from(path);
    let name = file_name.unwrap_or_else(|| {
        file_path
            .file_name()
            .map(|n| n.to_string_lossy().to_string())
            .unwrap_or_else(|| "clipsend-file".into())
    });

    transfer
        .send_file(addr, &file_path, name, mime_type, peer_id, peer_name)
        .await
        .map_err(|err| err.to_string())
}

#[tauri::command]
fn get_received_dir(transfer: tauri::State<'_, TransferService>) -> Result<String, String> {
    Ok(transfer.downloads_dir().to_string_lossy().to_string())
}

#[tauri::command]
async fn list_history(
    limit: Option<u32>,
    offset: Option<u32>,
    history: tauri::State<'_, HistoryStore>,
) -> Result<Vec<TransferRecord>, String> {
    let store = history.inner().clone();
    let limit = limit.unwrap_or(50) as i64;
    let offset = offset.unwrap_or(0) as i64;
    tauri::async_runtime::spawn_blocking(move || store.list_recent(limit, offset))
        .await
        .map_err(|err| err.to_string())?
        .map_err(|err| err.to_string())
}

#[tauri::command]
async fn search_history(
    query: String,
    limit: Option<u32>,
    history: tauri::State<'_, HistoryStore>,
) -> Result<Vec<TransferRecord>, String> {
    let store = history.inner().clone();
    let limit = limit.unwrap_or(50) as i64;
    tauri::async_runtime::spawn_blocking(move || store.search(&query, limit))
        .await
        .map_err(|err| err.to_string())?
        .map_err(|err| err.to_string())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .setup(|app| {
            let app_handle = app.handle();
            let store = load_or_create(&app_handle)?;
            let identity = Arc::new(RwLock::new(store.identity));
            let base_dir = store.path.parent().map(PathBuf::from).unwrap_or_else(|| {
                app.path()
                    .app_config_dir()
                    .unwrap_or_else(|_| env::temp_dir().join("clipsend"))
            });
            let history_path = base_dir.join("history.db");
            let downloads_dir = base_dir.join("received");
            let history = HistoryStore::new(history_path)?;

            let discovery = DiscoveryService::new(identity.clone(), store.path, TRANSFER_PORT);
            discovery.start();
            app.manage(discovery);

            app.manage(history.clone());

            let transfer =
                TransferService::new(identity, history, downloads_dir, app_handle.clone());
            transfer.start(TRANSFER_PORT);
            app.manage(transfer);

            Ok::<(), Box<dyn std::error::Error>>(())
        })
        .plugin(tauri_plugin_opener::init())
        .invoke_handler(tauri::generate_handler![
            get_peers,
            get_identity,
            set_device_name,
            send_text,
            send_file,
            get_received_dir,
            list_history,
            search_history
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
