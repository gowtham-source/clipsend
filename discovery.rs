use std::{
    collections::HashMap,
    net::{Ipv4Addr, SocketAddr, SocketAddrV4},
    path::PathBuf,
    sync::Arc,
    time::{Duration, SystemTime, UNIX_EPOCH},
};

use anyhow::{Context, Result};
use serde::{Deserialize, Serialize};
use socket2::{Domain, Protocol, Socket, Type};
use tokio::{net::UdpSocket, sync::RwLock, time};

use crate::{config::TRANSFER_PORT, identity::{save_identity, DeviceIdentity}};

const DISCOVERY_PORT: u16 = 49221;
const BROADCAST_INTERVAL: Duration = Duration::from_secs(2);
const PEER_TIMEOUT: Duration = Duration::from_secs(10);
const DISCOVERY_VERSION: u8 = 1;

#[derive(Debug, Clone, Serialize)]
pub struct PeerInfo {
    pub id: String,
    pub name: String,
    pub address: String,
    pub last_seen: u64,
}

#[derive(Debug, Clone)]
struct PeerEntry {
    id: String,
    name: String,
    address: SocketAddr,
    last_seen: SystemTime,
}

#[derive(Debug, Serialize, Deserialize)]
struct DiscoveryPacket {
    version: u8,
    device_id: String,
    device_name: String,
    #[serde(default = "default_transfer_port")]
    transfer_port: u16,
    timestamp: u64,
}

#[derive(Clone)]
pub struct DiscoveryService {
    inner: Arc<DiscoveryInner>,
}

struct DiscoveryInner {
    identity: Arc<RwLock<DeviceIdentity>>,
    identity_path: PathBuf,
    peers: Arc<RwLock<HashMap<String, PeerEntry>>>,
    transfer_port: u16,
}

impl DiscoveryService {
    pub fn new(
        identity: Arc<RwLock<DeviceIdentity>>,
        identity_path: PathBuf,
        transfer_port: u16,
    ) -> Self {
        Self {
            inner: Arc::new(DiscoveryInner {
                identity,
                identity_path,
                peers: Arc::new(RwLock::new(HashMap::new())),
                transfer_port,
            }),
        }
    }

    pub fn start(&self) {
        let broadcaster_identity = self.inner.identity.clone();
        let transfer_port = self.inner.transfer_port;
        tauri::async_runtime::spawn(async move {
            if let Err(err) = broadcaster_loop(broadcaster_identity, transfer_port).await {
                eprintln!("[discovery] broadcaster error: {err:?}");
            }
        });

        let listener_identity = self.inner.identity.clone();
        let listener_peers = self.inner.peers.clone();
        tauri::async_runtime::spawn(async move {
            if let Err(err) = listener_loop(listener_identity, listener_peers).await {
                eprintln!("[discovery] listener error: {err:?}");
            }
        });

        let prune_peers = self.inner.peers.clone();
        tauri::async_runtime::spawn(async move {
            let mut interval = time::interval(Duration::from_secs(5));
            loop {
                interval.tick().await;
                prune_stale_peers(&prune_peers).await;
            }
        });
    }

    pub async fn list_peers(&self) -> Vec<PeerInfo> {
        let peers = self.inner.peers.read().await;
        let mut list: Vec<PeerInfo> = peers
            .values()
            .map(|peer| PeerInfo {
                id: peer.id.clone(),
                name: peer.name.clone(),
                address: peer.address.to_string(),
                last_seen: system_time_to_millis(peer.last_seen),
            })
            .collect();
        list.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));
        list
    }

    pub async fn identity(&self) -> DeviceIdentity {
        self.inner.identity.read().await.clone()
    }

    pub async fn update_name(&self, new_name: String) -> Result<DeviceIdentity> {
        let trimmed = new_name.trim();
        if trimmed.is_empty() {
            anyhow::bail!("Device name cannot be empty");
        }

        let mut identity = self.inner.identity.write().await;
        identity.name = trimmed.to_string();
        save_identity(&self.inner.identity_path, &identity)
            .context("failed to persist updated identity")?;
        Ok(identity.clone())
    }
}

async fn broadcaster_loop(
    identity: Arc<RwLock<DeviceIdentity>>,
    transfer_port: u16,
) -> Result<()> {
    let socket = create_broadcast_socket().context("failed to create broadcast socket")?;
    let socket = UdpSocket::from_std(socket)?;
    let target = SocketAddrV4::new(Ipv4Addr::BROADCAST, DISCOVERY_PORT);
    let mut ticker = time::interval(BROADCAST_INTERVAL);

    loop {
        ticker.tick().await;
        let identity_snapshot = identity.read().await.clone();
        let packet = DiscoveryPacket {
            version: DISCOVERY_VERSION,
            device_id: identity_snapshot.id,
            device_name: identity_snapshot.name,
            transfer_port,
            timestamp: current_millis(),
        };
        let payload = serde_json::to_vec(&packet)?;
        if let Err(err) = socket.send_to(&payload, target).await {
            eprintln!("[discovery] failed to broadcast presence: {err:?}");
        }
    }
}

async fn listener_loop(
    identity: Arc<RwLock<DeviceIdentity>>,
    peers: Arc<RwLock<HashMap<String, PeerEntry>>>,
) -> Result<()> {
    let socket = create_listen_socket().context("failed to create discovery listener socket")?;
    let socket = UdpSocket::from_std(socket)?;
    let mut buf = [0u8; 2048];

    loop {
        let (size, addr) = socket.recv_from(&mut buf).await?;
        let payload = &buf[..size];
        let packet: DiscoveryPacket = match serde_json::from_slice(payload) {
            Ok(packet) => packet,
            Err(err) => {
                eprintln!("[discovery] invalid discovery packet: {err:?}");
                continue;
            }
        };

        let self_id = identity.read().await.id.clone();
        if packet.device_id == self_id {
            continue;
        }

        let peer_addr = SocketAddr::new(addr.ip(), packet.transfer_port.into());

        let mut peers_guard = peers.write().await;
        let entry = peers_guard
            .entry(packet.device_id.clone())
            .or_insert_with(|| PeerEntry {
                id: packet.device_id.clone(),
                name: packet.device_name.clone(),
                address: peer_addr,
                last_seen: SystemTime::now(),
            });

        entry.name = packet.device_name;
        entry.address = peer_addr;
        entry.last_seen = SystemTime::now();
    }
}

async fn prune_stale_peers(peers: &Arc<RwLock<HashMap<String, PeerEntry>>>) {
    let mut peers_guard = peers.write().await;
    let now = SystemTime::now();
    peers_guard.retain(|_, peer| match now.duration_since(peer.last_seen) {
        Ok(elapsed) => elapsed <= PEER_TIMEOUT,
        Err(_) => true,
    });
}

fn create_broadcast_socket() -> Result<std::net::UdpSocket> {
    let socket = Socket::new(Domain::IPV4, Type::DGRAM, Some(Protocol::UDP))?;
    socket.set_reuse_address(true)?;
    socket.bind(&SocketAddr::from(SocketAddrV4::new(Ipv4Addr::UNSPECIFIED, 0)).into())?;
    socket.set_broadcast(true)?;
    socket.set_nonblocking(true)?;
    Ok(socket.into())
}

fn create_listen_socket() -> Result<std::net::UdpSocket> {
    let socket = Socket::new(Domain::IPV4, Type::DGRAM, Some(Protocol::UDP))?;
    socket.set_reuse_address(true)?;
    #[cfg(unix)]
    socket.set_reuse_port(true)?;
    socket
        .bind(&SocketAddr::from(SocketAddrV4::new(Ipv4Addr::UNSPECIFIED, DISCOVERY_PORT)).into())?;
    socket.set_nonblocking(true)?;
    Ok(socket.into())
}

fn current_millis() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as u64
}

fn default_transfer_port() -> u16 {
    TRANSFER_PORT
}

fn system_time_to_millis(time: SystemTime) -> u64 {
    time.duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as u64
}
