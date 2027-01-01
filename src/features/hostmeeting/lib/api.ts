import { getSupabase } from "../../../lib/supabase";

export interface MeetingPublic {
  id: string; code: string; title: string; roomId: string; atmosphere: "morning" | "golden" | "night"; appearance: string; branding: string;
  capacity: number; lobby: boolean; entry: "individual" | "together"; inPerson: boolean; createdAt: number; startedAt: number | null; endedAt: number | null;
  billing: MeetingBilling;
}
export interface MeetingBilling { plan: "prepaid" | "metered" | "none"; hours: number | null; minutes: number | null; amountUsd: number; endsAt: number | null; }
export interface PaymentIntent {
  intentId: string; plan: "prepaid" | "metered"; hours: number | null; minutes: number | null; amountUsd: number;
  status: "requires_payment" | "paid" | "pending" | "awaiting_confirmation" | "review_required"; provider: "mpesa";
  reference?: string; amountKes?: number; fxRate?: number; fxDate?: string; message?: string;
}
export interface OpenMeetingPayment {
  intentId: string; plan: "prepaid" | "metered"; hours: number | null; minutes: number | null; amountUsd: number;
  status: "paid" | "pending" | "awaiting_confirmation" | "review_required"; reference: string; amountKes?: number | null; fxRate?: number | null; fxDate?: string | null;
}
export interface PaymentsConfig { freeHostAccess?: boolean; mode: "disabled" | "mpesa" | "mock" | string; usdPerHour: number; maxPrepaidHours: number; providers?: { mpesa: boolean }; providerIssues?: { mpesa: string[] }; }
export interface CreateMeetingInput {
  title: string; roomId: string; password: string; capacity: number; atmosphere: string; appearance: string; branding: string;
  lobby: boolean; entry: "individual" | "together"; inPerson: boolean;
  billing?: { plan: "prepaid" | "metered" | "none"; minutes?: number; hours?: number; intentId?: string };
}
export interface ServerConfig { publicUrl: string; iceServers: RTCIceServer[]; turnConfigured: boolean; maxUploadMb: number; payments: PaymentsConfig; }
export interface MeetingParticipant {
  id: string; name: string; role: "host" | "guest"; avatar: Record<string, unknown>; state: "waiting" | "admitted" | "left" | "removed";
}
export class ApiError extends Error {
  constructor(message: string, public status: number) { super(message); }
}

async function session() {
  const supabase = await getSupabase();
  const { data, error } = await supabase.auth.getSession();
  if (error) throw new ApiError(error.message || "Could not check your Venus account session.", 401);
  if (!data.session?.user || data.session.user.is_anonymous) {
    throw new ApiError("Sign in to your Venus account before hosting or joining a meeting.", 401);
  }
  return { supabase, session: data.session };
}

async function call<T>(action: string, body: Record<string, unknown> = {}): Promise<T> {
  const { supabase } = await session();
  const { data, error } = await supabase.functions.invoke("host-meeting", { body: { action, ...body } });
  if (error) {
    const context = (error as { context?: unknown }).context;
    const status = context instanceof Response ? context.status : 0;
    let responseBody: unknown = data;
    if (context instanceof Response) responseBody = await context.clone().json().catch(() => data);
    const body = responseBody && typeof responseBody === "object" ? responseBody as Record<string, unknown> : null;
    const message = typeof body?.error === "string" ? body.error
      : typeof body?.message === "string" ? body.message
      : error.message;
    throw new ApiError(message || "Meeting request failed.", status);
  }
  if (data && typeof data === "object" && "error" in data) {
    throw new ApiError(String((data as { error: unknown }).error), 400);
  }
  return data as T;
}

export const api = {
  config: () => call<ServerConfig>("config"),
  create: (input: CreateMeetingInput) => call<{ meeting: MeetingPublic; hostKey: string; url: string }>("create", input as unknown as Record<string, unknown>),
  get: (code: string) => call<{ meeting: MeetingPublic; url: string }>("get", { code }),
  paymentIntent: (body: { plan: "prepaid" | "metered"; minutes?: number; hours?: number; email: string; provider?: "mpesa"; phone?: string }) =>
    call<PaymentIntent>("payment-intent", { ...body, returnUrl: `${window.location.origin}${body.plan === "prepaid" ? "/host-meeting/new" : "/host-meeting"}` }),
  openPayments: () => call<{ payments: OpenMeetingPayment[]; unpaidInvoice: { intentId: string; reference: string; status: string; amountUsd: number; amountKes?: number | null } | null }>("open-payments"),
  verifyPayment: (reference: string) => call<{ intentId: string; status: "paid" | "pending" | "awaiting_confirmation" | "failed" | "review_required"; reference: string; amountKes?: number; message?: string }>("verify-payment", { reference }),
  access: async (code: string, cred: { password?: string; hostKey?: string }) => {
    const result = await call<{ participant: MeetingParticipant; role: "host" | "guest"; meeting: MeetingPublic; state: "waiting" | "admitted" }>("access", { code, ...cred });
    return { ...result, token: result.participant.id };
  },
  identify: (code: string, name: string, avatar: Record<string, unknown>) =>
    call<{ participant: MeetingParticipant }>("identify", { code, name, avatar }),
  history: (code: string) => call<{ participants: Array<Record<string, unknown>>; messages: Array<Record<string, unknown>>; meeting: MeetingPublic }>("history", { code }),
  hostAction: (code: string, kind: string, extra: Record<string, unknown> = {}) =>
    call<{ ok: boolean; paymentProvider?: "mpesa"; paymentReference?: string; amountKes?: number; fxRate?: number; fxDate?: string; paymentStatus?: "pending" | "awaiting_confirmation" | "paid" | "failed" | "review_required" | "unpaid" | "needs_review"; paymentMessage?: string }>("host-action", { code, kind, ...extra }),
  chat: (code: string, text: string) => call<{ ok: boolean }>("chat", { code, text }),
  attendance: (code: string) => call<{ records: Array<{ id?: string; name: string; role: string; state?: string; joinedAt: number; leftAt: number | null }> }>("attendance", { code }),
  leave: (code: string) => call<{ ok: boolean }>("leave", { code }),
  expire: (code: string) => call<{ ok: boolean; expired: boolean }>("expire", { code }),
  upload: async (meetingId: string, code: string, file: File) => {
    const { supabase } = await session();
    const extension = file.name.split(".").pop()?.toLowerCase() || "bin";
    const storagePath = `${meetingId}/${crypto.randomUUID()}.${extension}`;
    const { error } = await supabase.storage.from("host-meeting-files").upload(storagePath, file, {
      contentType: file.type, upsert: false, cacheControl: "300",
    });
    if (error) throw new ApiError(error.message, 0);
    return call<{ fileId: string }>("file-record", {
      code, storagePath, fileName: file.name, mimeType: file.type, sizeBytes: file.size,
    });
  },
  fileUrl: async (fileId: string, code: string) => {
    const result = await call<{ url: string }>("file-url", { code, fileId });
    return result.url;
  },
};

/** Accepts a full invitation URL, a path, or a bare code; returns the normalised code or null. */
export function parseMeetingCode(input: string): string | null {
  const s = input.trim().toLowerCase();
  const m = s.match(/([a-z]{3}-[a-z]{4}-[a-z]{3})/) ?? s.replace(/[^a-z]/g, "").match(/^([a-z]{3})([a-z]{4})([a-z]{3})$/);
  if (!m) return null;
  return m.length === 4 ? `${m[1]}-${m[2]}-${m[3]}` : m[1];
}
