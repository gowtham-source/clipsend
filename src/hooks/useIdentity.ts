import { useCallback, useEffect, useState } from "react";

import type { DeviceIdentity } from "@proto";
import { getIdentity, setDeviceName } from "@/lib/api";

interface UseIdentityResult {
  identity: DeviceIdentity | null;
  isLoading: boolean;
  error: string | null;
  rename: (name: string) => Promise<void>;
  isRenaming: boolean;
}

export function useIdentity(): UseIdentityResult {
  const [identity, setIdentity] = useState<DeviceIdentity | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isRenaming, setIsRenaming] = useState(false);

  useEffect(() => {
    let isMounted = true;

    const load = async () => {
      try {
        const result = await getIdentity();
        if (isMounted) {
          setIdentity(result);
          setError(null);
        }
      } catch (err) {
        if (isMounted) {
          const message = err instanceof Error ? err.message : String(err);
          setError(message);
        }
      } finally {
        if (isMounted) {
          setIsLoading(false);
        }
      }
    };

    void load();

    return () => {
      isMounted = false;
    };
  }, []);

  const rename = useCallback(async (name: string) => {
    setIsRenaming(true);
    try {
      const updated = await setDeviceName(name);
      setIdentity(updated);
      setError(null);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      setError(message);
      throw err;
    } finally {
      setIsRenaming(false);
    }
  }, []);

  return { identity, isLoading, error, rename, isRenaming };
}
