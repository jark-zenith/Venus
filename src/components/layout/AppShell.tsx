import { useEffect, useState, type ReactNode } from "react";
import { Link, useRouter } from "@/app/router";
import { cn } from "@/lib/utils";
import { IconMenu, IconX } from "../ui/icons";
import { Logo } from "./Logo";

export interface ShellNavItem {
  to: string;
  label: string;
  icon?: ReactNode;
  badge?: number;
  /** Highlight for nested paths too (e.g. /admin/pm for /admin/pm/project). */
  matchPrefix?: string;
}

export interface ShellNavSection {
  title?: string;
  items: ShellNavItem[];
}

/**
 * Sidebar layout shared by the customer workspace and the admin dashboards.
 * Desktop: fixed sidebar. Mobile: top bar with a slide-in navigation drawer.
 */
export function AppShell({
  label,
  sections,
  sidebarTop,
  sidebarBottom,
  topbar,
  children,
  className,
}: {
  label: string;
  sections: ShellNavSection[];
  sidebarTop?: ReactNode;
  sidebarBottom?: ReactNode;
  topbar?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  const { pathname } = useRouter();
  const [open, setOpen] = useState(false);

  useEffect(() => setOpen(false), [pathname]);
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  const nav = (
    <nav aria-label={label} className="grid gap-5">
      {sections.map((section, index) => (
        <div key={section.title ?? index} className="grid gap-0.5">
          {section.title ? <p className="px-3 pb-1 text-[11px] font-bold uppercase tracking-[0.14em] text-mut">{section.title}</p> : null}
          {section.items.map((item) => {
            const active = pathname === item.to || (item.matchPrefix ? pathname.startsWith(item.matchPrefix) : false);
            return (
              <Link
                key={item.to}
                to={item.to}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-colors",
                  active ? "bg-acc-soft text-link" : "text-mut hover:bg-card hover:text-ink",
                )}
              >
                {item.icon ? <span className="shrink-0">{item.icon}</span> : null}
                <span className="min-w-0 flex-1 truncate">{item.label}</span>
                {item.badge ? (
                  <span className="rounded-full bg-acc-strong px-1.5 text-[11px] font-bold leading-5 text-on-acc">{item.badge}</span>
                ) : null}
              </Link>
            );
          })}
        </div>
      ))}
    </nav>
  );

  return (
    <div className={cn("min-h-screen bg-bg lg:grid lg:grid-cols-[256px_1fr]", className)}>
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-full focus:bg-ink focus:px-4 focus:py-2 focus:text-bg">
        Skip to content
      </a>
      <aside className="no-print hidden border-r border-line bg-surface lg:sticky lg:top-0 lg:flex lg:h-screen lg:flex-col">
        <div className="flex h-16 items-center px-6">
          <Logo />
        </div>
        <div className="flex-1 overflow-y-auto px-3 pb-6">
          {sidebarTop ? <div className="mb-5 px-1">{sidebarTop}</div> : null}
          {nav}
        </div>
        {sidebarBottom ? <div className="border-t border-line p-3">{sidebarBottom}</div> : null}
      </aside>

      <div className="min-w-0">
        <header className="no-print sticky top-0 z-30 flex h-16 items-center gap-3 border-b border-line bg-bg/92 px-4 backdrop-blur sm:px-6">
          <button
            type="button"
            className="grid size-10 place-items-center rounded-full text-ink hover:bg-card lg:hidden"
            aria-label={open ? "Close navigation" : "Open navigation"}
            aria-expanded={open}
            aria-controls="venus-shell-drawer"
            onClick={() => setOpen((value) => !value)}
          >
            {open ? <IconX size={20} /> : <IconMenu size={20} />}
          </button>
          <div className="lg:hidden">
            <Logo />
          </div>
          <div className="flex min-w-0 flex-1 items-center justify-end gap-2">{topbar}</div>
        </header>

        {open ? (
          <div className="no-print fixed inset-0 z-40 lg:hidden" role="dialog" aria-modal="true" aria-label={label}>
            <button type="button" className="absolute inset-0 bg-black/40" aria-label="Close navigation" onClick={() => setOpen(false)} />
            <div id="venus-shell-drawer" className="venus-shell-drawer absolute inset-y-0 left-0 flex w-[min(320px,88vw)] flex-col overflow-y-auto bg-surface p-4 shadow-2xl">
              <div className="mb-4 flex items-center justify-between">
                <Logo />
                <button type="button" className="grid size-10 place-items-center rounded-full hover:bg-card" aria-label="Close navigation" onClick={() => setOpen(false)}>
                  <IconX size={20} />
                </button>
              </div>
              {sidebarTop ? <div className="mb-5">{sidebarTop}</div> : null}
              {nav}
              {sidebarBottom ? <div className="mt-6 border-t border-line pt-3">{sidebarBottom}</div> : null}
            </div>
          </div>
        ) : null}

        <main id="main" tabIndex={-1} className="mx-auto w-full max-w-[1200px] px-4 py-6 outline-none sm:px-6 sm:py-8">
          {children}
        </main>
      </div>
    </div>
  );
}
