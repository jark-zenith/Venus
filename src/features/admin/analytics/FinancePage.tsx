import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from "react";
import {
  Alert, Badge, Button, Card, CardContent, Dialog, EmptyState, ErrorState, Field, IconCard,
  IconRefresh, Input, LoadingBlock, PageHeader, Segmented, Table, TBody, TD, TH, THead, TR, useToast,
} from "@/components/ui";
import {
  createAdminFinanceExpense, getAdminFinanceReceipts, getAdminFinanceReport,
  type AdminFinanceReceiptRow, type AdminFinanceReport,
} from "@/lib/admin-api";
import { formatDateTime, formatKES } from "@/lib/format";
import { getSupabase } from "@/lib/supabase";
import { useAuth } from "@/lib/auth";
import { RequirePermission } from "../shared/access";
import { WalletDashboard } from "./WalletDashboard";
import "./wallet-dashboard.css";

type FinanceRange = "week" | "month" | "year" | "all";
const RANGE_OPTIONS = [
  { value: "week", label: "This week" }, { value: "month", label: "This month" },
  { value: "year", label: "This year" }, { value: "all", label: "All time" },
] as const;
const TABLES = [
  "payments", "service_quote_payment_attempts", "movie_shop_payment_attempts", "movie_shop_orders",
  "shop_payment_attempts", "shop_orders", "host_meeting_payment_intents", "payment_refunds", "admin_finance_expenses", "admin_wallet_allocation_settings",
];
const SOURCE_LABELS: Record<string, string> = {
  contract_payment: "Contract", service_quote: "Service quotation", movie_shop: "Movie Shop",
  electronics_shop: "Electronics Shop", meeting: "Host meeting", refund: "Refund", expense: "Business expense",
};
function bounds(range: FinanceRange) {
  const now = new Date();
  const from = new Date(now);
  if (range === "week") {
    const mondayOffset = (now.getDay() + 6) % 7;
    from.setDate(now.getDate() - mondayOffset);
  } else if (range === "month") from.setDate(1);
  else if (range === "year") { from.setMonth(0, 1); }
  else return { from: new Date("2000-01-01T00:00:00.000Z"), to: now };
  from.setHours(0, 0, 0, 0);
  return { from, to: now };
}
const formatUSD = (value: number | null | undefined) => value == null ? "USD pending" : new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(value);

function todayLocal() {
  const now = new Date();
  return new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}

export default function FinancePage() {
  return <RequirePermission anyOf={["finance.view"]}><FinanceWorkspace /></RequirePermission>;
}

function FinanceWorkspace() {
  const { access } = useAuth();
  const toast = useToast();
  const [range, setRange] = useState<FinanceRange>("month");
  const [report, setReport] = useState<AdminFinanceReport | null>(null);
  const [transactions, setTransactions] = useState<AdminFinanceReceiptRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [walletRefreshKey, setWalletRefreshKey] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<AdminFinanceReceiptRow | null>(null);
  const [savingExpense, setSavingExpense] = useState(false);
  const [amount, setAmount] = useState("");
  const [category, setCategory] = useState("");
  const [description, setDescription] = useState("");
  const [expenseDate, setExpenseDate] = useState(todayLocal());
  const [reference, setReference] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    const period = bounds(range);
    try {
      const [summary, rows] = await Promise.all([
        getAdminFinanceReport(period.from, period.to, 1000),
        getAdminFinanceReceipts(period.from, period.to, 1000),
      ]);
      setReport(summary);
      setTransactions(rows);
      setWalletRefreshKey((current) => current + 1);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Venus finance records could not be loaded.");
    } finally {
      setLoading(false);
    }
  }, [range]);

  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    let active = true;
    let cleanup = () => {};
    void getSupabase().then((client) => {
      if (!active) return;
      let timer: number | undefined;
      let channel = client.channel("venus-admin-finance-live");
      for (const table of TABLES) {
        channel = channel.on("postgres_changes", { event: "*", schema: "public", table }, () => {
          if (timer !== undefined) window.clearTimeout(timer);
          timer = window.setTimeout(() => { void load(); }, 350);
        });
      }
      void channel.subscribe();
      cleanup = () => {
        if (timer !== undefined) window.clearTimeout(timer);
        void client.removeChannel(channel);
      };
    }).catch(() => {});
    return () => { active = false; cleanup(); };
  }, [load]);

  const addExpense = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const amountKes = Number(amount);
    if (!Number.isSafeInteger(amountKes) || amountKes <= 0 || !category.trim() || description.trim().length < 3) {
      toast("Enter a valid amount, category and description.", "error");
      return;
    }
    setSavingExpense(true);
    try {
      await createAdminFinanceExpense({
        amount_kes: amountKes, category: category.trim(), description: description.trim(),
        expense_date: expenseDate, reference: reference.trim() || null,
      });
      setAmount(""); setCategory(""); setDescription(""); setReference(""); setExpenseDate(todayLocal());
      toast("Expense recorded in the Venus finance ledger.", "success");
      await load();
    } catch (failure) {
      toast(failure instanceof Error ? failure.message : "The expense could not be saved.", "error");
    } finally {
      setSavingExpense(false);
    }
  };

  const summary = report?.summary;
  const usdTransactions = new Map((report?.transactions ?? []).map((row) => [row.id, row]));
  const moneyCards = [
    { label: "Gross revenue (USD)", value: summary?.gross_revenue_usd, kes: summary?.gross_revenue_kes ?? 0, note: (summary?.paid_count ?? 0) + " verified payments" },
    { label: "Refunds (USD)", value: summary?.refunds_usd, kes: summary?.refunds_kes ?? 0, note: "Recorded refunds" },
    { label: "Expenses (USD)", value: summary?.expenses_usd, kes: summary?.expenses_kes ?? 0, note: "Manually recorded expenses" },
    { label: "Net balance (USD)", value: summary?.net_usd, kes: summary?.net_kes ?? 0, note: "Revenue less refunds and expenses" },
  ];

  return (
    <section className="venus-wallet grid gap-6">
      <PageHeader
        eyebrow="Business analytics"
        title="Wallet & payment receipts"
        description="A unified view of verified M-Pesa receipts, sales, refunds and recorded business expenses across Venus."
        actions={<Button variant="secondary" size="sm" loading={loading} onClick={() => void load()}><IconRefresh size={16} />Refresh</Button>}
      />
      <div className="wallet-range-control"><Segmented label="Reporting period" value={range} options={RANGE_OPTIONS.map((item) => ({ ...item }))} onChange={(value) => setRange(value as FinanceRange)} /></div>
      <div className="wallet-ledger-alert"><Alert tone="info">This is Venus’s internal finance ledger, not a live bank or M-Pesa wallet balance. Verified payments are converted using the transaction-date USD/KES rate. Original KES amounts remain available for provider reconciliation; entries without a verifiable rate are flagged rather than guessed.</Alert></div>
      <WalletDashboard canManage={access.isOwner} refreshKey={walletRefreshKey} />
      {error ? <ErrorState error={new Error(error)} onRetry={() => void load()} /> : null}
      {loading && !report ? <LoadingBlock label="Loading the Venus finance ledger" rows={4} /> : null}
      {report && summary ? (
        <>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {moneyCards.map((item) => (
              <Card key={item.label} className="wallet-ledger-card"><CardContent className="grid gap-1 p-4 sm:p-5">
                <p className="text-sm text-mut">{item.label}</p>
                <p className="text-2xl font-semibold tabular-nums text-ink">{formatUSD(item.value)}</p>
                <p className="text-xs text-mut">{formatKES(item.kes)} · {item.note}</p>
              </CardContent></Card>
            ))}
          </div>
          <Card className="wallet-ledger-card"><CardContent className="grid gap-4 p-4 sm:p-5">
            <div><h2 className="font-semibold text-ink">Revenue by Venus service</h2><p className="text-sm text-mut">Only server-verified successful payments are included.</p></div>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
              {[
                ["Service quotations", summary.services_usd, summary.services_kes], ["Movie Shop", summary.movie_usd, summary.movie_kes],
                ["Electronics Shop", summary.shop_usd, summary.shop_kes], ["Host meetings", summary.meetings_usd, summary.meetings_kes],
                ["Contracts", summary.contracts_usd, summary.contracts_kes],
              ].map(([label, value, kes]) => (
                <div key={String(label)} className="rounded-xl border border-line bg-card p-3">
                  <p className="text-xs text-mut">{String(label)}</p><p className="mt-1 font-semibold tabular-nums text-ink">{formatUSD(value == null ? null : Number(value))}</p><p className="text-xs text-mut">{formatKES(Number(kes))}</p>
                </div>
              ))}
            </div>
            <div className="flex flex-wrap gap-2 text-xs">
              <Badge tone="success">{summary.paid_count} verified</Badge>
              <Badge tone="warning">{summary.pending_count} pending</Badge>
              <Badge tone="danger">{summary.failed_count} failed</Badge>
              <Badge tone="warning">{summary.review_count} under review</Badge>
              <Badge>{summary.transaction_count} ledger entries</Badge>
              {(summary.unconverted_count ?? 0) > 0 ? <Badge tone="warning">{summary.unconverted_count} missing FX</Badge> : null}
            </div>
          </CardContent></Card>
          <Card><CardContent className="grid gap-4 p-4 sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div><h2 className="font-semibold text-ink">Transactions and payment receipts</h2><p className="text-sm text-mut">Customer, payment provider, receipt reference and verification status.</p></div>
              <Badge>{transactions.length} records</Badge>
            </div>
            {transactions.length === 0 ? <EmptyState icon={<IconCard size={22} />} title="No transactions in this period">Verified payments, refunds and recorded expenses will appear here.</EmptyState> : (
              <Table caption="Venus finance ledger">
                <THead><TR><TH>Date</TH><TH>Customer / payee</TH><TH>Source</TH><TH>Receipt / reference</TH><TH className="text-right">Amount</TH><TH>Status</TH><TH><span className="sr-only">Details</span></TH></TR></THead>
                <TBody>{transactions.map((row) => (
                  <TR key={row.id}>
                    <TD className="whitespace-nowrap text-mut">{formatDateTime(row.occurred_at)}</TD>
                    <TD><p className="font-medium text-ink">{row.customer_name || "—"}</p><p className="break-all text-xs text-mut">{row.customer_email || ""}</p></TD>
                    <TD>{SOURCE_LABELS[row.source] ?? row.source.replace(/_/g, " ")}</TD>
                    <TD><p className="break-all font-mono text-xs text-ink">{row.provider_receipt || row.reference || "—"}</p><p className="text-xs text-mut">{row.provider}</p></TD>
                    <TD numeric><span className="font-semibold">{formatUSD(usdTransactions.get(row.id)?.amount_usd)}</span><p className="text-xs text-mut">{formatKES(row.amount_kes)}</p></TD>
                    <TD><Badge tone={row.is_confirmed ? "success" : row.status === "pending" || row.status === "initiated" ? "warning" : "danger"}>{row.is_confirmed ? "Verified" : row.status.replace(/_/g, " ")}</Badge></TD>
                    <TD className="text-right"><Button variant="secondary" size="sm" onClick={() => setSelected(row)}>View</Button></TD>
                  </TR>
                ))}</TBody>
              </Table>
            )}
          </CardContent></Card>
          {access.isOwner ? (
            <Card><CardContent className="grid gap-4 p-4 sm:p-5">
              <div><h2 className="font-semibold text-ink">Record a business expense</h2><p className="text-sm text-mut">Owner-only manual entries. These reduce the net balance but do not change payment records.</p></div>
              <form className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5" onSubmit={(event) => void addExpense(event)}>
                <Field label="Amount (KES)">{({ id }) => <Input id={id} type="number" min="1" step="1" required value={amount} onChange={(event) => setAmount(event.target.value)} placeholder="e.g. 2500" />}</Field>
                <Field label="Category">{({ id }) => <Input id={id} required maxLength={60} value={category} onChange={(event) => setCategory(event.target.value)} placeholder="Hosting, supplies..." />}</Field>
                <Field label="Description">{({ id }) => <Input id={id} required minLength={3} maxLength={240} value={description} onChange={(event) => setDescription(event.target.value)} placeholder="What was paid for?" />}</Field>
                <Field label="Expense date">{({ id }) => <Input id={id} type="date" required value={expenseDate} onChange={(event) => setExpenseDate(event.target.value)} />}</Field>
                <Field label="Reference (optional)">{({ id }) => <Input id={id} maxLength={160} value={reference} onChange={(event) => setReference(event.target.value)} placeholder="Receipt / transaction ID" />}</Field>
                <div className="sm:col-span-2 lg:col-span-5"><Button type="submit" loading={savingExpense}>Save expense</Button></div>
              </form>
            </CardContent></Card>
          ) : null}
        </>
      ) : null}
      <Dialog open={Boolean(selected)} onClose={() => setSelected(null)} title={selected?.description ?? "Transaction details"} description={selected ? SOURCE_LABELS[selected.source] ?? selected.source : undefined}>
        {selected ? (
          <dl className="grid gap-3 text-sm">
            <Detail label="Customer / payee">{selected.customer_name || "—"}</Detail>
            <Detail label="Email">{selected.customer_email || "—"}</Detail>
            <Detail label="Amount (USD)">{formatUSD(usdTransactions.get(selected.id)?.amount_usd)}</Detail>
            <Detail label="Original amount (KES)">{formatKES(selected.amount_kes)}</Detail>
            {usdTransactions.get(selected.id)?.fx_rate ? <Detail label="USD/KES rate">{usdTransactions.get(selected.id)?.fx_rate} ({usdTransactions.get(selected.id)?.fx_date})</Detail> : null}
            {usdTransactions.get(selected.id)?.fx_status ? <Detail label="FX conversion">{usdTransactions.get(selected.id)?.fx_status?.replace(/_/g, " ")}</Detail> : null}
            <Detail label="Status">{selected.is_confirmed ? "Verified" : selected.status.replace(/_/g, " ")}</Detail>
            <Detail label="Provider">{selected.provider}</Detail>
            <Detail label="M-Pesa receipt">{selected.provider_receipt || "Not supplied by provider"}</Detail>
            <Detail label="Internal reference">{selected.reference || "—"}</Detail>
            <Detail label="Order / meeting reference">{selected.order_reference || "—"}</Detail>
            <Detail label="Date">{formatDateTime(selected.occurred_at)}</Detail>
            {selected.phone_last4 ? <Detail label="Phone ending">{selected.phone_last4}</Detail> : null}
            {selected.refunded_kes > 0 ? <Detail label="Refunded">{formatKES(selected.refunded_kes)}</Detail> : null}
            {selected.reference || selected.provider_receipt ? <Button variant="secondary" onClick={() => {
              const value = selected.provider_receipt || selected.reference || "";
              void navigator.clipboard.writeText(value).then(() => toast("Receipt reference copied.", "success")).catch(() => toast("Could not copy the reference.", "error"));
            }}>Copy receipt reference</Button> : null}
          </dl>
        ) : null}
      </Dialog>
    </section>
  );
}

function Detail({ label, children }: { label: string; children: ReactNode }) {
  return <div className="grid gap-0.5 border-b border-line pb-2"><dt className="text-xs text-mut">{label}</dt><dd className="break-all text-ink">{children}</dd></div>;
}
