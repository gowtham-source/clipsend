import { useCallback, useState } from "react";

import type { SendFilePayload, SendTextPayload } from "@proto";
import { sendFile as invokeSendFile, sendText as invokeSendText } from "@/lib/api";

interface UseTransferSenderState {
  sendText: (payload: SendTextPayload) => Promise<string>;
  sendFile: (payload: SendFilePayload) => Promise<string>;
  isSendingText: boolean;
  isSendingFile: boolean;
  error: string | null;
  clearError: () => void;
  lastTransferId: string | null;
}

export function useTransferSender(): UseTransferSenderState {
  const [isSendingText, setIsSendingText] = useState(false);
  const [isSendingFile, setIsSendingFile] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastTransferId, setLastTransferId] = useState<string | null>(null);

  const clearError = useCallback(() => setError(null), []);

  const sendText = useCallback(async (payload: SendTextPayload) => {
    setIsSendingText(true);
    setError(null);
    try {
      const transferId = await invokeSendText(payload);
      setLastTransferId(transferId);
      return transferId;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      setError(message);
      throw err;
    } finally {
      setIsSendingText(false);
    }
  }, []);

  const sendFile = useCallback(async (payload: SendFilePayload) => {
    setIsSendingFile(true);
    setError(null);
    try {
      const transferId = await invokeSendFile(payload);
      setLastTransferId(transferId);
      return transferId;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      setError(message);
      throw err;
    } finally {
      setIsSendingFile(false);
    }
  }, []);

  return {
    sendText,
    sendFile,
    isSendingText,
    isSendingFile,
    error,
    clearError,
    lastTransferId,
  };
}
