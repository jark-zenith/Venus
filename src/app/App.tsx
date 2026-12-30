import { Component, Suspense, lazy, useEffect, type ErrorInfo, type ReactNode } from "react";
import { Conversation } from "@elevenlabs/client";
import { PublicLayout } from "@/components/layout/PublicLayout";
import { ReportIssueWidget } from "@/components/layout/ReportIssueWidget";
import { RequireAuth } from "@/components/layout/RequireAuth";
import { Alert, Button, Spinner, ToastProvider } from "@/components/ui";
import { AuthProvider } from "@/lib/auth";
import "@/styles/tailwind.css";
import "@/styles/app.css";
import { pages } from "./pages";
import WebMcpTools from "@/features/storefront/WebMcpTools";
import { RouterProvider, useRouter } from "./router";
import { matchAppRoute, type AppRoute } from "./routes";

declare global {
  interface Window {
    __VENUS_CHAT_WIDGET_LOADED__?: boolean;
    __VENUS_CHAT_WIDGET_LOADING__?: boolean;
    VENUS_CHAT_WIDGET_INIT__?: () => void;
    VENUS_CHAT_WIDGET_DESTROY__?: () => void;
    VENUS_ELEVENLABS_CONVERSATION__?: typeof Conversation;
  }
}

const WorkspaceLayout = lazy(() => import("@/features/workspace/WorkspaceLayout"));
const AdminLayout = lazy(() => import("@/features/admin/AdminLayout"));

function IvyWidgetLoader() {
  const { pathname } = useRouter();

  useEffect(() => {
    window.VENUS_ELEVENLABS_CONVERSATION__ = Conversation;
    if (pathname.startsWith("/admin")) {
      window.VENUS_CHAT_WIDGET_DESTROY__?.();
      return;
    }

    if (window.VENUS_CHAT_WIDGET_INIT__) {
      window.VENUS_CHAT_WIDGET_INIT__();
      return;
    }

    const existing = document.querySelector<HTMLScriptElement>('script[data-venus-chat-widget="true"]');
    if (existing) {
      existing.addEventListener("load", () => window.VENUS_CHAT_WIDGET_INIT__?.(), { once: true });
      return;
    }
    if (window.__VENUS_CHAT_WIDGET_LOADING__) return;

    window.__VENUS_CHAT_WIDGET_LOADING__ = true;
    const script = document.createElement("script");
    script.src = "/assets/js/chat-widget.js?v=ivy-live-20261230";
    script.async = true;
    script.dataset.venusChatWidget = "true";
    script.onload = () => {
      window.__VENUS_CHAT_WIDGET_LOADING__ = false;
      window.__VENUS_CHAT_WIDGET_LOADED__ = true;
      window.VENUS_CHAT_WIDGET_INIT__?.();
    };
    script.onerror = () => {
      window.__VENUS_CHAT_WIDGET_LOADING__ = false;
      window.__VENUS_CHAT_WIDGET_LOADED__ = false;
    };
    document.head.appendChild(script);
  }, [pathname]);

  return null;
}

function PublicIssueWidget() {
  const { pathname } = useRouter();
  if (pathname.startsWith("/admin")) return null;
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

function RouteView() {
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
