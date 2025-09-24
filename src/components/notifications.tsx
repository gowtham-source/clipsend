import type { TransferNotification } from "@/hooks/useTransferProgress";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";

interface NotificationsProps {
  items: TransferNotification[];
  onDismiss: (id: string) => void;
}

export function Notifications({ items, onDismiss }: NotificationsProps) {
  if (items.length === 0) {
    return null;
  }

  return (
    <div className="pointer-events-none fixed bottom-4 right-4 flex w-80 flex-col gap-2">
      {items.map((notification) => (
        <Card
          key={notification.id}
          className="pointer-events-auto border border-border/70 bg-card/95 px-4 py-3 shadow-lg"
        >
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-sm font-semibold capitalize">
                {notification.status === "completed" ? "Completed" : "Failed"}
              </p>
              <p className="text-xs text-muted-foreground">
                {notification.message}
              </p>
            </div>
            <Button
              size="icon"
              variant="ghost"
              onClick={() => onDismiss(notification.id)}
              className="h-6 w-6 text-muted-foreground"
            >
              x
            </Button>
          </div>
        </Card>
      ))}
    </div>
  );
}
