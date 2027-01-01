import { getSupabase } from "../../../lib/supabase";
import { api, type MeetingPublic } from "../lib/api";
import { MeshRtc } from "./rtc";
import type { ChatEntry, MeetingState, Participant, Presentation, AttendanceRecord } from "./types";
import type { Identity } from "../lib/prefs";

type Listener = () => void;
type Channel = ReturnType<Awaited<ReturnType<typeof getSupabase>>["channel"]>;

const participantFrom = (value: any): Participant => ({
  id: String(value.id), name: String(value.name ?? "Guest"), avatar: value.avatar ?? {},
  role: value.role === "host" ? "host" : "guest", seat: Number(value.seat ?? 0), state: value.state,
  mic: Boolean(value.mic), cam: Boolean(value.cam), screen: Boolean(value.screen), hand: Boolean(value.hand),
  connected: Boolean(value.connected), joinedAt: Number(value.joinedAt ?? Date.now()),
  streams: value.streams ?? { mic: null, cam: null, screen: null },
});

/**
 * Meeting state is persisted through Supabase Postgres. Private Realtime channels
 * carry ephemeral media/WebRTC signals and presence; authoritative controls,
 * chat and attendance are handled by the authenticated Edge Function.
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
  paymentProvider: "mpesa" | null = null;
  paymentReference: string | null = null;
  paymentAmountKes: number | null = null;
  paymentFxRate: number | null = null;
  paymentFxDate: string | null = null;
  paymentMessage: string | null = null;
  private listeners = new Set<Listener>();
  private closedByUs = false;
  private channels: Channel[] = [];
  private signalChannels = new Map<string, Channel>();
  private supabaseClient: Awaited<ReturnType<typeof getSupabase>> | null = null;
  private presenceChannels = new Map<string, Channel>();
  private events: Channel | null = null;
  private lobby: Channel | null = null;
  private lobbyPoll: number | null = null;
  private micOn = false;
  private pttHeld = false;
  private connected = false;
  private expiryTimer: number | null = null;
  private mediaState = { mic: false, cam: false, screen: false, streams: { mic: null as string | null, cam: null as string | null, screen: null as string | null } };
  onReaction: (id: string, emoji: string) => void = () => {};

  constructor(private participantId: string, meeting: MeetingPublic, private identity: Identity, iceServers: RTCIceServer[]) {
    this.state = { phase: { kind: "connecting" }, me: null, meeting, participants: new Map(), chat: [], presentation: null, waiting: [], started: Boolean(meeting.startedAt), inPerson: meeting.inPerson, unread: 0 };
    this.rtc = new MeshRtc(() => this.state.me?.id ?? "", iceServers, (to, data) => this.send({ t: "signal", to, data }));
    this.rtc.onRemoteStream = () => this.emit();
  }

  subscribe(listener: Listener) { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; }
  private emit() { this.state = { ...this.state }; this.listeners.forEach((listener) => listener()); }

  async connect() {
    this.closedByUs = false;
    try {
      const supabase = await getSupabase();
      this.supabaseClient = supabase;
      const identityResult = await api.identify(this.state.meeting.code, this.identity.name, this.identity.avatar as unknown as Record<string, unknown>);
      const participant = participantFrom(identityResult.participant);
      this.state.me = participant;
      const history = await api.history(this.state.meeting.code);
      this.state.meeting = history.meeting;
      this.state.participants = new Map((history.participants ?? []).map((p) => {
        const item = participantFrom(p);
        return [item.id, item];
      }));
      this.state.participants.set(participant.id, participant);
      this.state.waiting = [...this.state.participants.values()].filter((p) => (p as Participant & { state?: string }).state === "waiting").map((p) => ({
        id: p.id, name: p.name, avatar: p.avatar, since: p.joinedAt,
      }));
      this.state.chat = (history.messages ?? []).filter((m) => m.kind === "chat").map((m: any) => ({
        id: String(m.id), from: String(m.payload?.from ?? ""), name: String(m.payload?.name ?? "Guest"),
        text: String(m.payload?.text ?? ""), at: new Date(m.created_at).getTime(),
      }));
      this.state.started = Boolean(this.state.meeting.startedAt);
      this.scheduleExpiry(this.state.meeting.billing.endsAt);
      this.state.phase = (participant as Participant & { state?: string }).state === "waiting"
        ? { kind: "waiting", lobby: true, together: this.state.meeting.entry === "together", started: this.state.started, hostPresent: false }
        : { kind: "in" };
      if (this.state.phase.kind === "waiting") {
        this.lobby = supabase.channel(`meeting:${this.state.meeting.id}:lobby:${this.participantId}`, { config: { private: true } });
        this.bindEvents(this.lobby);
        this.lobby.subscribe((status) => {
          if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
            this.notice = "Waiting for the host. Venus will keep checking your admission.";
            this.emit();
          }
        });
        this.channels.push(this.lobby);
        this.lobbyPoll = window.setInterval(() => { void this.pollLobbyAdmission(); }, 3000);
      } else {
        await this.openAdmittedChannels(supabase);
      }
      this.emit();
    } catch (error) {
      sessionStorage.removeItem(`venushq.realtime-token.${this.state.meeting.code}`);
      this.state.phase = { kind: "closed", reason: "error", message: (error as Error).message || "Could not connect to Venus meetings." };
      this.emit();
    }
  }

  private bindEvents(channel: Channel) {
    const on = (event: string, handler: (payload: any) => void) => channel.on("broadcast", { event }, ({ payload }: { payload: any }) => handler(payload ?? {}));
    on("participant-updated", ({ participant }) => {
      if (!participant) return;
      const updated = participantFrom(participant);
      this.upsert(updated);
      if (this.connected && updated.id !== this.participantId && updated.state === "admitted") void this.subscribePresenceChannel(updated.id);
      this.refreshWaiting();
    });
    on("participant-left", ({ participantId }) => {
      const next = new Map(this.state.participants); next.delete(participantId); this.state.participants = next;
      this.rtc.removePeer(participantId); void this.removePresenceChannel(participantId); void this.removeSignalChannel(participantId);
      this.refreshWaiting(); this.emit();
    });
    on("readmitted", () => { void this.pollLobbyAdmission(); });
    on("admitted", ({ participantId }) => {
      const p = this.state.participants.get(participantId);
      if (p) this.upsert({ ...p, connected: false, state: "admitted" } as Participant);
      if (participantId !== this.participantId && p) void this.subscribePresenceChannel(participantId);
      if (participantId === this.participantId) {
        this.state.phase = { kind: "in" };
        void this.enterAfterAdmission();
      }
      this.refreshWaiting(); this.emit();
    });
    on("rejected", ({ participantId, message }) => {
      if (participantId === this.participantId) {
        this.teardown();
        sessionStorage.removeItem(`venushq.realtime-token.${this.state.meeting.code}`);
        this.state.phase = { kind: "closed", reason: "rejected", message: message ?? "The host declined your request." };
      } else {
        const next = new Map(this.state.participants); next.delete(participantId); this.state.participants = next;
        this.rtc.removePeer(participantId); void this.removePresenceChannel(participantId); void this.removeSignalChannel(participantId); this.refreshWaiting();
      }
      this.emit();
    });
    on("removed", ({ participantId, message }) => {
      if (participantId === this.participantId) {
        this.teardown();
        sessionStorage.removeItem(`venushq.realtime-token.${this.state.meeting.code}`);
        this.state.phase = { kind: "closed", reason: "removed", message: message ?? "The host removed you from this meeting." };
      } else {
        const next = new Map(this.state.participants); next.delete(participantId); this.state.participants = next;
        this.rtc.removePeer(participantId); void this.removePresenceChannel(participantId); void this.removeSignalChannel(participantId); this.refreshWaiting();
      }
      this.emit();
    });
    on("started", ({ startedAt, endsAt }) => {
      this.state.started = true;
      this.state.meeting = { ...this.state.meeting,
        startedAt: typeof startedAt === "number" ? startedAt : Date.parse(String(startedAt)),
        billing: { ...this.state.meeting.billing, endsAt: endsAt ? (typeof endsAt === "number" ? endsAt : Date.parse(String(endsAt))) : null } };
      this.scheduleExpiry(this.state.meeting.billing.endsAt);
      this.emit();
    });
    on("ended", ({ by, paymentProvider, paymentReference, amountKes, fxRate, fxDate, paymentMessage }) => {
      this.paymentProvider = paymentProvider === "mpesa" ? "mpesa" : null;
      this.paymentReference = typeof paymentReference === "string" ? paymentReference : null;
      this.paymentAmountKes = Number.isFinite(Number(amountKes)) ? Number(amountKes) : null;
      this.paymentFxRate = Number.isFinite(Number(fxRate)) ? Number(fxRate) : null;
      this.paymentFxDate = typeof fxDate === "string" ? fxDate : null;
      this.paymentMessage = typeof paymentMessage === "string" ? paymentMessage : null;
      this.teardown();
      sessionStorage.removeItem(`venushq.realtime-token.${this.state.meeting.code}`);
      this.state.phase = { kind: "closed", reason: "ended", message: `Meeting ended by ${by ?? "the host"}.` };
      this.emit();
    });
    on("chat", ({ entry }) => {
      if (!entry) return;
      this.state.chat = [...this.state.chat, entry as ChatEntry].slice(-300);
      if (entry.from !== this.state.me?.id) this.state.unread++;
      this.emit();
    });
    on("inPerson", ({ on, by }) => {
      this.state.inPerson = Boolean(on);
      this.notice = on ? `${by ?? "The host"} turned on in-person mode — speakers are off` : `${by ?? "The host"} turned off in-person mode`;
      this.emit();
    });
    on("muteAll", () => { void this.setMic(false); this.notice = "The host muted everyone"; this.emit(); });
    on("lowerHands", () => {
      const next = new Map(this.state.participants);
      for (const [id, p] of next) next.set(id, { ...p, hand: false });
      this.state.participants = next; this.emit();
    });
  }

  private async openAdmittedChannels(supabase: Awaited<ReturnType<typeof getSupabase>>) {
    this.events = supabase.channel(`meeting:${this.state.meeting.id}:events`, { config: { private: true } });
    this.bindEvents(this.events);
    this.events.subscribe((status) => {
      if (status === "SUBSCRIBED" && this.state.phase.kind === "in") void this.connectLiveChannels(supabase);
      if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
        this.state.phase = { kind: "reconnecting" }; this.emit();
      }
    });
    this.channels.push(this.events);
  }

  private async enterAfterAdmission() {
    if (this.lobbyPoll !== null) window.clearInterval(this.lobbyPoll);
    this.lobbyPoll = null;
    if (this.lobby && this.supabaseClient) {
      await this.supabaseClient.removeChannel(this.lobby);
      this.channels = this.channels.filter((channel) => channel !== this.lobby);
      this.lobby = null;
    }
    const history = await api.history(this.state.meeting.code);
    this.state.meeting = history.meeting;
    this.state.participants = new Map((history.participants ?? []).map((p) => {
      const item = participantFrom(p);
      return [item.id, item];
    }));
    this.state.chat = (history.messages ?? []).filter((m) => m.kind === "chat").map((m: any) => ({
      id: String(m.id), from: String(m.payload?.from ?? ""), name: String(m.payload?.name ?? "Guest"),
      text: String(m.payload?.text ?? ""), at: new Date(m.created_at).getTime(),
    }));
    if (this.supabaseClient) await this.openAdmittedChannels(this.supabaseClient);
    this.emit();
  }

  private async pollLobbyAdmission() {
    if (this.closedByUs || this.state.phase.kind !== "waiting") return;
    try {
      const history = await api.history(this.state.meeting.code);
      const me = (history.participants ?? []).map(participantFrom).find((p) => p.id === this.participantId) ?? this.state.me;
      if (me?.state === "admitted") {
        this.state.phase = { kind: "in" };
        await this.enterAfterAdmission();
        return;
      }
      if (history.meeting.endedAt) {
        this.teardown();
        this.state.phase = { kind: "closed", reason: "ended", message: "The meeting has ended." };
        this.emit();
      }
    } catch (error) {
      const message = (error as Error).message || "";
      if (/removed|declined|ended/i.test(message)) {
        this.teardown();
        this.state.phase = { kind: "closed", reason: /ended/i.test(message) ? "ended" : "removed", message };
        this.emit();
      }
    }
  }

  private async connectLiveChannels(existingClient?: Awaited<ReturnType<typeof getSupabase>>) {
    if (this.connected || this.closedByUs || this.state.phase.kind !== "in") return;
    const supabase = existingClient ?? await getSupabase();
    this.supabaseClient = supabase;
    this.connected = true;
    try {
      await this.subscribeSignalChannel(this.participantId);
      await this.subscribePresenceChannel(this.participantId);
    } catch (error) {
      if (this.closedByUs) return;
      this.connected = false;
      this.state.phase = { kind: "reconnecting" };
      this.notice = (error as Error).message || "Could not open your private meeting channels.";
      this.emit();
      return;
    }
    if (this.closedByUs || this.state.phase.kind !== "in") return;
    for (const participant of this.state.participants.values()) {
      if (participant.id !== this.participantId && participant.state === "admitted") void this.subscribePresenceChannel(participant.id);
    }
  }

  private async subscribePresenceChannel(senderId: string) {
    if (!this.supabaseClient || this.presenceChannels.has(senderId)) return;
    const topic = `meeting:${this.state.meeting.id}:presence:${senderId}`;
    const channel = this.supabaseClient.channel(topic, { config: { private: true, presence: { key: senderId } } });
    this.presenceChannels.set(senderId, channel);
    this.channels.push(channel);
    channel
      .on("presence", { event: "sync" }, () => this.syncPresenceChannel(senderId, channel))
      .on("presence", { event: "join" }, () => this.syncPresenceChannel(senderId, channel))
      .on("presence", { event: "leave" }, () => this.syncPresenceChannel(senderId, channel));
    await new Promise<void>((resolve, reject) => {
      channel.subscribe(async (status) => {
        if (status === "SUBSCRIBED") {
          if (senderId === this.participantId) {
            await channel.track({
              id: this.participantId, name: this.identity.name, avatar: this.identity.avatar,
              role: this.state.me?.role ?? "guest", seat: this.state.me?.seat ?? 0, state: "admitted",
              joinedAt: this.state.me?.joinedAt ?? Date.now(), ...this.mediaState,
            });
          }
          this.syncPresenceChannel(senderId, channel);
          resolve();
        } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") {
          reject(new Error("A private participant presence channel could not be opened."));
        }
      });
    }).catch(async (error) => {
      this.presenceChannels.delete(senderId);
      this.channels = this.channels.filter((item) => item !== channel);
      await this.supabaseClient?.removeChannel(channel);
      if (senderId === this.participantId) throw error;
      this.notice = "A participant presence channel could not be reached.";
      this.emit();
    });
  }

  private syncPresenceChannel(senderId: string, channel: Channel) {
    const values = Object.values(channel.presenceState() as Record<string, any[]>).flat();
    const current = this.state.participants.get(senderId);
    if (values.length > 0) {
      const value = values[0];
      this.updateParticipant(senderId, {
        connected: true, mic: Boolean(value.mic), cam: Boolean(value.cam), screen: Boolean(value.screen),
        hand: Boolean(value.hand), streams: value.streams ?? { mic: null, cam: null, screen: null },
      });
      if (senderId !== this.participantId) void this.subscribeSignalChannel(senderId);
    } else if (current?.connected) {
      this.updateParticipant(senderId, {
        connected: false, mic: false, cam: false, screen: false,
        streams: { mic: null, cam: null, screen: null },
      });
      if (senderId !== this.participantId) {
        this.rtc.removePeer(senderId);
        void this.removeSignalChannel(senderId);
      }
    }
  }

  private async subscribeSignalChannel(senderId: string) {
    if (!this.supabaseClient || this.signalChannels.has(senderId)) return;
    const topic = `meeting:${this.state.meeting.id}:signals:${senderId}`;
    const channel = this.supabaseClient.channel(topic, { config: { private: true } });
    this.signalChannels.set(senderId, channel);
    this.channels.push(channel);
    channel
      .on("broadcast", { event: "signal" }, ({ payload }: any) => {
        if (payload?.to === this.participantId) void this.rtc.handleSignal(senderId, payload.data);
      })
      .on("broadcast", { event: "media" }, ({ payload }: any) => this.updateParticipant(senderId, payload))
      .on("broadcast", { event: "hand" }, ({ payload }: any) => this.updateParticipant(senderId, { hand: Boolean(payload?.up) }))
      .on("broadcast", { event: "react" }, ({ payload }: any) => this.onReaction(senderId, payload?.emoji))
      .on("broadcast", { event: "present" }, ({ payload }: any) => this.applyPresentation(payload, senderId));
    await new Promise<void>((resolve, reject) => {
      channel.subscribe((status) => {
        if (status === "SUBSCRIBED") {
          if (senderId !== this.participantId && this.state.participants.get(senderId)?.connected) this.rtc.connectTo([senderId]);
          resolve();
        } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") {
          reject(new Error("A private participant signalling channel could not be opened."));
        }
      });
    }).catch(async (error) => {
      this.signalChannels.delete(senderId);
      this.channels = this.channels.filter((item) => item !== channel);
      await this.supabaseClient?.removeChannel(channel);
      if (senderId === this.participantId) throw error;
      this.notice = "A participant media channel could not be reached.";
      this.emit();
    });
  }

  private async removePresenceChannel(participantId: string) {
    const channel = this.presenceChannels.get(participantId);
    if (!channel) return;
    this.presenceChannels.delete(participantId);
    this.channels = this.channels.filter((item) => item !== channel);
    await this.supabaseClient?.removeChannel(channel);
  }

  private async removeSignalChannel(participantId: string) {
    const channel = this.signalChannels.get(participantId);
    if (!channel) return;
    this.signalChannels.delete(participantId);
    this.channels = this.channels.filter((item) => item !== channel);
    await this.supabaseClient?.removeChannel(channel);
  }

  private upsert(participant: Participant) {
    const next = new Map(this.state.participants).set(participant.id, participant);
    this.state.participants = next;
    if (this.state.me?.id === participant.id) this.state.me = participant;
  }
  private updateParticipant(id: string, patch: Partial<Participant>) {
    if (!id) return;
    const current = this.state.participants.get(id);
    if (!current) return;
    this.upsert({ ...current, ...patch });
    this.emit();
  }
  private refreshWaiting() {
    this.state.waiting = [...this.state.participants.values()]
      .filter((p) => (p as Participant & { state?: string }).state === "waiting")
      .map((p) => ({ id: p.id, name: p.name, avatar: p.avatar, since: p.joinedAt }));
    if (this.state.phase.kind === "waiting") {
      this.state.phase = { ...this.state.phase, hostPresent: [...this.state.participants.values()].some((p) => p.role === "host" && p.connected) };
    }
  }
  private async sendSignal(event: string, payload: Record<string, unknown>) {
    const channel = this.signalChannels.get(this.participantId);
    if (!channel || channel.state !== "joined") return;
    try {
      const result = await channel.send({ type: "broadcast", event, payload });
      if (result !== "ok") throw new Error("Realtime message could not be sent.");
    } catch (error) {
      this.notice = (error as Error).message || "Your media signal could not be sent.";
      this.emit();
    }
  }
  private send(message: any) {
    if (message.t === "signal") void this.sendSignal("signal", { to: message.to, data: message.data });
    else if (message.t === "media") {
      this.mediaState = { mic: Boolean(message.mic), cam: Boolean(message.cam), screen: Boolean(message.screen), streams: message.streams ?? this.mediaState.streams };
      this.updateParticipant(this.participantId, { mic: this.mediaState.mic, cam: this.mediaState.cam, screen: this.mediaState.screen, streams: this.mediaState.streams });
      void this.presenceChannels.get(this.participantId)?.track({
        id: this.participantId, name: this.identity.name, avatar: this.identity.avatar, role: this.state.me?.role ?? "guest",
        seat: this.state.me?.seat ?? 0, state: "admitted", joinedAt: this.state.me?.joinedAt ?? Date.now(), ...this.mediaState,
      });
      void this.sendSignal("media", this.mediaState);
    } else if (message.t === "hand") void this.sendSignal("hand", { up: Boolean(message.up) });
    else if (message.t === "react") void this.sendSignal("react", { emoji: message.emoji });
    else if (message.t === "present") {
      const presentation = message.presentation ? { ...message.presentation } : { clear: true };
      void this.sendSignal("present", presentation);
    }
  }
  private applyPresentation(value: any, senderId: string) {
    if (value?.clear) this.state.presentation = null;
    else if (value) this.state.presentation = {
      kind: value.kind, by: senderId, byName: this.state.participants.get(senderId)?.name ?? "Participant", fileId: value.fileId ?? null,
      fileName: value.fileName ?? "", mime: value.mime ?? "", page: value.page ?? 1,
      pages: value.pages ?? 1, streamId: value.streamId ?? null,
    } as Presentation;
    this.emit();
  }

  // ---------- Media ----------
  private publishMedia() {
    this.send({ t: "media", mic: this.micOn && Boolean(this.micStream), cam: Boolean(this.camStream), screen: Boolean(this.screenStream),
      streams: { mic: this.micStream?.id ?? null, cam: this.camStream?.id ?? null, screen: this.screenStream?.id ?? null } });
  }
  private mediaFail(e: unknown, what: string) {
    const name = (e as DOMException)?.name;
    this.mediaError = name === "NotAllowedError" ? `Permission to use your ${what} was denied. Allow it in your browser's site settings.`
      : name === "NotFoundError" ? `No ${what} was found on this device.`
      : !window.isSecureContext ? `Your ${what} needs a secure (HTTPS) connection.` : `Your ${what} could not be started.`;
    this.emit();
  }
  get micEnabled() { return this.micOn; }
  private async ensureMic(): Promise<boolean> {
    if (this.micStream) return true;
    try { this.micStream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } }); }
    catch (e) { this.mediaFail(e, "microphone"); return false; }
    for (const track of this.micStream.getAudioTracks()) { track.enabled = false; this.rtc.addTrack(track, this.micStream); }
    return true;
  }
  async setMic(on: boolean) {
    if (on && !(await this.ensureMic())) return;
    this.micOn = on;
    this.micStream?.getAudioTracks().forEach((track) => (track.enabled = on || this.pttHeld));
    this.mediaError = null; this.publishMedia(); this.emit();
  }
  async pushToTalk(held: boolean) {
    if (this.micOn) return;
    if (held && !(await this.ensureMic())) return;
    this.pttHeld = held;
    this.micStream?.getAudioTracks().forEach((track) => (track.enabled = held));
    this.send({ t: "media", mic: held, streams: { mic: this.micStream?.id ?? null, cam: this.camStream?.id ?? null, screen: this.screenStream?.id ?? null } });
    this.emit();
  }
  get talking() { return this.micOn || this.pttHeld; }
  async setCam(on: boolean) {
    if (on && !this.camStream) {
      try { this.camStream = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 24 } } }); }
      catch (e) { this.mediaFail(e, "camera"); return; }
      for (const track of this.camStream.getVideoTracks()) this.rtc.addTrack(track, this.camStream);
    } else if (!on && this.camStream) {
      for (const track of this.camStream.getTracks()) { this.rtc.removeTrack(track); track.stop(); }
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
      const track = this.screenStream.getVideoTracks()[0]; track.contentHint = "detail";
      track.onended = () => void this.shareScreen(false);
      this.rtc.addTrack(track, this.screenStream); this.publishMedia();
      this.send({ t: "present", presentation: { kind: "screen", streamId: this.screenStream.id } });
    } else if (this.screenStream) {
      for (const track of this.screenStream.getTracks()) { this.rtc.removeTrack(track); track.stop(); }
      this.screenStream = null; this.publishMedia();
      if (this.state.presentation?.kind === "screen" && this.state.presentation.by === this.state.me?.id) this.send({ t: "present", presentation: null });
    }
    this.emit();
  }
  presentFile(p: { fileId: string; fileName: string; mime: string; pages: number; page?: number }) { this.send({ t: "present", presentation: { kind: "file", page: 1, ...p } }); }
  setPage(page: number) { const pr = this.state.presentation; if (pr?.kind === "file") this.send({ t: "present", presentation: { ...pr, page } }); }
  stopPresenting() { if (this.state.presentation?.kind === "screen" && this.screenStream) void this.shareScreen(false); else this.send({ t: "present", presentation: null }); }

  // ---------- Room actions ----------
  chat(text: string) { void api.chat(this.state.meeting.code, text).catch((error) => { this.notice = (error as Error).message; this.emit(); }); }
  hand(up: boolean) { if (this.state.me) { this.updateParticipant(this.state.me.id, { hand: up }); this.send({ t: "hand", up }); } }
  react(emoji: string) { this.send({ t: "react", emoji }); }
  markRead() { if (this.state.unread) { this.state.unread = 0; this.emit(); } }
  setPersonalSpeaker(off: boolean) { this.personalSpeakerOff = off; this.emit(); }
  get speakersOff() { return this.state.inPerson || this.personalSpeakerOff; }
  admit(id: string) { void api.hostAction(this.state.meeting.code, "admit", { participantId: id }).catch((e) => { this.notice = (e as Error).message; this.emit(); }); }
  readmit(id: string) { void api.hostAction(this.state.meeting.code, "readmit", { participantId: id }).then(() => this.requestAttendance()).catch((e) => { this.notice = (e as Error).message; this.emit(); }); }
  reject(id: string) { void api.hostAction(this.state.meeting.code, "reject", { participantId: id }).catch((e) => { this.notice = (e as Error).message; this.emit(); }); }
  admitAll() { void api.hostAction(this.state.meeting.code, "admitAll").catch((e) => { this.notice = (e as Error).message; this.emit(); }); }
  start() { void api.hostAction(this.state.meeting.code, "start").catch((e) => { this.notice = (e as Error).message; this.emit(); }); }
  muteAll() { void api.hostAction(this.state.meeting.code, "muteAll").catch((e) => { this.notice = (e as Error).message; this.emit(); }); }
  lowerHands() { void api.hostAction(this.state.meeting.code, "lowerHands").catch((e) => { this.notice = (e as Error).message; this.emit(); }); }
  setInPerson(on: boolean) { void api.hostAction(this.state.meeting.code, "inPerson", { on }).catch((e) => { this.notice = (e as Error).message; this.emit(); }); }
  remove(id: string) { void api.hostAction(this.state.meeting.code, "remove", { participantId: id }).catch((e) => { this.notice = (e as Error).message; this.emit(); }); }
  requestAttendance() {
    void api.attendance(this.state.meeting.code).then(({ records }) => { this.attendance = records; this.emit(); })
      .catch((e) => { this.notice = (e as Error).message; this.emit(); });
  }
  end(provider: "mpesa" = "mpesa", phone?: string) {
    void api.hostAction(this.state.meeting.code, "end", { provider, ...(provider === "mpesa" ? { phone } : {}) })
      .then((result) => {
        this.paymentProvider = result.paymentProvider ?? null;
        this.paymentReference = result.paymentReference ?? null;
        this.paymentAmountKes = result.amountKes ?? null;
        this.paymentFxRate = result.fxRate ?? null;
        this.paymentFxDate = result.fxDate ?? null;
        this.paymentMessage = result.paymentMessage ?? null;
        this.emit();
      })
      .catch((e) => { this.notice = (e as Error).message; this.emit(); });
  }
  clearNotice() { this.notice = null; }

  private scheduleExpiry(endsAt: number | null) {
    if (this.expiryTimer !== null) window.clearTimeout(this.expiryTimer);
    this.expiryTimer = null;
    if (!endsAt) return;
    const delay = Math.max(0, endsAt - Date.now());
    this.expiryTimer = window.setTimeout(() => {
      void api.expire(this.state.meeting.code).catch((error) => { this.notice = (error as Error).message; this.emit(); });
    }, delay);
  }

  private teardown() {
    this.closedByUs = true;
    if (this.expiryTimer !== null) window.clearTimeout(this.expiryTimer);
    this.expiryTimer = null;
    for (const stream of [this.micStream, this.camStream, this.screenStream]) stream?.getTracks().forEach((track) => track.stop());
    this.micStream = this.camStream = this.screenStream = null;
    this.rtc.close();
    if (this.lobbyPoll !== null) window.clearInterval(this.lobbyPoll);
    this.lobbyPoll = null;
    for (const channel of this.channels) void this.supabaseClient?.removeChannel(channel);
    this.channels = []; this.events = null; this.lobby = null; this.presenceChannels.clear(); this.signalChannels.clear(); this.supabaseClient = null; this.connected = false;
  }
  leave() {
    void api.leave(this.state.meeting.code).catch(() => {});
    sessionStorage.removeItem(`venushq.realtime-token.${this.state.meeting.code}`);
    this.teardown(); this.state.phase = { kind: "closed", reason: "left", message: "You left the meeting." }; this.emit();
  }
  dispose() { this.teardown(); this.listeners.clear(); }
}
