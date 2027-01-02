import type { ReactNode } from "react";
import { RouterProvider } from "@/app/router";
import { AuthProvider } from "@/lib/auth";
import { CookieNotice } from "./CookieNotice";
import { SiteFooter } from "./SiteFooter";
import { IvyWidgetLoader } from "./IvyWidgetLoader";
import { SiteHeader } from "./SiteHeader";
import "@/styles/tailwind.css";
import "@/styles/app.css";

/**
 * Shared navigation for public legacy content while those pages are migrated
 * into the React storefront. Staff/account routes keep their dedicated shells.
 */
export default function LegacyPublicShell({ children }: { children: ReactNode }) {
  return (
    <RouterProvider fullPageNavigation>
      <AuthProvider>
        <div className="venus-public-shell flex min-h-screen flex-col">
          <a
            href="#main"
            className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-full focus:bg-ink focus:px-4 focus:py-2 focus:text-bg"
          >
            Skip to content
          </a>
          <SiteHeader />
          <main id="main" tabIndex={-1} className="flex-1 outline-none venus-legacy-content">
            {children}
          </main>
          <SiteFooter />
          <CookieNotice />
          <IvyWidgetLoader />
        </div>
      </AuthProvider>
    </RouterProvider>
  );
}
