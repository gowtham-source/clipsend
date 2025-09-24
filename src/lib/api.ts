import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";

import type {
  DeviceIdentity,
  Peer,
  SendFilePayload,
  SendTextPayload,
  TransferProgressPayload,
  TransferRecord,
} from "@proto";

type PeerWire = {
  id: string;
  name: string;
  address: string;
  last_seen: number;
};

type TransferRecordWire = {
  id: number;
  transfer_id: string;
  direction: string;
  peer_id: string | null;
  peer_name: string | null;
  address: string | null;
  payload_kind: string;
  file_name: string | null;
  mime_type: string | null;
  size: number | null;
  text_preview: string | null;
  created_at: number;
};

type TransferProgressWire = {
  transfer_id: string;
  status: string;
  direction: string;
  kind: string;
  peer_id: string | null;
  peer_name: string | null;
  address: string | null;
  current: number;
  total: number;
  file_name: string | null;
  saved_path: string | null;
};

function mapPeer(peer: PeerWire): Peer {
  return {
    id: peer.id,
    name: peer.name,
    address: peer.address,
    lastSeen: peer.last_seen,
  };
}

function mapTransferRecord(record: TransferRecordWire): TransferRecord {
  return {
    id: record.id,
    transferId: record.transfer_id,
    direction: record.direction as TransferRecord["direction"],
    peerId: record.peer_id ?? undefined,
    peerName: record.peer_name ?? undefined,
    address: record.address ?? undefined,
    payloadKind: record.payload_kind as TransferRecord["payloadKind"],
    fileName: record.file_name ?? undefined,
    mimeType: record.mime_type ?? undefined,
    size: record.size ?? undefined,
    textPreview: record.text_preview ?? undefined,
    createdAt: record.created_at,
  };
}

function mapProgress(event: TransferProgressWire): TransferProgressPayload {
  return {
    transferId: event.transfer_id,
    status: event.status as TransferProgressPayload["status"],
    direction: event.direction as TransferProgressPayload["direction"],
    kind: event.kind as TransferProgressPayload["kind"],
    peerId: event.peer_id ?? undefined,
    peerName: event.peer_name ?? undefined,
    address: event.address ?? undefined,
    current: event.current,
    total: event.total,
    fileName: event.file_name ?? undefined,
    savedPath: event.saved_path ?? undefined,
  };
}

export async function getPeers(): Promise<Peer[]> {
  const peers = await invoke<PeerWire[]>("get_peers");
  return peers.map(mapPeer);
}

export async function getIdentity(): Promise<DeviceIdentity> {
  return invoke<DeviceIdentity>("get_identity");
}

export async function setDeviceName(name: string): Promise<DeviceIdentity> {
  return invoke<DeviceIdentity>("set_device_name", { name });
}

export async function sendText(payload: SendTextPayload): Promise<string> {
  return invoke<string>("send_text", {
    address: payload.address,
    content: payload.content,
    peerId: payload.peerId ?? null,
    peerName: payload.peerName ?? null,
  });
}

export async function sendFile(payload: SendFilePayload): Promise<string> {
  return invoke<string>("send_file", {
    address: payload.address,
    path: payload.path,
    fileName: payload.fileName ?? null,
    mimeType: payload.mimeType ?? null,
    peerId: payload.peerId ?? null,
    peerName: payload.peerName ?? null,
  });
}

export async function listHistory(options?: {
  limit?: number;
  offset?: number;
}): Promise<TransferRecord[]> {
  const { limit, offset } = options ?? {};
  const records = await invoke<TransferRecordWire[]>("list_history", {
    limit: limit ?? undefined,
    offset: offset ?? undefined,
  });
  return records.map(mapTransferRecord);
}

export async function searchHistory(query: string, limit = 50): Promise<TransferRecord[]> {
  const records = await invoke<TransferRecordWire[]>("search_history", {
    query,
    limit,
  });
  return records.map(mapTransferRecord);
}

export async function getReceivedDir(): Promise<string> {
  return invoke<string>("get_received_dir");
}

export async function listenTransferProgress(
  handler: (payload: TransferProgressPayload) => void,
): Promise<() => void> {
  const unlisten = await listen<TransferProgressWire>("transfer-progress", (event) => {
    handler(mapProgress(event.payload));
  });
  return () => {
    void unlisten();
  };
}
