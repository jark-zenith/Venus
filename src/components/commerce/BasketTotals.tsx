import { formatKES } from "@/lib/format";
import { cn } from "@/lib/utils";

/**
 * Indicative totals with one-off and monthly amounts kept apart: adding a
 * monthly fee to a one-off project price would produce a meaningless number.
 */
export function BasketTotals({
  count,
  oneTimeKes,
  monthlyKes,
  hasMonthly,
  hasOneTime,
  className,
}: {
  count: number;
  oneTimeKes: number;
  monthlyKes: number;
  hasMonthly: boolean;
  hasOneTime: boolean;
  className?: string;
}) {
  return (
    <dl className={cn("grid gap-0 text-sm", className)}>
      <div className="flex items-baseline justify-between gap-4 py-2">
        <dt className="text-mut">Services</dt>
        <dd className="font-semibold text-ink">{count}</dd>
      </div>
      {hasOneTime ? (
        <div className="flex items-baseline justify-between gap-4 border-t border-line py-2">
          <dt className="text-mut">One-off projects</dt>
          <dd className="font-semibold text-ink">{formatKES(oneTimeKes)}</dd>
        </div>
      ) : null}
      {hasMonthly ? (
        <div className="flex items-baseline justify-between gap-4 border-t border-line py-2">
          <dt className="text-mut">Monthly services</dt>
          <dd className="font-semibold text-ink">
            {formatKES(monthlyKes)} <span className="font-normal text-mut">/ month</span>
          </dd>
        </div>
      ) : null}
      <p className="border-t border-line pt-3 text-xs leading-relaxed text-mut">
        Indicative prices in Kenyan shillings. Your approved quotation sets the final amount, and nothing is charged until then.
      </p>
    </dl>
  );
}
