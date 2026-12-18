import { useMemo, useState } from "react";
import { Link } from "@/app/router";
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorState,
  IconBell,
  IconCheck,
  LoadingBlock,
  PageHeader,
  Segmented,
  useToast,
} from "@/components/ui";
import { getNotifications, markNotificationsRead, type UserNotification } from "@/lib/api";
import { formatDateTime, label, relativeTime } from "@/lib/format";
import { useAsync } from "@/lib/useAsync";
import { cn } from "@/lib/utils";
import { RefreshButton } from "./components";
import { announceNotificationsChanged } from "./context";

type Filter = "all" | "unread";

const CATEGORY_LABELS: Record<string, string> = {
  order: "Order",
  request: "Service request",
  quotation: "Quotation",
  payment: "Payment",
  refund: "Refund",
  project: "Project",
  task: "Task",
  movie: "Movie Shop",
};

/** Only same-site paths are rendered as links (link_path is written by database triggers). */
function safeLink(path: string | null): string | null {
  if (!path || !path.startsWith("/") || path.startsWith("//") || path.includes("\\")) return null;
  return path;
}

export default function NotificationsPage() {
  const { data, error, loading, reload } = useAsync(() => getNotifications(100), []);
  const [filter, setFilter] = useState<Filter>("all");
  const [readIds, setReadIds] = useState<Set<string>>(() => new Set());
  const [marking, setMarking] = useState<string | "all" | null>(null);
  const toast = useToast();

  const items = useMemo(
    () => (data ?? []).map((item) => (item.read_at || !readIds.has(item.id) ? item : { ...item, read_at: new Date().toISOString() })),
    [data, readIds],
  );
  const unread = items.filter((item) => !item.read_at);
  const visible = filter === "unread" ? unread : items;

  const markRead = async (ids?: string[]) => {
    setMarking(ids && ids.length === 1 ? ids[0] : "all");
    try {
      await markNotificationsRead(ids);
      setReadIds((current) => {
        const nextIds = new Set(current);
        (ids ?? unread.map((item) => item.id)).forEach((id) => nextIds.add(id));
        return nextIds;
      });
      announceNotificationsChanged();
      if (!ids) toast("All notifications marked as read.", "success");
    } catch (failure) {
      toast(failure instanceof Error ? failure.message : "Notifications could not be updated.", "error");
    } finally {
      setMarking(null);
    }
  };

  return (
    <div className="grid gap-6">
      <PageHeader
        eyebrow="Account"
        title="Notifications"
        description="Updates on your orders, quotations, payments and projects."
        actions={
          <>
            {unread.length > 0 ? (
              <Button variant="secondary" size="sm" onClick={() => void markRead()} loading={marking === "all"} disabled={marking !== null}>
                {marking === "all" ? null : <IconCheck size={16} />}
                Mark all as read
              </Button>
            ) : null}
            <RefreshButton onClick={reload} loading={loading && Boolean(data)} />
          </>
        }
      />

      {loading && !data ? (
        <LoadingBlock label="Loading notifications" />
      ) : error && !data ? (
        <ErrorState error={error} onRetry={reload} />
      ) : items.length === 0 ? (
        <EmptyState icon={<IconBell size={22} />} title="No notifications yet">
          Venus will let you know here when an order, quotation, payment or project changes.
        </EmptyState>
      ) : (
        <>
          <Segmented
            label="Filter notifications"
            value={filter}
            onChange={setFilter}
            options={[
              { value: "all", label: `All (${items.length})` },
              { value: "unread", label: `Unread (${unread.length})` },
            ]}
          />
          {visible.length === 0 ? (
            <p className="text-sm text-mut">You have read every notification.</p>
          ) : (
            <Card className="overflow-hidden p-0">
              <ul className="divide-y divide-line">
                {visible.map((item) => (
                  <NotificationRow
                    key={item.id}
                    item={item}
                    busy={marking === item.id}
                    disabled={marking !== null}
                    onRead={() => void markRead([item.id])}
                  />
                ))}
              </ul>
            </Card>
          )}
          {items.length >= 100 ? <p className="text-xs text-mut">Showing your 100 most recent notifications.</p> : null}
        </>
      )}
    </div>
  );
}

function NotificationRow({
  item,
  busy,
  disabled,
  onRead,
}: {
  item: UserNotification;
  busy: boolean;
  disabled: boolean;
  onRead: () => void;
}) {
  const link = safeLink(item.link_path);
  const isUnread = !item.read_at;
  return (
    <li className={cn("flex flex-wrap items-start gap-3 px-4 py-4 sm:px-5", isUnread && "bg-acc-soft/40")}>
      <span
        aria-hidden="true"
        className={cn("mt-2 size-2 shrink-0 rounded-full", isUnread ? "bg-acc-strong" : "bg-transparent")}
      />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone={isUnread ? "accent" : "neutral"}>{label(CATEGORY_LABELS, item.category)}</Badge>
          <time dateTime={item.created_at} title={formatDateTime(item.created_at)} className="text-xs text-mut">
            {relativeTime(item.created_at)}
          </time>
          {isUnread ? <span className="sr-only">Unread</span> : null}
        </div>
        <p className={cn("mt-1.5 text-sm text-ink", isUnread ? "font-semibold" : "font-medium")}>{item.title}</p>
        {item.body ? <p className="mt-0.5 text-sm leading-relaxed text-mut">{item.body}</p> : null}
        {link ? (
          <Link
            to={link}
            onClick={isUnread ? onRead : undefined}
            className="mt-2 inline-block text-sm font-semibold text-link underline-offset-4 hover:underline"
          >
            View details
          </Link>
        ) : null}
      </div>
      {isUnread ? (
        <Button variant="ghost" size="sm" onClick={onRead} loading={busy} disabled={disabled}>
          Mark as read
        </Button>
      ) : null}
    </li>
  );
}
