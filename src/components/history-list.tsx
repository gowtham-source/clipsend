import type { TransferRecord } from "@proto";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { ScrollArea } from "@/components/ui/scroll-area";

interface HistoryListProps {
  records: TransferRecord[];
  isLoading: boolean;
  error: string | null;
  query: string;
  onQueryChange: (value: string) => void;
  onRefresh: () => void;
  onOpenFile: (record: TransferRecord) => void;
  onCopyText: (record: TransferRecord) => void;
}

export function HistoryList({
  records,
  isLoading,
  error,
  query,
  onQueryChange,
  onRefresh,
  onOpenFile,
  onCopyText,
}: HistoryListProps) {
  return (
    <Card className="flex h-full flex-col border-0 bg-transparent">
      <CardHeader className="pb-4">
        <CardTitle className="flex items-center justify-between text-sm font-semibold uppercase tracking-wide text-muted-foreground">
          <span>History</span>
          <div className="flex items-center gap-2">
            <Input
              value={query}
              onChange={(event) => onQueryChange(event.target.value)}
              placeholder="Search transfers"
              className="h-8 w-40"
            />
            <Button size="sm" variant="outline" onClick={onRefresh}>
              Refresh
            </Button>
          </div>
        </CardTitle>
      </CardHeader>
      <CardContent className="flex-1 overflow-hidden p-0">
        <ScrollArea className="h-full">
          <div className="divide-y divide-border/60">
            {isLoading ? (
              <EmptyState message="Loading transfer history..." />
            ) : error ? (
              <EmptyState message={error} />
            ) : records.length === 0 ? (
              <EmptyState message={query ? "No results for search" : "No transfers recorded yet"} />
            ) : (
              records.map((record) => (
                <div key={record.id} className="flex items-start justify-between gap-3 px-4 py-3">
                  <div className="flex-1">
                    <p className="text-sm font-semibold">
                      {record.payloadKind === "file" ? record.fileName ?? "File" : "Text"}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {record.direction === "outgoing" ? "Sent" : "Received"} - {renderTarget(record)}
                    </p>
                    {record.textPreview ? (
                      <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">
                        {record.textPreview}
                      </p>
                    ) : null}
                  </div>
                  <div className="flex flex-shrink-0 flex-col items-end gap-2 text-xs text-muted-foreground">
                    <span>{relativeTime(record.createdAt)}</span>
                    <div className="flex gap-2">
                      {record.payloadKind === "file" && record.fileName ? (
                        <Button size="sm" variant="outline" onClick={() => onOpenFile(record)}>
                          Open
                        </Button>
                      ) : null}
                      {record.payloadKind === "text" && record.textPreview ? (
                        <Button size="sm" variant="outline" onClick={() => onCopyText(record)}>
                          Copy
                        </Button>
                      ) : null}
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>
        </ScrollArea>
      </CardContent>
    </Card>
  );
}

function renderTarget(record: TransferRecord) {
  if (record.peerName) {
    return `${record.peerName}${record.address ? ` (${record.address})` : ""}`;
  }
  return record.address ?? "Unknown";
}

function EmptyState({ message }: { message: string }) {
  return (
    <div className="flex h-24 items-center justify-center px-4 text-xs text-muted-foreground">
      {message}
    </div>
  );
}

function relativeTime(timestamp: number) {
  const delta = Math.max(0, Date.now() - timestamp);
  const seconds = Math.round(delta / 1000);
  if (seconds < 2) return "just now";
  if (seconds < 60) return `${seconds}s ago`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.round(hours / 24);
  return `${days}d ago`;
}
