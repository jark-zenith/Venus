import CommercePage from "./CommercePage";

export function QuotePaymentsPage() {
  return <CommercePage initialTab="milestones" />;
}

export function MovieOrdersPage() {
  return <CommercePage initialTab="movie" />;
}

export function SalesPage() {
  return <CommercePage initialTab="payments" />;
}
