import type { ActiveTransfer } from "@/hooks/useTransferProgress";
import { ProgressRing } from "@/components/progress-ring";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

interface ActiveTransfersProps {
  transfers: ActiveTransfer[];
}

export function ActiveTransfers({ transfers }: ActiveTransfersProps) {
  if (transfers.length === 0) {
    return null;
  }

  return (
    <Card className="border-0 bg-muted/40">
      <CardHeader className="pb-3">
        <CardTitle className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">
          Active Transfers
        </CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {transfers.map((transfer) => {
          const total = transfer.total || 1;
          const progress = total === 0 ? 0 : transfer.current / total;
          return (
            <div
              key={transfer.transferId}
              className="flex items-center gap-3 rounded-md border border-border/60 bg-card px-3 py-2"
            >
              <ProgressRing
                progress={progress}
                status={transfer.status}
                size={40}
                strokeWidth={5}
              />
              <div className="flex-1">
                <p className="text-sm font-medium leading-tight">
                  {transfer.kind === "file"
                    ? transfer.fileName ?? "File"
                    : transfer.direction === "outgoing"
                      ? "Sending text"
                      : "Receiving text"}
                </p>
                <p className="text-xs text-muted-foreground">
                  {transfer.direction === "outgoing" ? "To" : "From"}{" "}
                  {transfer.peerName ?? transfer.address ?? "Unknown"}
                </p>
              </div>
              <Badge variant="outline" className="text-xs">
                {transfer.status}
              </Badge>
            </div>
          );
        })}
      </CardContent>
    </Card>
  );
}
