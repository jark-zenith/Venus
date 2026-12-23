import { useState, type FormEvent } from "react";
import { Page, Breadcrumb } from "../components/Frame";
import { navigate } from "../lib/router";
import { parseMeetingCode } from "../lib/api";

export default function JoinPage() {
  const [value, setValue] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const code = parseMeetingCode(value);
    if (!code) { setErr("That doesn't look like a VenusHQ link or code. Codes look like abc-defg-hjk."); return; }
    navigate(`/host-meeting/meeting?code=${encodeURIComponent(code)}`);
  };
  return (
    <Page>
      <Breadcrumb items={[{ label: "Venus Tower", to: "/host-meeting" }, { label: "Join a meeting" }]} />
      <p className="eyebrow">VenusHQ meetings</p>
      <h1 className="display mt-2 text-3xl">Join a meeting</h1>
      <p className="mt-2 text-[var(--hq-mist)]">Sign in to your Venus account, enter the invitation link or meeting code, then enter the meeting password.</p>
      <form onSubmit={submit} className="panel mt-8 space-y-4 p-5">
        <div>
          <label htmlFor="code" className="label">Link or code</label>
          <input id="code" className="field" value={value} onChange={(e) => { setValue(e.target.value); setErr(null); }} placeholder="https://…/host-meeting/meeting?code=abc-defg-hjk  or  abc-defg-hjk" autoFocus autoComplete="off" autoCapitalize="off" spellCheck={false} />
        </div>
        {err && <p role="alert" className="text-sm text-[var(--hq-danger)]">{err}</p>}
        <button className="btn-primary w-full">Continue</button>
      </form>
    </Page>
  );
}
