import { IconCheck } from "@/components/ui";
import { cn } from "@/lib/utils";

/**
 * How a Venus service order actually progresses. This mirrors the database
 * flow: customers submit a service request, Venus reviews it and sends a written
 * quotation, then confirms payment instructions directly after acceptance.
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
    title: "Confirm payment instructions",
    body: "After you accept the written quotation, Venus confirms the agreed payment method and instructions directly. Online checkout is not required to submit a request.",
  },
  {
    title: "Stay in touch",
    body: "Venus follows up by email or phone and confirms the agreed scope, delivery plan and next steps directly with you.",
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
