import { ChangeEvent, FormEvent, useCallback, useRef } from "react";
import type { DragEvent } from "react";

import type { Peer } from "@proto";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import { Textarea } from "@/components/ui/textarea";

interface SendPanelProps {
  peer: Peer | null;
  message: string;
  onMessageChange: (value: string) => void;
  onSendText: () => Promise<void> | void;
  onFilesSelected: (files: FileList) => Promise<void> | void;
  onPasteFromClipboard: () => Promise<void> | void;
  isSendingText: boolean;
  isSendingFile: boolean;
  error: string | null;
  clearError: () => void;
}

export function SendPanel({
  peer,
  message,
  onMessageChange,
  onSendText,
  onFilesSelected,
  onPasteFromClipboard,
  isSendingText,
  isSendingFile,
  error,
  clearError,
}: SendPanelProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const handleSubmit = useCallback(
    async (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      if (!peer || !message.trim()) return;
      await onSendText();
    },
    [onSendText, peer, message],
  );

  const handleBrowseClick = useCallback(() => {
    if (!peer) return;
    fileInputRef.current?.click();
  }, [peer]);

  const handleFileInputChange = useCallback(
    async (event: ChangeEvent<HTMLInputElement>) => {
      if (!peer) return;
      const files = event.target.files;
      if (files && files.length > 0) {
        await onFilesSelected(files);
        event.target.value = "";
      }
    },
    [onFilesSelected, peer],
  );

  const handleDrop = useCallback(
    async (event: DragEvent<HTMLDivElement>) => {
      event.preventDefault();
      if (!peer) return;
      const files = event.dataTransfer.files;
      if (files && files.length > 0) {
        await onFilesSelected(files);
      }
    },
    [onFilesSelected, peer],
  );

  const handleDragOver = useCallback((event: DragEvent<HTMLDivElement>) => {
    if (!peer) return;
    event.preventDefault();
  }, [peer]);

  return (
    <Card className="flex h-full flex-col border-0 bg-transparent">
      <CardHeader className="pb-4">
        <CardTitle className="flex items-center justify-between text-base font-semibold">
          <span>Send Clipboard</span>
          {peer ? (
            <Badge variant="outline" className="uppercase">
              {peer.address}
            </Badge>
          ) : (
            <Badge variant="outline">No peer selected</Badge>
          )}
        </CardTitle>
      </CardHeader>
      <Separator className="mx-6" />
      <CardContent className="flex flex-1 flex-col gap-4 pt-6">
        <div className="space-y-1">
          <label className="text-sm font-medium text-muted-foreground">
            Message
          </label>
          <Textarea
            placeholder={peer ? `Send to ${peer.name}` : "Select a peer to start"}
            value={message}
            onChange={(event) => {
              onMessageChange(event.target.value);
              if (error) clearError();
            }}
            disabled={!peer || isSendingText}
            className="min-h-[160px]"
          />
          <p className="text-xs text-muted-foreground">
            Paste any text or drop files to share instantly.
          </p>
        </div>
        {error ? (
          <p className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
            {error}
          </p>
        ) : null}
        <div
          className="flex flex-1 flex-col items-center justify-center gap-3 rounded-md border border-dashed border-border/80 bg-muted/30 p-6 text-center"
          onDrop={handleDrop}
          onDragOver={handleDragOver}
          role="presentation"
        >
          <p className="text-sm font-medium text-muted-foreground">
            Drag & drop files here
          </p>
          <p className="text-xs text-muted-foreground">
            Files are chunked automatically and saved to the received folder.
          </p>
          <div className="flex gap-2">
            <Button type="button" variant="outline" disabled={!peer || isSendingFile} onClick={handleBrowseClick}>
              Browse...
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={!peer}
              onClick={() => void onPasteFromClipboard()}
            >
              Paste Clipboard
            </Button>
          </div>
          <input
            ref={fileInputRef}
            type="file"
            multiple
            className="hidden"
            onChange={handleFileInputChange}
          />
          {isSendingFile ? <p className="text-xs text-muted-foreground">Uploading file...</p> : null}
        </div>
        <form onSubmit={handleSubmit} className="mt-auto flex items-center justify-end gap-2">
          <p className="text-xs text-muted-foreground">
            Press <kbd className="rounded bg-muted px-1.5 py-0.5 text-[11px] font-semibold">Ctrl</kbd>
            +<kbd className="rounded bg-muted px-1.5 py-0.5 text-[11px] font-semibold">Enter</kbd>
            to send
          </p>
          <Button type="submit" disabled={!peer || !message.trim() || isSendingText}>
            {isSendingText ? "Sending..." : "Send"}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}


