import { useState, type FormEvent } from "react";
import {
  Alert, Badge, Button, Card, CardContent, CardHeader, CardTitle, Checkbox, Dialog,
  EmptyState, ErrorState, Field, IconRefresh, IconShield, IconTrash, IconUsers,
  Input, LoadingBlock, PageHeader, Select, Textarea, useToast,
} from "@/components/ui";
import {
  activateVenusFreelancer, grantStaffPermission, listStaff, listVenusTeam,
  revokeStaffPermission, reviewVenusTeamApplication, saveVenusTeamMember,
  type SaveVenusTeamMemberInput, type StaffMember, type VenusTeamApplication, type VenusTeamMember,
} from "@/lib/admin-api";
import { PERMISSIONS, useAuth, type Permission } from "@/lib/auth";
import { formatDate } from "@/lib/format";
import { useAsync } from "@/lib/useAsync";
import { EMAIL_PATTERN } from "@/features/auth/shared";
import { RequireOwner } from "../shared/access";
import { permissionLabel } from "../shared/labels";

export default function TeamPage() {
  return <RequireOwner what="Team and access management"><Team /></RequireOwner>;
}

function staffName(member: StaffMember) {
  return [member.first_name, member.last_name].filter(Boolean).join(" ").trim() || member.email || "Venus account";
}
function personName(member: Pick<VenusTeamMember, "first_name" | "last_name" | "email">) {
  return [member.first_name, member.last_name].filter(Boolean).join(" ").trim() || member.email || "Venus account";
}

function Team() {
  const staff = useAsync(listStaff, []);
  const team = useAsync(listVenusTeam, []);
  const [revoking, setRevoking] = useState<{ member: StaffMember; permission: Permission } | null>(null);
  const owners = (staff.data ?? []).filter((member) => member.is_owner);
  const members = (staff.data ?? []).filter((member) => !member.is_owner);
  const refresh = () => { staff.reload(); team.reload(); };

  return <div className="grid gap-6">
    <PageHeader eyebrow="SaaS workspace" title="Team and access" description="Review applicants, activate freelancers, manage your private team directory and control staff dashboard permissions." actions={<Button variant="secondary" size="sm" loading={staff.loading || team.loading} onClick={refresh}><IconRefresh size={16} />Refresh</Button>} />
    {team.error ? <ErrorState error={team.error} onRetry={team.reload} /> : !team.data ? <LoadingBlock label="Loading Venus team and applications" rows={3} /> : <>
      <ApplicationsSection applications={team.data.applications} onChanged={team.reload} />
      <DirectorySection members={team.data.members} onChanged={team.reload} />
    </>}
    <GrantForm onGranted={staff.reload} />
    {staff.error ? <ErrorState error={staff.error} onRetry={staff.reload} /> : !staff.data ? <LoadingBlock label="Loading staff access" rows={3} /> : <>
      <section aria-labelledby="staff-heading" className="grid gap-3">
        <div><h2 id="staff-heading" className="text-lg font-semibold tracking-tight text-ink">Staff permissions</h2><p className="mt-1 text-sm text-mut">Dashboard permissions are separate from freelancer and team-directory roles.</p></div>
        {members.length === 0 ? <EmptyState icon={<IconShield size={22} />} title="No staff permissions granted yet">Use the form above to give a Venus account access to a dashboard area.</EmptyState> : members.map((member) => <Card key={member.user_id}><CardHeader><div className="min-w-0"><CardTitle as="h3">{staffName(member)}</CardTitle><p className="mt-0.5 break-all text-sm text-mut">{member.email}</p></div>{member.is_suspended ? <Badge tone="danger">Suspended: permissions inactive</Badge> : null}</CardHeader><CardContent><ul className="grid gap-2">{member.permissions.map((grant) => <li key={grant.permission} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line px-4 py-3"><div><p className="text-sm font-semibold text-ink">{permissionLabel(grant.permission)}</p><p className="text-xs text-mut">Granted {formatDate(grant.granted_at)}{grant.note ? ` · ${grant.note}` : ""}</p></div><Button variant="ghost" size="sm" onClick={() => setRevoking({ member, permission: grant.permission })}><IconTrash size={16} />Remove</Button></li>)}</ul></CardContent></Card>)}
      </section>
      <section aria-labelledby="owners-heading" className="grid gap-3"><h2 id="owners-heading" className="text-lg font-semibold tracking-tight text-ink">Owners</h2><p className="text-sm text-mut">Owners have full access and are managed directly in the database.</p><ul className="grid gap-2 sm:grid-cols-2">{owners.map((owner) => <li key={owner.user_id} className="rounded-xl border border-line bg-surface px-4 py-3"><p className="text-sm font-semibold text-ink">{staffName(owner)}</p><p className="break-all text-xs text-mut">{owner.email}</p></li>)}</ul></section>
    </>}
    <RevokeDialog target={revoking} onClose={() => setRevoking(null)} onDone={staff.reload} />
  </div>;
}

function ApplicationsSection({ applications, onChanged }: { applications: VenusTeamApplication[]; onChanged: () => void }) {
  return <section aria-labelledby="applications-heading" className="grid gap-3">
    <div><h2 id="applications-heading" className="text-lg font-semibold tracking-tight text-ink">Team applications</h2><p className="mt-1 text-sm text-mut">Review applications, then activate approved human applicants. Activation never skips the current Freelancer Agreement or identity verification.</p></div>
    {applications.length === 0 ? <EmptyState icon={<IconUsers size={22} />} title="No team applications">New applications will appear here.</EmptyState> : applications.map((application) => <ApplicantCard key={application.user_id} application={application} onChanged={onChanged} />)}
  </section>;
}

function ApplicantCard({ application, onChanged }: { application: VenusTeamApplication; onChanged: () => void }) {
  const toast = useToast();
  const [humanConfirmed, setHumanConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const name = [application.first_name, application.last_name].filter(Boolean).join(" ").trim() || "Applicant";
  const canActivate = application.applicant_kind === "human" && application.status === "approved" && application.email_confirmed && !application.is_suspended && (application.account_type === null || application.account_type === "freelancer") && humanConfirmed;
  const act = async (operation: () => Promise<unknown>, success: string) => {
    setBusy(true); setError(null);
    try { await operation(); toast(success, "success"); onChanged(); setError(null); } catch (cause) { setError(cause instanceof Error ? cause.message : "The action could not be completed."); }
    finally { setBusy(false); }
  };
  return <Card><CardContent className="grid gap-3">
    <div className="flex flex-wrap items-start justify-between gap-3"><div className="min-w-0"><p className="font-semibold text-ink">{name}</p><p className="break-all text-sm text-mut">{application.email}</p><p className="mt-1 text-xs text-mut">Applied {formatDate(application.submitted_at)}</p></div><div className="flex flex-wrap gap-2"><Badge tone={application.status === "approved" ? "success" : application.status === "rejected" ? "danger" : "warning"}>{application.status}</Badge><Badge tone={application.applicant_kind === "ai_agent" ? "warning" : "neutral"}>{application.applicant_kind === "ai_agent" ? "AI/service account" : "Human applicant"}</Badge><Badge tone={application.email_confirmed ? "success" : "warning"}>{application.email_confirmed ? "Email confirmed" : "Email unconfirmed"}</Badge>{application.is_suspended ? <Badge tone="danger">Suspended</Badge> : null}</div></div>
    <dl className="grid gap-2 rounded-xl bg-card p-3 text-sm sm:grid-cols-2 lg:grid-cols-4"><div><dt className="text-xs text-mut">Account role</dt><dd className="font-medium text-ink">{application.account_type ?? "Not assigned"}</dd></div><div><dt className="text-xs text-mut">Identity verification</dt><dd className="font-medium text-ink">{application.verification_status ?? "Not started"}</dd></div><div><dt className="text-xs text-mut">Freelancer profile</dt><dd className="font-medium text-ink">{application.has_freelancer_profile ? "Created" : "Not created"}</dd></div><div><dt className="text-xs text-mut">Agreement</dt><dd className="font-medium text-ink">{application.agreement_accepted ? "Current version accepted" : "Acceptance required"}</dd></div></dl>
    {application.applicant_kind === "ai_agent" ? <Alert tone="info">This is a Venus AI/service account. It is excluded from human freelancer activation and remains separate from the people team.</Alert> : application.status === "pending" ? <div className="flex flex-wrap gap-2"><Button size="sm" loading={busy} onClick={() => void act(() => reviewVenusTeamApplication(application.user_id, "approved"), "Application approved.")}>Approve application</Button><Button size="sm" variant="danger" loading={busy} onClick={() => void act(() => reviewVenusTeamApplication(application.user_id, "rejected"), "Application rejected.")}>Reject application</Button></div> : application.status === "approved" && application.account_type === "client" ? <Alert tone="warning">This account is already a client account. Venus does not convert client accounts into freelancer accounts.</Alert> : application.status === "approved" && application.account_type === "freelancer" && application.has_freelancer_profile ? <Alert tone="success">Freelancer role and profile already exist. Verification and agreement acceptance remain separate requirements.</Alert> : application.status === "approved" ? <div className="grid gap-3"><Checkbox checked={humanConfirmed} onChange={(event) => setHumanConfirmed(event.target.checked)} label="I confirm this is a human applicant, not a service or automation account." /><div className="flex flex-wrap items-center gap-2"><Button size="sm" loading={busy} disabled={!canActivate} onClick={() => void act(() => activateVenusFreelancer(application.user_id), "Freelancer role activated. Verification remains pending.")}>Activate freelancer role</Button>{!application.email_confirmed ? <span className="text-xs text-mut">Email confirmation is required.</span> : null}</div></div> : null}
    {error ? <Alert tone="danger">{error}</Alert> : null}
  </CardContent></Card>;
}

const emptyMember = (): SaveVenusTeamMemberInput => ({ email: "", role_title: "Freelancer", engagement_type: "freelancer", headline: "", bio: "", location: "", skills: [], portfolio_url: "", profile_image_url: "", is_active: true });

function DirectorySection({ members, onChanged }: { members: VenusTeamMember[]; onChanged: () => void }) {
  const toast = useToast();
  const [email, setEmail] = useState("");
  const [roleTitle, setRoleTitle] = useState("Freelancer");
  const [engagementType, setEngagementType] = useState<SaveVenusTeamMemberInput["engagement_type"]>("freelancer");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<VenusTeamMember | null>(null);
  const add = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault(); setError(null);
    if (!EMAIL_PATTERN.test(email.trim())) { setError("Enter the email address of an existing, email-confirmed Venus account."); return; }
    setBusy(true);
    try { await saveVenusTeamMember({ ...emptyMember(), email: email.trim(), role_title: roleTitle.trim(), engagement_type: engagementType }); toast("Team member added to the private directory.", "success"); setEmail(""); setRoleTitle("Freelancer"); onChanged(); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "The team member could not be added."); }
    finally { setBusy(false); }
  };
  return <section aria-labelledby="directory-heading" className="grid gap-3">
    <div><h2 id="directory-heading" className="text-lg font-semibold tracking-tight text-ink">Private team directory</h2><p className="mt-1 text-sm text-mut">Capture roles, skills, biographies, locations and profile links. Only Venus owners can access this directory; it is not public or AI-readable.</p></div>
    <Card><CardHeader><div><CardTitle>Add an existing Venus account</CardTitle><p className="mt-1 text-sm text-mut">This does not create an account or grant dashboard permissions.</p></div></CardHeader><CardContent><form onSubmit={add} className="grid gap-3 md:grid-cols-3" noValidate>
      <Field label="Account email">{({ id }) => <Input id={id} type="email" value={email} onChange={(event) => setEmail(event.target.value)} required />}</Field>
      <Field label="Role title">{({ id }) => <Input id={id} value={roleTitle} onChange={(event) => setRoleTitle(event.target.value)} maxLength={80} required />}</Field>
      <Field label="Engagement type">{({ id }) => <Select id={id} value={engagementType} onChange={(event) => setEngagementType(event.target.value as SaveVenusTeamMemberInput["engagement_type"])}><option value="freelancer">Freelancer</option><option value="employee">Employee</option><option value="contractor">Contractor</option><option value="advisor">Advisor</option></Select>}</Field>
      {error ? <Alert tone="danger" className="md:col-span-3">{error}</Alert> : null}<div className="md:col-span-3"><Button type="submit" loading={busy}>Add to team directory</Button></div>
    </form></CardContent></Card>
    {members.length === 0 ? <EmptyState icon={<IconUsers size={22} />} title="No directory members yet">Activate an approved freelancer or add an existing Venus account.</EmptyState> : <div className="grid gap-3 md:grid-cols-2">{members.map((member) => <Card key={member.user_id}><CardContent className="grid gap-3"><div className="flex items-start justify-between gap-3"><div className="min-w-0"><p className="font-semibold text-ink">{personName(member)}</p><p className="break-all text-xs text-mut">{member.email}</p><p className="mt-1 text-sm text-mut">{member.role_title} · {member.engagement_type}</p></div><Badge tone={member.is_suspended ? "danger" : member.is_active ? "success" : "neutral"}>{member.is_suspended ? "Suspended" : member.is_active ? "Active" : "Inactive"}</Badge></div>{member.headline ? <p className="text-sm text-ink">{member.headline}</p> : null}{member.bio ? <p className="line-clamp-3 text-sm text-mut">{member.bio}</p> : null}{member.skills.length ? <div className="flex flex-wrap gap-1.5">{member.skills.map((skill) => <Badge key={skill}>{skill}</Badge>)}</div> : <p className="text-xs text-mut">No skills added yet.</p>}<div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3"><p className="text-xs text-mut">Verification: {member.verification_status ?? "not applicable"} · Agreement: {member.agreement_accepted ? "accepted" : "not accepted"}{member.is_suspended ? " · Suspended" : ""}</p><Button size="sm" variant="secondary" onClick={() => setEditing(member)}>Edit profile</Button></div></CardContent></Card>)}</div>}
    {editing ? <TeamMemberEditor key={editing.user_id} member={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); onChanged(); }} /> : null}
  </section>;
}

function TeamMemberEditor({ member, onClose, onSaved }: { member: VenusTeamMember; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const [form, setForm] = useState<SaveVenusTeamMemberInput>({ email: member.email ?? "", role_title: member.role_title, engagement_type: member.engagement_type, headline: member.headline ?? "", bio: member.bio ?? "", location: member.location ?? "", skills: member.skills ?? [], portfolio_url: member.portfolio_url ?? "", profile_image_url: member.profile_image_url ?? "", is_active: member.is_active });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const update = <K extends keyof SaveVenusTeamMemberInput,>(key: K, value: SaveVenusTeamMemberInput[K]) => setForm((current) => ({ ...current, [key]: value }));
  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault(); setBusy(true); setError(null);
    try { await saveVenusTeamMember(form); toast("Team profile updated.", "success"); onSaved(); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "The profile could not be saved."); }
    finally { setBusy(false); }
  };
  return <Dialog open onClose={onClose} title="Edit team member" description={`${personName(member)} · ${member.email}`} footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button form="venus-team-edit-form" type="submit" loading={busy}>Save profile</Button></>}>
    <form id="venus-team-edit-form" onSubmit={save} className="grid gap-3" noValidate>
      <Field label="Account email">{({ id }) => <Input id={id} value={form.email} disabled readOnly />}</Field>
      <div className="grid gap-3 sm:grid-cols-2"><Field label="Role title">{({ id }) => <Input id={id} value={form.role_title} maxLength={80} onChange={(event) => update("role_title", event.target.value)} required />}</Field><Field label="Engagement type">{({ id }) => <Select id={id} value={form.engagement_type} onChange={(event) => update("engagement_type", event.target.value as SaveVenusTeamMemberInput["engagement_type"])}><option value="freelancer">Freelancer</option><option value="employee">Employee</option><option value="contractor">Contractor</option><option value="advisor">Advisor</option></Select>}</Field></div>
      <Field label="Professional headline" optional>{({ id }) => <Input id={id} value={form.headline} maxLength={120} onChange={(event) => update("headline", event.target.value)} />}</Field>
      <Field label="Biography" optional>{({ id }) => <Textarea id={id} value={form.bio} maxLength={3000} onChange={(event) => update("bio", event.target.value)} />}</Field>
      <Field label="Location" optional>{({ id }) => <Input id={id} value={form.location} maxLength={120} onChange={(event) => update("location", event.target.value)} />}</Field>
      <Field label="Skills" optional hint="Separate skills with commas.">{({ id }) => <Input id={id} value={form.skills.join(", ")} onChange={(event) => update("skills", event.target.value.split(",").map((skill) => skill.trim()).filter(Boolean).slice(0, 30))} />}</Field>
      <Field label="Portfolio URL" optional>{({ id }) => <Input id={id} type="url" value={form.portfolio_url} placeholder="https://" onChange={(event) => update("portfolio_url", event.target.value)} />}</Field>
      <Field label="Profile image URL" optional>{({ id }) => <Input id={id} type="url" value={form.profile_image_url} placeholder="https://" onChange={(event) => update("profile_image_url", event.target.value)} />}</Field>
      <Checkbox checked={form.is_active} onChange={(event) => update("is_active", event.target.checked)} label="Active team member" />
      {error ? <Alert tone="danger">{error}</Alert> : null}
    </form>
  </Dialog>;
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
    event.preventDefault(); setError(null);
    const address = email.trim();
    if (!EMAIL_PATTERN.test(address)) { setError("Enter the email address of an existing Venus account."); return; }
    if (user?.email && address.toLowerCase() === user.email.toLowerCase()) { setError("Owners already have every permission."); return; }
    if (note.trim().length > 300) { setError("Keep the note under 300 characters."); return; }
    setSaving(true);
    try { await grantStaffPermission(address, permission, note); toast(`${permissionLabel(permission)} access granted to ${address}.`, "success"); setEmail(""); setNote(""); onGranted(); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "The permission could not be granted."); }
    finally { setSaving(false); }
  };
  return <Card><CardHeader><div><CardTitle>Grant staff dashboard access</CardTitle><p className="mt-1 text-sm text-mut">The person must already have a Venus account. This does not change their client or freelancer account type.</p></div></CardHeader><CardContent><form onSubmit={submit} className="grid gap-4 md:grid-cols-2" noValidate>
    <Field label="Account email">{({ id }) => <Input id={id} type="email" autoComplete="off" value={email} onChange={(event) => setEmail(event.target.value)} required />}</Field>
    <Field label="Permission" hint={selected?.description}>{({ id, describedBy }) => <Select id={id} value={permission} onChange={(event) => setPermission(event.target.value as Permission)} aria-describedby={describedBy}>{PERMISSIONS.map((item) => <option key={item.key} value={item.key}>{item.label}</option>)}</Select>}</Field>
    <Field label="Note" optional hint="Why this person needs it, for the audit log." className="md:col-span-2">{({ id, describedBy }) => <Input id={id} value={note} maxLength={300} onChange={(event) => setNote(event.target.value)} aria-describedby={describedBy} />}</Field>
    {error ? <Alert tone="danger" className="md:col-span-2">{error}</Alert> : null}<div className="md:col-span-2"><Button type="submit" loading={saving}>Grant access</Button></div>
  </form></CardContent></Card>;
}

function RevokeDialog({ target, onClose, onDone }: { target: { member: StaffMember; permission: Permission } | null; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const confirm = async () => {
    if (!target) return; setSaving(true); setError(null);
    try { await revokeStaffPermission(target.member.user_id, target.permission); toast(`${permissionLabel(target.permission)} access removed.`, "success"); onDone(); onClose(); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "The permission could not be removed."); }
    finally { setSaving(false); }
  };
  return <Dialog open={target !== null} onClose={onClose} title="Remove access?" description={target ? `${staffName(target.member)} will lose ${permissionLabel(target.permission)} access immediately.` : undefined} footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button variant="danger" loading={saving} onClick={confirm}>Remove access</Button></>}><p className="text-sm text-mut">The removal is recorded in the audit log. You can grant the permission again later.</p>{error ? <Alert tone="danger" className="mt-3">{error}</Alert> : null}</Dialog>;
}
