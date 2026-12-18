import { useEffect, useState, type FormEvent } from "react";
import { Page } from "../components/Frame";
import { Link, useLocation } from "../lib/router";
import { api, ApiError, parseMeetingCode, type MeetingPublic, type ServerConfig } from "../lib/api";
import { roomById, floorLabel } from "../data/rooms";
import { MEETING_ROOM_ID } from "../lib/config";
import { addHistory, getHostKey, getIdentity, randomAvatar, saveHostKey, saveIdentity, type Identity } from "../lib/prefs";
import { AvatarEditor } from "../components/AvatarEditor";
import MeetingRoom from "../meeting/MeetingRoom";

type Step =
  | { kind: "loading" }
  | { kind: "missing"; message: string }
  | { kind: "access" }
  | { kind: "identity" }
  | { kind: "room" };

const TOKEN_KEY = (code: string) => `venushq.realtime-token.${code}`;
function cachedToken(code: string): { token: string; role: "host" | "guest" } | null {
  try { const v = JSON.parse(sessionStorage.getItem(TOKEN_KEY(code)) ?? "null"); return v && Date.now() - v.at < 11 * 3600000 ? v : null; } catch { return null; }
}

export default function MeetingPage() {
  const { search } = useLocation();
  const code = parseMeetingCode(new URLSearchParams(search).get("code") ?? "") ?? "";
  if (!code) return <MissingCode />;
  return <MeetingFlow key={code} code={code} />;
}

function MissingCode() {
  return (
    <Page>
      <div className="py-10">
        <p className="eyebrow">VenusHQ</p>
        <h1 className="display mt-2 text-3xl">That meeting is not here</h1>
        <p className="mt-2 text-[var(--hq-mist)]">The link is missing a meeting code. Check the link with the person who invited you.</p>
        <div className="mt-6 flex gap-2"><Link to="/host-meeting/join" className="btn-primary">Try another code</Link><Link to="/host-meeting" className="btn-ghost">Venus Tower</Link></div>
      </div>
    </Page>
  );
}

function MeetingFlow({ code }: { code: string }) {
  const [step, setStep] = useState<Step>({ kind: "loading" });
  const [meeting, setMeeting] = useState<MeetingPublic | null>(null);
  const [auth, setAuth] = useState<{ token: string; role: "host" | "guest" } | null>(null);
  const [serverCfg, setServerCfg] = useState<ServerConfig | null>(null);
  const [password, setPassword] = useState("");
  const [hostMode, setHostMode] = useState(false);
  const [hostKey, setHostKey] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const saved = getIdentity();
  const [identity, setIdentity] = useState<Identity>(saved ?? { name: "", avatar: randomAvatar() });
  const [editing, setEditing] = useState(!saved);

  useEffect(() => {
    let live = true;
    (async () => {
      try {
        const [{ meeting: m }, cfg] = await Promise.all([api.get(code), api.config()]);
        if (!live) return;
        setMeeting(m); setServerCfg(cfg);
        if (m.endedAt) { setStep({ kind: "missing", message: "This meeting has ended." }); return; }
        const cached = cachedToken(code);
        if (cached) { setAuth(cached); setStep({ kind: "identity" }); return; }
        const hk = getHostKey(code);
        if (hk) {
          try { const a = await api.access(code, { hostKey: hk }); if (!live) return; grant(a.token, a.role, a.meeting); return; } catch { /* fall back to the password form */ }
        }
        setStep({ kind: "access" });
      } catch (e) {
        if (!live) return;
        setStep({ kind: "missing", message: e instanceof ApiError && e.status === 404 ? "That meeting is not here. Check the link or code with the person who invited you." : (e as Error).message });
      }
    })();
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [code]);

  function grant(token: string, role: "host" | "guest", m: MeetingPublic) {
    sessionStorage.setItem(TOKEN_KEY(code), JSON.stringify({ token, role, at: Date.now() }));
    setAuth({ token, role }); setMeeting(m);
    addHistory({ code, title: m.title, roomId: m.roomId, role, at: Date.now() });
    setStep({ kind: "identity" });
  }

  const submitAccess = async (e: FormEvent) => {
    e.preventDefault(); setErr(null); setBusy(true);
    try {
      const a = await api.access(code, hostMode ? { hostKey: hostKey.trim() } : { password });
      if (hostMode) saveHostKey(code, hostKey.trim());
      grant(a.token, a.role, a.meeting);
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };

  const enterRoom = (e?: FormEvent) => {
    e?.preventDefault();
    const name = identity.name.trim();
    if (name.length < 1) { setErr("Please enter your name."); return; }
    const id = { ...identity, name: name.slice(0, 40) };
    saveIdentity(id); setIdentity(id); setErr(null);
    setStep({ kind: "room" });
  };

  const room = meeting ? roomById(meeting.roomId) ?? roomById(MEETING_ROOM_ID) ?? null : null;

  if (step.kind === "room" && meeting && auth && serverCfg && room) {
    return <MeetingRoom key={auth.token} token={auth.token} role={auth.role} meeting={meeting} room={room} identity={identity} iceServers={serverCfg.iceServers} turnConfigured={serverCfg.turnConfigured}
      onExpired={() => { sessionStorage.removeItem(TOKEN_KEY(code)); setAuth(null); setStep({ kind: "access" }); }} />;
  }

  return (
    <Page>
      {step.kind === "loading" && <p className="py-20 text-center text-[var(--hq-mist)]">Finding your meeting…</p>}
      {step.kind === "missing" && (
        <div className="py-10">
          <p className="eyebrow">VenusHQ</p>
          <h1 className="display mt-2 text-3xl">{step.message.startsWith("This meeting has ended") ? "This meeting has ended" : "That meeting is not here"}</h1>
          <p className="mt-2 text-[var(--hq-mist)]">{step.message}</p>
          <div className="mt-6 flex gap-2"><Link to="/host-meeting/join" className="btn-primary">Try another code</Link><Link to="/host-meeting" className="btn-ghost">Venus Tower</Link></div>
        </div>
      )}
      {meeting && room && (step.kind === "access" || step.kind === "identity") && (
        <div className="fade-in">
          <p className="eyebrow">You are invited to</p>
          <h1 className="display mt-2 text-3xl">{meeting.title}</h1>
          <p className="mt-1 text-[var(--hq-mist)]">{room.name} · {floorLabel(room.floor)} · VenusHQ</p>
          {step.kind === "access" && (
            <form onSubmit={submitAccess} className="panel mt-8 space-y-4 p-5">
              {!hostMode ? (
                <div>
                  <label htmlFor="pw" className="label">Meeting password</label>
                  <input id="pw" className="field" type="password" value={password} onChange={(e) => setPassword(e.target.value)} required autoFocus autoComplete="off" />
                </div>
              ) : (
                <div>
                  <label htmlFor="hk" className="label">Host key</label>
                  <input id="hk" className="field font-mono" value={hostKey} onChange={(e) => setHostKey(e.target.value)} required autoFocus autoComplete="off" spellCheck={false} />
                  <p className="mt-1.5 text-xs text-[var(--hq-mist)]">The private key shown to the host when the meeting was created.</p>
                </div>
              )}
              {err && <p role="alert" className="text-sm text-[var(--hq-danger)]">{err}</p>}
              <div className="flex flex-wrap items-center gap-3">
                <button className="btn-primary" disabled={busy}>{busy ? "Checking…" : "Continue"}</button>
                <button type="button" className="text-sm text-[var(--hq-mist)] hover:text-[var(--hq-paper)]" onClick={() => { setHostMode(!hostMode); setErr(null); }}>{hostMode ? "I'm a guest" : "I am the host"}</button>
              </div>
            </form>
          )}
          {step.kind === "identity" && (
            <form onSubmit={enterRoom} className="panel mt-8 space-y-5 p-5">
              {!editing && saved ? (
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div><p className="text-lg">Welcome back, <strong>{saved.name}</strong>.</p><p className="text-sm text-[var(--hq-mist)]">Your character is saved on this device.</p></div>
                  <button type="button" className="btn-ghost !py-1.5 text-xs" onClick={() => setEditing(true)}>Change my character</button>
                </div>
              ) : (
                <>
                  <div>
                    <h2 className="font-medium">Create your character</h2>
                    <p className="text-xs text-[var(--hq-mist)]">Saved on this device for next time.</p>
                  </div>
                  <div>
                    <label htmlFor="name" className="label">Your name</label>
                    <input id="name" className="field" maxLength={40} value={identity.name} onChange={(e) => setIdentity({ ...identity, name: e.target.value })} required autoFocus />
                  </div>
                  <AvatarEditor name={identity.name} avatar={identity.avatar} onChange={(avatar) => setIdentity({ ...identity, avatar })} />
                </>
              )}
              <p className="rounded-lg border border-[var(--hq-line)] px-3 py-2 text-xs text-[var(--hq-mist)]">You'll join with your microphone and camera off. {auth?.role === "host" ? "You're joining as the host." : ""}</p>
              {err && <p role="alert" className="text-sm text-[var(--hq-danger)]">{err}</p>}
              <button className="btn-primary w-full sm:w-auto">{auth?.role === "host" ? "Enter as host" : "Take my seat"}</button>
            </form>
          )}
        </div>
      )}
    </Page>
  );
}
