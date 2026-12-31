import type { Session, SupabaseClient, User } from "@supabase/supabase-js";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { toUserError } from "./errors";
import { getSupabase } from "./supabase";

export type AccountType = "client" | "freelancer" | null;

export type Permission =
  | "analytics.view"
  | "finance.view"
  | "finance.manage"
  | "operations.manage"
  | "catalogue.manage"
  | "projects.manage"
  | "support.manage"
  | "users.view"
  | "meetings.manage";

export const PERMISSIONS: ReadonlyArray<{ key: Permission; label: string; description: string }> = [
  { key: "analytics.view", label: "Analytics", description: "Aggregated revenue, requests and growth figures." },
  { key: "finance.view", label: "Finance (view)", description: "Individual payments, quotations, receipts and refunds." },
  { key: "finance.manage", label: "Finance (manage)", description: "Record refunds processed with the payment provider outside Venus." },
  { key: "operations.manage", label: "Operations", description: "Customer orders and service request status." },
  { key: "catalogue.manage", label: "Catalogue", description: "Service descriptions, package prices and visibility." },
  { key: "projects.manage", label: "Project management", description: "Projects, tasks, members and calendar." },
  { key: "support.manage", label: "Customer support", description: "Support and visitor messages." },
  { key: "users.view", label: "User directory", description: "Account list with operational profile details." },
  { key: "meetings.manage", label: "Virtual meetings", description: "Host Meeting rooms: attendees, payments, ending meetings and removing attendees." },
];

const KNOWN_PERMISSIONS = new Set<string>(PERMISSIONS.map((item) => item.key));

export interface Profile {
  first_name: string | null;
  last_name: string | null;
  account_type: AccountType;
}

export interface StaffAccess {
  isOwner: boolean;
  permissions: Permission[];
}

const NO_ACCESS: StaffAccess = { isOwner: false, permissions: [] };

// Keep in sync with the consent version recorded by assets/js/site.js.
const CONSENT_VERSION = "2026-12-13";
const CONSENT_PENDING_KEY = "venus_consent_pending";

type AuthStatus = "loading" | "signed_out" | "signed_in";

interface AuthValue {
  status: AuthStatus;
  session: Session | null;
  user: User | null;
  profile: Profile | null;
  access: StaffAccess;
  isStaff: boolean;
  error: string | null;
  can: (permission: Permission) => boolean;
  refresh: () => Promise<void>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthValue | null>(null);

async function loadAccess(client: SupabaseClient, userId: string): Promise<StaffAccess> {
  const { data, error } = await client.rpc("my_staff_access");
  if (!error && data && typeof data === "object") {
    const result = data as { is_owner?: unknown; permissions?: unknown };
    const permissions = Array.isArray(result.permissions)
      ? (result.permissions.filter((value) => typeof value === "string" && KNOWN_PERMISSIONS.has(value)) as Permission[])
      : [];
    return { isOwner: result.is_owner === true, permissions };
  }
  // Before the RBAC migration is applied, fall back to the existing
  // "Users read own admin row" policy so owners keep their access.
  const legacy = await client.from("admin_users").select("user_id").eq("user_id", userId).maybeSingle();
  return { isOwner: !legacy.error && Boolean(legacy.data), permissions: [] };
}

async function recordPendingConsent(client: SupabaseClient, session: Session | null): Promise<void> {
  let pending = false;
  try {
    pending = window.localStorage.getItem(CONSENT_PENDING_KEY) === "1";
  } catch {
    pending = false;
  }
  if (!session?.user || session.user.is_anonymous === true || !pending) return;
  const rows = ["terms", "privacy"].map((doc) => ({ user_id: session.user.id, doc, version: CONSENT_VERSION }));
  const { error } = await client.from("consents").upsert(rows, { onConflict: "user_id,doc,version", ignoreDuplicates: true });
  if (!error) {
    try {
      window.localStorage.removeItem(CONSENT_PENDING_KEY);
    } catch {
      // Storage can be unavailable in private browsing; consent is retried next session.
    }
  }
}

export function markConsentPending(): void {
  try {
    window.localStorage.setItem(CONSENT_PENDING_KEY, "1");
  } catch {
    // Ignore unavailable storage.
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<AuthStatus>("loading");
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [access, setAccess] = useState<StaffAccess>(NO_ACCESS);
  const [error, setError] = useState<string | null>(null);
  const loadedFor = useRef<string | null>(null);
  const loadingFor = useRef<{ userId: string; generation: number; promise: Promise<void> } | null>(null);
  const loadGeneration = useRef(0);

  const loadAccount = useCallback((next: Session | null): Promise<void> => {
    if (!next?.user || next.user.is_anonymous === true) {
      loadGeneration.current += 1;
      loadingFor.current = null;
      loadedFor.current = null;
      setProfile(null);
      setAccess(NO_ACCESS);
      setStatus("signed_out");
      return Promise.resolve();
    }

    const userId = next.user.id;
    const inFlight = loadingFor.current;
    if (inFlight?.userId === userId) return inFlight.promise;

    // Never carry a previous account's profile or staff permissions across
    // an account switch while the new identity is being loaded.
    if (loadedFor.current !== userId) {
      loadedFor.current = null;
      setProfile(null);
      setAccess(NO_ACCESS);
      setError(null);
    }

    const generation = ++loadGeneration.current;
    const promise = (async () => {
      try {
        const client = await getSupabase();
        const [profileResult, accessResult] = await Promise.all([
          client.from("profiles").select("first_name,last_name,account_type").eq("id", userId).maybeSingle(),
          loadAccess(client, userId),
        ]);
        if (generation !== loadGeneration.current) return;
        if (profileResult.error) setError(toUserError(profileResult.error, "We could not load your Venus profile.").message);
        else setError(null);
        setProfile((profileResult.data as Profile | null) ?? null);
        setAccess(accessResult);
        loadedFor.current = userId;
        setStatus("signed_in");
      } catch (failure) {
        // A failed lookup for a newly selected account must fail closed.
        if (generation !== loadGeneration.current) return;
        if (loadedFor.current !== userId) {
          setProfile(null);
          setAccess(NO_ACCESS);
        }
        setError(toUserError(failure).message);
        setStatus("signed_in");
      }
    })();
    const entry = { userId, generation, promise };
    loadingFor.current = entry;
    void promise.finally(() => {
      if (loadingFor.current === entry) loadingFor.current = null;
    }).catch(() => {});
    return promise;
  }, []);

  useEffect(() => {
    let active = true;
    let unsubscribe = () => {};
    getSupabase()
      .then(async (client) => {
        const { data, error: sessionError } = await client.auth.getSession();
        if (!active) return;
        if (sessionError) setError(toUserError(sessionError).message);
        setSession(data.session);
        await loadAccount(data.session);
        void recordPendingConsent(client, data.session);
        const { data: subscription } = client.auth.onAuthStateChange((event, nextSession) => {
          setSession(nextSession);
          // The SDK advises against awaiting Supabase calls inside this callback.
          window.setTimeout(() => {
            if (!active) return;
            if (!nextSession) {
              void loadAccount(null);
              return;
            }
            if (nextSession.user.id !== loadedFor.current || event === "USER_UPDATED") void loadAccount(nextSession);
            void recordPendingConsent(client, nextSession);
          }, 0);
        });
        unsubscribe = () => subscription.subscription.unsubscribe();
      })
      .catch((failure: unknown) => {
        if (!active) return;
        setError(toUserError(failure).message);
        setStatus("signed_out");
      });
    return () => {
      active = false;
      unsubscribe();
    };
  }, [loadAccount]);

  const refresh = useCallback(async () => {
    const client = await getSupabase();
    const { data } = await client.auth.getSession();
    if (data.session) {
      const { data: fresh } = await client.auth.getUser();
      if (fresh.user) data.session.user = fresh.user;
    }
    setSession(data.session);
    await loadAccount(data.session);
  }, [loadAccount]);

  const signOut = useCallback(async () => {
    const client = await getSupabase();
    await client.auth.signOut();
    setSession(null);
    await loadAccount(null);
  }, [loadAccount]);

  const value = useMemo<AuthValue>(() => {
    const can = (permission: Permission) => access.isOwner || access.permissions.includes(permission);
    return {
      status,
      session,
      user: session?.user ?? null,
      profile,
      access,
      isStaff: access.isOwner || access.permissions.length > 0,
      error,
      can,
      refresh,
      signOut,
    };
  }, [status, session, profile, access, error, refresh, signOut]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthValue {
  const value = useContext(AuthContext);
  if (!value) throw new Error("useAuth must be used inside AuthProvider.");
  return value;
}

export function displayName(profile: Profile | null, user: User | null): string {
  const name = [profile?.first_name, profile?.last_name].filter(Boolean).join(" ").trim();
  return name || user?.email?.split("@")[0] || "there";
}
