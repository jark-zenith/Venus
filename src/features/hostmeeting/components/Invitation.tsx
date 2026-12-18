import { useState } from "react";
import { meetingUrl, config } from "../lib/config";

export function invitationText(title: string, code: string, password: string) {
  return `You're invited to a meeting at VenusHQ — the virtual headquarters of ${config.companyName}.\n\n${title}\n\nJoin: ${meetingUrl(code)}\nMeeting code: ${code}\nPassword: ${password}\n\nOpen the link, enter the password, choose your name and avatar, and take your seat.`;
}

export function CopyButton({ text, label, className = "btn-ghost !py-1.5 text-xs" }: { text: string; label: string; className?: string }) {
  const [done, setDone] = useState(false);
  const copy = async () => {
    try { await navigator.clipboard.writeText(text); } catch {
      const ta = document.createElement("textarea"); ta.value = text; document.body.appendChild(ta); ta.select(); document.execCommand("copy"); ta.remove();
    }
    setDone(true); setTimeout(() => setDone(false), 1600);
  };
  return <button type="button" className={className} onClick={copy} aria-live="polite">{done ? "Copied ✓" : label}</button>;
}

export function InvitationCard({ title, code, password }: { title: string; code: string; password: string }) {
  const url = meetingUrl(code);
  const local = !/^https:\/\/venushq\.com/.test(config.publicAppUrl);
  return (
    <div className="space-y-3">
      <Row label="Meeting link" value={url} />
      <Row label="Meeting code" value={code} />
      <Row label="Password" value={password} mono />
      <CopyButton text={invitationText(title, code, password)} label="Copy full invitation" className="btn-primary w-full" />
      {local && <p className="text-[11px] text-[var(--hq-mist)]">Links use the configured app URL ({config.publicAppUrl}). They will switch to {config.intendedDomain} once that domain is connected and <code>VITE_PUBLIC_APP_URL</code> is updated.</p>}
    </div>
  );
}

function Row({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <div>
      <p className="label">{label}</p>
      <div className="flex items-center gap-2">
        <code className={`flex-1 truncate rounded-lg border border-[var(--hq-line)] bg-[var(--hq-ink)] px-3 py-2 text-sm ${mono ? "tracking-wider" : ""}`}>{value}</code>
        <CopyButton text={value} label="Copy" />
      </div>
    </div>
  );
}
