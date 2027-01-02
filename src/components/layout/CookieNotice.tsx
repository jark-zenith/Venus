import { useEffect, useState } from "react";
import { Link } from "@/app/router";
import { buttonClasses } from "../ui/button";

const STORAGE_KEY = "v-ck";

export function CookieNotice() {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    try {
      if (!window.localStorage.getItem(STORAGE_KEY)) setVisible(true);
    } catch {
      setVisible(true);
    }
  }, []);

  if (!visible) return null;

  return (
    <div
      role="dialog"
      aria-label="Essential browser storage notice"
      className="fixed inset-x-4 bottom-4 z-50 mx-auto flex max-w-3xl flex-wrap items-center gap-3 rounded-2xl border border-line bg-card p-4 shadow-lg"
    >
      <p className="min-w-[200px] flex-1 text-sm leading-relaxed text-mut">
        Venus uses essential browser storage for sign-in and core features.{" "}
        <Link to="/legal/cookies" className="font-semibold text-ink underline underline-offset-2">
          Read the Cookie Policy
        </Link>
        .
      </p>
      <button
        type="button"
        className={buttonClasses("primary", "sm")}
        onClick={() => {
          try {
            window.localStorage.setItem(STORAGE_KEY, "1");
          } catch {
            // The notice can still be dismissed for this visit if storage is unavailable.
          }
          setVisible(false);
        }}
      >
        Dismiss
      </button>
    </div>
  );
}
