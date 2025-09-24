export type TransferDirection = "incoming" | "outgoing";
export type TransferKind = "text" | "file";
export type TransferStatus = "progress" | "completed" | "failed";

export interface Peer {
  id: string;
  name: string;
  address: string;
  lastSeen: number;
}

export interface DeviceIdentity {
  id: string;
  name: string;
}

export interface SendTextPayload {
  address: string;
  content: string;
  peerId?: string;
  peerName?: string;
}

export interface SendFilePayload {
  address: string;
  path: string;
  fileName?: string;
  mimeType?: string;
  peerId?: string;
  peerName?: string;
}

export interface TransferRecord {
  id: number;
  transferId: string;
  direction: TransferDirection;
  peerId?: string | null;
  peerName?: string | null;
  address?: string | null;
  payloadKind: TransferKind;
  fileName?: string | null;
  mimeType?: string | null;
  size?: number | null;
  textPreview?: string | null;
  createdAt: number;
}

export interface TransferProgressPayload {
  transferId: string;
  status: TransferStatus;
  direction: TransferDirection;
  kind: TransferKind;
  peerId?: string | null;
  peerName?: string | null;
  address?: string | null;
  current: number;
  total: number;
  fileName?: string | null;
  savedPath?: string | null;
}

export interface TransferReceipt {
  transferId: string;
  peerId?: string | null;
  address: string;
  kind: TransferKind;
  size: number;
  completedAt: number;
}
