import { useEffect, useState } from "react";
import { Link, useRouter } from "@/app/router";
import { useAuth } from "@/lib/auth";
import { useCart } from "@/lib/cart";
import { useProductCart } from "@/lib/product-cart";
import { cn } from "@/lib/utils";
import { buttonClasses } from "../ui/button";
import { IconCart, IconMenu, IconUser, IconX } from "../ui/icons";
import { Container } from "../ui/layout";
import { Logo } from "./Logo";

const PRIMARY_LINKS: ReadonlyArray<{ to: string; label: string; disabled?: boolean }> = [
  { to: "/services", label: "Services" },
  { to: "/services/compare", label: "Compare packages" },
  { to: "/shop", label: "Shop" },
  { to: "/movie-shop", label: "Movie Shop" },
  { to: "/pages/about", label: "About" },
  { to: "/pages/contact", label: "Contact" },
  { to: "/host-meeting", label: "Host meeting" },
  { to: "/venus-city/world", label: "Venus City" },
];

export function SiteHeader() {
  const { pathname } = useRouter();
  const { status, isStaff } = useAuth();
  const items = useCart();
  const productCart = useProductCart();
  const cartCount = items.length
    + productCart.purchaseItems.reduce((sum, item) => sum + item.quantity, 0)
    + productCart.quoteItems.length;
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

  const signedIn = status === "signed_in";
  const accountHref = signedIn ? "/workspace/profile" : `/login?next=${encodeURIComponent(pathname)}`;

  return (
    <header className="no-print sticky top-0 z-40 border-b border-line bg-bg/92 backdrop-blur supports-[backdrop-filter]:bg-bg/80">
      <Container className="flex h-[68px] items-center gap-4">
        <Logo />
        <nav aria-label="Main navigation" className="ml-4 hidden items-center gap-1 xl:flex">
          {PRIMARY_LINKS.map((link) => {
            const isMeeting = link.to === "/host-meeting";
            const active = !link.disabled && (pathname === link.to || (isMeeting && pathname.startsWith("/host-meeting/")));
            if (link.disabled) {
              return (
                <span key={link.to} aria-disabled="true" title="Coming soon" className="cursor-not-allowed rounded-full px-3 py-2 text-sm font-semibold text-mut/70">
                  {link.label}
                </span>
              );
            }
            return (
              <Link
                key={link.to}
                to={link.to}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "rounded-full px-3 py-2 text-sm font-semibold transition-colors",
                  isMeeting ? "bg-[#1f6fff] font-bold text-white shadow-sm hover:bg-[#1758d6] hover:text-white" : active ? "bg-card text-ink" : "text-mut hover:bg-card hover:text-ink",
                )}
              >
                {link.label}
              </Link>
            );
          })}
        </nav>
        <span className="flex-1" />
        <Link
          to="/cart"
          className="relative grid size-11 place-items-center rounded-full text-ink hover:bg-card"
          aria-label={cartCount ? `Cart, ${cartCount} item${cartCount === 1 ? "" : "s"}` : "Cart"}
        >
          <IconCart size={20} />
          {cartCount ? (
            <span className="absolute right-1 top-1 grid min-w-4.5 place-items-center rounded-full bg-acc-strong px-1 text-[10px] font-bold leading-[18px] text-on-acc">
              {cartCount}
            </span>
          ) : null}
        </Link>
        <div className="hidden items-center gap-2 sm:flex">
          {signedIn && isStaff ? (
            <>
              <Link to="/admin/analytics" className={buttonClasses("ghost", "sm")}>
                Dashboards
              </Link>
              <Link to="/workspace" className={buttonClasses("primary", "sm")}>
                My workspace
              </Link>
            </>
          ) : null}
        </div>
        <Link
          to={accountHref}
          className="grid size-11 place-items-center rounded-full border border-line bg-card text-ink transition-colors hover:bg-surface"
          aria-label={signedIn ? "Your account profile" : "Log in or create an account"}
          title="Account"
        >
          <IconUser size={20} />
        </Link>
        <button
          type="button"
          className="grid size-11 place-items-center rounded-full text-ink hover:bg-card xl:hidden"
          aria-expanded={open}
          aria-controls="venus-mobile-nav"
          aria-label={open ? "Close navigation" : "Open navigation"}
          onClick={() => setOpen((value) => !value)}
        >
          {open ? <IconX size={20} /> : <IconMenu size={20} />}
        </button>
      </Container>
      {open ? (
        <nav id="venus-mobile-nav" aria-label="Mobile navigation" className="border-t border-line bg-bg xl:hidden">
          <Container className="grid gap-1 py-3">
            {PRIMARY_LINKS.map((link) => link.disabled ? (
              <span key={link.to} aria-disabled="true" title="Coming soon" className="cursor-not-allowed rounded-xl px-3 py-3 text-[15px] font-semibold text-mut/70">
                {link.label}
              </span>
            ) : (
              <Link key={link.to} to={link.to} className={cn("rounded-xl px-3 py-3 text-[15px] font-semibold transition-colors", link.to === "/host-meeting" ? "bg-[#1f6fff] font-bold text-white hover:bg-[#1758d6]" : "text-ink hover:bg-card")}>
                {link.label}
              </Link>
            ))}
            {signedIn && isStaff ? (
              <div className="mt-2 grid grid-cols-2 gap-2 border-t border-line pt-3">
                <Link to="/workspace" className={buttonClasses("primary", "md")}>
                  My workspace
                </Link>
                <Link to="/admin/analytics" className={buttonClasses("secondary", "md")}>
                  Dashboards
                </Link>
              </div>
            ) : null}
          </Container>
        </nav>
      ) : null}
    </header>
  );
}
