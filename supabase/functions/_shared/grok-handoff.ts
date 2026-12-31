export const DEFAULT_GROK_BOT_WEBHOOK_URL =
  "https://api2.cursor.sh/automations/webhook/99139a96-7dc0-5f91-9036-12d5e218289a";

export const GROK_HANDOFF_SELECT =
  "id,created_at,created_by,admin_email,task,context,status,reply,replied_at,error";

export type GrokHandoffRow = {
  id: string;
  created_at: string;
  created_by: string | null;
  admin_email: string;
  task: string;
  context: Record<string, unknown> | null;
  status: string;
  reply: string | null;
  replied_at: string | null;
  error: string | null;
};

// Keep this loose: gemma-assistant and grok-handoff create untyped service clients.
// deno-lint-ignore no-explicit-any
type ServiceClient = { from: (table: string) => any };

function asContext(value: unknown): Record<string, unknown> | null {
  if (value == null) return null;
  if (typeof value !== "object" || Array.isArray(value)) {
    throw new Error("Handoff context must be a JSON object.");
  }
  const encoded = JSON.stringify(value);
  if (encoded.length > 8000) throw new Error("Handoff context is too large.");
  return value as Record<string, unknown>;
}

export function normalizeHandoffTask(value: unknown): string {
  const task = String(value ?? "").trim();
  if (task.length < 3 || task.length > 4000) {
    throw new Error("Describe the Grok Bot task in 3 to 4,000 characters.");
  }
  return task;
}

export async function sendGrokHandoff(
  admin: ServiceClient,
  input: {
    actorId: string;
    adminEmail: string;
    task: unknown;
    context?: unknown;
  },
): Promise<GrokHandoffRow> {
  const task = normalizeHandoffTask(input.task);
  const context = asContext(input.context);
  const adminEmail = String(input.adminEmail ?? "").trim().slice(0, 254);
  if (!adminEmail) throw new Error("The signed-in owner account has no email address.");

  const { data: inserted, error: insertError } = await admin
    .from("grok_handoffs")
    .insert({
      created_by: input.actorId,
      admin_email: adminEmail,
      task,
      context,
      status: "pending",
    })
    .select(GROK_HANDOFF_SELECT)
    .single();
  if (insertError || !inserted) {
    throw new Error(insertError?.message || "Could not record the Grok Bot handoff.");
  }

  const webhookUrl = (Deno.env.get("GROK_BOT_WEBHOOK_URL") || DEFAULT_GROK_BOT_WEBHOOK_URL).trim();
  const webhookSecret = (Deno.env.get("GROK_BOT_WEBHOOK_SECRET") || "").trim();
  if (!webhookSecret) {
    return await markFailed(admin, inserted.id, "GROK_BOT_WEBHOOK_SECRET is not configured.");
  }
  if (!/^https:\/\//i.test(webhookUrl)) {
    return await markFailed(admin, inserted.id, "GROK_BOT_WEBHOOK_URL must be an HTTPS URL.");
  }

  const body: Record<string, unknown> = {
    handoff_id: inserted.id,
    task,
    admin_email: adminEmail,
  };
  if (context) body.context = context;

  try {
    const response = await fetch(webhookUrl, {
      method: "POST",
      headers: {
        Authorization: "Bearer " + webhookSecret,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
    });
    if (!response.ok) {
      return await markFailed(
        admin,
        inserted.id,
        "Grok Bot webhook returned HTTP " + response.status + ".",
      );
    }
  } catch (error) {
    return await markFailed(
      admin,
      inserted.id,
      error instanceof Error ? error.message.slice(0, 500) : "The Grok Bot webhook request failed.",
    );
  }

  const { data: sent, error: sentError } = await admin
    .from("grok_handoffs")
    .update({ status: "sent", error: null })
    .eq("id", inserted.id)
    .select(GROK_HANDOFF_SELECT)
    .single();
  if (sentError || !sent) {
    throw new Error(sentError?.message || "The handoff was sent, but its status could not be updated.");
  }
  return sent as GrokHandoffRow;
}

async function markFailed(admin: ServiceClient, id: string, error: string): Promise<GrokHandoffRow> {
  const { data, error: updateError } = await admin
    .from("grok_handoffs")
    .update({ status: "failed", error: error.slice(0, 500) })
    .eq("id", id)
    .select(GROK_HANDOFF_SELECT)
    .single();
  if (updateError || !data) {
    throw new Error(updateError?.message || error);
  }
  return data as GrokHandoffRow;
}
