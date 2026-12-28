import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type FormEvent } from "react";
import { MeetingClient } from "./client";
import { MeetingScene } from "./MeetingScene";
import { useSpeaking } from "./useSpeaking";
import { countPages, renderToCanvas } from "./presentation";
import type { Participant, AttendanceRecord } from "./types";
import type { MeetingPublic } from "../lib/api";
import { api } from "../lib/api";
import type { RoomDef } from "../data/rooms";
import { floorLabel } from "../data/rooms";
import { getHostPassword, type Identity } from "../lib/prefs";
import { useStage } from "../components/useStage";
import { Fallback3D } from "../components/Fallback3D";
import { CopyButton, invitationText } from "../components/Invitation";
import { meetingUrl } from "../lib/config";
import { Link, navigate } from "../lib/router";
import { VenusMark } from "../components/Brand";
import { HostSpendTimer, NO_BILLING } from "../billing/HostSpendTimer";

const REACTIONS = ["👍", "👏", "❤️", "😂", "🎉"];
type Panel = "chat" | "people" | "attendance" | null;

interface Props {
  token: string; role: "host" | "guest"; meeting: MeetingPublic; room: RoomDef; identity: Identity;
  iceServers: RTCIceServer[]; turnConfigured: boolean; onExpired: () => void;
}

const fmtTime = (ms: number) => { const s = Math.max(0, Math.floor(ms / 1000)); const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60; return `${h ? h + ":" : ""}${String(m).padStart(2, "0")}:${String(x).padStart(2, "0")}`; };

function attendanceCsv(records: AttendanceRecord[], title: string) {
  const esc = (v: string) => `"${v.replace(/"/g, '""')}"`;
  const iso = (t: number | null) => (t ? new Date(t).toISOString() : "");
  const rows = records.map((r) => [esc(r.name), r.role, iso(r.joinedAt), iso(r.leftAt), (((r.leftAt ?? Date.now()) - r.joinedAt) / 60000).toFixed(1)].join(","));
  const blob = new Blob([["Name,Role,Joined,Left,Minutes in room", ...rows].join("\n")], { type: "text/csv" });
  const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = `${title.replace(/[^\w-]+/g, "_")}_attendance.csv`; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

function Icon({ d, className = "h-5 w-5" }: { d: string; className?: string }) {
  return <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={d} /></svg>;
}
const ICONS = {
  mic: "M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3zM5 11a7 7 0 0 0 14 0M12 18v3",
  micOff: "M3 3l18 18M9 9v3a3 3 0 0 0 5.1 2.1M15 9.3V6a3 3 0 0 0-5.7-1.3M5 11a7 7 0 0 0 11.7 5.2M19 11a7 7 0 0 1-.6 2.8M12 18v3",
  cam: "M3 7h12v10H3zM15 10l6-3v10l-6-3",
  camOff: "M3 3l18 18M3 7h4m4 0h4v4m0 4v2H3V7M15 10l6-3v10l-4-2",
  screen: "M3 4h18v12H3zM8 20h8M12 16v4",
  present: "M4 4h16v11H4zM12 15v5M8 20h8M9 9l2 2 4-4",
  hand: "M8 13V5a1.5 1.5 0 0 1 3 0v6M11 11V4a1.5 1.5 0 0 1 3 0v7M14 11V5.5a1.5 1.5 0 0 1 3 0V14a7 7 0 0 1-7 7 6 6 0 0 1-5-3l-2.5-4.5a1.5 1.5 0 0 1 2.6-1.5L8 14",
  smile: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM8 14s1.5 2 4 2 4-2 4-2M9 9h.01M15 9h.01",
  chat: "M4 5h16v11H8l-4 4z",
  people: "M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM2 21a7 7 0 0 1 14 0M17 11a3 3 0 1 0 0-6M22 21a6 6 0 0 0-5-5.9",
  view: "M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z",
  full: "M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5",
  leave: "M10 17l5-5-5-5M15 12H3M14 3h6v18h-6",
  speaker: "M4 9h4l5-4v14l-5-4H4zM17 8a5 5 0 0 1 0 8",
  speakerOff: "M4 9h4l5-4v14l-5-4H4zM17 9l5 6M22 9l-5 6",
};

function CtrlButton({ on = false, danger = false, label, icon, onClick, badge, disabled }: { on?: boolean; danger?: boolean; label: string; icon: string; onClick: () => void; badge?: number; disabled?: boolean }) {
  return (
    <button onClick={onClick} disabled={disabled} aria-label={label} aria-pressed={on} title={label}
      className={`relative flex min-w-[52px] flex-col items-center gap-1 rounded-xl px-2 py-1.5 text-[10px] transition disabled:opacity-40 ${danger ? "bg-[var(--hq-danger)] text-white hover:brightness-110" : on ? "bg-[var(--hq-paper)] text-[var(--hq-ink)]" : "text-[var(--hq-paper)] hover:bg-[var(--hq-ink-3)]"}`}>
      <Icon d={icon} />
      <span className="hidden sm:block">{label}</span>
      {badge ? <span className="absolute right-1 top-0.5 grid h-4 min-w-4 place-items-center rounded-full bg-[var(--hq-brand)] px-1 text-[9px] font-bold text-white">{badge}</span> : null}
    </button>
  );
}

function VideoEl({ stream, muted = true, className, onVideo }: { stream: MediaStream; muted?: boolean; className?: string; onVideo?: (v: HTMLVideoElement | null) => void }) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => { const v = ref.current; if (!v) return; v.srcObject = stream; void v.play().catch(() => {}); onVideo?.(v); return () => onVideo?.(null); }, [stream]); // eslint-disable-line react-hooks/exhaustive-deps
  return <video ref={ref} className={className} autoPlay playsInline muted={muted} />;
}

function AudioEl({ stream, muted }: { stream: MediaStream; muted: boolean }) {
  const ref = useRef<HTMLAudioElement>(null);
  useEffect(() => { if (ref.current) { ref.current.srcObject = stream; void ref.current.play().catch(() => {}); } }, [stream]);
  useEffect(() => { if (ref.current) ref.current.muted = muted; }, [muted]);
  return <audio ref={ref} autoPlay />;
}

export default function MeetingRoom({ token, role, meeting, room, identity, iceServers, turnConfigured, onExpired }: Props) {
  const client = useMemo(() => new MeetingClient(token, meeting, identity, iceServers), [token]); // eslint-disable-line react-hooks/exhaustive-deps
  const state = useSyncExternalStore(useCallback((l) => client.subscribe(l), [client]), () => client.state);
  const sceneRef = useRef<MeetingScene | null>(null);
  const [sceneReady, setSceneReady] = useState(0);
  const [panel, setPanel] = useState<Panel>(null);
  const [reactOpen, setReactOpen] = useState(false);
  const [leaveOpen, setLeaveOpen] = useState(false);
  const [endProvider, setEndProvider] = useState<"paystack" | "mpesa">("paystack");
  const [endMpesaAvailable, setEndMpesaAvailable] = useState(false);
  const [endPhone, setEndPhone] = useState("");
  const [retryProvider, setRetryProvider] = useState<"paystack" | "mpesa">("mpesa");
  const [retryPhone, setRetryPhone] = useState("");
  const [meteredPaymentStatus, setMeteredPaymentStatus] = useState<"checking" | "pending" | "paid" | "failed" | "review_required">("checking");
  const [fit, setFit] = useState(false);
  const [screenMenu, setScreenMenu] = useState(false);
  const [focus, setFocus] = useState(false);
  const [now, setNow] = useState(Date.now());
  const [levels, setLevels] = useState<Map<string, number>>(new Map());
  const [uploadMsg, setUploadMsg] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [floats, setFloats] = useState<{ k: number; emoji: string; name: string }[]>([]);
  const [joinedAt] = useState(Date.now());
  const fitHost = useRef<HTMLDivElement>(null);
  const docCanvas = useRef<HTMLCanvasElement>(document.createElement("canvas"));
  const sharedVideoRef = useRef<HTMLVideoElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const me = state.me;
  const isHost = me?.role === "host" || role === "host";

  useEffect(() => { client.connect(); return () => client.dispose(); }, [client]);
  useEffect(() => {
    let active = true;
    void api.config().then((config) => {
      if (!active) return;
      const ready = config.payments.providers?.mpesa === true;
      setEndMpesaAvailable(ready);
      setEndProvider(ready ? "mpesa" : "paystack");
    }).catch(() => {
      if (!active) return;
      setEndMpesaAvailable(false);
      setEndProvider("paystack");
    });
    return () => { active = false; };
  }, []);
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);
  useEffect(() => { if (client.notice) { setToast(client.notice); client.clearNotice(); const t = setTimeout(() => setToast(null), 3500); return () => clearTimeout(t); } }, [state, client]);
  useEffect(() => {
    if (state.phase.kind !== "closed" || client.paymentProvider !== "mpesa" || !client.paymentReference) return;
    let live = true;
    let timer: number | null = null;
    const check = async () => {
      try {
        const result = await api.verifyPayment(client.paymentReference!);
        if (!live) return;
        setMeteredPaymentStatus(result.status);
        if (result.status === "pending") timer = window.setTimeout(check, 3500);
      } catch {
        if (live) timer = window.setTimeout(check, 5000);
      }
    };
    setMeteredPaymentStatus("checking");
    void check();
    return () => { live = false; if (timer !== null) window.clearTimeout(timer); };
  }, [state.phase.kind, client.paymentProvider, client.paymentReference, client]);
  useEffect(() => { if (panel === "chat") client.markRead(); }, [panel, state.chat.length, client]);
  useEffect(() => { if (panel === "attendance") client.requestAttendance(); }, [panel, client, state.participants.size]);

  // ---------- 3D ----------
  const { ref: stageEl, error: stageError } = useStage((stage) => {
    const scene = new MeetingScene(stage, room, meeting.atmosphere, meeting.branding || meeting.title);
    sceneRef.current = scene;
    setSceneReady((n) => n + 1);
    void stage.enableBloom(0.25, 0.4, 0.92);
    return () => { scene.dispose(); sceneRef.current = null; };
  });
  const participants = useMemo(() => [...state.participants.values()].sort((a, b) => a.seat - b.seat), [state.participants]);
  // Only people who have been let in are at the table; the list also holds people still waiting or who have left.
  const inRoom = useMemo(() => new Map([...state.participants].filter(([, p]) => !p.state || p.state === "admitted")), [state.participants]);
  useEffect(() => { sceneRef.current?.sync(inRoom, me?.id, state.started); }, [inRoom, me?.id, state.started, sceneReady]);
  // People waiting to be let in stand in the lobby: the host sees them there, and a waiting guest sees themselves.
  const waitingHere = state.phase.kind === "waiting";
  useEffect(() => { sceneRef.current?.syncLobby(state.waiting.filter((w) => w.id !== me?.id), waitingHere ? identity : null); }, [state.waiting, waitingHere, me?.id, sceneReady]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!sceneReady) return;
    if (state.phase.kind === "waiting") sceneRef.current?.view("lobby", 0);
    else if (state.phase.kind === "in") { sceneRef.current?.view("seat", 3.2); setFocus(false); } // follow yourself in from the door
  }, [sceneReady, state.phase.kind]);
  useEffect(() => { if (sceneRef.current) sceneRef.current.onScreenClick = () => setScreenMenu(true); }, [sceneReady]);
  const toggleFocus = useCallback(() => setFocus((f) => { sceneRef.current?.view(f ? "seat" : "screen"); return !f; }), []);
  useEffect(() => {
    client.onReaction = (id, emoji) => {
      sceneRef.current?.react(id, emoji);
      const name = client.state.participants.get(id)?.name ?? "";
      const k = Math.random(); setFloats((f) => [...f, { k, emoji, name }]); setTimeout(() => setFloats((f) => f.filter((x) => x.k !== k)), 2400);
    };
  }, [client]);

  // ---------- Media streams ----------
  const streamOf = (p: Participant, kind: "mic" | "cam" | "screen"): MediaStream | null => {
    if (p.id === me?.id) return kind === "mic" ? client.micStream : kind === "cam" ? client.camStream : client.screenStream;
    const id = p.streams?.[kind];
    return id ? client.rtc.remoteStreams.get(id) ?? null : null;
  };
  const audioStreams = useMemo(() => {
    const m = new Map<string, MediaStream>();
    for (const p of participants) { const s = streamOf(p, "mic"); if (s && (p.mic || p.id === me?.id)) m.set(p.id, s); }
    return m;
  }, [state]); // eslint-disable-line react-hooks/exhaustive-deps
  useSpeaking(audioStreams, (lv) => {
    for (const p of participants) sceneRef.current?.setSpeaking(p.id, p.mic || (p.id === me?.id && client.talking) ? lv.get(p.id) ?? 0 : 0);
    setLevels(lv);
  });
  const camStreams = participants.map((p) => ({ p, s: p.cam ? streamOf(p, "cam") : null })).filter((x) => x.s) as { p: Participant; s: MediaStream }[];

  // ---------- Presentation on the virtual screen ----------
  const pres = state.presentation;
  const presStream = pres?.kind === "screen" ? (pres.by === me?.id ? client.screenStream : (pres.streamId ? client.rtc.remoteStreams.get(pres.streamId) ?? null : null)) : null;
  const [presError, setPresError] = useState<string | null>(null);
  const [sharedVideoUrl, setSharedVideoUrl] = useState<string | null>(null);
  useEffect(() => {
    const scene = sceneRef.current;
    setPresError(null);
    if (!pres) { scene?.setScreen(null); setSharedVideoUrl(null); return; }
    if (pres.kind === "file" && pres.fileId) {
      let live = true;
      if (pres.mime.startsWith("video/")) {
        setSharedVideoUrl(null);
        api.fileUrl(pres.fileId, meeting.code)
          .then((url) => { if (live) setSharedVideoUrl(url); })
          .catch(() => live && setPresError("The shared video could not be loaded."));
        return () => { live = false; };
      }
      setSharedVideoUrl(null);
      renderToCanvas(docCanvas.current, pres.fileId, meeting.code, pres.mime, pres.page)
        .then((aspect) => {
          if (!live) return;
          sceneRef.current?.setScreen(docCanvas.current, aspect);
          if (fitHost.current && !fitHost.current.contains(docCanvas.current)) fitHost.current.appendChild(docCanvas.current);
        })
        .catch(() => live && setPresError("The shared document could not be displayed."));
      return () => { live = false; };
    }
    setSharedVideoUrl(null);
  }, [pres?.kind, pres?.fileId, pres?.page, pres?.mime, sceneReady]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const video = sharedVideoRef.current;
    if (!video || !sharedVideoUrl) return;
    video.src = sharedVideoUrl;
    video.load();
    const apply = () => sceneRef.current?.setScreen(video, video.videoWidth && video.videoHeight ? video.videoWidth / video.videoHeight : 16 / 9);
    const failed = () => setPresError("This video format could not be played by your browser.");
    video.addEventListener("loadedmetadata", apply);
    video.addEventListener("error", failed);
    void video.play().catch(() => setPresError("Video autoplay was blocked. Open Fit and press Play."));
    return () => {
      video.removeEventListener("loadedmetadata", apply);
      video.removeEventListener("error", failed);
      video.pause();
      video.removeAttribute("src");
      video.load();
    };
  }, [sharedVideoUrl, sceneReady]);
  // Without WebGL there is no virtual screen, so shared content opens in the 2D view.
  useEffect(() => { if (stageError && pres) setFit(true); }, [stageError, pres?.kind, pres?.fileId]); // eslint-disable-line react-hooks/exhaustive-deps
  const onScreenVideo = useCallback((v: HTMLVideoElement | null) => {
    const scene = sceneRef.current; if (!scene) return;
    if (!v) { if (client.state.presentation?.kind !== "file") scene.setScreen(null); return; }
    const apply = () => scene.setScreen(v, v.videoWidth && v.videoHeight ? v.videoWidth / v.videoHeight : 16 / 9);
    if (v.readyState >= 1) apply(); v.onloadedmetadata = apply; v.onresize = apply;
  }, [client]);
  useEffect(() => { if (fit && fitHost.current && pres?.kind === "file") fitHost.current.appendChild(docCanvas.current); }, [fit, pres?.kind]);

  const pickFile = () => fileInput.current?.click();
  const onFile = async (f: File | undefined) => {
    if (!f) return;
    if (/\.(pptx?|key|odp)$/i.test(f.name)) { setUploadMsg("PowerPoint/Keynote files can't be rendered in the browser. Export the deck as PDF (File → Save as / Export → PDF) and present that — or share your screen."); return; }
    if (f.size > 50 * 1024 * 1024) { setUploadMsg("Files must be 50 MB or smaller."); return; }
    if (!["application/pdf", "image/png", "image/jpeg", "image/webp", "image/gif", "video/mp4", "video/webm", "video/quicktime"].includes(f.type)) { setUploadMsg("Present a PDF, image (PNG, JPEG, WebP, GIF), or video (MP4, WebM, MOV)."); return; }
    setUploadMsg(`Uploading ${f.name}…`);
    try {
      const pages = await countPages(f).catch((e) => { console.warn("[VenusHQ] PDF page count failed", e); return 1; });
      const { fileId } = await api.upload(meeting.id, meeting.code, f);
      client.presentFile({ fileId, fileName: f.name, mime: f.type, pages });
      setUploadMsg(null);
    } catch (e) { setUploadMsg((e as Error).message); }
  };

  // ---------- Keyboard: hold Space to talk, M to mute ----------
  useEffect(() => {
    const typing = (e: KeyboardEvent) => (e.target as HTMLElement)?.closest("input,textarea,select,[contenteditable]");
    const down = (e: KeyboardEvent) => {
      if (typing(e)) return;
      if (e.code === "Space" && !e.repeat) { e.preventDefault(); void client.pushToTalk(true); }
      if (e.key.toLowerCase() === "m" && !e.repeat) void client.setMic(!client.micEnabled);
      if (e.key.toLowerCase() === "f" && !e.repeat && !e.ctrlKey && !e.metaKey) toggleFocus();
      if (e.key === "Escape") { setPanel(null); setReactOpen(false); setFit(false); setScreenMenu(false); }
    };
    const up = (e: KeyboardEvent) => { if (e.code === "Space" && !typing(e)) void client.pushToTalk(false); };
    window.addEventListener("keydown", down); window.addEventListener("keyup", up);
    return () => { window.removeEventListener("keydown", down); window.removeEventListener("keyup", up); };
  }, [client, toggleFocus]);

  const phase = state.phase;
  const startedAt = meeting.startedAt ?? joinedAt;
  const hostPw = isHost ? getHostPassword(meeting.code) : null;
  const canPresentCtl = pres && (pres.by === me?.id || isHost);
  const [chatText, setChatText] = useState("");
  const sendChat = (e: FormEvent) => { e.preventDefault(); if (chatText.trim()) { client.chat(chatText); setChatText(""); } };
  const toggleFullscreen = () => { if (document.fullscreenElement) void document.exitFullscreen(); else void document.documentElement.requestFullscreen?.().catch(() => {}); };

  // ---------- Closed / waiting states ----------
  if (phase.kind === "closed") {
    return (
      <div className="vhq-root fixed inset-x-0 bottom-0 top-[68px] grid place-items-center bg-[var(--hq-ink)] p-6">
        <div className="panel max-w-md p-6 text-center">
          <VenusMark size={40} />
          <h1 className="display mt-4 text-2xl">{phase.reason === "ended" ? "The meeting has ended" : phase.reason === "left" ? "You left the meeting" : phase.reason === "rejected" ? "Not admitted" : phase.reason === "full" ? "The room is full" : phase.reason === "removed" ? "Removed from the meeting" : "Connection problem"}</h1>
          <p className="mt-2 text-sm text-[var(--hq-mist)]">{phase.message}</p>
          {phase.reason === "ended" && client.paymentProvider === "mpesa" && client.paymentReference && (
            <div className="mt-4 rounded-xl border border-[var(--hq-line)] p-4 text-left">
              <p className="text-sm font-medium">M-Pesa meeting invoice</p>
              {client.paymentAmountKes != null && <p className="mt-1 text-lg font-semibold tabular-nums">KSh {client.paymentAmountKes.toLocaleString("en-KE")}</p>}
              {client.paymentFxRate != null && <p className="mt-1 text-xs text-[var(--hq-mist)]">USD/KES {client.paymentFxRate.toFixed(4)} · rate date {client.paymentFxDate ?? "latest available"}</p>}
              <p className="mt-2 text-sm" role="status">{meteredPaymentStatus === "paid" ? "Payment confirmed. Thank you." : meteredPaymentStatus === "failed" ? "M-Pesa did not complete this payment. You can retry below." : meteredPaymentStatus === "review_required" ? "Payment received a mismatched callback and needs manual review. Please contact Venus support; do not pay again." : meteredPaymentStatus === "checking" ? "Checking M-Pesa payment status…" : (client.paymentMessage || "STK prompt sent. Enter your PIN on your phone; confirmation will appear here.")}</p>
              {meteredPaymentStatus === "failed" && (
                <div className="mt-3 space-y-2">
                  <label className="block text-xs font-medium" htmlFor="meeting-retry-provider">Retry payment with</label>
                  <select id="meeting-retry-provider" className="field" value={retryProvider} onChange={(event) => setRetryProvider(event.target.value as "paystack" | "mpesa")}>
                    <option value="mpesa">M-Pesa</option><option value="paystack">Paystack</option>
                  </select>
                  {retryProvider === "mpesa" && <>
                    <label className="block text-xs font-medium" htmlFor="meeting-retry-phone">M-Pesa phone number</label>
                    <input id="meeting-retry-phone" className="field" type="tel" inputMode="tel" autoComplete="tel" placeholder="0712345678" value={retryPhone} onChange={(event) => setRetryPhone(event.target.value)} />
                  </>}
                  <button className="btn-primary w-full" disabled={retryProvider === "mpesa" && retryPhone.trim().length < 9} onClick={() => client.end(retryProvider, retryPhone)}>Retry payment</button>
                </div>
              )}
            </div>
          )}
          {phase.reason === "ended" && client.paymentUrl && (
            <a className="btn-primary mt-4 inline-flex" href={client.paymentUrl} target="_blank" rel="noreferrer">Pay meeting invoice with Paystack</a>
          )}
          <div className="mt-6 flex flex-wrap justify-center gap-2">
            {(phase.reason === "left" || phase.reason === "error") && <button className="btn-primary" onClick={() => (phase.reason === "error" ? onExpired() : window.location.reload())}>Rejoin</button>}
            <Link to="/host-meeting" className="btn-ghost">Back to the tower</Link>
            <Link to="/host-meeting/new" className="btn-ghost">Host a meeting</Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="vhq-root fixed inset-x-0 bottom-0 top-[68px] overflow-hidden bg-[var(--hq-ink)] text-[var(--hq-paper)]">
      <div ref={stageEl} className="absolute inset-0" role="img" aria-label={`3D view of the ${room.name} with participants`} />
      {stageError && <Fallback3D message={stageError} title={room.name} />}

      {/* Hidden media: remote audio + screen video source for the 3D screen */}
      <div className="hidden">
        {participants.filter((p) => p.id !== me?.id).map((p) => { const s = streamOf(p, "mic"); return s ? <AudioEl key={p.id + s.id} stream={s} muted={client.speakersOff} /> : null; })}
        {presStream && <VideoEl key={presStream.id} stream={presStream} onVideo={onScreenVideo} />}
      </div>
      <video
        ref={sharedVideoRef}
        className={fit && pres?.kind === "file" && pres.mime.startsWith("video/")
          ? "absolute left-1/2 top-1/2 z-20 max-h-[calc(100vh-14rem)] max-w-[calc(100%-2rem)] -translate-x-1/2 -translate-y-1/2 rounded-lg"
          : "pointer-events-none absolute -left-[9999px] top-0 h-px w-px opacity-0"}
        muted playsInline autoPlay loop
        controls={Boolean(fit && pres?.kind === "file" && pres.mime.startsWith("video/"))}
        onClick={(event) => event.stopPropagation()}
      />

      {/* Header */}
      <header className="absolute left-3 top-3 z-20 flex max-w-[calc(100%-1.5rem)] items-center gap-3 md:left-5 md:top-5">
        <div className="panel flex items-center gap-3 px-3 py-2">
          <VenusMark size={26} />
          <div className="min-w-0">
            <p className="truncate text-sm font-medium">{meeting.title}</p>
            <p className="truncate text-[11px] text-[var(--hq-mist)]">{room.name} · {floorLabel(room.floor)} · <span className="tabular-nums">{fmtTime(now - startedAt)}</span> · {participants.filter((p) => p.connected).length} in room</p>
          </div>
          {phase.kind === "reconnecting" && <span className="chip border-[var(--hq-brand)]/50 text-[var(--hq-brand)]">Reconnecting…</span>}
          {state.inPerson && <span className="chip" title="In-person mode: speakers are off on every device">In-person</span>}
        </div>
      </header>
      {isHost && (
        <div className="absolute right-3 top-3 z-20 md:right-5 md:top-5">
          <HostSpendTimer code={meeting.code} initialBilling={meeting.billing ?? NO_BILLING} initialStartedAt={meeting.startedAt} />
        </div>
      )}

      {/* Camera tiles */}
      {camStreams.length > 0 && (
        <div className="absolute right-3 top-3 z-20 flex max-h-[45vh] flex-col gap-2 overflow-y-auto md:right-5 md:top-5">
          {camStreams.map(({ p, s }) => (
            <figure key={p.id + s.id} className={`relative w-36 overflow-hidden rounded-xl border bg-black md:w-44 ${(levels.get(p.id) ?? 0) > 0.08 && p.mic ? "border-[var(--hq-brand)]" : "border-[var(--hq-line)]"}`}>
              <VideoEl stream={s} className={`aspect-[4/3] w-full object-cover ${p.id === me?.id ? "-scale-x-100" : ""}`} onVideo={(v) => sceneRef.current?.setVideo(p.id, v)} />
              <figcaption className="absolute bottom-1 left-1 rounded bg-black/60 px-1.5 text-[10px]">{p.id === me?.id ? "You" : p.name}</figcaption>
            </figure>
          ))}
        </div>
      )}

      {/* Presentation bar */}
      {pres && (
        <div className="absolute left-1/2 top-20 z-20 flex -translate-x-1/2 items-center gap-2 rounded-full border border-[var(--hq-line)] bg-[var(--hq-ink-2)]/90 px-3 py-1.5 text-xs backdrop-blur md:top-5">
          <span className="text-[var(--hq-mist)]">{pres.by === me?.id ? "You are presenting" : `${pres.byName} is presenting`}{pres.kind === "file" ? ` · ${pres.fileName} · ${pres.page}/${pres.pages}` : " · screen"}</span>
          {pres.kind === "file" && canPresentCtl && <>
            <button className="rounded-full px-2 hover:bg-[var(--hq-ink-3)]" aria-label="Previous page" disabled={pres.page <= 1} onClick={() => client.setPage(pres.page - 1)}>‹</button>
            <button className="rounded-full px-2 hover:bg-[var(--hq-ink-3)]" aria-label="Next page" disabled={pres.page >= pres.pages} onClick={() => client.setPage(pres.page + 1)}>›</button>
          </>}
          <button className="rounded-full px-2 py-0.5 hover:bg-[var(--hq-ink-3)]" onClick={() => setFit(!fit)}>{fit ? "Back to the room" : "Fit"}</button>
          <button className="rounded-full px-2 py-0.5 hover:bg-[var(--hq-ink-3)]" onClick={toggleFocus}>{focus ? "Back to my seat" : "Focus on screen"}</button>
          {canPresentCtl && <button className="rounded-full px-2 py-0.5 text-[var(--hq-danger)] hover:bg-[var(--hq-ink-3)]" onClick={() => client.stopPresenting()}>Stop</button>}
          {presError && <span className="text-[var(--hq-danger)]">{presError}</span>}
        </div>
      )}
      {fit && pres && (
        <div className="absolute inset-0 z-10 grid place-items-center bg-black/90 p-4 pb-28 pt-24" onClick={() => setFit(false)}>
          {pres.kind === "file" ? (pres.mime.startsWith("video/")
            ? sharedVideoUrl ? null : <p className="text-[var(--hq-mist)]">Loading shared video…</p>
            : <div ref={fitHost} className="max-h-full max-w-full [&>canvas]:max-h-[calc(100vh-14rem)] [&>canvas]:max-w-full [&>canvas]:rounded-lg [&>canvas]:shadow-2xl" />)
            : presStream ? <VideoEl stream={presStream} className="max-h-full max-w-full rounded-lg" />
              : <p className="text-[var(--hq-mist)]">Waiting for the shared screen…</p>}
        </div>
      )}

      {/* Floating reactions */}
      <div className="pointer-events-none absolute bottom-28 left-6 z-20 flex flex-col-reverse gap-1">
        {floats.map((f) => <div key={f.k} className="reaction-float text-3xl" aria-label={`${f.name} reacted ${f.emoji}`}>{f.emoji}<span className="ml-1 align-middle text-xs text-white/80">{f.name}</span></div>)}
      </div>

      {/* Toasts & media errors */}
      <div className={`absolute bottom-28 left-0 z-30 flex flex-col items-center gap-2 px-4 ${panel ? "right-0 md:right-[360px]" : "right-0"}`} aria-live="polite">
        {toast && <div className="fade-in rounded-full bg-[var(--hq-ink-2)]/95 px-4 py-2 text-sm shadow-lg">{toast}</div>}
        {client.mediaError && <div className="fade-in max-w-md rounded-xl border border-[var(--hq-danger)]/50 bg-[var(--hq-ink-2)]/95 px-4 py-2 text-sm text-[var(--hq-danger)]">{client.mediaError}</div>}
        {uploadMsg && <div className="fade-in flex max-w-md items-start gap-2 rounded-xl border border-[var(--hq-line)] bg-[var(--hq-ink-2)]/95 px-4 py-2 text-sm">{uploadMsg}<button className="text-[var(--hq-mist)]" onClick={() => setUploadMsg(null)} aria-label="Dismiss">✕</button></div>}
        {client.talking && !client.micEnabled && <div className="rounded-full bg-[var(--hq-brand)] px-3 py-1 text-xs font-medium text-white">Talking — release Space to mute</div>}
      </div>

      {/* Host: start meeting / waiting quick bar */}
      {isHost && phase.kind === "in" && (!state.started || state.waiting.length > 0) && (
        <div className="absolute left-3 top-20 z-20 w-72 md:left-5 md:top-24">
          <div className="panel p-3">
            {!state.started && <><p className="text-sm">{meeting.entry === "together" ? "You're in the room, standing by your chair. Guests wait in the lobby until you start." : "You're in the room, standing by your chair."}</p><button className="btn-primary mt-2 w-full" onClick={() => client.start()}>Take my seat and start the meeting</button></>}
            {state.waiting.length > 0 && (
              <div className="mt-2">
                <p className="text-xs text-[var(--hq-mist)]">{state.waiting.length} waiting in the lobby</p>
                <ul className="mt-1 space-y-1">{state.waiting.slice(0, 4).map((w) => <li key={w.id} className="flex items-center justify-between gap-2 text-sm"><span className="truncate">{w.name}</span><span className="flex gap-1"><button className="btn-primary !px-2 !py-1 text-xs" onClick={() => client.admit(w.id)}>Admit</button><button className="btn-ghost !px-2 !py-1 text-xs" onClick={() => client.reject(w.id)}>Reject</button></span></li>)}</ul>
                {state.waiting.length > 1 && <button className="btn-ghost mt-2 w-full !py-1.5 text-xs" onClick={() => client.admitAll()}>Admit everyone</button>}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Side panel */}
      {panel && (
        <aside className="absolute inset-x-0 bottom-[76px] top-auto z-30 flex max-h-[60vh] flex-col rounded-t-2xl border-t border-[var(--hq-line)] bg-[var(--hq-ink-2)]/97 backdrop-blur md:inset-y-0 md:bottom-0 md:left-auto md:right-0 md:max-h-none md:w-[360px] md:rounded-none md:border-l md:border-t-0">
          <div className="flex items-center gap-1 border-b border-[var(--hq-line)] p-2">
            {(["chat", "people", ...(isHost ? ["attendance"] : [])] as Panel[]).map((p) => <button key={p} onClick={() => setPanel(p)} className={`rounded-lg px-3 py-1.5 text-sm capitalize ${panel === p ? "bg-[var(--hq-ink-3)] text-[var(--hq-paper)]" : "text-[var(--hq-mist)]"}`}>{p === "people" ? `Participants (${participants.length})` : p}</button>)}
            <button className="ml-auto rounded-lg px-2 py-1 text-[var(--hq-mist)] hover:text-[var(--hq-paper)]" onClick={() => setPanel(null)} aria-label="Close panel">✕</button>
          </div>
          {panel === "chat" && (
            <>
              <ol className="flex-1 space-y-3 overflow-y-auto p-3 text-sm" aria-live="polite">
                {state.chat.length === 0 && <li className="text-[var(--hq-mist)]">Messages to everyone in the room appear here.</li>}
                {state.chat.map((c) => <li key={c.id}><p className="text-xs text-[var(--hq-mist)]"><span className={c.from === me?.id ? "text-[var(--hq-brand)]" : "text-[var(--hq-paper)]"}>{c.from === me?.id ? "You" : c.name}</span> · {new Date(c.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</p><p className="whitespace-pre-wrap break-words">{c.text}</p></li>)}
              </ol>
              <form onSubmit={sendChat} className="flex gap-2 border-t border-[var(--hq-line)] p-2"><input className="field" value={chatText} onChange={(e) => setChatText(e.target.value)} placeholder="Message everyone" maxLength={1000} aria-label="Chat message" /><button className="btn-primary">Send</button></form>
            </>
          )}
          {panel === "people" && (
            <div className="flex-1 overflow-y-auto p-3">
              <div className="mb-4 space-y-2 rounded-xl border border-[var(--hq-line)] p-3">
                <p className="eyebrow">Invite participants</p>
                <div className="space-y-1">
                  <p className="text-[11px] text-[var(--hq-mist)]">Meeting link</p>
                  <code className="block break-all rounded-lg bg-[var(--hq-ink)] px-2 py-2 text-xs">{meetingUrl(meeting.code)}</code>
                </div>
                <div className="space-y-1">
                  <p className="text-[11px] text-[var(--hq-mist)]">Meeting code</p>
                  <code className="block rounded-lg bg-[var(--hq-ink)] px-2 py-2 text-xs">{meeting.code}</code>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <CopyButton text={meetingUrl(meeting.code)} label="Copy link" className="btn-ghost !py-1.5 text-xs" />
                  <CopyButton text={meeting.code} label="Copy code" className="btn-ghost !py-1.5 text-xs" />
                  {isHost && hostPw
                    ? <CopyButton text={invitationText(meeting.title, meeting.code, hostPw)} label="Copy full invitation" className="btn-primary col-span-2 !py-1.5 text-xs" />
                    : <p className="col-span-2 text-[11px] text-[var(--hq-mist)]">{isHost ? "The password is only available in the session where the meeting was created. Use the original invitation if this page was refreshed." : "Ask the host for the meeting password before sharing this invitation."}</p>}
                </div>
              </div>
              {isHost && (
                <div className="mb-4 space-y-2 rounded-xl border border-[var(--hq-line)] p-3">
                  <p className="eyebrow">Host controls</p>
                  <div className="grid grid-cols-2 gap-2">
                    <button className="btn-ghost !py-1.5 text-xs" onClick={() => client.muteAll()}>Mute everyone</button>
                    <button className="btn-ghost !py-1.5 text-xs" onClick={() => client.lowerHands()}>Lower all hands</button>
                    {!state.started && <button className="btn-primary col-span-2 !py-1.5 text-xs" onClick={() => client.start()}>Take my seat and start the meeting</button>}
                  </div>
                  <label className="mt-1 flex items-start gap-2 text-xs"><input type="checkbox" className="mt-0.5 accent-[var(--vhq-blue)]" checked={state.inPerson} onChange={(e) => client.setInPerson(e.target.checked)} /><span><strong>In-person mode</strong> — everyone is in one physical room. Turns off every device's speaker to prevent echo and feedback; microphones still work.</span></label>
                  {state.waiting.length > 0 && (
                    <div className="pt-2"><p className="text-xs text-[var(--hq-mist)]">Waiting in the lobby</p>
                      <ul className="mt-1 space-y-1">{state.waiting.map((w) => <li key={w.id} className="flex items-center justify-between text-sm"><span className="truncate">{w.name}</span><span className="flex gap-1"><button className="btn-primary !px-2 !py-1 text-xs" onClick={() => client.admit(w.id)}>Admit</button><button className="btn-ghost !px-2 !py-1 text-xs" onClick={() => client.reject(w.id)}>Reject</button></span></li>)}</ul>
                    </div>
                  )}
                </div>
              )}
              <ul className="space-y-1">
                {participants.map((p) => (
                  <li key={p.id} className="flex items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-[var(--hq-ink-3)]">
                    <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-full text-xs font-semibold ${(levels.get(p.id) ?? 0) > 0.08 && p.mic ? "ring-2 ring-[var(--hq-brand)]" : ""}`} style={{ background: p.avatar.outfit, color: p.avatar.accent }}>{p.name.slice(0, 1).toUpperCase()}</span>
                    <span className="min-w-0 flex-1"><span className="block truncate text-sm">{p.name}{p.id === me?.id ? " (you)" : ""}</span><span className="block text-[11px] text-[var(--hq-mist)]">{p.role === "host" ? "Host" : "Guest"}{!p.connected ? " · reconnecting" : ""}</span></span>
                    {p.hand && <span title="Hand raised">✋</span>}
                    <span className="text-[var(--hq-mist)]" title={p.mic ? "Microphone on" : "Muted"}><Icon d={p.mic ? ICONS.mic : ICONS.micOff} className="h-4 w-4" /></span>
                    {isHost && p.id !== me?.id && <button className="text-[11px] text-[var(--hq-mist)] hover:text-[var(--hq-danger)]" onClick={() => client.remove(p.id)}>Remove</button>}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {panel === "attendance" && isHost && (
            <div className="flex-1 overflow-y-auto p-3">
              <table className="w-full text-left text-xs">
                <thead className="text-[var(--hq-mist)]"><tr><th className="py-1">Name</th><th>Joined</th><th>Time in room</th></tr></thead>
                <tbody>{(client.attendance ?? []).map((r, i) => <tr key={i} className="border-t border-[var(--hq-line)]"><td className="py-1.5">{r.name}{r.role === "host" ? " (host)" : ""}</td><td>{new Date(r.joinedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</td><td className="tabular-nums">{fmtTime((r.leftAt ?? now) - r.joinedAt)}{r.leftAt ? "" : " · here"}</td></tr>)}</tbody>
              </table>
              <button className="btn-primary mt-4 w-full" disabled={!client.attendance?.length} onClick={() => attendanceCsv(client.attendance ?? [], meeting.title)}>Download attendance (CSV)</button>
            </div>
          )}
        </aside>
      )}

      {/* Control bar */}
      <nav className={`absolute bottom-0 left-0 z-20 flex justify-center p-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] md:p-4 ${panel ? "right-0 md:right-[360px]" : "right-0"}`} aria-label="Meeting controls">
        <div className="panel flex max-w-full items-center gap-0.5 overflow-x-auto p-1.5">
          <CtrlButton label={client.micEnabled ? "Mute" : "Unmute"} icon={client.micEnabled ? ICONS.mic : ICONS.micOff} on={client.micEnabled} onClick={() => void client.setMic(!client.micEnabled)} />
          <CtrlButton label={client.camStream ? "Camera off" : "Camera on"} icon={client.camStream ? ICONS.cam : ICONS.camOff} on={Boolean(client.camStream)} onClick={() => void client.setCam(!client.camStream)} />
          <CtrlButton label="Share screen" icon={ICONS.screen} on={Boolean(client.screenStream)} onClick={() => void client.shareScreen(!client.screenStream)} />
          <CtrlButton label="Upload file" icon={ICONS.present} onClick={pickFile} />
          <CtrlButton label={focus ? "Back to seat" : "Focus screen"} icon={ICONS.view} on={focus} onClick={toggleFocus} />
          <span className="mx-1 h-8 w-px bg-[var(--hq-line)]" />
          <CtrlButton label={me?.hand ? "Lower hand" : "Raise hand"} icon={ICONS.hand} on={Boolean(me?.hand)} onClick={() => client.hand(!me?.hand)} />
          <div className="relative">
            <CtrlButton label="React" icon={ICONS.smile} on={reactOpen} onClick={() => setReactOpen(!reactOpen)} />
            {reactOpen && <div className="panel absolute bottom-full left-1/2 mb-2 flex -translate-x-1/2 gap-1 p-1.5">{REACTIONS.map((r) => <button key={r} className="rounded-lg p-1.5 text-xl hover:bg-[var(--hq-ink-3)]" onClick={() => { client.react(r); setReactOpen(false); }} aria-label={`React ${r}`}>{r}</button>)}</div>}
          </div>
          <CtrlButton label="Chat" icon={ICONS.chat} on={panel === "chat"} badge={panel === "chat" ? 0 : state.unread} onClick={() => setPanel(panel === "chat" ? null : "chat")} />
          <CtrlButton label="People" icon={ICONS.people} on={panel === "people"} badge={isHost ? state.waiting.length : 0} onClick={() => setPanel(panel === "people" ? null : "people")} />
          <span className="mx-1 h-8 w-px bg-[var(--hq-line)]" />
          <ViewMenu onView={(v) => { sceneRef.current?.view(v); setFocus(v === "screen"); }} />
          <CtrlButton label={client.speakersOff ? "Speaker off" : "Speaker"} icon={client.speakersOff ? ICONS.speakerOff : ICONS.speaker} on={client.personalSpeakerOff} onClick={() => client.setPersonalSpeaker(!client.personalSpeakerOff)} disabled={state.inPerson} />
          <CtrlButton label="Full screen" icon={ICONS.full} onClick={toggleFullscreen} />
          <CtrlButton label="Leave" icon={ICONS.leave} danger onClick={() => setLeaveOpen(true)} />
        </div>
      </nav>
      <input ref={fileInput} type="file" className="hidden" accept="application/pdf,image/png,image/jpeg,image/webp,image/gif,video/mp4,video/webm,video/quicktime,.mp4,.webm,.mov" onChange={(e) => { void onFile(e.target.files?.[0]); e.target.value = ""; }} />

      {/* The wall screen: opened by clicking the screen in the room */}
      {screenMenu && phase.kind === "in" && (
        <div className="absolute inset-0 z-40 grid place-items-center bg-black/50 p-6" role="dialog" aria-modal="true" aria-labelledby="screen-title" onClick={() => setScreenMenu(false)}>
          <div className="panel w-full max-w-sm p-5" onClick={(e) => e.stopPropagation()}>
            <h2 id="screen-title" className="display text-xl">Meeting room screen</h2>
            <p className="mt-1 text-sm text-[var(--hq-mist)]">{pres ? (pres.by === me?.id ? "You are presenting on the wall screen." : `${pres.byName} is presenting on the wall screen.`) : "Put your laptop screen or a file on the wall screen. Everyone in the room sees it, on the wall and on their laptop."}</p>
            <div className="mt-5 flex flex-col gap-2">
              <button className="btn-primary" autoFocus onClick={() => { setScreenMenu(false); void client.shareScreen(!client.screenStream); }}>{client.screenStream ? "Stop sharing my screen" : "Share my laptop screen"}</button>
              <button className="btn-ghost" onClick={() => { setScreenMenu(false); pickFile(); }}>Upload a file from this device</button>
              <p className="text-[11px] text-[var(--hq-mist)]">PDFs, images (PNG/JPEG/WebP/GIF), and videos (MP4/WebM/MOV), up to 50 MB. Export slide decks as PDF first.</p>
              <button className="btn-ghost" onClick={() => { setScreenMenu(false); if (!focus) toggleFocus(); }}>Focus on the screen</button>
              {canPresentCtl && !client.screenStream && <button className="btn-ghost text-[var(--hq-danger)]" onClick={() => { setScreenMenu(false); client.stopPresenting(); }}>Clear the screen</button>}
              <button className="btn-ghost" onClick={() => setScreenMenu(false)}>Close</button>
            </div>
          </div>
        </div>
      )}

      {/* Lobby: a waiting guest stands in the 3D lobby, so the card stays out of the way */}
      {phase.kind === "connecting" && (
        <div className="absolute inset-0 z-40 grid place-items-center bg-[var(--hq-ink)]/80 p-6 backdrop-blur-sm">
          <div className="panel max-w-md p-6 text-center">
            <p className="eyebrow">Lobby · {room.name}</p>
            <h2 className="display mt-3 text-2xl">Connecting to VenusHQ…</h2>
            <div className="mx-auto mt-5 h-1 w-40 overflow-hidden rounded bg-[var(--hq-line)]"><div className="h-full w-1/3 animate-[fadeIn_1.2s_ease-in-out_infinite_alternate] bg-[var(--hq-brand)]" /></div>
          </div>
        </div>
      )}
      {phase.kind === "waiting" && (
        <div className={`absolute inset-x-0 z-40 flex justify-center p-4 ${stageError ? "inset-y-0 items-center bg-[var(--hq-ink)]/80" : "bottom-0 pb-[max(1rem,env(safe-area-inset-bottom))]"}`}>
          <div className="panel w-full max-w-md p-5 text-center">
            <p className="eyebrow">Lobby · {room.name}</p>
            <h2 className="display mt-2 text-xl">{phase.lobby ? "Waiting for the host to let you in" : "Waiting for the host to start the meeting"}</h2>
            <p className="mt-1.5 text-sm text-[var(--hq-mist)]">{!phase.hostPresent ? "The host hasn't arrived yet. You'll walk in automatically when admitted." : "You're in the lobby. You'll walk in as soon as you're admitted."}</p>
            <div className="mx-auto mt-4 h-1 w-40 overflow-hidden rounded bg-[var(--hq-line)]"><div className="h-full w-1/3 animate-[fadeIn_1.2s_ease-in-out_infinite_alternate] bg-[var(--hq-brand)]" /></div>
            <button className="btn-ghost mt-4" onClick={() => { client.leave(); navigate("/host-meeting"); }}>Leave lobby</button>
          </div>
        </div>
      )}

      {/* Leave dialog */}
      {leaveOpen && (
        <div className="absolute inset-0 z-50 grid place-items-center bg-black/60 p-6" role="dialog" aria-modal="true" aria-labelledby="leave-title">
          <div className="panel w-full max-w-sm p-5">
            <h2 id="leave-title" className="display text-xl">Leave the meeting?</h2>
            <p className="mt-1 text-sm text-[var(--hq-mist)]">{isHost ? "You can leave and let the meeting continue, or end it for everyone." : "You can rejoin with the same link and password."}</p>
            {isHost && meeting.billing.plan === "metered" && (
              <div className="mt-4 space-y-2 rounded-xl border border-[var(--hq-line)] p-3">
                <p className="text-xs text-[var(--hq-mist)]">The final invoice is calculated at $5/hour, rounded up by the minute.</p>
                <label className="block text-xs font-medium" htmlFor="meeting-end-provider">Payment method</label>
                <select id="meeting-end-provider" className="field" value={endProvider} onChange={(event) => setEndProvider(event.target.value as "paystack" | "mpesa")}>
                  <option value="paystack">Paystack</option><option value="mpesa" disabled={!endMpesaAvailable}>M-Pesa{!endMpesaAvailable ? " · Unavailable" : " · Default"}</option>
                </select>
                {endProvider === "mpesa" && <>
                  <label className="block text-xs font-medium" htmlFor="meeting-end-phone">M-Pesa phone number</label>
                  <input id="meeting-end-phone" className="field" type="tel" inputMode="tel" autoComplete="tel" placeholder="0712345678" value={endPhone} onChange={(event) => setEndPhone(event.target.value)} />
                  <p className="text-[11px] text-[var(--hq-mist)]">The STK PIN prompt will be sent when the meeting ends. Never share your PIN with Venus.</p>
                </>}
              </div>
            )}
            <div className="mt-5 flex flex-col gap-2">
              <button className="btn-ghost" onClick={() => setLeaveOpen(false)} autoFocus>Stay</button>
              <button className="btn-ghost" onClick={() => { setLeaveOpen(false); client.leave(); }}>Leave</button>
              {isHost && <button className="btn-danger" disabled={meeting.billing.plan === "metered" && endProvider === "mpesa" && endPhone.trim().length < 9} onClick={() => { setLeaveOpen(false); client.end(meeting.billing.plan === "metered" ? endProvider : "paystack", endPhone); }}>End for everyone</button>}
            </div>
          </div>
        </div>
      )}
      {!turnConfigured && phase.kind === "in" && participants.length > 1 && <TurnHint />}
    </div>
  );
}

function ViewMenu({ onView }: { onView: (v: "seat" | "screen" | "overview") => void }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="relative">
      <CtrlButton label="Room view" icon={ICONS.view} on={open} onClick={() => setOpen(!open)} />
      {open && (
        <div className="panel absolute bottom-full left-1/2 mb-2 w-44 -translate-x-1/2 p-1 text-sm">
          {([["seat", "Back to my seat"], ["screen", "Look at screen"], ["overview", "Whole room"]] as const).map(([k, l]) => <button key={k} className="block w-full rounded-lg px-3 py-2 text-left hover:bg-[var(--hq-ink-3)]" onClick={() => { onView(k); setOpen(false); }}>{l}</button>)}
          <p className="px-3 pb-1 pt-1 text-[11px] text-[var(--hq-mist)]">Drag to look around · scroll or pinch to zoom</p>
        </div>
      )}
    </div>
  );
}

function TurnHint() {
  const [hide, setHide] = useState(false);
  if (hide) return null;
  return (
    <div className="absolute bottom-28 right-3 z-20 hidden max-w-xs rounded-xl border border-[var(--hq-line)] bg-[var(--hq-ink-2)]/90 p-3 text-[11px] text-[var(--hq-mist)] md:block">
      Audio/video connect peer-to-peer. If someone can't hear you, their network may require a TURN relay (not configured on this server).
      <button className="ml-1 text-[var(--hq-paper)] underline" onClick={() => setHide(true)}>Dismiss</button>
    </div>
  );
}
