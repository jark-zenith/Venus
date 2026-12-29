import { useEffect, useState } from "react";
import { Link, useRouter } from "@/app/router";
import { Alert, Button, Spinner } from "@/components/ui";
import { useAuth } from "@/lib/auth";
import { getSupabase } from "@/lib/supabase";

type ApplicationStatus = "loading" | "none" | "pending" | "approved" | "rejected";

export default function AccountSetupPage() {
  const { user, profile, refresh } = useAuth();
  const { navigate } = useRouter();
  const [busy, setBusy] = useState<"client" | "freelancer" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [applicationStatus, setApplicationStatus] = useState<ApplicationStatus>("loading");

  useEffect(() => {
    let active = true;
    if (!user) return () => { active = false; };
    if (profile?.account_type) {
      navigate("/workspace/profile", { replace: true });
      return () => { active = false; };
    }

    void (async () => {
      try {
        const client = await getSupabase();
        const { data, error: queryError } = await client
          .from("venus_team_applications")
          .select("status")
          .eq("user_id", user.id)
          .maybeSingle();
        if (queryError) throw queryError;
        if (!active) return;
        const status = data?.status;
        setApplicationStatus(
          status === "pending" || status === "approved" || status === "rejected" ? status : "none",
        );
      } catch (failure) {
        if (active) {
          setError(failure instanceof Error ? failure.message : "Your account setup could not be loaded.");
          setApplicationStatus("none");
        }
      }
    })();

    return () => { active = false; };
  }, [user, profile?.account_type, navigate]);

  const chooseClient = async () => {
    if (!user || busy) return;
    setBusy("client");
    setError(null);
    try {
      const client = await getSupabase();
      const { data, error: updateError } = await client
        .from("profiles")
        .update({ account_type: "client" })
        .eq("id", user.id)
        .is("account_type", null)
        .select("id")
        .maybeSingle();
      if (updateError) throw updateError;

      if (!data) {
        const { data: current, error: readError } = await client
          .from("profiles")
          .select("account_type")
          .eq("id", user.id)
          .maybeSingle();
        if (readError) throw readError;
        if (current?.account_type !== "client") {
          throw new Error("This account already has an account type or needs a fresh sign-in. Please return to your profile.");
        }
      }

      const { error: profileError } = await client.from("client_profiles").insert({ user_id: user.id });
      if (profileError && profileError.code !== "23505") throw profileError;
      await refresh();
      navigate("/workspace/profile", { replace: true });
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Client account setup could not be completed.");
    } finally {
      setBusy(null);
    }
  };

  const applyAsFreelancer = async () => {
    if (!user || busy) return;
    setBusy("freelancer");
    setError(null);
    try {
      if (user.app_metadata?.provider !== "google") {
        throw new Error("The current Venus team application service accepts Google-authenticated accounts. Please use Continue with Google on the existing Venus login screen.");
      }
      const client = await getSupabase();
      const { error: applicationError } = await client.rpc("submit_venus_team_application");
      if (applicationError) throw applicationError;
      setApplicationStatus("pending");
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Your freelancer application could not be submitted.");
    } finally {
      setBusy(null);
    }
  };

  if (!user || applicationStatus === "loading") {
    return (
      <main className="grid min-h-screen place-items-center bg-white px-5 text-slate-900">
        <Spinner label="Preparing your Venus account setup" />
      </main>
    );
  }

  if (applicationStatus !== "none") {
    const statusCopy = {
      pending: "Your application has been received and is awaiting Venus team review.",
      approved: "Your application has been approved. Venus is completing the freelancer account activation.",
      rejected: "Your application has been reviewed. Please contact Venus if you need clarification.",
      loading: "",
      none: "",
    }[applicationStatus];
    return (
      <main className="min-h-screen bg-white px-5 py-10 text-slate-900">
        <div className="mx-auto flex min-h-[80vh] max-w-xl flex-col items-center justify-center text-center">
          <Link to="/" className="mb-10 text-2xl font-bold tracking-tight text-blue-700">✦ Venus</Link>
          <div className="w-full rounded-2xl border border-slate-200 bg-white p-8 shadow-sm">
            <div className="mx-auto mb-4 grid size-12 place-items-center rounded-full bg-blue-50 text-xl text-blue-700">✓</div>
            <h1 className="text-2xl font-semibold">Freelancer application</h1>
            <p className="mt-3 text-sm leading-6 text-slate-600">{statusCopy}</p>
            <Link to="/workspace/profile" className="mt-7 inline-flex rounded-xl bg-blue-700 px-5 py-3 text-sm font-semibold text-white hover:bg-blue-800">
              Return to your profile
            </Link>
          </div>
        </div>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-white px-5 py-10 text-slate-900">
      <div className="mx-auto flex min-h-[80vh] max-w-3xl flex-col items-center justify-center">
        <Link to="/" className="mb-10 text-2xl font-bold tracking-tight text-blue-700">✦ Venus</Link>
        <div className="mb-8 text-center">
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-blue-700">Account setup</p>
          <h1 className="mt-3 text-3xl font-semibold tracking-tight sm:text-4xl">How would you like to continue?</h1>
          <p className="mx-auto mt-3 max-w-xl text-sm leading-6 text-slate-600">
            Choose the account that matches how you will use Venus.
          </p>
        </div>
        {error ? <Alert tone="danger" className="mb-5 w-full">{error}</Alert> : null}
        <div className="grid w-full gap-4 sm:grid-cols-2">
          <button
            type="button"
            onClick={chooseClient}
            disabled={busy !== null}
            aria-busy={busy === "client"}
            className="group flex min-h-64 flex-col items-start rounded-2xl border border-slate-200 bg-white p-7 text-left shadow-sm transition hover:-translate-y-1 hover:border-blue-400 hover:shadow-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 disabled:cursor-wait disabled:opacity-60"
          >
            <span className="mb-5 grid size-12 place-items-center rounded-xl bg-blue-50 text-2xl text-blue-700" aria-hidden="true">⌂</span>
            <span className="text-xl font-semibold">Continue as a Client</span>
            <span className="mt-3 text-sm leading-6 text-slate-600">
              Explore Venus services and products, request quotations, manage orders and host meetings.
            </span>
            <span className="mt-auto pt-7 text-sm font-semibold text-blue-700">
              {busy === "client" ? "Setting up your account…" : "Choose client →"}
            </span>
          </button>
          <button
            type="button"
            onClick={applyAsFreelancer}
            disabled={busy !== null}
            aria-busy={busy === "freelancer"}
            className="group flex min-h-64 flex-col items-start rounded-2xl border border-slate-200 bg-white p-7 text-left shadow-sm transition hover:-translate-y-1 hover:border-blue-400 hover:shadow-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 disabled:cursor-wait disabled:opacity-60"
          >
            <span className="mb-5 grid size-12 place-items-center rounded-xl bg-blue-50 text-2xl text-blue-700" aria-hidden="true">✦</span>
            <span className="text-xl font-semibold">Continue as a Freelancer</span>
            <span className="mt-3 text-sm leading-6 text-slate-600">
              Submit your application to join the Venus team. Freelancer access follows the review and approval process.
            </span>
            <span className="mt-auto pt-7 text-sm font-semibold text-blue-700">
              {busy === "freelancer" ? "Submitting application…" : "Apply to Venus team →"}
            </span>
          </button>
        </div>
        <Link to="/workspace/profile" className="mt-8 text-sm font-medium text-slate-600 underline decoration-slate-300 underline-offset-4 hover:text-blue-700">
          Back to your profile
        </Link>
      </div>
    </main>
  );
}
