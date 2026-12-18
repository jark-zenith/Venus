export interface MeetingPublic {
  code: string; title: string; roomId: string; atmosphere: "morning" | "golden" | "night"; appearance: string; branding: string;
  capacity: number; lobby: boolean; entry: "individual" | "together"; inPerson: boolean; createdAt: number; startedAt: number | null; endedAt: number | null;
  billing: MeetingBilling;
}
export interface MeetingBilling { plan: "prepaid" | "metered" | "none"; hours: number | null; amountUsd: number; endsAt: number | null; }
export interface PaymentIntent { intentId: string; plan: "prepaid" | "metered"; hours: number | null; amountUsd: number; status: "requires_payment" | "paid"; provider: "none" | "mock"; }
export interface PaymentsConfig { mode: "disabled" | "mock" | string; usdPerHour: number; maxPrepaidHours: number; }
export interface CreateMeetingInput {
  title: string; roomId: string; password: string; capacity: number; atmosphere: string; appearance: string; branding: string;
  lobby: boolean; entry: "individual" | "together"; inPerson: boolean;
  billing?: { plan: "prepaid" | "metered"; hours?: number; intentId: string };
}
export interface ServerConfig { publicUrl: string; iceServers: RTCIceServer[]; turnConfigured: boolean; maxUploadMb: number; payments: PaymentsConfig; }

export class ApiError extends Error { constructor(message: string, public status: number) { super(message); } }

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try { res = await fetch(path, init); } catch { throw new ApiError("VenusHQ's meeting service is not reachable. Check your connection, or that the server is running.", 0); }
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(body.error ?? `Request failed (${res.status})`, res.status);
  return body as T;
}
const post = <T,>(path: string, body: unknown) => call<T>(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

export const api = {
  config: () => call<ServerConfig>("/api/config"),
  create: (input: CreateMeetingInput) => post<{ meeting: MeetingPublic; hostKey: string; url: string }>("/api/meetings", input),
  get: (code: string) => call<{ meeting: MeetingPublic; url: string }>(`/api/meetings/${encodeURIComponent(code)}`),
  /** Creates a payment intent. Rejects with ApiError status 402 while payments are not connected. */
  paymentIntent: (body: { plan: "prepaid" | "metered"; hours?: number; title?: string }) => post<PaymentIntent>("/api/payments/intents", body),
  access: (code: string, cred: { password?: string; hostKey?: string }) => post<{ token: string; role: "host" | "guest"; meeting: MeetingPublic }>(`/api/meetings/${encodeURIComponent(code)}/access`, cred),
  upload: (code: string, token: string, file: File) => call<{ fileId: string }>(`/api/meetings/${encodeURIComponent(code)}/files`, { method: "POST", headers: { "content-type": file.type, authorization: `Bearer ${token}`, "x-file-name": encodeURIComponent(file.name) }, body: file }),
  fileUrl: (fileId: string, token: string) => `/api/files/${encodeURIComponent(fileId)}?token=${encodeURIComponent(token)}`,
};

/** Accepts a full invitation URL, a path, or a bare code; returns the normalised code or null. */
export function parseMeetingCode(input: string): string | null {
  const s = input.trim().toLowerCase();
  const m = s.match(/([a-z]{3}-[a-z]{4}-[a-z]{3})/) ?? s.replace(/[^a-z]/g, "").match(/^([a-z]{3})([a-z]{4})([a-z]{3})$/);
  if (!m) return null;
  return m.length === 4 ? `${m[1]}-${m[2]}-${m[3]}` : m[1];
}
