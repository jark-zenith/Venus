import { useEffect, useState, type FormEvent } from "react";
import {
  Alert,
  Button,
  ButtonLink,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  ErrorState,
  Field,
  Input,
  LoadingBlock,
  PageHeader,
  Select,
  Textarea,
  useToast,
} from "@/components/ui";
import {
  COMPANY_SIZES,
  getMyClientProfile,
  getMyFreelancerProfile,
  saveMyClientProfile,
  saveMyFreelancerProfile,
  updateMyName,
  type ClientProfile,
  type FreelancerProfile,
} from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useAsync } from "@/lib/useAsync";
import { useWorkspace } from "./context";

const NAME_MAX = 80;

/** Empty strings are stored as null, matching the nullable columns. */
function clean(value: string): string | null {
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}

function validUrl(value: string): boolean {
  if (!value.trim()) return true;
  try {
    const url = new URL(value.trim());
    return url.protocol === "https:" || url.protocol === "http:";
  } catch {
    return false;
  }
}

export default function ProfilePage() {
  const { audience } = useWorkspace();
  const { user, profile } = useAuth();
  return (
    <div className="grid gap-6">
      <PageHeader eyebrow="Account" title="Profile" description="The details Venus uses on your orders, quotations and receipts." />
      <NameCard key={`${profile?.first_name ?? ""}|${profile?.last_name ?? ""}`} />
      <Card>
        <CardHeader>
          <CardTitle>Sign-in email</CardTitle>
          <CardDescription>Venus sends confirmations, quotations and receipts to this address.</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap items-center justify-between gap-3">
          <p className="break-all text-sm font-semibold text-ink">{user?.email ?? "No email on this account"}</p>
          <ButtonLink to="/workspace/settings" variant="secondary" size="sm">
            Security settings
          </ButtonLink>
        </CardContent>
      </Card>
      {audience === "client" ? <ClientCard /> : null}
      {audience === "freelancer" ? <FreelancerCard /> : null}
      {audience === "setup" ? (
        <Alert
          tone="info"
          title="Choose your account type"
          action={
            <ButtonLink to="/account/setup" size="sm">
              Finish account setup
            </ButtonLink>
          }
        >
          Choose a client account to order services. Company details become available once your account type is set.
        </Alert>
      ) : null}
    </div>
  );
}

function NameCard() {
  const { profile, refresh } = useAuth();
  const toast = useToast();
  const [first, setFirst] = useState(profile?.first_name ?? "");
  const [last, setLast] = useState(profile?.last_name ?? "");
  const [errors, setErrors] = useState<{ first?: string; last?: string }>({});
  const [saving, setSaving] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);

  const dirty = first.trim() !== (profile?.first_name ?? "") || last.trim() !== (profile?.last_name ?? "");

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFailure(null);
    const nextErrors: typeof errors = {};
    if (!first.trim()) nextErrors.first = "Enter your first name.";
    else if (first.trim().length > NAME_MAX) nextErrors.first = `Use at most ${NAME_MAX} characters.`;
    if (!last.trim()) nextErrors.last = "Enter your last name.";
    else if (last.trim().length > NAME_MAX) nextErrors.last = `Use at most ${NAME_MAX} characters.`;
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length) return;
    setSaving(true);
    try {
      await updateMyName(first.trim(), last.trim());
      await refresh();
      toast("Your name has been saved.", "success");
    } catch (error) {
      setFailure(error instanceof Error ? error.message : "Your name could not be saved.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Your name</CardTitle>
        <CardDescription>Shown on quotations and receipts.</CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={onSubmit} noValidate className="grid gap-4">
          {failure ? <Alert tone="danger">{failure}</Alert> : null}
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="First name" error={errors.first}>
              {({ id, describedBy, invalid }) => (
                <Input id={id} autoComplete="given-name" maxLength={NAME_MAX} aria-describedby={describedBy} aria-invalid={invalid} value={first} onChange={(event) => setFirst(event.target.value)} />
              )}
            </Field>
            <Field label="Last name" error={errors.last}>
              {({ id, describedBy, invalid }) => (
                <Input id={id} autoComplete="family-name" maxLength={NAME_MAX} aria-describedby={describedBy} aria-invalid={invalid} value={last} onChange={(event) => setLast(event.target.value)} />
              )}
            </Field>
          </div>
          <div className="flex justify-end">
            <Button type="submit" loading={saving} disabled={!dirty}>
              Save name
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}

const EMPTY_CLIENT = { company_name: "", company_website: "", industry: "", company_size: "", location: "", about: "" };

function ClientCard() {
  const { data, error, loading, reload } = useAsync(getMyClientProfile, []);
  const toast = useToast();
  const [form, setForm] = useState(EMPTY_CLIENT);
  const [errors, setErrors] = useState<Partial<Record<keyof typeof EMPTY_CLIENT, string>>>({});
  const [saving, setSaving] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);

  useEffect(() => {
    if (data) {
      setForm({
        company_name: data.company_name ?? "",
        company_website: data.company_website ?? "",
        industry: data.industry ?? "",
        company_size: data.company_size ?? "",
        location: data.location ?? "",
        about: data.about ?? "",
      });
    }
  }, [data]);

  const set = (key: keyof typeof EMPTY_CLIENT) => (value: string) => setForm((current) => ({ ...current, [key]: value }));

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFailure(null);
    const nextErrors: typeof errors = {};
    if (form.company_name.trim().length > 120) nextErrors.company_name = "Use at most 120 characters.";
    if (form.company_website.trim().length > 500 || !validUrl(form.company_website)) nextErrors.company_website = "Enter a full web address, starting with https://";
    if (form.industry.trim().length > 80) nextErrors.industry = "Use at most 80 characters.";
    if (form.location.trim().length > 120) nextErrors.location = "Use at most 120 characters.";
    if (form.about.length > 2000) nextErrors.about = "Use at most 2,000 characters.";
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length) return;
    const profile: ClientProfile = {
      company_name: clean(form.company_name),
      company_website: clean(form.company_website),
      industry: clean(form.industry),
      company_size: (COMPANY_SIZES as readonly string[]).includes(form.company_size) ? form.company_size : null,
      location: clean(form.location),
      about: clean(form.about),
    };
    setSaving(true);
    try {
      await saveMyClientProfile(profile);
      toast("Company details saved.", "success");
    } catch (failed) {
      setFailure(failed instanceof Error ? failed.message : "Your company details could not be saved.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Company details</CardTitle>
        <CardDescription>Optional. Helps Venus prepare accurate quotations.</CardDescription>
      </CardHeader>
      <CardContent>
        {loading && !data ? (
          <LoadingBlock label="Loading company details" rows={2} />
        ) : error ? (
          <ErrorState error={error} onRetry={reload} />
        ) : (
          <form onSubmit={onSubmit} noValidate className="grid gap-4">
            {failure ? <Alert tone="danger">{failure}</Alert> : null}
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Company or organisation" optional error={errors.company_name}>
                {({ id, describedBy, invalid }) => (
                  <Input id={id} autoComplete="organization" maxLength={120} aria-describedby={describedBy} aria-invalid={invalid} value={form.company_name} onChange={(event) => set("company_name")(event.target.value)} />
                )}
              </Field>
              <Field label="Website" optional error={errors.company_website}>
                {({ id, describedBy, invalid }) => (
                  <Input id={id} type="url" inputMode="url" autoComplete="url" placeholder="https://" maxLength={500} aria-describedby={describedBy} aria-invalid={invalid} value={form.company_website} onChange={(event) => set("company_website")(event.target.value)} />
                )}
              </Field>
              <Field label="Industry" optional error={errors.industry}>
                {({ id, describedBy, invalid }) => (
                  <Input id={id} maxLength={80} aria-describedby={describedBy} aria-invalid={invalid} value={form.industry} onChange={(event) => set("industry")(event.target.value)} />
                )}
              </Field>
              <Field label="Company size" optional>
                {({ id, describedBy }) => (
                  <Select id={id} aria-describedby={describedBy} value={form.company_size} onChange={(event) => set("company_size")(event.target.value)}>
                    <option value="">Not specified</option>
                    {COMPANY_SIZES.map((size) => (
                      <option key={size} value={size}>
                        {size === "solo" ? "Just me" : `${size} people`}
                      </option>
                    ))}
                  </Select>
                )}
              </Field>
              <Field label="Location" optional error={errors.location} className="sm:col-span-2">
                {({ id, describedBy, invalid }) => (
                  <Input id={id} autoComplete="address-level2" maxLength={120} aria-describedby={describedBy} aria-invalid={invalid} value={form.location} onChange={(event) => set("location")(event.target.value)} />
                )}
              </Field>
            </div>
            <Field label="About your business" optional error={errors.about}>
              {({ id, describedBy, invalid }) => (
                <Textarea id={id} maxLength={2000} aria-describedby={describedBy} aria-invalid={invalid} value={form.about} onChange={(event) => set("about")(event.target.value)} />
              )}
            </Field>
            <div className="flex justify-end">
              <Button type="submit" loading={saving}>
                Save company details
              </Button>
            </div>
          </form>
        )}
      </CardContent>
    </Card>
  );
}

const AVAILABILITY: ReadonlyArray<{ value: FreelancerProfile["availability"]; label: string }> = [
  { value: "available", label: "Available for work" },
  { value: "limited", label: "Limited availability" },
  { value: "unavailable", label: "Not available" },
];

const EMPTY_FREELANCER = {
  headline: "",
  bio: "",
  location: "",
  hourly_rate_kes: "",
  skills: "",
  portfolio_url: "",
  availability: "available" as FreelancerProfile["availability"],
  years_experience: "",
};

function FreelancerCard() {
  const { data, error, loading, reload } = useAsync(getMyFreelancerProfile, []);
  const toast = useToast();
  const [form, setForm] = useState(EMPTY_FREELANCER);
  const [errors, setErrors] = useState<Partial<Record<keyof typeof EMPTY_FREELANCER, string>>>({});
  const [saving, setSaving] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);

  useEffect(() => {
    if (data) {
      setForm({
        headline: data.headline ?? "",
        bio: data.bio ?? "",
        location: data.location ?? "",
        hourly_rate_kes: data.hourly_rate_kes == null ? "" : String(data.hourly_rate_kes),
        skills: (data.skills ?? []).join(", "),
        portfolio_url: data.portfolio_url ?? "",
        availability: data.availability ?? "available",
        years_experience: data.years_experience == null ? "" : String(data.years_experience),
      });
    }
  }, [data]);

  const set = <K extends keyof typeof EMPTY_FREELANCER>(key: K, value: (typeof EMPTY_FREELANCER)[K]) =>
    setForm((current) => ({ ...current, [key]: value }));

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFailure(null);
    const nextErrors: typeof errors = {};
    const skills = Array.from(new Set(form.skills.split(",").map((skill) => skill.trim()).filter(Boolean)));
    const rate = form.hourly_rate_kes.trim();
    const years = form.years_experience.trim();
    if (form.headline.trim().length > 120) nextErrors.headline = "Use at most 120 characters.";
    if (form.bio.trim().length > 3000) nextErrors.bio = "Use at most 3,000 characters.";
    if (form.location.trim().length > 120) nextErrors.location = "Use at most 120 characters.";
    if (rate && (!/^\d+$/.test(rate) || Number(rate) > 10_000_000)) nextErrors.hourly_rate_kes = "Enter a whole number of shillings, up to 10,000,000.";
    if (years && (!/^\d+$/.test(years) || Number(years) > 60)) nextErrors.years_experience = "Enter a whole number between 0 and 60.";
    if (skills.length > 30) nextErrors.skills = "List at most 30 skills.";
    else if (skills.some((skill) => skill.length > 60)) nextErrors.skills = "Keep each skill under 60 characters.";
    if (form.portfolio_url.trim().length > 500 || !validUrl(form.portfolio_url)) nextErrors.portfolio_url = "Enter a full web address, starting with https://";
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length) return;
    setSaving(true);
    try {
      await saveMyFreelancerProfile({
        headline: clean(form.headline),
        bio: clean(form.bio),
        location: clean(form.location),
        hourly_rate_kes: rate ? Number(rate) : null,
        skills,
        portfolio_url: clean(form.portfolio_url),
        availability: form.availability,
        years_experience: years ? Number(years) : null,
      });
      toast("Freelancer profile saved.", "success");
    } catch (failed) {
      setFailure(failed instanceof Error ? failed.message : "Your freelancer profile could not be saved.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Freelancer profile</CardTitle>
        <CardDescription>Venus uses this when matching you to project work. It is not shown publicly.</CardDescription>
      </CardHeader>
      <CardContent>
        {loading && !data ? (
          <LoadingBlock label="Loading your freelancer profile" rows={2} />
        ) : error ? (
          <ErrorState error={error} onRetry={reload} />
        ) : (
          <form onSubmit={onSubmit} noValidate className="grid gap-4">
            {failure ? <Alert tone="danger">{failure}</Alert> : null}
            <Field label="Headline" optional hint="For example: Frontend developer, React and TypeScript" error={errors.headline}>
              {({ id, describedBy, invalid }) => (
                <Input id={id} maxLength={120} aria-describedby={describedBy} aria-invalid={invalid} value={form.headline} onChange={(event) => set("headline", event.target.value)} />
              )}
            </Field>
            <Field label="About you" optional error={errors.bio}>
              {({ id, describedBy, invalid }) => (
                <Textarea id={id} rows={5} maxLength={3000} aria-describedby={describedBy} aria-invalid={invalid} value={form.bio} onChange={(event) => set("bio", event.target.value)} />
              )}
            </Field>
            <Field label="Skills" optional hint="Separate skills with commas (up to 30)." error={errors.skills}>
              {({ id, describedBy, invalid }) => (
                <Input id={id} aria-describedby={describedBy} aria-invalid={invalid} value={form.skills} onChange={(event) => set("skills", event.target.value)} />
              )}
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Location" optional error={errors.location}>
                {({ id, describedBy, invalid }) => (
                  <Input id={id} maxLength={120} aria-describedby={describedBy} aria-invalid={invalid} value={form.location} onChange={(event) => set("location", event.target.value)} />
                )}
              </Field>
              <Field label="Availability">
                {({ id, describedBy }) => (
                  <Select id={id} aria-describedby={describedBy} value={form.availability} onChange={(event) => set("availability", event.target.value as FreelancerProfile["availability"])}>
                    {AVAILABILITY.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </Select>
                )}
              </Field>
              <Field label="Hourly rate (KES)" optional error={errors.hourly_rate_kes}>
                {({ id, describedBy, invalid }) => (
                  <Input id={id} inputMode="numeric" aria-describedby={describedBy} aria-invalid={invalid} value={form.hourly_rate_kes} onChange={(event) => set("hourly_rate_kes", event.target.value)} />
                )}
              </Field>
              <Field label="Years of experience" optional error={errors.years_experience}>
                {({ id, describedBy, invalid }) => (
                  <Input id={id} inputMode="numeric" aria-describedby={describedBy} aria-invalid={invalid} value={form.years_experience} onChange={(event) => set("years_experience", event.target.value)} />
                )}
              </Field>
            </div>
            <Field label="Portfolio link" optional error={errors.portfolio_url}>
              {({ id, describedBy, invalid }) => (
                <Input id={id} type="url" inputMode="url" placeholder="https://" maxLength={500} aria-describedby={describedBy} aria-invalid={invalid} value={form.portfolio_url} onChange={(event) => set("portfolio_url", event.target.value)} />
              )}
            </Field>
            <div className="flex justify-end">
              <Button type="submit" loading={saving}>
                Save freelancer profile
              </Button>
            </div>
          </form>
        )}
      </CardContent>
    </Card>
  );
}
