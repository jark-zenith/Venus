import { useEffect, useState, type FormEvent } from "react";
import {
  Alert,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Checkbox,
  ErrorState,
  Field,
  Input,
  LoadingBlock,
  PageHeader,
  Textarea,
  useToast,
} from "@/components/ui";
import { getWorkspaceSettingsRow, updateWorkspaceSettings, type WorkspaceSettingsRow } from "@/lib/admin-api";
import { formatDateTime } from "@/lib/format";
import { useAsync } from "@/lib/useAsync";
import { EMAIL_PATTERN } from "@/features/auth/shared";
import { RequireOwner } from "../shared/access";

const PHONE_PATTERN = /^\+?[0-9 ]{9,18}$/;
const NOTICE_MAX = 500;

export default function SettingsPage() {
  return (
    <RequireOwner what="Workspace settings">
      <Settings />
    </RequireOwner>
  );
}

function Settings() {
  const state = useAsync(getWorkspaceSettingsRow, []);
  return (
    <div className="grid gap-6">
      <PageHeader
        eyebrow="SaaS workspace"
        title="Settings"
        description="Storefront availability and the support contacts customers see. Changes apply immediately and are recorded in the audit log."
      />
      {state.error ? (
        <ErrorState error={state.error} onRetry={state.reload} />
      ) : state.loading && !state.data ? (
        <LoadingBlock label="Loading settings" />
      ) : state.data ? (
        <SettingsForm initial={state.data} onSaved={state.reload} />
      ) : (
        <Alert tone="warning" title="Settings row missing">
          The workspace settings record was not found. It is created by the database migration; apply the pending migrations, then reload this page.
        </Alert>
      )}

      <Card>
        <CardHeader>
          <div>
            <CardTitle>Movie Shop</CardTitle>
            <p className="mt-1 text-sm text-mut">All nine current titles are published with rights confirmed. Rise of the Guardians is the isolated Paystack test-checkout listing; its test payments do not deliver movie files. Other titles currently use purchase enquiries while live payment and fulfilment are configured.</p>
          </div>
        </CardHeader>
        <CardContent className="text-sm leading-relaxed text-mut">
          The catalogue contains nine published titles with rights confirmed. Rise of the Guardians is the single test-only listing for payment verification; test payments never trigger movie-file delivery. The remaining titles currently use purchase enquiries while live payment and fulfilment are configured.
        </CardContent>
      </Card>
    </div>
  );
}

function SettingsForm({ initial, onSaved }: { initial: WorkspaceSettingsRow; onSaved: () => void }) {
  const toast = useToast();
  const [accepting, setAccepting] = useState(initial.accept_service_orders);
  const [notice, setNotice] = useState(initial.order_notice ?? "");
  const [email, setEmail] = useState(initial.support_email ?? "");
  const [phone, setPhone] = useState(initial.support_phone ?? "");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setAccepting(initial.accept_service_orders);
    setNotice(initial.order_notice ?? "");
    setEmail(initial.support_email ?? "");
    setPhone(initial.support_phone ?? "");
  }, [initial]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const next: Record<string, string> = {};
    if (notice.trim().length > NOTICE_MAX) next.notice = `Keep the notice under ${NOTICE_MAX} characters.`;
    if (email.trim() && !EMAIL_PATTERN.test(email.trim())) next.email = "Enter a valid email address, or leave it empty.";
    if (phone.trim() && !PHONE_PATTERN.test(phone.trim())) next.phone = "Use 9 to 18 digits, optionally starting with +.";
    setErrors(next);
    setFailure(null);
    if (Object.keys(next).length) return;
    setSaving(true);
    try {
      await updateWorkspaceSettings({
        accept_service_orders: accepting,
        order_notice: notice.trim() || null,
        support_email: email.trim() || null,
        support_phone: phone.trim() || null,
      });
      toast("Settings saved.", "success");
      onSaved();
    } catch (cause) {
      setFailure(cause instanceof Error ? cause.message : "The settings could not be saved.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card>
      <CardContent>
        <form onSubmit={submit} className="grid gap-5" noValidate>
          <div className="grid gap-2">
            <Checkbox
              label={<strong>Accept new service orders</strong>}
              checked={accepting}
              onChange={(event) => setAccepting(event.target.checked)}
            />
            <p className="pl-7 text-sm text-mut">
              When this is off, the storefront still shows services and prices but the checkout refuses new orders. Existing orders, quotations and payments are not affected.
            </p>
          </div>
          {!accepting ? (
            <Alert tone="warning">New service orders are paused. Add a notice below so customers know when to come back.</Alert>
          ) : null}
          <Field label="Notice shown at checkout" optional hint={`${notice.trim().length}/${NOTICE_MAX} characters. Shown to customers on the checkout page.`} error={errors.notice}>
            {({ id, describedBy, invalid }) => (
              <Textarea id={id} rows={3} value={notice} maxLength={NOTICE_MAX} onChange={(event) => setNotice(event.target.value)} aria-describedby={describedBy} aria-invalid={invalid} />
            )}
          </Field>
          <div className="grid gap-5 md:grid-cols-2">
            <Field label="Support email" optional error={errors.email}>
              {({ id, describedBy, invalid }) => (
                <Input id={id} type="email" value={email} onChange={(event) => setEmail(event.target.value)} aria-describedby={describedBy} aria-invalid={invalid} />
              )}
            </Field>
            <Field label="Support phone" optional hint="For example +254 700 000000" error={errors.phone}>
              {({ id, describedBy, invalid }) => (
                <Input id={id} type="tel" value={phone} onChange={(event) => setPhone(event.target.value)} aria-describedby={describedBy} aria-invalid={invalid} />
              )}
            </Field>
          </div>
          {failure ? <Alert tone="danger">{failure}</Alert> : null}
          <div className="flex flex-wrap items-center gap-3">
            <Button type="submit" loading={saving}>
              Save settings
            </Button>
            <p className="text-xs text-mut">Last changed {formatDateTime(initial.updated_at)}</p>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
