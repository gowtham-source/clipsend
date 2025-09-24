import { useCallback, useEffect, useState } from "react";

import type { TransferRecord } from "@proto";
import { listHistory, searchHistory } from "@/lib/api";

interface UseHistoryOptions {
  initialQuery?: string;
  limit?: number;
}

interface UseHistoryResult {
  records: TransferRecord[];
  isLoading: boolean;
  error: string | null;
  query: string;
  setQuery: (query: string) => void;
  refresh: (opts?: { query?: string }) => Promise<void>;
}

export function useHistory(options?: UseHistoryOptions): UseHistoryResult {
  const [records, setRecords] = useState<TransferRecord[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState(options?.initialQuery ?? "");
  const limit = options?.limit ?? 50;

  const load = useCallback(
    async (override?: { query?: string }) => {
      setIsLoading(true);
      const q = override?.query ?? query;
      try {
        const data = q.trim()
          ? await searchHistory(q.trim(), limit)
          : await listHistory({ limit });
        setRecords(data);
        setError(null);
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        setError(message);
      } finally {
        setIsLoading(false);
      }
    },
    [query, limit],
  );

  useEffect(() => {
    void load();
  }, [load]);

  const refresh = useCallback(
    async (opts?: { query?: string }) => {
      if (opts?.query !== undefined) {
        setQuery(opts.query);
      }
      await load({ query: opts?.query });
    },
    [load],
  );

  return {
    records,
    isLoading,
    error,
    query,
    setQuery,
    refresh,
  };
}
