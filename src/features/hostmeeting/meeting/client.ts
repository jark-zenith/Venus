import { MeshRtc } from "./rtc";
import type { ChatEntry, MeetingState, Participant, Presentation, Waiting, AttendanceRecord } from "./types";
import type { MeetingPublic } from "../lib/api";
import type { Identity } from "../lib/prefs";
import { clientId } from "../lib/prefs";

type Listener = () => void;

/**
 * Meeting session: WebSocket presence/control channel (with automatic reconnection) plus local
 * media and the WebRTC mesh. UI subscribes via `subscribe` and reads `state`.
 * Business logic lives here — the 3D scene only renders what this exposes.
 */
export class MeetingClient {
  state: MeetingState;
  rtc: MeshRtc;
  micStream: MediaStream | null = null;
  camStream: MediaStream | null = null;
  screenStream: MediaStream | null = null;
  attendance: AttendanceRecord[] | null = null;
  notice: string | null = null;
  mediaError: string | null = null;
  personalSpeakerOff = false;
  private ws: WebSocket | null = null;
  private listeners = new Set<Listener>();
  private retry = 0;
  private closedByUs = false;
  private pingTimer = 0;
  private micOn = false;
  private everOpened = false;
  private failedOpens = 0;
  private pttHeld = false;
  onReaction: (id: string, emoji: string) => void = () => {};

  constructor(private token: string, meeting: MeetingPublic, private identity: Identity, iceServers: RTCIceServer[]) {
    this.state = { phase: { kind: "connecting" }, me: null, meeting, participants: new Map(), chat: [], presentation: null, waiting: [], started: false, inPerson: meeting.inPerson, unread: 0 };
    this.rtc = new MeshRtc(() => this.state.me?.id ?? "", iceServers, (to, data) => this.send({ t: "signal", to, data }));
    this.rtc.onRemoteStream = () => this.emit();
  }

  subscribe(l: Listener) { this.listeners.add(l); return () => { this.listeners.delete(l); }; }
  private emit() { this.state = { ...this.state }; this.listeners.forEach((l) => l()); }
  private send(msg: unknown) { if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(msg)); }

  connect() {
    this.closedByUs = false;
    const proto = location.protocol === "https:" ? "wss" : "ws";
    const ws = new WebSocket(`${proto}://${location.host}/ws?token=${encodeURIComponent(this.token)}`);
    this.ws = ws;
    ws.onopen = () => {
      this.retry = 0; this.everOpened = true; this.failedOpens = 0;
      ws.send(JSON.stringify({ t: "hello", name: this.identity.name, avatar: this.identity.avatar, clientId: clientId() }));
      clearInterval(this.pingTimer);
      this.pingTimer = window.setInterval(() => this.send({ t: "ping" }), 20000);
    };
    ws.onmessage = (e) => { try { this.handle(JSON.parse(e.data)); } catch (err) { console.warn(err); } };
    ws.onclose = (e) => {
      clearInterval(this.pingTimer);
      if (this.ws !== ws) return;
      if (this.closedByUs || this.state.phase.kind === "closed") return;
      if (e.code === 4001) { this.state.phase = { kind: "closed", reason: "error", message: "This meeting was opened in another tab or window." }; this.emit(); return; }
      if (!this.everOpened && ++this.failedOpens >= 3) {
        this.state.phase = { kind: "closed", reason: "error", message: "VenusHQ couldn't connect you to this meeting. Your session may have expired, or the meeting service is unreachable." };
        this.emit(); return;
      }
      this.state.phase = { kind: "reconnecting" }; this.emit();
      const delay = Math.min(15000, 600 * 2 ** this.retry++);
      setTimeout(() => { if (!this.closedByUs) this.connect(); }, delay);
    };
  }

  private upsert(p: Participant) { this.state.participants = new Map(this.state.participants).set(p.id, p); if (this.state.me?.id === p.id) this.state.me = p; }

  private handle(m: Record<string, any>) {
    switch (m.t) {
      case "lobby":
        if (m.status === "waiting") this.state.phase = { kind: "waiting", lobby: m.lobby, together: m.together ?? false, started: m.started, hostPresent: m.hostPresent };
        else this.state.phase = { kind: "closed", reason: m.status === "rejected" ? "rejected" : m.status === "full" ? "full" : "error", message: m.message ?? "" };
        break;
      case "welcome": {
        this.state.me = m.you; this.state.phase = { kind: "in" };
        this.state.participants = new Map([[m.you.id, m.you], ...(m.participants as Participant[]).map((p) => [p.id, p] as [string, Participant])]);
        this.state.chat = m.chat; this.state.presentation = m.presentation; this.state.inPerson = m.inPerson; this.state.started = m.started; this.state.meeting = m.meeting;
        if (m.reconnected) this.rtc.close();
        this.rtc.connectTo((m.participants as Participant[]).map((p) => p.id));
        // re-publish our media state after a reconnect
        if (this.micStream || this.camStream || this.screenStream) this.publishMedia();
        break;
      }
      case "joined": this.upsert(m.p); this.rtc.connectTo([m.p.id]); this.notice = `${m.p.name} joined`; break;
      case "updated": this.upsert(m.p); break;
      case "left": { const ps = new Map(this.state.participants); const who = ps.get(m.id); ps.delete(m.id); this.state.participants = ps; this.rtc.removePeer(m.id); if (who) this.notice = `${who.name} ${m.reason === "removed" ? "was removed" : "left"}`; break; }
      case "signal": void this.rtc.handleSignal(m.from, m.data); return;
      case "chat": this.state.chat = [...this.state.chat, m.entry as ChatEntry].slice(-300); if (m.entry.from !== this.state.me?.id) this.state.unread++; break;
      case "react": this.onReaction(m.id, m.emoji); return;
      case "presentation": this.state.presentation = m.presentation as Presentation | null; break;
      case "waiting": this.state.waiting = m.waiting as Waiting[]; break;
      case "started": this.state.started = true; break;
      case "inPerson": this.state.inPerson = m.on; this.notice = m.on ? `${m.by} turned on in-person mode — speakers are off` : `${m.by} turned off in-person mode`; break;
      case "forceMute": this.setMic(false); this.notice = `${m.by} muted everyone`; break;
      case "attendance": this.attendance = m.records; break;
      case "ended": this.teardown(); this.state.phase = { kind: "closed", reason: "ended", message: `${m.by} ended the meeting for everyone.` }; break;
      case "removed": this.teardown(); this.state.phase = { kind: "closed", reason: "removed", message: m.message }; break;
      case "error": this.notice = m.message; break;
      default: return;
    }
    this.emit();
  }

  // ---------- Media ----------
  private publishMedia() {
    this.send({ t: "media", mic: this.micOn && Boolean(this.micStream), cam: Boolean(this.camStream), screen: Boolean(this.screenStream), streams: { mic: this.micStream?.id ?? null, cam: this.camStream?.id ?? null, screen: this.screenStream?.id ?? null } });
  }
  private mediaFail(e: unknown, what: string) {
    const name = (e as DOMException)?.name;
    this.mediaError = name === "NotAllowedError" ? `Permission to use your ${what} was denied. Allow it in your browser's site settings.` : name === "NotFoundError" ? `No ${what} was found on this device.` : !window.isSecureContext ? `Your ${what} needs a secure (HTTPS) connection.` : `Your ${what} could not be started.`;
    this.emit();
  }
  get micEnabled() { return this.micOn; }

  private async ensureMic(): Promise<boolean> {
    if (this.micStream) return true;
    try { this.micStream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } }); }
    catch (e) { this.mediaFail(e, "microphone"); return false; }
    for (const t of this.micStream.getAudioTracks()) { t.enabled = false; this.rtc.addTrack(t, this.micStream); }
    return true;
  }

  async setMic(on: boolean) {
    if (on && !(await this.ensureMic())) return;
    this.micOn = on;
    this.micStream?.getAudioTracks().forEach((t) => (t.enabled = on || this.pttHeld));
    this.mediaError = null; this.publishMedia(); this.emit();
  }
  /** Push-to-talk: hold Space while muted. */
  async pushToTalk(held: boolean) {
    if (this.micOn) return;
    if (held && !(await this.ensureMic())) return;
    this.pttHeld = held;
    this.micStream?.getAudioTracks().forEach((t) => (t.enabled = held));
    this.send({ t: "media", mic: held, streams: { mic: this.micStream?.id ?? null, cam: this.camStream?.id ?? null, screen: this.screenStream?.id ?? null } });
    this.emit();
  }
  get talking() { return this.micOn || this.pttHeld; }

  async setCam(on: boolean) {
    if (on && !this.camStream) {
      try { this.camStream = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 24 } } }); }
      catch (e) { this.mediaFail(e, "camera"); return; }
      for (const t of this.camStream.getVideoTracks()) this.rtc.addTrack(t, this.camStream);
    } else if (!on && this.camStream) {
      for (const t of this.camStream.getTracks()) { this.rtc.removeTrack(t); t.stop(); }
      this.camStream = null;
    }
    this.mediaError = null; this.publishMedia(); this.emit();
  }

  async shareScreen(on: boolean) {
    if (on) {
      if (!navigator.mediaDevices?.getDisplayMedia) { this.mediaError = "Screen sharing isn't supported on this device/browser."; this.emit(); return; }
      if (this.state.presentation && this.state.presentation.by !== this.state.me?.id && this.state.me?.role !== "host") { this.notice = `${this.state.presentation.byName} is presenting.`; this.emit(); return; }
      try { this.screenStream = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: { ideal: 15 } }, audio: false }); }
      catch (e) { if ((e as DOMException).name !== "NotAllowedError") this.mediaFail(e, "screen"); return; }
      const track = this.screenStream.getVideoTracks()[0];
      track.contentHint = "detail";
      track.onended = () => void this.shareScreen(false);
      this.rtc.addTrack(track, this.screenStream);
      this.publishMedia();
      this.send({ t: "present", presentation: { kind: "screen", streamId: this.screenStream.id } });
    } else if (this.screenStream) {
      for (const t of this.screenStream.getTracks()) { this.rtc.removeTrack(t); t.stop(); }
      this.screenStream = null;
      this.publishMedia();
      if (this.state.presentation?.kind === "screen" && this.state.presentation.by === this.state.me?.id) this.send({ t: "present", presentation: null });
    }
    this.emit();
  }

  presentFile(p: { fileId: string; fileName: string; mime: string; pages: number; page?: number }) { this.send({ t: "present", presentation: { kind: "file", page: 1, ...p } }); }
  setPage(page: number) { const pr = this.state.presentation; if (pr?.kind === "file") this.send({ t: "present", presentation: { ...pr, page } }); }
  stopPresenting() { if (this.state.presentation?.kind === "screen" && this.screenStream) void this.shareScreen(false); else this.send({ t: "present", presentation: null }); }

  // ---------- Room actions ----------
  chat(text: string) { this.send({ t: "chat", text }); }
  hand(up: boolean) { this.send({ t: "hand", up }); }
  react(emoji: string) { this.send({ t: "react", emoji }); }
  markRead() { if (this.state.unread) { this.state.unread = 0; this.emit(); } }
  setPersonalSpeaker(off: boolean) { this.personalSpeakerOff = off; this.emit(); }
  get speakersOff() { return this.state.inPerson || this.personalSpeakerOff; }
  // host
  admit(id: string) { this.send({ t: "admit", id }); }
  reject(id: string) { this.send({ t: "reject", id }); }
  admitAll() { this.send({ t: "admitAll" }); }
  start() { this.send({ t: "start" }); }
  muteAll() { this.send({ t: "muteAll" }); }
  lowerHands() { this.send({ t: "lowerHands" }); }
  setInPerson(on: boolean) { this.send({ t: "inPerson", on }); }
  remove(id: string) { this.send({ t: "remove", id }); }
  requestAttendance() { this.send({ t: "attendance" }); }
  end() { this.send({ t: "end" }); }
  clearNotice() { this.notice = null; }

  private teardown() {
    this.closedByUs = true;
    for (const s of [this.micStream, this.camStream, this.screenStream]) s?.getTracks().forEach((t) => t.stop());
    this.micStream = this.camStream = this.screenStream = null;
    this.rtc.close();
    clearInterval(this.pingTimer);
    this.ws?.close();
  }
  leave() { this.send({ t: "leave" }); this.teardown(); this.state.phase = { kind: "closed", reason: "left", message: "You left the meeting." }; this.emit(); }
  dispose() { this.teardown(); this.listeners.clear(); }
}
