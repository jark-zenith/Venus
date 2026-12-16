import { Badge, IconRefresh } from "@/components/ui";
import { formatKES } from "@/lib/format";
import { cn } from "@/lib/utils";

type Billing = "one_time" | "monthly";

/** Marks services that are billed every month so they are never mistaken for one-off prices. */
export function BillingBadge({ period, className }: { period: Billing; className?: string }) {
  if (period !== "monthly") return null;
  return (
    <Badge tone="accent" className={className}>
      <IconRefresh size={12} />
      Billed monthly
    </Badge>
  );
}

/**
 * An indicative KES price. Monthly prices always carry "/ month" next to the
 * figure, so the period is part of the price rather than a footnote.
 */
export function PriceTag({
  amount,
  period,
  from = false,
  size = "md",
  className,
}: {
  amount: number | null;
  period: Billing;
  from?: boolean;
  size?: "sm" | "md" | "lg";
  className?: string;
}) {
  if (amount === null) {
    return <span className={cn("text-sm font-semibold text-mut", className)}>Priced in your quotation</span>;
  }
  const figure = size === "lg" ? "text-[28px]" : size === "md" ? "text-xl" : "text-[15px]";
  return (
    <span className={cn("inline-flex flex-wrap items-baseline gap-x-1.5", className)}>
      {from ? <span className="text-xs font-semibold uppercase tracking-wide text-mut">From</span> : null}
      <span className={cn("font-bold tracking-tight text-ink", figure)}>{formatKES(amount)}</span>
      {period === "monthly" ? <span className="text-sm font-semibold text-mut">/ month</span> : null}
    </span>
  );
}
