import { useState, type FormEvent } from "react";
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Dialog,
  EmptyState,
  ErrorState,
  Field,
  IconRefresh,
  IconShield,
  IconTrash,
  Input,
  LoadingBlock,
  PageHeader,
  Select,
  useToast,
} from "@/components/ui";
import { grantStaffPermission, listStaff, revokeStaffPermission, type StaffMember } from "@/lib/admin-api";
import { PERMISSIONS, useAuth, type Permission } from "@/lib/auth";
import { formatDate } from "@/lib/format";
import { useAsync } from "@/lib/useAsync";
import { EMAIL_PATTERN } from "@/features/auth/shared";
import { RequireOwner } from "../shared/access";
import { permissionLabel } from "../shared/labels";

export default function TeamPage() {
  return (
    <RequireOwner what="Team and access management">
      <Team />
    </RequireOwner>
  );
}

function memberName(member: StaffMember): string {
  return [member.first_name, member.last_name].filter(Boolean).join(" ").trim() || member.email || "Venus account";
}

function Team() {
  const staff = useAsync(listStaff, []);
  const [revoking, setRevoking] = useState<{ member: StaffMember; permission: Permission } | null>(null);
  const owners = (staff.data ?? []).filter((member) => member.is_owner);
  const members = (staff.data ?? []).filter((member) => !member.is_owner);

  return (
    <div className="grid gap-6">
      <PageHeader
        eyebrow="SaaS workspace"
        title="Team and access"
        description="Give staff only the access their role needs. Every grant and removal is checked by the database and written to the audit log."
        actions={
          <Button variant="secondary" size="sm" loading={staff.loading} onClick={staff.reload}>
            <IconRefresh size={16} />
            Refresh
          </Button>
        }
      />

      <GrantForm onGranted={staff.reload} />

      {staff.error ? (
        <ErrorState error={staff.error} onRetry={staff.reload} />
      ) : !staff.data ? (
        <LoadingBlock label="Loading the team" rows={3} />
      ) : (
        <>
          <section aria-labelledby="staff-heading" className="grid gap-3">
            <h2 id="staff-heading" className="text-lg font-semibold tracking-tight text-ink">
              Staff
            </h2>
            {members.length === 0 ? (
              <EmptyState icon={<IconShield size={22} />} title="No staff permissions granted yet">
                Use the form above to give a Venus account access to one area, such as finance or project management.
              </EmptyState>
            ) : (
              members.map((member) => (
                <Card key={member.user_id}>
                  <CardHeader>
                    <div className="min-w-0">
                      <CardTitle as="h3">{memberName(member)}</CardTitle>
                      <p className="mt-0.5 break-all text-sm text-mut">{member.email}</p>
                    </div>
                    {member.is_suspended ? <Badge tone="danger">Account suspended: permissions inactive</Badge> : null}
                  </CardHeader>
                  <CardContent>
                    <ul className="grid gap-2">
                      {member.permissions.map((grant) => (
                        <li key={grant.permission} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line px-4 py-3">
                          <div className="min-w-0">
                            <p className="text-sm font-semibold text-ink">{permissionLabel(grant.permission)}</p>
                            <p className="text-xs text-mut">
                              Granted {formatDate(grant.granted_at)}
                              {grant.note ? ` · ${grant.note}` : ""}
                            </p>
                          </div>
                          <Button variant="ghost" size="sm" onClick={() => setRevoking({ member, permission: grant.permission })}>
                            <IconTrash size={16} />
                            Remove
                          </Button>
                        </li>
                      ))}
                    </ul>
                  </CardContent>
                </Card>
              ))
            )}
          </section>

          <section aria-labelledby="owners-heading" className="grid gap-3">
            <h2 id="owners-heading" className="text-lg font-semibold tracking-tight text-ink">
              Owners
            </h2>
            <p className="text-sm text-mut">Owners have full access. Owner accounts are managed directly in the database and cannot be changed here.</p>
            <ul className="grid gap-2 sm:grid-cols-2">
              {owners.map((owner) => (
                <li key={owner.user_id} className="rounded-xl border border-line bg-surface px-4 py-3">
                  <p className="text-sm font-semibold text-ink">{memberName(owner)}</p>
                  <p className="break-all text-xs text-mut">{owner.email}</p>
                </li>
              ))}
            </ul>
          </section>
        </>
      )}

      <RevokeDialog target={revoking} onClose={() => setRevoking(null)} onDone={staff.reload} />
    </div>
  );
}

function GrantForm({ onGranted }: { onGranted: () => void }) {
  const toast = useToast();
  const { user } = useAuth();
  const [email, setEmail] = useState("");
  const [permission, setPermission] = useState<Permission>("analytics.view");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const selected = PERMISSIONS.find((item) => item.key === permission);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    const address = email.trim();
    if (!EMAIL_PATTERN.test(address)) return setError("Enter the email address of an existing Venus account.");
    if (user?.email && address.toLowerCase() === user.email.toLowerCase()) return setError("Owners already have every permission.");
    if (note.trim().length > 300) return setError("Keep the note under 300 characters.");
    setSaving(true);
    try {
      await grantStaffPermission(address, permission, note);
      toast(`${permissionLabel(permission)} access granted to ${address}.`, "success");
      setEmail("");
      setNote("");
      onGranted();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The permission could not be granted.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card>
      <CardHeader>
        <div>
          <CardTitle>Grant access</CardTitle>
          <p className="mt-1 text-sm text-mut">The person must already have a Venus account. They see the new area the next time they load the dashboard.</p>
        </div>
      </CardHeader>
      <CardContent>
        <form onSubmit={submit} className="grid gap-4 md:grid-cols-2" noValidate>
          <Field label="Account email">
            {({ id, describedBy, invalid }) => (
              <Input id={id} type="email" autoComplete="off" value={email} onChange={(event) => setEmail(event.target.value)} aria-describedby={describedBy} aria-invalid={invalid} required />
            )}
          </Field>
          <Field label="Permission" hint={selected?.description}>
            {({ id, describedBy }) => (
              <Select id={id} value={permission} onChange={(event) => setPermission(event.target.value as Permission)} aria-describedby={describedBy}>
                {PERMISSIONS.map((item) => (
                  <option key={item.key} value={item.key}>
                    {item.label}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label="Note" optional hint="Why this person needs it, for the audit log." className="md:col-span-2">
            {({ id, describedBy }) => <Input id={id} value={note} maxLength={300} onChange={(event) => setNote(event.target.value)} aria-describedby={describedBy} />}
          </Field>
          {error ? (
            <Alert tone="danger" className="md:col-span-2">
              {error}
            </Alert>
          ) : null}
          <div className="md:col-span-2">
            <Button type="submit" loading={saving}>
              Grant access
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}

function RevokeDialog({ target, onClose, onDone }: { target: { member: StaffMember; permission: Permission } | null; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const confirm = async () => {
    if (!target) return;
    setSaving(true);
    setError(null);
    try {
      await revokeStaffPermission(target.member.user_id, target.permission);
      toast(`${permissionLabel(target.permission)} access removed.`, "success");
      onDone();
      onClose();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The permission could not be removed.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog
      open={target !== null}
      onClose={() => {
        setError(null);
        onClose();
      }}
      title="Remove access?"
      description={target ? `${memberName(target.member)} will lose ${permissionLabel(target.permission)} access immediately.` : undefined}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="danger" loading={saving} onClick={confirm}>
            Remove access
          </Button>
        </>
      }
    >
      <p className="text-sm text-mut">The removal is recorded in the audit log. You can grant the permission again later.</p>
      {error ? (
        <Alert tone="danger" className="mt-3">
          {error}
        </Alert>
      ) : null}
    </Dialog>
  );
}
