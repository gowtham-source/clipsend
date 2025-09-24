import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import type { Peer } from "@proto";
import { getPeers } from "@/lib/api";

interface UsePeersResult {
  peers: Peer[];
  isLoading: boolean;
  error: string | null;
  refresh: (options?: { silent?: boolean }) => Promise<void>;
  lastUpdated: number | null;
}

const POLL_INTERVAL = 2000;

export function usePeers(): UsePeersResult {
  const [peers, setPeers] = useState<Peer[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [lastUpdated, setLastUpdated] = useState<number | null>(null);
  const poller = useRef<number | null>(null);

  const refresh = useCallback(
    async (options?: { silent?: boolean }) => {
      if (!options?.silent) {
        setIsLoading(true);
      }

      try {
        const result = await getPeers();
        setPeers(result);
        setError(null);
        setLastUpdated(Date.now());
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        setError(message);
      } finally {
        setIsLoading(false);
      }
    },
    []
  );

  useEffect(() => {
    void refresh();

    poller.current = window.setInterval(() => {
      void refresh({ silent: true });
    }, POLL_INTERVAL);

    return () => {
      if (poller.current !== null) {
        window.clearInterval(poller.current);
        poller.current = null;
      }
    };
  }, [refresh]);

  const sortedPeers = useMemo(() => {
    return [...peers].sort((a, b) => a.name.localeCompare(b.name));
  }, [peers]);

  return {
    peers: sortedPeers,
    isLoading,
    error,
    refresh,
    lastUpdated,
  };
}
