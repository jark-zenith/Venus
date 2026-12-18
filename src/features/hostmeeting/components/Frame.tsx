import type { ReactNode } from "react";
import { Link } from "../lib/router";
import "../styles.css";

/**
 * Page body for the meeting pages. The Venus site header and footer come from the
 * surrounding public layout, so this only provides the VenusHQ styling scope.
 */
export function Page({ children, wide = false }: { children: ReactNode; wide?: boolean }) {
  return (
    <div className="vhq-root min-h-[calc(100svh-68px)] bg-[var(--hq-ink)]">
      <main className={`mx-auto px-4 pb-20 pt-8 ${wide ? "max-w-7xl" : "max-w-3xl"}`}>{children}</main>
    </div>
  );
}

export function Breadcrumb({ items }: { items: { label: string; to?: string }[] }) {
  return (
    <nav aria-label="You are here" className="mb-4 flex flex-wrap items-center gap-1.5 text-xs text-[var(--hq-mist)]">
      {items.map((it, i) => (
        <span key={i} className="flex items-center gap-1.5">
          {i > 0 && <span aria-hidden>›</span>}
          {it.to ? <Link to={it.to} className="hover:text-[var(--hq-paper)]">{it.label}</Link> : <span className="text-[var(--hq-paper)]">{it.label}</span>}
        </span>
      ))}
    </nav>
  );
}
