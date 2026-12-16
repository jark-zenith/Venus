import { IconCheck } from "@/components/ui";
import { cn } from "@/lib/utils";

/**
 * How a Venus service order actually progresses. This mirrors the database
 * flow: submit_service_order creates requests, Venus reviews them, an approved
 * service quotation creates 40/40/20 milestones, and milestones are marked paid
 * only after Paystack verification on the server.
 */
export const ORDER_STEPS: ReadonlyArray<{ title: string; body: string }> = [
  {
    title: "Choose and describe",
    body: "Pick a service and package, then tell us what you need. Prices shown here are indicative.",
  },
  {
    title: "Venus reviews",
    body: "We read your requirements and may contact you with questions before quoting.",
  },
  {
    title: "Approved quotation",
    body: "You receive a quotation with the final price. Nothing is charged before this point.",
  },
  {
    title: "Pay by milestone",
    body: "A 40% deposit starts the work, 40% is due on completion and 20% at handover. Each payment uses a secure Paystack link and counts only once Venus has verified it with Paystack.",
  },
  {
    title: "Track your project",
    body: "Follow progress, payments and receipts in your Venus workspace.",
  },
];

export function OrderProcess({
  current,
  compact = false,
  className,
}: {
  /** Zero-based index of the step the customer is on, if any. */
  current?: number;
  compact?: boolean;
  className?: string;
}) {
  return (
    <ol className={cn("grid gap-4", compact ? "" : "sm:grid-cols-2 lg:grid-cols-5", className)}>
      {ORDER_STEPS.map((step, index) => {
        const done = current !== undefined && index < current;
        const active = current === index;
        return (
          <li key={step.title} className="flex gap-3" aria-current={active ? "step" : undefined}>
            <span
              className={cn(
                "grid size-8 shrink-0 place-items-center rounded-full border text-sm font-bold",
                done
                  ? "border-transparent bg-ok-soft text-ok"
                  : active
                    ? "border-transparent bg-acc-strong text-on-acc"
                    : "border-line bg-surface text-mut",
              )}
            >
              {done ? <IconCheck size={16} /> : index + 1}
              {done ? <span className="sr-only">Done:</span> : null}
            </span>
            <div className="min-w-0">
              <p className="text-sm font-semibold text-ink">
                {step.title}
                {active ? <span className="sr-only"> (current step)</span> : null}
              </p>
              <p className="mt-0.5 text-[13px] leading-relaxed text-mut">{step.body}</p>
            </div>
          </li>
        );
      })}
    </ol>
  );
}
