import { useState, type FormEvent } from "react";
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  Checkbox,
  Dialog,
  EmptyState,
  ErrorState,
  Field,
  IconList,
  IconPlus,
  IconRefresh,
  IconTrash,
  Input,
  LoadingBlock,
  PageHeader,
  Segmented,
  Select,
  Textarea,
  useToast,
} from "@/components/ui";
import { saveCatalogueEntry, type CatalogueEntryInput } from "@/lib/admin-api";
import { fetchCatalogueForEditing, type Service } from "@/lib/catalog";
import { formatPrice } from "@/lib/format";
import { useAsync } from "@/lib/useAsync";
import { RequirePermission } from "../shared/access";

type Visibility = "all" | "active" | "hidden";

const VISIBILITY: ReadonlyArray<{ value: Visibility; label: string }> = [
  { value: "all", label: "All" },
  { value: "active", label: "On sale" },
  { value: "hidden", label: "Hidden" },
];

const KEY_PATTERN = /^[a-z0-9-]{2,60}$/;
const MAX_PACKAGES = 6;

interface PackageDraft {
  name: string;
  price: string;
  description: string;
}

interface Draft {
  id?: string;
  key: string;
  title: string;
  description: string;
  category: string;
  icon: string;
  billing: "one_time" | "monthly";
  sortOrder: string;
  active: boolean;
  packages: PackageDraft[];
  reason: string;
}

function toDraft(service: Service | null, nextSort: number): Draft {
  if (!service) {
    return {
      key: "",
      title: "",
      description: "",
      category: "",
      icon: "💡",
      billing: "one_time",
      sortOrder: String(nextSort),
      active: false,
      packages: [{ name: "Core", price: "", description: "" }],
      reason: "",
    };
  }
  return {
    id: service.id,
    key: service.key,
    title: service.title,
    description: service.description,
    category: service.category,
    icon: service.icon,
    billing: service.billingCadence,
    sortOrder: String(service.sortOrder),
    active: service.isActive,
    packages: service.packages.map((item) => ({ name: item.name, price: String(item.priceKes), description: item.description })),
    reason: "",
  };
}

/** Mirrors the checks in save_service_catalog_entry so mistakes show before saving. */
function validate(draft: Draft): { errors: Record<string, string>; entry?: CatalogueEntryInput } {
  const errors: Record<string, string> = {};
  const title = draft.title.trim();
  const description = draft.description.trim();
  const category = draft.category.trim();
  const icon = draft.icon.trim();
  const sort = Number(draft.sortOrder);
  if (!draft.id && (!KEY_PATTERN.test(draft.key.trim()) || draft.key.trim() === "other")) errors.key = "Use 2 to 60 lowercase letters, numbers or hyphens (not \"other\").";
  if (title.length < 2 || title.length > 120) errors.title = "The title must be 2 to 120 characters.";
  if (description.length < 10 || description.length > 600) errors.description = "The description must be 10 to 600 characters.";
  if (category.length < 2 || category.length > 60) errors.category = "The category must be 2 to 60 characters.";
  if (icon.length < 1 || icon.length > 8) errors.icon = "Use one emoji.";
  if (!Number.isInteger(sort) || sort < -100000 || sort > 100000) errors.sortOrder = "Use a whole number.";
  const names = new Set<string>();
  draft.packages.forEach((item, index) => {
    const name = item.name.trim();
    const price = Number(item.price);
    if (name.length < 1 || name.length > 40) errors[`package-${index}-name`] = "Name up to 40 characters.";
    else if (names.has(name.toLowerCase())) errors[`package-${index}-name`] = "Package names must be unique.";
    names.add(name.toLowerCase());
    if (item.price.trim() === "" || !Number.isInteger(price) || price < 0 || price > 100_000_000) errors[`package-${index}-price`] = "Whole shillings, 0 to 100,000,000.";
    if (item.description.trim().length > 160) errors[`package-${index}-description`] = "Up to 160 characters.";
  });
  if (draft.active && draft.packages.length === 0) errors.packages = "Add at least one package before putting a service on sale.";
  const reason = draft.reason.trim();
  if (reason.length < 5 || reason.length > 300) errors.reason = "Give a reason of 5 to 300 characters. It is stored in the audit log.";
  if (Object.keys(errors).length) return { errors };
  return {
    errors,
    entry: {
      ...(draft.id ? { id: draft.id } : { service_key: draft.key.trim() }),
      title,
      description,
      category,
      icon,
      billing_period: draft.billing,
      packages: draft.packages.map((item) => ({ name: item.name.trim(), price_kes: Number(item.price), description: item.description.trim() })),
      sort_order: sort,
      is_active: draft.active,
    },
  };
}

export default function CataloguePage() {
  return (
    <RequirePermission anyOf={["catalogue.manage"]}>
      <Catalogue />
    </RequirePermission>
  );
}

function Catalogue() {
  const state = useAsync(fetchCatalogueForEditing, []);
  const [visibility, setVisibility] = useState<Visibility>("all");
  const [editing, setEditing] = useState<Draft | null>(null);
  const services = state.data ?? [];
  const rows = services.filter((service) => (visibility === "all" ? true : visibility === "active" ? service.isActive : !service.isActive));
  const nextSort = services.reduce((max, service) => Math.max(max, service.sortOrder), 0) + 10;

  return (
    <div className="grid gap-6">
      <PageHeader
        eyebrow="SaaS workspace"
        title="Service catalogue"
        description="The services, packages and prices shown on the public storefront. Every change needs a reason and is recorded in the audit log with the previous values."
        actions={
          <>
            <Button variant="secondary" size="sm" loading={state.loading} onClick={state.reload}>
              <IconRefresh size={16} />
              Refresh
            </Button>
            <Button size="sm" onClick={() => setEditing(toDraft(null, nextSort))}>
              <IconPlus size={16} />
              New service
            </Button>
          </>
        }
      />

      <Alert tone="info">
        Prices here are indicative package prices. Customers always receive an approved quotation before paying, and quotations already issued keep their own amounts.
      </Alert>

      {state.error ? (
        <ErrorState error={state.error} onRetry={state.reload} />
      ) : !state.data ? (
        <LoadingBlock label="Loading the catalogue" rows={4} />
      ) : services.length === 0 ? (
        <EmptyState icon={<IconList size={22} />} title="The catalogue is empty" action={<Button onClick={() => setEditing(toDraft(null, nextSort))}>Add the first service</Button>}>
          Services you add stay hidden until you put them on sale.
        </EmptyState>
      ) : (
        <>
          <Segmented label="Filter by visibility" value={visibility} options={VISIBILITY} onChange={setVisibility} />
          {rows.length === 0 ? (
            <p className="text-sm text-mut">No services match this filter.</p>
          ) : (
            <div className="grid gap-4 lg:grid-cols-2">
              {rows.map((service) => (
                <Card key={service.id}>
                  <CardContent className="grid gap-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-base font-semibold text-ink">
                          <span aria-hidden="true" className="mr-2">
                            {service.icon}
                          </span>
                          {service.title}
                        </p>
                        <p className="mt-0.5 text-xs text-mut">
                          {service.category} · <span className="font-mono">{service.key}</span> · order {service.sortOrder}
                        </p>
                      </div>
                      <div className="flex shrink-0 flex-wrap justify-end gap-1.5">
                        {service.isActive ? <Badge tone="success">On sale</Badge> : <Badge>Hidden</Badge>}
                        {service.billingCadence === "monthly" ? <Badge tone="accent">Monthly</Badge> : null}
                      </div>
                    </div>
                    <p className="text-sm leading-relaxed text-mut">{service.description}</p>
                    {service.packages.length ? (
                      <ul className="grid gap-1.5 sm:grid-cols-3">
                        {service.packages.map((item) => (
                          <li key={item.name} className="rounded-xl border border-line px-3 py-2">
                            <p className="text-xs text-mut">{item.name}</p>
                            <p className="text-sm font-semibold text-ink">{formatPrice(item.priceKes, service.billingCadence)}</p>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="text-sm text-wn">No packages yet.</p>
                    )}
                    <div>
                      <Button variant="secondary" size="sm" onClick={() => setEditing(toDraft(service, nextSort))}>
                        Edit
                      </Button>
                    </div>
                  </CardContent>
                </Card>
              ))}
            </div>
          )}
        </>
      )}

      {editing ? <EditorDialog initial={editing} onClose={() => setEditing(null)} onSaved={state.reload} /> : null}
    </div>
  );
}

function EditorDialog({ initial, onClose, onSaved }: { initial: Draft; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const [draft, setDraft] = useState<Draft>(initial);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const isNew = !draft.id;

  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => setDraft((current) => ({ ...current, [key]: value }));
  const setPackage = (index: number, patch: Partial<PackageDraft>) =>
    setDraft((current) => ({ ...current, packages: current.packages.map((item, position) => (position === index ? { ...item, ...patch } : item)) }));

  const submit = async (event?: FormEvent) => {
    event?.preventDefault();
    const result = validate(draft);
    setErrors(result.errors);
    setFailure(null);
    if (!result.entry) return;
    setSaving(true);
    try {
      await saveCatalogueEntry(result.entry, draft.reason);
      toast(isNew ? "Service added." : "Service updated.", "success");
      onSaved();
      onClose();
    } catch (cause) {
      setFailure(cause instanceof Error ? cause.message : "The service could not be saved.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog
      open
      onClose={onClose}
      title={isNew ? "New service" : `Edit ${initial.title}`}
      description="Changes go live on the storefront as soon as they are saved."
      className="w-[min(760px,calc(100%-32px))]"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button loading={saving} onClick={() => void submit()}>
            Save changes
          </Button>
        </>
      }
    >
      <form onSubmit={submit} className="grid gap-4" noValidate>
        <div className="grid gap-4 sm:grid-cols-[1fr_6rem]">
          <Field label="Title" error={errors.title}>
            {({ id, describedBy, invalid }) => <Input id={id} value={draft.title} maxLength={120} onChange={(event) => set("title", event.target.value)} aria-describedby={describedBy} aria-invalid={invalid} />}
          </Field>
          <Field label="Icon" error={errors.icon}>
            {({ id, describedBy, invalid }) => <Input id={id} value={draft.icon} maxLength={8} onChange={(event) => set("icon", event.target.value)} aria-describedby={describedBy} aria-invalid={invalid} />}
          </Field>
        </div>
        {isNew ? (
          <Field label="Service key" hint="Used in links and orders, for example web-design. It cannot be changed later." error={errors.key}>
            {({ id, describedBy, invalid }) => (
              <Input id={id} value={draft.key} maxLength={60} onChange={(event) => set("key", event.target.value.toLowerCase())} aria-describedby={describedBy} aria-invalid={invalid} />
            )}
          </Field>
        ) : null}
        <Field label="Description" hint={`${draft.description.trim().length}/600 characters`} error={errors.description}>
          {({ id, describedBy, invalid }) => (
            <Textarea id={id} rows={3} value={draft.description} maxLength={600} onChange={(event) => set("description", event.target.value)} aria-describedby={describedBy} aria-invalid={invalid} />
          )}
        </Field>
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Category" error={errors.category}>
            {({ id, describedBy, invalid }) => <Input id={id} value={draft.category} maxLength={60} onChange={(event) => set("category", event.target.value)} aria-describedby={describedBy} aria-invalid={invalid} />}
          </Field>
          <Field label="Billing">
            {({ id }) => (
              <Select id={id} value={draft.billing} onChange={(event) => set("billing", event.target.value as Draft["billing"])}>
                <option value="one_time">One-time</option>
                <option value="monthly">Monthly</option>
              </Select>
            )}
          </Field>
          <Field label="Sort order" hint="Lower numbers show first" error={errors.sortOrder}>
            {({ id, describedBy, invalid }) => (
              <Input id={id} inputMode="numeric" value={draft.sortOrder} onChange={(event) => set("sortOrder", event.target.value)} aria-describedby={describedBy} aria-invalid={invalid} />
            )}
          </Field>
        </div>

        <fieldset className="grid gap-3 rounded-xl border border-line p-4">
          <legend className="px-1 text-sm font-semibold text-ink">Packages</legend>
          {draft.packages.map((item, index) => (
            <div key={index} className="grid gap-3 border-b border-line pb-3 last:border-b-0 last:pb-0 sm:grid-cols-[1fr_9rem_auto]">
              <Field label={`Package ${index + 1} name`} error={errors[`package-${index}-name`]}>
                {({ id, describedBy, invalid }) => (
                  <Input id={id} value={item.name} maxLength={40} onChange={(event) => setPackage(index, { name: event.target.value })} aria-describedby={describedBy} aria-invalid={invalid} />
                )}
              </Field>
              <Field label={`Price (KES${draft.billing === "monthly" ? " per month" : ""})`} error={errors[`package-${index}-price`]}>
                {({ id, describedBy, invalid }) => (
                  <Input id={id} inputMode="numeric" value={item.price} onChange={(event) => setPackage(index, { price: event.target.value.replace(/[^0-9]/g, "") })} aria-describedby={describedBy} aria-invalid={invalid} />
                )}
              </Field>
              <div className="flex items-end">
                <Button
                  variant="ghost"
                  size="sm"
                  aria-label={`Remove package ${index + 1}`}
                  onClick={() => setDraft((current) => ({ ...current, packages: current.packages.filter((_, position) => position !== index) }))}
                >
                  <IconTrash size={16} />
                </Button>
              </div>
              <Field label="What it includes" optional error={errors[`package-${index}-description`]} className="sm:col-span-3">
                {({ id, describedBy, invalid }) => (
                  <Input id={id} value={item.description} maxLength={160} onChange={(event) => setPackage(index, { description: event.target.value })} aria-describedby={describedBy} aria-invalid={invalid} />
                )}
              </Field>
            </div>
          ))}
          {errors.packages ? <p className="text-sm text-er">{errors.packages}</p> : null}
          {draft.packages.length < MAX_PACKAGES ? (
            <div>
              <Button variant="secondary" size="sm" onClick={() => set("packages", [...draft.packages, { name: "", price: "", description: "" }])}>
                <IconPlus size={16} />
                Add package
              </Button>
            </div>
          ) : (
            <p className="text-xs text-mut">A service can have up to {MAX_PACKAGES} packages.</p>
          )}
        </fieldset>

        <Checkbox label="On sale: show this service on the public storefront" checked={draft.active} onChange={(event) => set("active", event.target.checked)} />

        <Field label="Reason for this change" hint="Required. Stored in the audit log with the old and new values." error={errors.reason}>
          {({ id, describedBy, invalid }) => (
            <Input id={id} value={draft.reason} maxLength={300} onChange={(event) => set("reason", event.target.value)} aria-describedby={describedBy} aria-invalid={invalid} />
          )}
        </Field>
        {failure ? <Alert tone="danger">{failure}</Alert> : null}
        <button type="submit" hidden aria-hidden="true" tabIndex={-1} />
      </form>
    </Dialog>
  );
}
