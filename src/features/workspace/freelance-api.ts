import { currentUserId } from "@/lib/api";
import { toUserError } from "@/lib/errors";
import { getSupabase } from "@/lib/supabase";

/**
 * Proposal writes for the freelancer workspace. The database enforces the
 * rules: only verified freelancers can propose, only on open jobs, once per
 * job (unique job_id + freelancer_id), and freelancers may only change their
 * own pending or shortlisted proposal to "withdrawn".
 */

export const COVER_LETTER_MIN = 20;
export const COVER_LETTER_MAX = 4000;
export const BID_MIN_KES = 100;
export const BID_MAX_KES = 10_000_000;

export async function submitProposal(input: { jobId: string; coverLetter: string; bidKes: number }): Promise<void> {
  const client = await getSupabase();
  const userId = await currentUserId();
  const { error } = await client.from("proposals").insert({
    job_id: input.jobId,
    freelancer_id: userId,
    cover_letter: input.coverLetter,
    bid_kes: input.bidKes,
  });
  if (error) {
    if (error.code === "23505") throw new Error("You have already sent a proposal for this job.");
    if (error.code === "42501" || /row-level security/i.test(error.message)) {
      throw new Error("Only verified freelancers can send proposals, and only while the job is open.");
    }
    throw toUserError(error, "Your proposal could not be sent.");
  }
}

export async function withdrawProposal(proposalId: string): Promise<void> {
  const client = await getSupabase();
  const userId = await currentUserId();
  const { data, error } = await client
    .from("proposals")
    .update({ status: "withdrawn" })
    .eq("id", proposalId)
    .eq("freelancer_id", userId)
    .in("status", ["pending", "shortlisted"])
    .select("id");
  if (error) throw toUserError(error, "Your proposal could not be withdrawn.");
  if (!data || data.length === 0) throw new Error("This proposal can no longer be withdrawn.");
}

/** Job ids the caller has already proposed on, so the jobs list can say so. */
export async function getMyProposalJobIds(): Promise<Set<string>> {
  const client = await getSupabase();
  const userId = await currentUserId();
  const { data, error } = await client.from("proposals").select("job_id").eq("freelancer_id", userId);
  if (error) throw toUserError(error);
  return new Set((data ?? []).map((row) => String((row as { job_id: string }).job_id)));
}

export interface ContractPayment {
  id: string;
  contract_id: string;
  amount_kes: number;
  status: "initiated" | "pending" | "awaiting_confirmation" | "succeeded" | "failed" | "cancelled" | "timeout" | "review_required";
  provider: string;
  created_at: string;
}

/**
 * Client payments recorded against the caller's contracts (written only by
 * Edge Functions; RLS lets the payee read them). These are payments made to
 * Venus by the client, not payouts to the freelancer.
 */
export async function getContractPayments(contractIds: string[]): Promise<ContractPayment[]> {
  if (contractIds.length === 0) return [];
  const client = await getSupabase();
  const { data, error } = await client
    .from("payments")
    .select("id,contract_id,amount_kes,status,provider,created_at")
    .in("contract_id", contractIds)
    .order("created_at", { ascending: false })
    .limit(500);
  if (error) throw toUserError(error);
  return (data ?? []) as ContractPayment[];
}
