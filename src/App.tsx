import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import { join } from "@tauri-apps/api/path";
import { openPath } from "@tauri-apps/plugin-opener";
import type { TransferRecord } from "@proto";

import { ActiveTransfers } from "@/components/active-transfers";
import { HistoryList } from "@/components/history-list";
import { Notifications } from "@/components/notifications";
import { PeerList } from "@/components/peer-list";
import { SendPanel } from "@/components/send-panel";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Separator } from "@/components/ui/separator";
import { useHotkeys } from "@/hooks/useHotkeys";
import { useHistory } from "@/hooks/useHistory";
import { useIdentity } from "@/hooks/useIdentity";
import { usePeers } from "@/hooks/usePeers";
import { useTransferProgress } from "@/hooks/useTransferProgress";
import { useTransferSender } from "@/hooks/useTransferSender";
import { getReceivedDir } from "@/lib/api";


async function readClipboardText(): Promise<string> {
  if (navigator.clipboard?.readText) {
    try {
      return await navigator.clipboard.readText();
    } catch (error) {
      console.error("Failed to read clipboard", error);
    }
  }
  return "";
}

async function writeClipboardText(text: string): Promise<void> {
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
    } catch (error) {
      console.error("Failed to write clipboard", error);
    }
  }
}

function App() {
  const { identity, rename, isLoading: identityLoading, isRenaming } = useIdentity();
  const { peers, isLoading: peersLoading, error: peersError, refresh, lastUpdated } = usePeers();
  const {
    sendText,
    sendFile,
    isSendingText,
    isSendingFile,
    error: sendError,
    clearError,
  } = useTransferSender();
  const { activeTransfers, notifications, dismissNotification } = useTransferProgress();
  const {
    records,
    isLoading: historyLoading,
    error: historyError,
    query: historyQuery,
    setQuery: setHistoryQuery,
    refresh: refreshHistory,
  } = useHistory({ limit: 50 });

  const [selectedPeerId, setSelectedPeerId] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const [isEditingName, setIsEditingName] = useState(false);
  const [draftName, setDraftName] = useState("");
  const [receivedDir, setReceivedDir] = useState<string>("");

  const selectedPeer = useMemo(
    () => peers.find((peer) => peer.id === selectedPeerId) ?? null,
    [peers, selectedPeerId],
  );

  useEffect(() => {
    if (!selectedPeer && peers.length > 0) {
      setSelectedPeerId(peers[0].id);
    }
  }, [peers, selectedPeer]);

  useEffect(() => {
    if (identity && !draftName) {
      setDraftName(identity.name);
    }
  }, [identity, draftName]);

  useEffect(() => {
    getReceivedDir()
      .then(setReceivedDir)
      .catch(() => setReceivedDir(""));
  }, []);

  useEffect(() => {
    if (notifications.some((notification) => notification.status === "completed")) {
      void refreshHistory({ query: historyQuery });
    }
  }, [notifications, refreshHistory, historyQuery]);

  const handleSendText = useCallback(async () => {
    const peer = selectedPeer;
    const trimmed = message.trim();
    if (!peer || !trimmed) {
      return;
    }
    await sendText({
      address: peer.address,
      content: trimmed,
      peerId: peer.id,
      peerName: peer.name,
    });
    setMessage("");
    void refreshHistory({ query: historyQuery });
  }, [message, selectedPeer, sendText, refreshHistory, historyQuery]);

  const handleFilesSelected = useCallback(
    async (files: FileList) => {
      const peer = selectedPeer;
      if (!peer || files.length === 0) {
        return;
      }
      for (const file of Array.from(files)) {
        const fileWithPath = file as File & { path?: string };
        if (!fileWithPath.path) {
          console.warn("Skipping file without accessible path", file.name);
          continue;
        }
        await sendFile({
          address: peer.address,
          path: fileWithPath.path,
          fileName: file.name,
          mimeType: file.type || undefined,
          peerId: peer.id,
          peerName: peer.name,
        });
      }
      void refreshHistory({ query: historyQuery });
    },
    [selectedPeer, sendFile, refreshHistory, historyQuery],
  );

  const handlePasteFromClipboard = useCallback(async () => {
    const text = await readClipboardText();
    if (text) {
      setMessage((prev) => (prev ? `${prev}\n${text}` : text));
    }
  }, []);

  const hotkeys = useMemo(
    () => [
      {
        combo: "ctrl+enter",
        handler: () => {
          if (!isSendingText) {
            void handleSendText();
          }
        },
        preventDefault: true,
      },
      {
        combo: "meta+enter",
        handler: () => {
          if (!isSendingText) {
            void handleSendText();
          }
        },
        preventDefault: true,
      },
    ],
    [handleSendText, isSendingText],
  );

  useHotkeys(hotkeys, [hotkeys]);

  const submitDeviceName = useCallback(
    async (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      if (!draftName.trim()) return;
      try {
        await rename(draftName.trim());
        setIsEditingName(false);
      } catch (error) {
        console.error("Failed to rename device", error);
      }
    },
    [draftName, rename],
  );

  const handleOpenFile = useCallback(
    async (record: TransferRecord) => {
      if (!receivedDir || !record.fileName) return;
      try {
        const path = await join(receivedDir, record.fileName);
        await openPath(path);
      } catch (error) {
        console.error("Failed to open file", error);
      }
    },
    [receivedDir],
  );

  const handleCopyText = useCallback(async (record: TransferRecord) => {
    if (!record.textPreview) return;
    await writeClipboardText(record.textPreview);
  }, []);

  const handleQueryChange = useCallback(
    (value: string) => {
      setHistoryQuery(value);
      void refreshHistory({ query: value });
    },
    [refreshHistory, setHistoryQuery],
  );

  const handleHistoryRefresh = useCallback(() => {
    void refreshHistory({ query: historyQuery });
  }, [refreshHistory, historyQuery]);

  return (
    <div className="flex h-screen w-screen bg-background text-foreground">
      <aside className="hidden w-[280px] border-r border-border/60 bg-card md:flex md:flex-col">
        <div className="flex items-center justify-between px-5 py-4">
          <div className="space-y-1">
            <p className="text-xs uppercase tracking-wide text-muted-foreground">Device</p>
            {isEditingName ? (
              <form className="flex items-center gap-2" onSubmit={submitDeviceName}>
                <Input
                  value={draftName}
                  autoFocus
                  onChange={(event) => setDraftName(event.target.value)}
                  disabled={isRenaming}
                  className="h-8"
                />
                <Button type="submit" size="sm" disabled={isRenaming}>
                  Save
                </Button>
                <Button type="button" size="sm" variant="ghost" onClick={() => setIsEditingName(false)}>
                  Cancel
                </Button>
              </form>
            ) : (
              <div className="flex items-center gap-2">
                <p className="text-sm font-semibold">
                  {identityLoading ? "Loading..." : identity?.name ?? "Unnamed device"}
                </p>
                <Button size="sm" variant="ghost" onClick={() => setIsEditingName(true)}>
                  Edit
                </Button>
              </div>
            )}
          </div>
        </div>
        <Separator />
        <div className="flex-1 p-3">
          <PeerList
            peers={peers}
            selectedPeerId={selectedPeerId}
            onSelect={(peer) => setSelectedPeerId(peer.id)}
            isLoading={peersLoading}
            lastUpdated={lastUpdated}
          />
        </div>
      </aside>

      <main className="flex flex-1 flex-col">
        <header className="flex flex-col gap-4 border-b border-border/60 px-6 py-5 md:flex-row md:items-center md:justify-between">
          <div>
            <h1 className="text-xl font-semibold tracking-tight">ClipSend</h1>
            <p className="text-sm text-muted-foreground">
              Discover peers on your network and send clipboard content instantly.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {peersError ? (
              <Badge variant="outline" className="text-destructive">
                {peersError}
              </Badge>
            ) : null}
            <Badge variant="outline">{peers.length} discovered</Badge>
            <Button variant="outline" size="sm" onClick={() => refresh()} disabled={peersLoading}>
              Refresh
            </Button>
          </div>
        </header>

        <div className="flex flex-1 flex-col gap-6 overflow-hidden p-6 xl:flex-row">
          <div className="flex flex-1 flex-col gap-6">
            <div className="md:hidden">
              <label className="mb-2 block text-xs uppercase text-muted-foreground">
                Choose Peer
              </label>
              <div className="flex gap-2">
                <select
                  className="flex-1 rounded-md border border-input bg-background px-3 py-2 text-sm"
                  value={selectedPeerId ?? ""}
                  onChange={(event) => setSelectedPeerId(event.target.value || null)}
                >
                  <option value="">
                    {peersLoading ? "Searching..." : "Select a peer"}
                  </option>
                  {peers.map((peer) => (
                    <option key={peer.id} value={peer.id}>
                      {peer.name} ({peer.address})
                    </option>
                  ))}
                </select>
                <Button variant="outline" size="sm" onClick={() => refresh()}>
                  Refresh
                </Button>
              </div>
            </div>

            <ActiveTransfers transfers={activeTransfers} />

            <SendPanel
              peer={selectedPeer}
              message={message}
              onMessageChange={setMessage}
              onSendText={handleSendText}
              onFilesSelected={handleFilesSelected}
              onPasteFromClipboard={handlePasteFromClipboard}
              isSendingText={isSendingText}
              isSendingFile={isSendingFile}
              error={sendError}
              clearError={clearError}
            />
          </div>

          <div className="xl:w-[340px] xl:flex-shrink-0">
            <HistoryList
              records={records}
              isLoading={historyLoading}
              error={historyError}
              query={historyQuery}
              onQueryChange={handleQueryChange}
              onRefresh={handleHistoryRefresh}
              onOpenFile={handleOpenFile}
              onCopyText={handleCopyText}
            />
            {receivedDir ? (
              <p className="mt-3 text-xs text-muted-foreground">
                Received files are saved to: <span className="font-medium">{receivedDir}</span>
              </p>
            ) : null}
          </div>
        </div>
      </main>

      <Notifications items={notifications} onDismiss={dismissNotification} />
    </div>
  );
}

export default App;








