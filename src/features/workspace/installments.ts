import type { Installment, Quotation, ServiceRequest } from "@/lib/api";

/** Milestone states a customer can pay from the workspace (server re-checks). */
export const PAYABLE_INSTALLMENT_STATUSES = new Set(["due", "link_issued", "failed"]);

export type InstallmentAction = "pay" | "resume" | "review" | "none";

export function installmentAction(installment: Installment, quotation: Quotation): InstallmentAction {
  if (quotation.status === "cancelled") return "none";
  if (PAYABLE_INSTALLMENT_STATUSES.has(installment.status)) return "pay";
  if (installment.status === "pending") return "resume";
  if (installment.status === "review_required") return "review";
  return "none";
}

export const STAGE_DESCRIPTIONS: Record<string, string> = {
  deposit: "40% deposit before work begins",
  completion: "40% when the project is completed",
  handover: "20% after you receive the service",
};

export function paidSoFar(quotation: Quotation): number {
  return quotation.installments.filter((item) => item.status === "paid").reduce((sum, item) => sum + item.amount_kes, 0);
}

export interface ActionItem {
  request: ServiceRequest;
  quotation: Quotation;
  installment: Installment;
  action: InstallmentAction;
}

/** Milestones that need the customer's attention, oldest quotation first. */
export function milestonesNeedingAction(requests: ServiceRequest[]): ActionItem[] {
  const items: ActionItem[] = [];
  for (const request of requests) {
    const quotation = request.quotation;
    if (!quotation) continue;
    for (const installment of quotation.installments) {
      const action = installmentAction(installment, quotation);
      if (action !== "none") items.push({ request, quotation, installment, action });
    }
  }
  return items.sort((a, b) => a.quotation.created_at.localeCompare(b.quotation.created_at));
}
