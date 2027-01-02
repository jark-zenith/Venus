import { Component, Suspense, lazy, useEffect, type ErrorInfo, type ReactNode } from "react";
import { PublicLayout } from "@/components/layout/PublicLayout";
import { IvyWidgetLoader } from "@/components/layout/IvyWidgetLoader";
import { ReportIssueWidget } from "@/components/layout/ReportIssueWidget";
import { RequireAuth } from "@/components/layout/RequireAuth";
import { Alert, Button, Spinner, ToastProvider } from "@/components/ui";
import { AuthProvider, useAuth } from "@/lib/auth";
import { getSupabase } from "@/lib/supabase";
import { isExpiredRecoveryRedirect } from "@/features/auth/passwordUpdate";
import { GOOGLE_ROLE_KEY, POST_AUTH_NEXT_KEY } from "@/features/auth/shared";
import "@/styles/tailwind.css";
import "@/styles/app.css";
import { pages } from "./pages";
import WebMcpTools from "@/features/storefront/WebMcpTools";
import { RouterProvider, useRouter } from "./router";
import { matchAppRoute, normalizePath, safeNextPath, type AppRoute } from "./routes";

const WorkspaceLayout = lazy(() => import("@/features/workspace/WorkspaceLayout"));
const AdminLayout = lazy(() => import("@/features/admin/AdminLayout"));

function PublicIssueWidget() {
  const { pathname } = useRouter();
  if (pathname.startsWith("/admin") || normalizePath(pathname) === "/venus-city/world") return null;
  return <ReportIssueWidget position="right" />;
}

function PageFallback() {
  return (
    <div className="grid min-h-[50vh] place-items-center">
      <Spinner label="Loading" />
    </div>
  );
}

class ErrorBoundary extends Component<{ children: ReactNode; resetKey: string }, { error: Error | null }> {
  state = { error: null as Error | null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("Venus page error", error, info.componentStack);
  }

  componentDidUpdate(previous: { resetKey: string }) {
    if (previous.resetKey !== this.props.resetKey && this.state.error) this.setState({ error: null });
  }

  render() {
    if (!this.state.error) return this.props.children;
    const chunkFailure = /dynamically imported module|Importing a module script failed|Failed to fetch/i.test(this.state.error.message);
    return (
      <div className="mx-auto max-w-xl px-5 py-16">
        <Alert
          tone="danger"
          title={chunkFailure ? "Venus was updated" : "This page could not be displayed"}
          action={
            <Button size="sm" onClick={() => window.location.reload()}>
              Reload the page
            </Button>
          }
        >
          {chunkFailure
            ? "A newer version of Venus is available. Reload to continue."
            : "Please reload the page. If the problem continues, contact Venus support."}
        </Alert>
      </div>
    );
  }
}

function useDocumentMeta(route: AppRoute | undefined) {
  useEffect(() => {
    if (!route) return;
    document.title = route.title;
    document.querySelector('meta[name="description"]')?.setAttribute("content", route.description);
  }, [route]);
}

/** Google sends people back to the homepage. Open the page they were signing in for, such as Venus City. */
function useReturnAfterGoogle() {
  const { status } = useAuth();
  const { pathname, navigate } = useRouter();
  useEffect(() => {
    if (status !== "signed_in" || pathname !== "/") return;
    try {
      const saved = window.sessionStorage.getItem(POST_AUTH_NEXT_KEY);
      window.sessionStorage.removeItem(POST_AUTH_NEXT_KEY);
      if (saved && safeNextPath(saved) === saved) navigate(saved, { replace: true });
    } catch {
      // Without session storage they simply stay on the homepage.
    }
  }, [status, pathname, navigate]);
}

/** Old homepage dialog links such as /?auth=login now open the React sign-in pages. */
function useLegacyAuthQuery() {
  const { pathname, search, navigate } = useRouter();
  useEffect(() => {
    if (pathname !== "/") return;
    const auth = new URLSearchParams(search).get("auth");
    if (auth === "login") navigate("/login", { replace: true });
    if (auth === "signup") navigate("/signup", { replace: true });
  }, [pathname, search, navigate]);
}

/** Recovery emails still return to the homepage, which no longer hosts the password dialog. */
function usePasswordRecoveryRedirect() {
  const { navigate } = useRouter();
  useEffect(() => {
    let unsubscribe = () => {};
    let active = true;
    const openUpdateForm = () => navigate("/login?mode=update", { replace: true });
    if (isExpiredRecoveryRedirect(window.location.hash, window.location.search)) {
      navigate("/login?mode=reset&reason=expired", { replace: true });
    }
    void getSupabase()
      .then((client) => {
        if (!active) return;
        const { data } = client.auth.onAuthStateChange((event) => {
          if (event === "PASSWORD_RECOVERY") openUpdateForm();
        });
        unsubscribe = () => data.subscription.unsubscribe();
      })
      .catch(() => {
        // Sign-in pages still work if the auth client cannot start.
      });
    return () => {
      active = false;
      unsubscribe();
    };
  }, [navigate]);
}

/** Finish Google sign-up on the React homepage; the old homepage script is no longer loaded there. */
function useCompleteGoogleSignup() {
  const { status, user, refresh } = useAuth();
  useEffect(() => {
    if (status !== "signed_in" || !user || user.app_metadata?.provider !== "google") return;
    let role: string | null = null;
    try {
      role = window.sessionStorage.getItem(GOOGLE_ROLE_KEY);
    } catch {
      return;
    }
    if (role !== "client" && role !== "team_applicant") return;
    let active = true;
    void (async () => {
      try {
        const client = await getSupabase();
        const { error } =
          role === "client"
            ? await client.rpc("complete_venus_oauth_profile", { p_account_type: "client" })
            : await client.rpc("submit_venus_team_application");
        if (error) throw error;
        try {
          window.sessionStorage.removeItem(GOOGLE_ROLE_KEY);
        } catch {
          // Ignore unavailable storage.
        }
        if (active) await refresh();
      } catch (failure) {
        console.error("Venus Google profile completion failed:", failure);
      }
    })();
    return () => {
      active = false;
    };
  }, [status, user, refresh]);
}

function RouteView() {
  useReturnAfterGoogle();
  useLegacyAuthQuery();
  usePasswordRecoveryRedirect();
  useCompleteGoogleSignup();
  const { pathname } = useRouter();
  const route = matchAppRoute(pathname);
  useDocumentMeta(route);

  useEffect(() => {
    // Move focus to the new page for keyboard and screen-reader users.
    const main = document.getElementById("main");
    if (main && document.activeElement !== main && document.activeElement?.tagName !== "INPUT") main.focus({ preventScroll: true });
  }, [pathname]);

  if (!route) {
    window.location.replace("/");
    return <PageFallback />;
  }

  const Page = pages[route.path];
  const content = (
    <ErrorBoundary resetKey={pathname}>
      <Suspense fallback={<PageFallback />}>
        <Page />
      </Suspense>
    </ErrorBoundary>
  );

  // The city fills the whole window, so it has no site header or footer.
  if (route.path === "/venus-city/world" || route.path === "/venus-city") return content;
  if (route.path === "/account/setup") {
    return <RequireAuth>{content}</RequireAuth>;
  }
  if (route.area === "workspace") {
    return (
      <RequireAuth>
        <Suspense fallback={<PageFallback />}>
          <WorkspaceLayout>{content}</WorkspaceLayout>
        </Suspense>
      </RequireAuth>
    );
  }
  if (route.area === "admin") {
    // AdminLayout owns its owner sign-in and staff-access gate. Do not redirect signed-out
    // operators to the generic customer login page before showing that gate.
    return (
      <Suspense fallback={<PageFallback />}>
        <AdminLayout>{content}</AdminLayout>
      </Suspense>
    );
  }
  if (["/host-meeting/new", "/host-meeting/join", "/host-meeting/meeting"].includes(route.path)) {
    return <RequireAuth><PublicLayout>{content}</PublicLayout></RequireAuth>;
  }
  return <PublicLayout>{content}</PublicLayout>;
}

export default function App() {
  return (
    <RouterProvider>
      <AuthProvider>
        <ToastProvider>
          <WebMcpTools />
          <RouteView />
          <IvyWidgetLoader />
          <PublicIssueWidget />
        </ToastProvider>
      </AuthProvider>
    </RouterProvider>
  );
}
