import { useEffect, useMemo, useRef, useState } from "react";

import type { TransferProgressPayload } from "@proto";
import { listenTransferProgress } from "@/lib/api";

export interface ActiveTransfer extends TransferProgressPayload {
  startedAt: number;
  updatedAt: number;
}

export interface TransferNotification {
  id: string;
  transferId: string;
  message: string;
  status: TransferProgressPayload["status"];
  kind: TransferProgressPayload["kind"];
  direction: TransferProgressPayload["direction"];
  timestamp: number;
  fileName?: string | null;
}

interface UseTransferProgressResult {
  activeTransfers: ActiveTransfer[];
  notifications: TransferNotification[];
  dismissNotification: (id: string) => void;
}

const AUTO_DISMISS_MS = 5000;

export function useTransferProgress(): UseTransferProgressResult {
  const [active, setActive] = useState<Map<string, ActiveTransfer>>(new Map());
  const [notifications, setNotifications] = useState<TransferNotification[]>([]);
  const removalTimers = useRef<Map<string, number>>(new Map());

  useEffect(() => {
    let mounted = true;
    const timerHandles = removalTimers.current;

    const setup = async () => {
      const unlisten = await listenTransferProgress((payload) => {
        if (!mounted) {
          return;
        }
        setActive((prev) => {
          const next = new Map(prev);
          const existing = next.get(payload.transferId);
          const now = Date.now();
          const entry: ActiveTransfer = {
            ...payload,
            startedAt: existing?.startedAt ?? now,
            updatedAt: now,
          };
          if (payload.status === "completed" || payload.status === "failed") {
            next.delete(payload.transferId);
            window.clearTimeout(timerHandles.get(payload.transferId));
            timerHandles.delete(payload.transferId);
            setNotifications((current) => (
              [
                {
                  id: `${payload.transferId}-${now}`,
                  transferId: payload.transferId,
                  message:
                    payload.kind === "text"
                      ? payload.status === "completed"
                        ? "Text sent"
                        : "Text failed"
                      : payload.status === "completed"
                        ? payload.fileName
                          ? `File ${payload.fileName} saved`
                          : "File transfer complete"
                        : payload.fileName
                          ? `File ${payload.fileName} failed`
                          : "File transfer failed",
                  status: payload.status,
                  kind: payload.kind,
                  direction: payload.direction,
                  timestamp: now,
                  fileName: payload.fileName,
                },
                ...current,
              ].slice(0, 10)
            ));
          } else {
            next.set(payload.transferId, entry);
            window.clearTimeout(timerHandles.get(payload.transferId));
            timerHandles.delete(payload.transferId);
          }
          return next;
        });
      });

      return unlisten;
    };

    let cleanup: (() => void) | undefined;
    setup().then((unlisten) => {
      cleanup = unlisten;
    });

    return () => {
      mounted = false;
      cleanup?.();
      for (const handle of timerHandles.values()) {
        window.clearTimeout(handle);
      }
      timerHandles.clear();
    };
  }, []);

  useEffect(() => {
    const timerHandles = removalTimers.current;
    for (const [id, transfer] of active.entries()) {
      if (transfer.status === "completed" || transfer.status === "failed") {
        if (!timerHandles.has(id)) {
          const handle = window.setTimeout(() => {
            setActive((current) => {
              const next = new Map(current);
              next.delete(id);
              return next;
            });
            timerHandles.delete(id);
          }, AUTO_DISMISS_MS);
          timerHandles.set(id, handle);
        }
      }
    }
  }, [active]);

  const dismissNotification = (id: string) => {
    setNotifications((current) => current.filter((notification) => notification.id !== id));
  };

  const activeTransfers = useMemo(() => Array.from(active.values()), [active]);

  return {
    activeTransfers,
    notifications,
    dismissNotification,
  };
}
