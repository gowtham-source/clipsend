import type { Peer } from "@proto";

import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ScrollArea } from "@/components/ui/scroll-area";
import { cn } from "@/lib/utils";

interface PeerListProps {
  peers: Peer[];
  selectedPeerId: string | null;
  onSelect: (peer: Peer) => void;
  isLoading: boolean;
  lastUpdated: number | null;
}

export function PeerList({
  peers,
  selectedPeerId,
  onSelect,
  isLoading,
  lastUpdated,
}: PeerListProps) {
  const onlineCount = peers.length;

  return (
    <Card className="h-full border-0 bg-transparent">
      <CardHeader className="pb-4">
        <CardTitle className="flex items-center justify-between text-sm font-semibold uppercase tracking-wide text-muted-foreground">
          <span>Peers</span>
          <Badge variant={onlineCount > 0 ? "secondary" : "outline"}>
            {isLoading ? "..." : `${onlineCount} online`}
          </Badge>
        </CardTitle>
      </CardHeader>
      <CardContent className="p-0">
        <ScrollArea className="h-[calc(100vh-8rem)] px-2">
          {isLoading && peers.length === 0 ? (
            <EmptyState message="Listening for nearby devices..." />
          ) : peers.length === 0 ? (
            <EmptyState message="No peers discovered yet" />
          ) : (
            <div className="space-y-1 pb-2">
              {peers.map((peer) => (
                <button
                  key={peer.id}
                  type="button"
                  className={cn(
                    "group flex w-full items-center justify-between rounded-md px-3 py-2 text-left transition-colors",
                    peer.id === selectedPeerId
                      ? "bg-primary/10 text-primary"
                      : "hover:bg-accent"
                  )}
                  onClick={() => onSelect(peer)}
                >
                  <div>
                    <p className="text-sm font-semibold leading-tight">{peer.name}</p>
                    <p className="text-xs text-muted-foreground">
                      {relativeTime(peer.lastSeen)}
                    </p>
                  </div>
                  <Badge
                    variant={peer.id === selectedPeerId ? "default" : "outline"}
                    className="uppercase"
                  >
                    {peer.address}
                  </Badge>
                </button>
              ))}
            </div>
          )}
        </ScrollArea>
        <footer className="px-4 py-3 text-xs text-muted-foreground">
          {lastUpdated ? `Updated ${relativeTime(lastUpdated)}.` : ""}
        </footer>
      </CardContent>
    </Card>
  );
}

function EmptyState({ message }: { message: string }) {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-2 rounded-md border border-dashed border-border p-6 text-center text-xs text-muted-foreground">
      <span>{message}</span>
      <span>Ensure devices are on the same network with discovery enabled.</span>
    </div>
  );
}

function relativeTime(timestamp: number) {
  const now = Date.now();
  const delta = Math.max(0, now - timestamp);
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
