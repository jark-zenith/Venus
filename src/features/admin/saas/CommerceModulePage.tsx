import CommercePage from "./CommercePage";

export { default as QuotePaymentsPage } from "./QuotePaymentsPage";

export function MovieOrdersPage() {
  return <CommercePage initialTab="movie" />;
}

export function SalesPage() {
  return <CommercePage initialTab="payments" />;
}

export function ShopOrdersPage() { return <CommercePage initialTab="shop" />; }
