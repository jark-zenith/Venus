import { useMemo, useState, type FormEvent } from "react";
import { Badge, Button, Card, Field, Input, useToast } from "@/components/ui";
import { formatKES } from "@/lib/format";
import { getSupabase } from "@/lib/supabase";
import {
  clearProductPurchaseCart, clearProductQuoteCart, removeProductFromCart, removeProductQuote,
  setProductQuantity, useProductCart,
} from "@/lib/product-cart";

export function DeviceCartPanel() {
  const { purchaseItems, quoteItems } = useProductCart();
  const toast = useToast();
  const [contact, setContact] = useState({ name: "", email: "", phone: "", location: "" });
  const [quoteContact, setQuoteContact] = useState({ name: "", email: "", phone: "", location: "" });
  const [busy, setBusy] = useState(false);
  const [quoteBusy, setQuoteBusy] = useState(false);
  const [reference, setReference] = useState("");
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [quoteMessage, setQuoteMessage] = useState("");
  const total = useMemo(() => purchaseItems.reduce((sum, item) => sum + item.priceKes * item.quantity, 0), [purchaseItems]);
  const totalQuantity = useMemo(() => purchaseItems.reduce((sum, item) => sum + item.quantity, 0), [purchaseItems]);
  if (!purchaseItems.length && !quoteItems.length) return null;

  const checkPayment = async () => {
    if (!reference || busy) return;
    setBusy(true); setError("");
    try {
      const client = await getSupabase();
      const { data, error: verifyError } = await client.functions.invoke("shop-product-verify", { body: { reference } });
      if (verifyError) throw verifyError;
      if (data?.status === "paid") {
        clearProductPurchaseCart(); setReference("");
        setStatus("M-Pesa payment confirmed. Your device order is awaiting stock confirmation. Venus will contact you about delivery.");
      } else if (data?.status === "failed" || data?.status === "review_required") {
        setError(data?.message || "The payment needs attention. Contact Venus before trying again.");
      } else if (data?.status === "awaiting_confirmation") {
        setStatus("We've received your M-Pesa payment and are confirming it. No need to pay again.");
      } else setStatus("Waiting for Safaricom confirmation. Do not start another payment while this request is pending.");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not check payment status."); }
    finally { setBusy(false); }
  };
  const submitCheckout = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy || reference || !purchaseItems.length) return;
    setBusy(true); setError(""); setStatus("Preparing one M-Pesa prompt for your device order…");
    try {
      const client = await getSupabase();
      const { data: auth } = await client.auth.getUser();
      if (!auth.user || auth.user.is_anonymous) throw new Error("Sign in to your Venus account before paying. You can still request a quotation below.");
      const { data, error: checkoutError } = await client.functions.invoke("shop-product-checkout", {
        body: { items: purchaseItems.map((item) => ({ product_id: item.id, quantity: item.quantity })),
          customer_name: contact.name.trim(), customer_email: contact.email.trim().toLowerCase(),
          customer_phone: contact.phone.trim(), delivery_location: contact.location.trim(), expected_total_kes: total },
      });
      if (checkoutError) throw checkoutError;
      if (data?.error) throw new Error(data.message || data.error);
      if (data?.status === "paid") { clearProductPurchaseCart(); setStatus("Payment was already confirmed. Venus will contact you about delivery."); return; }
      if ((data?.status !== "pending" && data?.status !== "awaiting_confirmation") || !data.reference) throw new Error("Safaricom did not return a valid M-Pesa request.");
      setReference(data.reference); setStatus(data.status === "awaiting_confirmation"
        ? "We've received your M-Pesa payment and are confirming it. No need to pay again."
        : (data.message || "One M-Pesa prompt was sent. Enter your PIN on your phone, then check payment status."));
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not start the M-Pesa payment."); }
    finally { setBusy(false); }
  };
  const submitQuotes = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (quoteBusy || !quoteItems.length) return;
    setQuoteBusy(true); setQuoteMessage("");
    try {
      const client = await getSupabase();
      const { data: auth } = await client.auth.getUser();
      const rows = quoteItems.map((item) => ({ product_id: item.id, product_title: item.title, user_id: auth.user?.id ?? null,
        customer_name: quoteContact.name.trim(), customer_email: quoteContact.email.trim().toLowerCase(),
        customer_phone: quoteContact.phone.trim(), delivery_location: quoteContact.location.trim() || null,
        message: "Quotation request submitted from the Venus cart.", status: "new" }));
      const { error: insertError } = await client.from("shop_product_enquiries").insert(rows);
      if (insertError) throw insertError;
      clearProductQuoteCart();
      setQuoteMessage("Your device quotation requests have been sent to Venus. No payment was taken.");
      toast("Quotation requests sent to Venus.", "success");
    } catch (cause) { setQuoteMessage(cause instanceof Error ? cause.message : "The quotation requests could not be sent. Please try again."); }
    finally { setQuoteBusy(false); }
  };

  return (
    <section className="mt-8 grid gap-6" aria-labelledby="device-cart-heading">
      <div><p className="text-xs font-semibold uppercase tracking-[0.14em] text-mut">Venus Shop</p><h2 id="device-cart-heading" className="mt-1 text-xl font-semibold text-ink">Products and device cart</h2><p className="mt-1 text-sm text-mut">Device purchases and quotation requests are kept separate. Delivery is quoted separately.</p></div>
      {purchaseItems.length ? <Card className="p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="text-lg font-semibold text-ink">Device purchases</h3><Badge>{purchaseItems.length} products</Badge></div>
        <ul className="mt-4 grid gap-3">{purchaseItems.map((item) => <li key={item.id} className="flex flex-wrap items-center gap-3 border-b border-line pb-3 last:border-0">
          {item.imageUrl ? <img src={item.imageUrl} alt="" loading="lazy" decoding="async" className="size-16 rounded-lg bg-card object-contain" /> : null}
          <div className="min-w-0 flex-1"><p className="font-semibold text-ink">{item.title}</p><p className="text-xs text-mut">{item.condition} · {formatKES(item.priceKes)} each</p></div>
          <div className="flex items-center gap-1"><Button size="sm" variant="secondary" aria-label={`Decrease ${item.title} quantity`} onClick={() => item.quantity === 1 ? removeProductFromCart(item.id) : setProductQuantity(item.id, item.quantity - 1)}>−</Button><span className="min-w-7 text-center text-sm tabular-nums">{item.quantity}</span><Button size="sm" variant="secondary" aria-label={`Increase ${item.title} quantity`} disabled={totalQuantity >= 10} onClick={() => setProductQuantity(item.id, item.quantity + 1)}>+</Button><Button size="sm" variant="ghost" onClick={() => removeProductFromCart(item.id)}>Remove</Button></div>
          <p className="w-full text-right text-sm font-semibold text-ink sm:w-auto">{formatKES(item.priceKes * item.quantity)}</p>
        </li>)}</ul>
        <div className="mt-4 flex items-center justify-between border-t border-line pt-4"><span className="text-sm text-mut">Device total · {totalQuantity}/10 units · delivery excluded</span><strong className="text-lg text-ink">{formatKES(total)}</strong></div>
        <form onSubmit={submitCheckout} className="mt-5 grid gap-3 sm:grid-cols-2">
          <Field label="Your name">{({ id }) => <Input id={id} autoComplete="name" value={contact.name} onChange={(event) => setContact((v) => ({ ...v, name: event.target.value }))} required maxLength={120} />}</Field>
          <Field label="Email address">{({ id }) => <Input id={id} type="email" autoComplete="email" value={contact.email} onChange={(event) => setContact((v) => ({ ...v, email: event.target.value }))} required maxLength={254} />}</Field>
          <Field label="M-Pesa phone number">{({ id }) => <Input id={id} type="tel" autoComplete="tel" placeholder="0712345678" value={contact.phone} onChange={(event) => setContact((v) => ({ ...v, phone: event.target.value }))} required maxLength={24} />}</Field>
          <Field label="Delivery location" optional>{({ id }) => <Input id={id} placeholder="Town or county" value={contact.location} onChange={(event) => setContact((v) => ({ ...v, location: event.target.value }))} maxLength={160} />}</Field>
          {status ? <p role="status" className="text-sm text-mut sm:col-span-2">{status}</p> : null}{error ? <p role="alert" className="text-sm text-er sm:col-span-2">{error}</p> : null}
          {reference ? <Button type="button" onClick={() => void checkPayment()} loading={busy} className="sm:col-span-2">Check M-Pesa payment status</Button> : <Button type="submit" disabled={busy} className="sm:col-span-2">{busy ? "Preparing M-Pesa…" : "Buy devices with M-Pesa"}</Button>}
        </form>
      </Card> : null}
      {quoteItems.length ? <Card className="p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="text-lg font-semibold text-ink">Device quotation requests</h3><Badge>{quoteItems.length} items</Badge></div>
        <ul className="mt-3 grid gap-2">{quoteItems.map((item) => <li key={item.id} className="flex items-center justify-between gap-3 border-b border-line pb-2 last:border-0"><div><p className="text-sm font-semibold text-ink">{item.title}</p><p className="text-xs text-mut">{item.condition} · Price and availability to be confirmed</p></div><Button size="sm" variant="ghost" onClick={() => removeProductQuote(item.id)}>Remove</Button></li>)}</ul>
        <form onSubmit={submitQuotes} className="mt-5 grid gap-3 sm:grid-cols-2">
          <Field label="Your name">{({ id }) => <Input id={id} autoComplete="name" value={quoteContact.name} onChange={(event) => setQuoteContact((v) => ({ ...v, name: event.target.value }))} required maxLength={120} />}</Field>
          <Field label="Email address">{({ id }) => <Input id={id} type="email" autoComplete="email" value={quoteContact.email} onChange={(event) => setQuoteContact((v) => ({ ...v, email: event.target.value }))} required maxLength={254} />}</Field>
          <Field label="Phone number">{({ id }) => <Input id={id} type="tel" autoComplete="tel" value={quoteContact.phone} onChange={(event) => setQuoteContact((v) => ({ ...v, phone: event.target.value }))} required maxLength={24} />}</Field>
          <Field label="Delivery location" optional>{({ id }) => <Input id={id} value={quoteContact.location} onChange={(event) => setQuoteContact((v) => ({ ...v, location: event.target.value }))} maxLength={160} />}</Field>
          {quoteMessage ? <p role="status" className="text-sm text-mut sm:col-span-2">{quoteMessage}</p> : null}
          <Button type="submit" disabled={quoteBusy} variant="secondary" className="sm:col-span-2">{quoteBusy ? "Sending requests…" : "Send quotation requests"}</Button>
        </form>
      </Card> : null}
    </section>
  );
}
