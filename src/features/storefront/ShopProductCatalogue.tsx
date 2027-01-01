import { useMemo, useState, type FormEvent } from "react";
import { Alert, Badge, Button, Card, Dialog, EmptyState, ErrorState, Field, IconArrowRight, IconSearch, Input, Select, Skeleton, Textarea, useToast } from "@/components/ui";
import { formatKES } from "@/lib/format";
import { getSupabase } from "@/lib/supabase";
import { addProductToCart, addProductQuote } from "@/lib/product-cart";
import { useShopProducts, type ShopProduct } from "./data";

interface EnquiryForm { name: string; email: string; phone: string; location: string; message: string; }
const EMPTY_FORM: EnquiryForm = { name: "", email: "", phone: "", location: "", message: "" };

function conditionLabel(condition: ShopProduct["condition"]) {
  if (condition === "new") return "New";
  if (condition === "refurbished") return "Refurbished";
  if (condition === "used") return "Used";
  return "Condition confirmed before dispatch";
}

function ProductCard({ product, onEnquire, onBuy, onAdd }: { product: ShopProduct; onEnquire: (product: ShopProduct) => void; onBuy: (product: ShopProduct) => void; onAdd: (product: ShopProduct) => void }) {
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
        {product.specifications.length ? <ul className="mt-3 flex flex-wrap gap-1.5">{product.specifications.slice(0, 3).map((spec) => <li key={spec} className="rounded-full bg-card px-2.5 py-1 text-[11px] text-mut">{spec}</li>)}</ul> : null}
        <div className="mt-5 border-t border-line pt-4">
          <p className="text-xs text-mut">Price</p>
          <p className="mt-1 text-lg font-semibold text-ink">{product.priceKes === null ? "Request current price" : formatKES(product.priceKes)}</p>
          <p className="mt-1 text-xs text-mut">Delivery quoted separately.</p>
          <Button className="mt-4 w-full" size="sm" disabled={product.priceKes === null || product.condition === "confirm"} onClick={() => onBuy(product)}>
            {product.priceKes === null ? "Buy · price pending" : product.condition === "confirm" ? "Buy · condition confirmation pending" : "Buy with M-Pesa"}
          </Button>
          <Button className="mt-2 w-full" size="sm" variant="secondary" disabled={product.priceKes === null || product.condition === "confirm"} onClick={() => onAdd(product)}>Add to cart</Button>
          <Button className="mt-2 w-full" size="sm" variant="ghost" onClick={() => onEnquire(product)}>Request a quotation <IconArrowRight size={16} /></Button>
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
  const [buyProduct, setBuyProduct] = useState<ShopProduct | null>(null);
  const [buyForm, setBuyForm] = useState({ name: "", email: "", phone: "", location: "", quantity: 1 });
  const [buySubmitting, setBuySubmitting] = useState(false);
  const [buyPending, setBuyPending] = useState(false);
  const [buyCompleted, setBuyCompleted] = useState(false);
  const [buyReference, setBuyReference] = useState("");
  const [buyError, setBuyError] = useState("");
  const [buyMessage, setBuyMessage] = useState("");
  const categories = useMemo(() => [...new Set((products ?? []).map((product) => product.category))].sort(), [products]);
  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return (products ?? []).filter((product) => {
      const matchesCategory = category === "all" || product.category === category;
      const matchesText = !needle || [product.title, product.brand, product.model, product.category].filter(Boolean).join(" ").toLowerCase().includes(needle);
      return matchesCategory && matchesText;
    });
  }, [products, category, query]);

  const openEnquiry = (product: ShopProduct) => {
    const added = addProductQuote(product);
    toast(added ? `${product.title} added to your quotation requests.` : "Your quotation list is full.", added ? "success" : "error");
  };
  const addToCart = (product: ShopProduct) => {
    const added = addProductToCart(product);
    toast(added ? `${product.title} added to your device cart.` : "This product cannot be added to the cart or the cart is full.", added ? "success" : "error");
  };
  const openBuy = (product: ShopProduct) => {
    setBuyProduct(product); setBuyForm({ name: "", email: "", phone: "", location: "", quantity: 1 });
    setBuyError(""); setBuyMessage(""); setBuyReference(""); setBuyPending(false); setBuyCompleted(false);
  };
  const checkBuyStatus = async () => {
    if (!buyReference) return;
    setBuySubmitting(true); setBuyError("");
    try {
      const client = await getSupabase();
      const { data, error: verifyError } = await client.functions.invoke("shop-product-verify", { body: { reference: buyReference } });
      if (verifyError) throw verifyError;
      if (data?.status === "paid") {
        setBuyPending(false); setBuyCompleted(true);
        setBuyMessage("M-Pesa payment confirmed. Your order is awaiting stock confirmation. Delivery is quoted separately.");
        toast("Electronics Shop payment confirmed.", "success");
      } else if (data?.status === "failed") {
        setBuyPending(false); setBuyError("M-Pesa did not confirm this payment. You can start a new attempt.");
      } else if (data?.status === "review_required") {
        setBuyPending(false); setBuyError("This payment needs manual reconciliation. Contact Venus before paying again.");
      } else if (data?.status === "awaiting_confirmation") {
        setBuyPending(true); setBuyMessage("We've received your M-Pesa payment and are confirming it. No need to pay again.");
      } else {
        setBuyPending(true); setBuyMessage("Waiting for Safaricom confirmation. Do not start another payment while this request is pending.");
      }
    } catch (cause) {
      setBuyError(cause instanceof Error ? cause.message : "Could not check payment status.");
    } finally { setBuySubmitting(false); }
  };
  const submitBuy = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!buyProduct || buySubmitting || buyPending) return;
    setBuySubmitting(true); setBuyError(""); setBuyMessage("Preparing your M-Pesa prompt…");
    try {
      const client = await getSupabase();
      const { data: auth } = await client.auth.getUser();
      if (!auth.user || auth.user.is_anonymous) throw new Error("Sign in to your Venus account before buying. You can still request a quotation without signing in.");
      const { data, error: checkoutError } = await client.functions.invoke("shop-product-checkout", {
        body: { product_id: buyProduct.id, customer_name: buyForm.name.trim(), customer_email: buyForm.email.trim().toLowerCase(),
          customer_phone: buyForm.phone.trim(), delivery_location: buyForm.location.trim(), quantity: buyForm.quantity },
      });
      if (checkoutError) throw checkoutError;
      if (data?.error) throw new Error(data.message || data.error);
      if ((data?.status !== "pending" && data?.status !== "awaiting_confirmation") || !data.reference) throw new Error("Safaricom did not return a valid M-Pesa request.");
      setBuyReference(data.reference); setBuyPending(true);
      setBuyMessage(data.status === "awaiting_confirmation"
        ? "We've received your M-Pesa payment and are confirming it. No need to pay again."
        : (data.message || "M-Pesa prompt sent. Enter your PIN on your phone."));
      for (let attempt = 0; attempt < 30; attempt++) {
        await new Promise((resolve) => window.setTimeout(resolve, 3000));
        const { data: status, error: verifyError } = await client.functions.invoke("shop-product-verify", { body: { reference: data.reference } });
        if (verifyError) throw verifyError;
        if (status?.status === "paid") {
          setBuyPending(false); setBuyCompleted(true); setBuyMessage("M-Pesa payment confirmed. Your order is awaiting stock confirmation. Delivery is quoted separately.");
          toast("Electronics Shop payment confirmed.", "success"); return;
        }
        if (status?.status === "failed") { setBuyPending(false); setBuyError("M-Pesa did not confirm this payment. You can start a new attempt."); return; }
        if (status?.status === "review_required") { setBuyPending(false); setBuyError("This payment needs manual reconciliation. Contact Venus before paying again."); return; }
        if (status?.status === "awaiting_confirmation") {
          setBuyMessage("We've received your M-Pesa payment and are confirming it. No need to pay again.");
        }
      }
      setBuyMessage((current) => current === "We've received your M-Pesa payment and are confirming it. No need to pay again."
        ? current
        : "The STK prompt was sent, but confirmation has not arrived yet. Check your phone and use Check payment status. Do not pay again while pending.");
    } catch (cause) {
      setBuyError(cause instanceof Error ? cause.message : "Could not start the M-Pesa payment.");
      setBuyPending(false);
    } finally { setBuySubmitting(false); }
  };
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
          <p className="mt-2 max-w-2xl text-sm leading-relaxed text-mut">Browse the catalogue and request a quotation, or buy eligible products with M-Pesa. Provisional prices use the latest recorded Kenyan retail reference plus 5% Venus upkeep. Stock and product condition are confirmed before dispatch; delivery is quoted separately.</p>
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
        filtered.length ? <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">{filtered.map((product) => <li key={product.id}><ProductCard product={product} onEnquire={openEnquiry} onBuy={openBuy} onAdd={addToCart} /></li>)}</ul> :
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

      <Dialog open={Boolean(buyProduct)} onClose={() => setBuyProduct(null)}
        title={buyProduct ? `Buy: ${buyProduct.title}` : "Buy product"}
        description="Pay the published product price using M-Pesa. Venus confirms stock before dispatch; delivery is quoted and charged separately."
        footer={<Button variant="secondary" onClick={() => setBuyProduct(null)} disabled={buySubmitting}>Close</Button>}>
        {buyProduct ? <form onSubmit={submitBuy} className="grid gap-4">
          <div className="rounded-xl border border-line bg-card p-3">
            <p className="text-sm font-semibold text-ink">{formatKES((buyProduct.priceKes ?? 0) * buyForm.quantity)}</p>
            <p className="mt-1 text-xs text-mut">{formatKES(buyProduct.priceKes ?? 0)} per item · Delivery quoted separately.</p>
          </div>
          <Field label="Your name">{({ id, describedBy }) => <Input id={id} aria-describedby={describedBy} autoComplete="name" value={buyForm.name} onChange={(event) => setBuyForm((current) => ({ ...current, name: event.target.value }))} required maxLength={120} />}</Field>
          <Field label="Email address">{({ id, describedBy }) => <Input id={id} aria-describedby={describedBy} type="email" autoComplete="email" value={buyForm.email} onChange={(event) => setBuyForm((current) => ({ ...current, email: event.target.value }))} required maxLength={254} />}</Field>
          <Field label="M-Pesa phone number">{({ id, describedBy }) => <Input id={id} aria-describedby={describedBy} type="tel" autoComplete="tel" placeholder="0712345678" value={buyForm.phone} onChange={(event) => setBuyForm((current) => ({ ...current, phone: event.target.value }))} required maxLength={24} />}</Field>
          <Field label="Delivery location" optional>{({ id, describedBy }) => <Input id={id} aria-describedby={describedBy} placeholder="Town or county" value={buyForm.location} onChange={(event) => setBuyForm((current) => ({ ...current, location: event.target.value }))} maxLength={160} />}</Field>
          <Field label="Quantity">{({ id, describedBy }) => <Input id={id} aria-describedby={describedBy} type="number" min={1} max={10} step={1} value={String(buyForm.quantity)} onChange={(event) => setBuyForm((current) => ({ ...current, quantity: Math.max(1, Math.min(10, Number(event.target.value) || 1)) }))} required />}</Field>
          {buyMessage ? <p role="status" className="text-sm text-mut">{buyMessage}</p> : null}
          {buyError ? <p role="alert" className="text-sm text-er">{buyError}</p> : null}
          {buyCompleted ? <Alert tone="success">Payment confirmed. Venus will confirm stock and contact you about delivery.</Alert> :
            buyPending ? <Button type="button" variant="secondary" onClick={() => void checkBuyStatus()} loading={buySubmitting}>Check payment status</Button> :
            <Button type="submit" disabled={buySubmitting}>{buySubmitting ? "Preparing M-Pesa…" : "Send M-Pesa prompt"}</Button>}
        </form> : null}
      </Dialog>
    </section>
  );
}
