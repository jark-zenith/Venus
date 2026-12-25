import { useMemo, useState, type FormEvent } from "react";
import { Badge, Button, Card, Dialog, EmptyState, ErrorState, Field, IconArrowRight, IconSearch, Input, Select, Skeleton, Textarea, useToast } from "@/components/ui";
import { formatKES } from "@/lib/format";
import { getSupabase } from "@/lib/supabase";
import { useShopProducts, type ShopProduct } from "./data";

interface EnquiryForm { name: string; email: string; phone: string; location: string; message: string; }
const EMPTY_FORM: EnquiryForm = { name: "", email: "", phone: "", location: "", message: "" };

function conditionLabel(condition: ShopProduct["condition"]) {
  if (condition === "new") return "New";
  if (condition === "refurbished") return "Refurbished";
  if (condition === "used") return "Used";
  return "Condition confirmed in quotation";
}

function ProductCard({ product, onEnquire }: { product: ShopProduct; onEnquire: (product: ShopProduct) => void }) {
  const [imageFailed, setImageFailed] = useState(false);
  const showImage = Boolean(product.imageUrl && !imageFailed);
  return (
    <Card className="flex h-full flex-col overflow-hidden">
      {showImage ? (
        <img src={product.imageUrl ?? undefined} alt={product.title} loading="lazy" decoding="async" onError={() => setImageFailed(true)} className="aspect-[4/3] w-full bg-card object-contain p-4" />
      ) : (
        <div className="grid aspect-[4/3] w-full place-content-center gap-2 bg-gradient-to-br from-slate-900 to-blue-950 px-5 text-center text-white">
          <span className="text-[10px] font-bold uppercase tracking-[0.18em] text-blue-200">{product.category}</span>
          <span className="text-sm font-semibold leading-snug">{product.title}</span>
          <span className="text-[10px] text-blue-100/70">Product image pending</span>
        </div>
      )}
      <div className="flex flex-1 flex-col p-5">
        <div className="flex flex-wrap items-center gap-2"><Badge>{product.category}</Badge><span className="text-xs text-mut">{conditionLabel(product.condition)}</span></div>
        <h3 className="mt-3 text-base font-semibold leading-snug text-ink">{product.title}</h3>
        {product.brand || product.model ? <p className="mt-1 text-xs text-mut">{[product.brand, product.model].filter(Boolean).join(" · ")}</p> : null}
        <p className="mt-3 flex-1 text-sm leading-relaxed text-mut">{product.description}</p>
        {product.specifications.length ? <ul className="mt-3 flex flex-wrap gap-1.5">{product.specifications.slice(0, 3).map((spec) => <li key={spec} className="rounded-full bg-card px-2.5 py-1 text-[11px] text-mut">{spec}</li>)}</ul> : null}
        <div className="mt-5 border-t border-line pt-4">
          <p className="text-xs text-mut">{product.priceKes === null ? "Pricing" : "Venus price"}</p>
          <p className="mt-1 text-lg font-semibold text-ink">{product.priceKes === null ? "Request current price" : formatKES(product.priceKes)}</p>
          <p className="mt-1 text-xs text-mut">Delivery quoted separately.</p><p className="mt-1 text-xs text-mut">{product.availabilityNote}</p>
          <Button className="mt-4 w-full" size="sm" onClick={() => onEnquire(product)}>Request a quotation <IconArrowRight size={16} /></Button>
        </div>
      </div>
    </Card>
  );
}

export function ShopProductCatalogue() {
  const { data: products, error, loading, reload } = useShopProducts();
  const toast = useToast();
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("all");
  const [selected, setSelected] = useState<ShopProduct | null>(null);
  const [form, setForm] = useState<EnquiryForm>(EMPTY_FORM);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState("");
  const categories = useMemo(() => [...new Set((products ?? []).map((product) => product.category))].sort(), [products]);
  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return (products ?? []).filter((product) => {
      const matchesCategory = category === "all" || product.category === category;
      const matchesText = !needle || [product.title, product.brand, product.model, product.description, product.category].filter(Boolean).join(" ").toLowerCase().includes(needle);
      return matchesCategory && matchesText;
    });
  }, [products, category, query]);

  const openEnquiry = (product: ShopProduct) => { setForm(EMPTY_FORM); setFormError(""); setSelected(product); };
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!selected || submitting) return;
    setSubmitting(true); setFormError("");
    try {
      const client = await getSupabase();
      const { data: auth } = await client.auth.getUser();
      const { error: insertError } = await client.from("shop_product_enquiries").insert({
        product_id: selected.id, product_title: selected.title, user_id: auth.user?.id ?? null,
        customer_name: form.name.trim(), customer_email: form.email.trim().toLowerCase(),
        customer_phone: form.phone.trim(), delivery_location: form.location.trim() || null,
        message: form.message.trim() || null, status: "new",
      });
      if (insertError) throw insertError;
      setSelected(null); setForm(EMPTY_FORM);
      toast("Your product quotation request has been sent to Venus.", "success");
    } catch {
      setFormError("Your request could not be sent right now. Please check your details and try again.");
    } finally { setSubmitting(false); }
  };

  return (
    <section id="electronics" className="mt-14 scroll-mt-24" aria-labelledby="electronics-heading">
      <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-mut">Venus Shop</p>
          <h2 id="electronics-heading" className="mt-2 text-xl font-semibold tracking-tight text-ink sm:text-2xl">Electronics and technology products</h2>
          <p className="mt-2 max-w-2xl text-sm leading-relaxed text-mut">Browse products and request a quotation. Prices are published after comparing three similar Kenyan retail listings and adding the 5% Venus upkeep markup. Delivery is quoted separately.</p>
        </div>
        <div className="flex flex-col gap-2 sm:flex-row">
          <div className="relative sm:w-60"><IconSearch size={17} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-mut" /><Input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search products" aria-label="Search products" className="pl-9" /></div>
          <Select value={category} onChange={(event) => setCategory(event.target.value)} aria-label="Filter products by category" className="sm:w-52">
            <option value="all">All categories</option>{categories.map((name) => <option key={name} value={name}>{name}</option>)}
          </Select>
        </div>
      </div>
      {error && !products ? <ErrorState error={error} onRetry={reload} /> : loading && !products ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4" aria-busy="true">{Array.from({ length: 8 }, (_, index) => <Skeleton key={index} className="h-96 rounded-2xl" />)}</div>
      ) : !products?.length ? <EmptyState title="No electronics are listed yet">Please contact Venus for a product quotation.</EmptyState> :
        filtered.length ? <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">{filtered.map((product) => <li key={product.id}><ProductCard product={product} onEnquire={openEnquiry} /></li>)}</ul> :
          <EmptyState title="No products match your search">Try another name or category.</EmptyState>}

      <Dialog open={Boolean(selected)} onClose={() => setSelected(null)}
        title={selected ? `Request a quotation: ${selected.title}` : "Request a product quotation"}
        description="Send your contact details and Venus will confirm the current price, condition, supplier availability and delivery separately. No payment is taken here."
        footer={<Button variant="secondary" onClick={() => setSelected(null)} disabled={submitting}>Close</Button>}>
        {selected ? <form id="shop-product-enquiry" onSubmit={submit} className="grid gap-4">
          <Field label="Your name">{({ id, describedBy }) => <Input id={id} aria-describedby={describedBy} autoComplete="name" value={form.name} onChange={(event) => setForm((current) => ({ ...current, name: event.target.value }))} required maxLength={120} />}</Field>
          <Field label="Email address">{({ id, describedBy }) => <Input id={id} aria-describedby={describedBy} type="email" autoComplete="email" value={form.email} onChange={(event) => setForm((current) => ({ ...current, email: event.target.value }))} required maxLength={254} />}</Field>
          <Field label="Phone number">{({ id, describedBy }) => <Input id={id} aria-describedby={describedBy} type="tel" autoComplete="tel" value={form.phone} onChange={(event) => setForm((current) => ({ ...current, phone: event.target.value }))} required maxLength={24} />}</Field>
          <Field label="Delivery location" optional>{({ id, describedBy }) => <Input id={id} aria-describedby={describedBy} placeholder="Town or county" value={form.location} onChange={(event) => setForm((current) => ({ ...current, location: event.target.value }))} maxLength={160} />}</Field>
          <Field label="Additional details" optional>{({ id, describedBy }) => <Textarea id={id} aria-describedby={describedBy} rows={3} value={form.message} onChange={(event) => setForm((current) => ({ ...current, message: event.target.value }))} maxLength={1200} placeholder="Preferred model, colour, quantity or questions." />}</Field>
          {formError ? <p role="alert" className="text-sm text-er">{formError}</p> : null}
          <Button type="submit" disabled={submitting}>{submitting ? "Sending…" : "Send quotation request"}</Button>
        </form> : null}
      </Dialog>
    </section>
  );
}
