import { useEffect, type ReactNode } from "react";
import { useRouter } from "@/app/router";
import { useAuth } from "@/lib/auth";
import { Spinner } from "../ui/feedback";

/**
 * Client-side gate for signed-in pages. It only improves navigation: every
 * piece of data behind it is still protected by RLS and RPC checks.
 */
export function RequireAuth({ children }: { children: ReactNode }) {
  const { status } = useAuth();
  const { pathname, search, navigate } = useRouter();

  useEffect(() => {
    if (status === "signed_out") {
      navigate(`/login?next=${encodeURIComponent(pathname + search)}`, { replace: true });
    }
  }, [status, pathname, search, navigate]);

  if (status !== "signed_in") {
    return (
      <div className="grid min-h-[60vh] place-items-center">
        <Spinner label={status === "loading" ? "Checking your session" : "Redirecting to sign in"} />
      </div>
    );
  }
  return <>{children}</>;
}
