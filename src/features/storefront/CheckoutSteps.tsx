import { IconCheck } from "@/components/ui";
import { cn } from "@/lib/utils";

const STEPS = ["Basket", "Your details", "Order received"] as const;

/** Where the customer is in the three-step order submission. */
export function CheckoutSteps({ current, className }: { current: 0 | 1 | 2; className?: string }) {
  return (
    <nav aria-label="Order progress" className={className}>
      <ol className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm">
        {STEPS.map((step, index) => {
          const done = index < current;
          const active = index === current;
          return (
            <li key={step} className="flex items-center gap-2" aria-current={active ? "step" : undefined}>
              <span
                aria-hidden="true"
                className={cn(
                  "grid size-6 place-items-center rounded-full text-xs font-bold",
                  done ? "bg-ok-soft text-ok" : active ? "bg-acc-strong text-on-acc" : "border border-line text-mut",
                )}
              >
                {done ? <IconCheck size={14} /> : index + 1}
              </span>
              <span className={cn("font-semibold", active ? "text-ink" : "text-mut")}>
                {step}
                {done ? <span className="sr-only"> (done)</span> : null}
              </span>
              {index < STEPS.length - 1 ? (
                <span aria-hidden="true" className="ml-1 hidden h-px w-8 bg-line sm:block" />
              ) : null}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
