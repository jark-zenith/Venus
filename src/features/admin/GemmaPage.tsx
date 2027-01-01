import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useRouter } from "@/app/router";
import { Alert, Button, PageHeader } from "@/components/ui";
import { getSupabase } from "@/lib/supabase";
import { Conversation } from "@elevenlabs/client";

type ChatMessage = {
  role: "user" | "assistant";
  content: string;
  audioUrl?: string;
};

type PendingAction = {
  id: string;
  action_type: string;
  summary: string;
  expires_at: string;
  status?: string;
};

type GrokHandoff = {
  id: string;
  created_at: string;
  admin_email: string;
  task: string;
  status: string;
  reply: string | null;
  replied_at: string | null;
  error: string | null;
};

const GROK_HANDOFF_SELECT = "id,created_at,admin_email,task,status,reply,replied_at,error";

function mergeHandoffs(current: GrokHandoff[], incoming: GrokHandoff[]): GrokHandoff[] {
  const byId = new Map(current.map((item) => [item.id, item]));
  for (const item of incoming) byId.set(item.id, { ...byId.get(item.id), ...item });
  return [...byId.values()].sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at)).slice(0, 20);
}

function mergePendingActions(current: PendingAction[], incoming: PendingAction[]): PendingAction[] {
  const byId = new Map(current.map((item) => [item.id, item]));
  for (const item of incoming) byId.set(item.id, { ...byId.get(item.id), ...item });
  return [...byId.values()];
}

function handoffStatusLabel(status: string): string {
  if (status === "pending") return "Queued";
  if (status === "sent") return "Sent to Grok Bot";
  if (status === "done") return "Grok Bot replied";
  if (status === "needs_approval") return "Needs your approval";
  if (status === "failed") return "Failed";
  return status;
}

const WELCOME: ChatMessage = {
  role: "assistant",
  content: "Hi, I’m Gemma. I’m here with you. What would you like to talk about?",
};

const SECTION_PATHS: Record<string, string> = {
  overview: "/admin/saas",
  contracts: "/admin/saas/contracts",
  jobs: "/admin/saas/jobs",
  freelancers: "/admin/saas/freelancers",
  clients: "/admin/saas/clients",
  quotes: "/admin/saas/quote-requests",
  messages: "/admin/saas/messages",
  "team-applications": "/admin/saas/team-applications",
  verifications: "/admin/saas/verifications",
  notifications: "/admin/saas/notifications",
  profile: "/admin/saas/profile",
  "career-applications": "/admin/saas/careers",
  services: "/admin/saas/catalogue",
  "quote-payments": "/admin/saas/quote-payments",
  sales: "/admin/saas/sales",
  "movie-shop": "/admin/saas/movie-shop",
  "movie-orders": "/admin/saas/movie-orders",
  team: "/admin/saas/team",
  settings: "/admin/saas/settings",
  products: "/admin/saas/products",
  "shop-orders": "/admin/saas/sales",
  "customer-orders": "/admin/saas/clients",
  projects: "/admin/saas/projects",
  "project-tasks": "/admin/pm/tasks",
  meetings: "/admin/saas/meetings",
  showcase: "/admin/saas/showcase",
};

function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (error && typeof error === "object" && "message" in error) return String((error as { message: unknown }).message);
  return "Something went wrong. Please try again.";
}

async function functionErrorMessage(error: unknown): Promise<string> {
  if (error && typeof error === "object" && "context" in error) {
    const context = (error as { context?: unknown }).context;
    if (context instanceof Response) {
      const payload = await context.clone().json().catch(() => null) as { message?: unknown; error?: unknown } | null;
      if (payload?.error === "mfa_required") {
        return "Admin actions need two-factor authentication. Set up an authenticator app on the owner account, then sign in again.";
      }
      if (typeof payload?.message === "string" && payload.message.trim()) return payload.message;
      if (typeof payload?.error === "string" && payload.error.trim()) return payload.error;
    }
  }
  return errorMessage(error);
}

function audioBlobFromBase64(value: string, mimeType: string): Blob {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return new Blob([bytes], { type: mimeType });
}

export default function GemmaPage({ embedded = false, open = true, onClose }: { embedded?: boolean; open?: boolean; onClose?: () => void }) {
  const { navigate } = useRouter();
  const [ownerAccess, setOwnerAccess] = useState<"checking" | "allowed" | "denied">("checking");
  const [messages, setMessages] = useState<ChatMessage[]>([WELCOME]);
  const [pendingActions, setPendingActions] = useState<PendingAction[]>([]);
  const [grokHandoffs, setGrokHandoffs] = useState<GrokHandoff[]>([]);
  const [handoffBusy, setHandoffBusy] = useState(false);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [voiceBusy, setVoiceBusy] = useState(false);
  const [recording, setRecording] = useState(false);
  const [actionBusy, setActionBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [assistantMode, setAssistantMode] = useState<"chat" | "voice">("chat");
  const [voiceStatus, setVoiceStatus] = useState<"idle" | "connecting" | "connected" | "listening" | "speaking">("idle");
  const conversationRef = useRef<Awaited<ReturnType<typeof Conversation.startSession>> | null>(null);
  const grokChannelCleanupRef = useRef<() => void>(() => {});
  const messagesRef = useRef<ChatMessage[]>([WELCOME]);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const audioUrlsRef = useRef<string[]>([]);

  useEffect(() => { messagesRef.current = messages; }, [messages]);

  useEffect(() => {
    let active = true;
    void getSupabase().then(async (client) => {
      const { data, error: accessError } = await client.rpc("my_staff_access");
      if (accessError) throw accessError;
      const isOwner = (data as { is_owner?: unknown } | null)?.is_owner === true;
      if (!active) return;
      setOwnerAccess(isOwner ? "allowed" : "denied");
      if (!isOwner) return;
      try {
        const { data: pendingData, error: pendingError } = await client.functions.invoke("gemma-assistant", { body: { mode: "pending_actions" } });
        if (pendingError) {
          if (active) setError(await functionErrorMessage(pendingError));
        } else if (active && Array.isArray(pendingData?.pending_actions)) {
          setPendingActions(pendingData.pending_actions as PendingAction[]);
        }
        const { data: handoffRows, error: handoffError } = await client.from("grok_handoffs").select(GROK_HANDOFF_SELECT).order("created_at", { ascending: false }).limit(20);
        if (handoffError) {
          if (active) setError(errorMessage(handoffError));
        } else if (active && Array.isArray(handoffRows)) setGrokHandoffs(handoffRows as GrokHandoff[]);
        if (!active) return;
        const channel = client.channel("venus-gemma-grok-handoffs").on("postgres_changes", { event: "*", schema: "public", table: "grok_handoffs" }, (payload) => {
          const row = (payload.new && typeof payload.new === "object" ? payload.new : null) as GrokHandoff | null;
          if (!row?.id) return;
          setGrokHandoffs((current) => mergeHandoffs(current, [row]));
        });
        void channel.subscribe();
        grokChannelCleanupRef.current = () => { void client.removeChannel(channel); };
      } catch (failure) {
        if (active) setError(errorMessage(failure));
      }
    }).catch(() => {
      if (active) setOwnerAccess("denied");
    });
    return () => {
      active = false;
      grokChannelCleanupRef.current();
      grokChannelCleanupRef.current = () => {};
      if (recorderRef.current?.state === "recording") recorderRef.current.stop();
      streamRef.current?.getTracks().forEach((track) => track.stop());
      void conversationRef.current?.endSession(); conversationRef.current = null;
      audioUrlsRef.current.forEach((url) => URL.revokeObjectURL(url));
    };
  }, []);

  const speakReply = async (text: string, messageIndex: number) => {
    try {
      const client = await getSupabase();
      const { data, error: invokeError } = await client.functions.invoke("gemma-assistant", {
        body: { mode: "voice_speak", text: text.slice(0, 3000) },
      });
      if (invokeError) throw new Error(await functionErrorMessage(invokeError));
      if (!data?.audio_base64) throw new Error(data?.message || "ElevenLabs did not return audio.");
      const blob = audioBlobFromBase64(String(data.audio_base64), String(data.mime_type || "audio/mpeg"));
      const url = URL.createObjectURL(blob);
      audioUrlsRef.current.push(url);
      setMessages((current) => current.map((message, index) => index === messageIndex ? { ...message, audioUrl: url } : message));
    } catch (failure) {
      setVoiceError(errorMessage(failure));
    }
  };

  const sendMessage = async (rawText: string, speak = false) => {
    const text = rawText.trim();
    if (!text || busy) return false;
    setBusy(true);
    setError(null);
    setVoiceError(null);
    const next = [...messages, { role: "user" as const, content: text }];
    setMessages(next);
    try {
      const conversation = next.slice(-20);
      while (conversation.length && conversation[0].role !== "user") conversation.shift();
      const client = await getSupabase();
      const { data, error: invokeError } = await client.functions.invoke("gemma-assistant", {
        body: { mode: "chat", messages: conversation.map(({ role, content }) => ({ role, content })) },
      });
      if (invokeError) throw new Error(await functionErrorMessage(invokeError));
      if (!data?.ok) throw new Error(data?.message || data?.error || "Gemma could not complete the request.");
      const reply = String(data.reply || "I could not produce a response.");
      const assistantIndex = next.length;
      setMessages([...next, { role: "assistant", content: reply }]);
      if (Array.isArray(data.pending_actions) && data.pending_actions.length) {
        setPendingActions((current) => mergePendingActions(current, data.pending_actions as PendingAction[]));
      }
      if (Array.isArray(data.grok_handoffs) && data.grok_handoffs.length) {
        setGrokHandoffs((current) => mergeHandoffs(current, data.grok_handoffs as GrokHandoff[]));
      }
      const navigation = Array.isArray(data.navigation) ? data.navigation as Array<{ section?: string }> : [];
      const requestedSection = navigation[navigation.length - 1]?.section;
      if (requestedSection && SECTION_PATHS[requestedSection]) {
        navigate(SECTION_PATHS[requestedSection]);
        return true;
      }
      if (speak) await speakReply(reply, assistantIndex);
      return true;
    } catch (failure) {
      setError(errorMessage(failure));
      setDraft((current) => current || text);
      return false;
    } finally {
      setBusy(false);
    }
  };

  const sendDraft = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const text = draft;
    setDraft("");
    const sent = await sendMessage(text);
    if (!sent) setDraft((current) => current || text);
  };

  const askGrokBot = async () => {
    const text = draft.trim();
    if (!text || busy || handoffBusy || voiceBusy || recording || voiceStatus === "connected") return;
    setHandoffBusy(true);
    setError(null);
    setVoiceError(null);
    setDraft("");
    setMessages((current) => [...current, { role: "user", content: text }]);
    try {
      const client = await getSupabase();
      const { data, error: invokeError } = await client.functions.invoke("grok-handoff", {
        body: { mode: "send", task: text },
      });
      if (invokeError) throw new Error(await functionErrorMessage(invokeError));
      const handoff = data?.handoff as GrokHandoff | undefined;
      if (!handoff?.id) throw new Error(data?.message || data?.error || "Grok Bot could not receive this task.");
      setGrokHandoffs((current) => mergeHandoffs(current, [handoff]));
      setMessages((current) => [...current, {
        role: "assistant",
        content: handoff.status === "failed"
          ? "I could not send that task to Grok Bot. " + (handoff.error || "Please try again.")
          : "I sent that task to Grok Bot. I’ll show the reply here when it arrives.",
      }]);
    } catch (failure) {
      setError(errorMessage(failure));
      setDraft((current) => current || text);
    } finally {
      setHandoffBusy(false);
    }
  };

  const processVoiceRecording = async (blob: Blob) => {
    setVoiceBusy(true);
    setVoiceError(null);
    setError(null);
    try {
      const form = new FormData();
      form.append("mode", "voice_transcribe");
      form.append("file", blob, "gemma-voice.webm");
      const client = await getSupabase();
      const { data, error: invokeError } = await client.functions.invoke("gemma-assistant", { body: form });
      if (invokeError) throw new Error(await functionErrorMessage(invokeError));
      const transcript = String(data?.transcript || "").trim();
      if (!transcript) throw new Error(data?.message || "No speech was detected.");
      await sendMessage(transcript, true);
    } catch (failure) {
      setVoiceError(errorMessage(failure));
    } finally {
      setVoiceBusy(false);
    }
  };

  const startRecording = async () => {
    if (busy || voiceBusy || recording) return;
    setVoiceError(null);
    try {
      if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
        throw new Error("This browser does not support microphone recording. Try the latest Chrome browser on HTTPS.");
      }
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      chunksRef.current = [];
      const supportedType = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4"].find((type) => MediaRecorder.isTypeSupported(type));
      const recorder = supportedType ? new MediaRecorder(stream, { mimeType: supportedType }) : new MediaRecorder(stream);
      recorderRef.current = recorder;
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) chunksRef.current.push(event.data);
      };
      recorder.onerror = () => {
        setVoiceError("The microphone recording failed. Check browser microphone permissions and try again.");
        setRecording(false);
      };
      recorder.onstop = () => {
        stream.getTracks().forEach((track) => track.stop());
        streamRef.current = null;
        recorderRef.current = null;
        setRecording(false);
        const blob = new Blob(chunksRef.current, { type: recorder.mimeType || "audio/webm" });
        chunksRef.current = [];
        if (blob.size > 0) void processVoiceRecording(blob);
      };
      recorder.start();
      setRecording(true);
    } catch (failure) {
      streamRef.current?.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
      setVoiceError(errorMessage(failure));
    }
  };

  const stopRecording = () => {
    if (recorderRef.current?.state === "recording") recorderRef.current.stop();
  };


  const startVoiceCall = async () => {
    if (voiceStatus === "connecting" || voiceStatus === "connected" || busy || voiceBusy || recording) return;
    setVoiceError(null); setError(null); setVoiceStatus("connecting");
    try {
      const client = await getSupabase();
      const { data, error: sessionError } = await client.functions.invoke("gemma-voice-session", { body: { mode: "signed_url" } });
      if (sessionError) throw new Error(await functionErrorMessage(sessionError));
      if (!data?.ok || typeof data.signed_url !== "string") throw new Error(data?.message || "Gemma could not create a secure voice session.");
      const session = await Conversation.startSession({ signedUrl: data.signed_url, connectionType: "websocket",
        onConnect: () => setVoiceStatus("connected"),
        onDisconnect: () => { conversationRef.current = null; setVoiceStatus("idle"); setAssistantMode("chat"); },
        onStatusChange: ({ status }) => setVoiceStatus(status === "connecting" ? "connecting" : status === "connected" ? "connected" : "idle"),
        onModeChange: ({ mode }) => setVoiceStatus(mode === "speaking" ? "speaking" : "listening"),
        onMessage: (event) => { const content = String(event.message || "").trim(); if (!content) return; const role = event.role === "user" || event.source === "user" ? "user" : "assistant"; setMessages((current) => [...current, { role, content }]); },
        onError: (message) => setVoiceError(message || "The live voice connection encountered an error."),
        clientTools: { ask_venus_gemma: async ({ message }: { message: string }) => {
          const prompt = String(message || "").trim(); if (!prompt) return "No request was provided.";
          const history = messagesRef.current.slice(-12).filter((item) => item.content.trim()).map(({ role, content }) => ({ role, content }));
          if (history.length && history[history.length - 1].role === "user" && history[history.length - 1].content === prompt) history.pop();
          const conversation = [...history, { role: "user" as const, content: prompt }].slice(-20); while (conversation.length && conversation[0].role !== "user") conversation.shift();
          const { data: result, error: gemmaError } = await client.functions.invoke("gemma-assistant", { body: { mode: "chat", messages: conversation } });
          if (gemmaError) throw new Error(await functionErrorMessage(gemmaError)); if (!result?.ok) throw new Error(result?.message || result?.error || "The Venus Gemma backend could not complete the request.");
          if (Array.isArray(result.pending_actions) && result.pending_actions.length) setPendingActions((current) => mergePendingActions(current, result.pending_actions as PendingAction[]));
          if (Array.isArray(result.grok_handoffs) && result.grok_handoffs.length) setGrokHandoffs((current) => mergeHandoffs(current, result.grok_handoffs as GrokHandoff[]));
          const reply = String(result.reply || "The Venus Gemma backend returned no reply."); return JSON.stringify({ reply, pending_actions: result.pending_actions || [] });
        } },
      });
      conversationRef.current = session; setAssistantMode("voice");
    } catch (failure) { setVoiceStatus("idle"); setVoiceError(errorMessage(failure)); }
  };
  const endVoiceCall = async () => { const session = conversationRef.current; conversationRef.current = null; setVoiceStatus("idle"); setAssistantMode("chat"); if (session) await session.endSession(); };

  const handleApproval = async (action: PendingAction, mode: "approve" | "reject") => {
    if (actionBusy) return;
    setActionBusy(action.id);
    setError(null);
    try {
      const client = await getSupabase();
      const { data, error: invokeError } = await client.functions.invoke("gemma-assistant", {
        body: { mode, action_id: action.id },
      });
      if (invokeError) throw new Error(await functionErrorMessage(invokeError));
      if (!data?.ok) throw new Error(data?.message || data?.error || "The approval request could not be processed.");
      setPendingActions((current) => current.map((item) => item.id === action.id ? { ...item, status: mode === "approve" ? "executed" : "rejected" } : item));
      setMessages((current) => [...current, {
        role: "assistant",
        content: mode === "approve"
          ? "Approved and executed: " + action.summary
          : "Rejected: " + action.summary,
      }]);
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setActionBusy(null);
    }
  };

  const clearConversation = () => {
    audioUrlsRef.current.forEach((url) => URL.revokeObjectURL(url));
    audioUrlsRef.current = [];
    setMessages([WELCOME]);
    setDraft("");
    setError(null);
    setVoiceError(null);
    void getSupabase().then(async (client) => {
      const { data: pendingData, error: pendingError } = await client.functions.invoke("gemma-assistant", { body: { mode: "pending_actions" } });
      if (pendingError) {
        setError(await functionErrorMessage(pendingError));
        return;
      }
      if (Array.isArray(pendingData?.pending_actions)) setPendingActions(pendingData.pending_actions as PendingAction[]);
    }).catch((failure) => setError(errorMessage(failure)));
  };

  if (ownerAccess === "checking") {
    return embedded ? null : <div className="grid min-h-[50vh] place-items-center text-sm text-mut">Verifying Venus owner access…</div>;
  }

  if (ownerAccess === "denied") {
    if (embedded) return null;
    return (
      <div className="grid gap-4">
        <PageHeader eyebrow="Private assistant" title="Gemma" description="Gemma is available to the Venus owner account only." />
        <Alert tone="warning">This account does not have Venus owner access. The server also blocks non-owner requests.</Alert>
        <p><Link to="/admin/saas">Return to the admin workspace</Link></p>
      </div>
    );
  }

  const openActions = pendingActions.filter((action) => (!action.status || action.status === "pending") && Date.parse(action.expires_at) > Date.now());
  return (
    <div className={embedded ? (open ? "fixed bottom-24 right-4 z-[100] flex max-h-[min(88vh,860px)] w-[min(860px,calc(100vw-2rem))] flex-col overflow-hidden rounded-3xl border border-[#536f91] bg-[#0b1423] text-[#e8eef8] shadow-[0_24px_90px_rgba(0,0,0,0.65)]" : "hidden") : "mx-auto grid w-full max-w-5xl gap-4"}>
      <header className="flex items-center justify-between gap-3 border-b border-[#334a67] px-4 py-4 sm:px-6"><div className="flex min-w-0 items-center gap-3"><div className="grid size-11 shrink-0 place-items-center rounded-full border border-[#7293ba] bg-gradient-to-br from-[#5ca9ed] via-[#24578f] to-[#101f39] text-lg font-semibold text-white shadow-[0_0_24px_rgba(75,155,235,0.32)]">G</div><div className="min-w-0"><h1 className="truncate text-lg font-semibold tracking-wide text-white">Gemma</h1><p className="text-xs text-[#9fb4ce]">Personal AI · Venus owner workspace</p></div><span className="hidden rounded-full border border-emerald-400/30 bg-emerald-400/10 px-2 py-1 text-[10px] text-emerald-200 sm:inline-flex">Private</span></div><div className="flex shrink-0 items-center gap-2"><Button type="button" size="sm" variant="secondary" onClick={clearConversation} disabled={busy || voiceBusy || recording || handoffBusy || voiceStatus === "connected"}>Clear</Button>{embedded ? <Button type="button" size="sm" variant="ghost" onClick={onClose}>Close</Button> : null}</div></header>
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-3 py-4 sm:px-6"><div className="flex items-center justify-center gap-2 text-[11px] text-[#8298b4]"><span className="size-1.5 rounded-full bg-emerald-400"/> Private owner session · Anthropic reasoning · ElevenLabs voice</div>
        <div className="grid min-h-[280px] max-h-[52vh] gap-4 overflow-y-auto px-1 py-2 sm:min-h-[360px]" aria-live="polite">{messages.map((message, index) => <div key={index} className={message.role === "user" ? "ml-auto flex max-w-[88%] flex-col items-end" : "mr-auto flex max-w-[92%] flex-col items-start"}><div className={message.role === "user" ? "rounded-2xl rounded-br-md bg-[#2563c7] px-4 py-3 text-sm leading-relaxed text-white shadow-lg" : "rounded-2xl rounded-bl-md border border-[#344b69] bg-[#172438] px-4 py-3 text-sm leading-relaxed text-[#e5edf8]"}><p className="whitespace-pre-wrap break-words">{message.content}</p>{message.audioUrl ? <audio className="mt-3 w-full" controls preload="none" src={message.audioUrl}>Audio playback is not supported by this browser.</audio> : null}</div><span className="mt-1 px-1 text-[10px] text-[#758ba7]">{message.role === "user" ? "You" : "Gemma"}</span></div>)}{busy ? <p className="text-xs text-[#9db0c8]">Gemma is thinking…</p> : null}{voiceBusy ? <p className="text-xs text-[#9db0c8]">Transcribing your voice message…</p> : null}
          {openActions.map((action) => <div key={action.id} className="mr-auto w-full max-w-lg rounded-2xl border border-amber-300/30 bg-amber-300/10 p-4"><div className="flex items-center justify-between gap-2"><p className="text-xs font-semibold uppercase tracking-wider text-amber-100">Approval required</p><span className="text-[10px] text-amber-100/70">Expires {new Date(action.expires_at).toLocaleTimeString()}</span></div><p className="mt-2 text-sm text-[#f6edda]">{action.summary}</p><div className="mt-3 flex gap-2"><Button type="button" size="sm" onClick={() => void handleApproval(action, "approve")} loading={actionBusy === action.id} disabled={Boolean(actionBusy) || busy || voiceBusy}>Approve</Button><Button type="button" size="sm" variant="secondary" onClick={() => void handleApproval(action, "reject")} disabled={Boolean(actionBusy) || busy || voiceBusy}>Reject</Button></div></div>)}
          {grokHandoffs.map((handoff) => <div key={handoff.id} className="mr-auto w-full max-w-lg rounded-2xl border border-sky-300/30 bg-sky-300/10 p-4"><div className="flex items-center justify-between gap-2"><p className="text-xs font-semibold uppercase tracking-wider text-sky-100">Grok Bot</p><span className="text-[10px] text-sky-100/70">{handoffStatusLabel(handoff.status)}</span></div><p className="mt-2 text-sm text-[#e5edf8]">{handoff.task}</p>{handoff.reply ? <p className="mt-3 whitespace-pre-wrap break-words text-sm text-[#d7e7fb]">{handoff.reply}</p> : null}{handoff.status === "needs_approval" ? <p className="mt-2 text-xs text-amber-100">Grok Bot is waiting for you to review this reply before acting.</p> : null}{handoff.error ? <p className="mt-2 text-xs text-rose-200">{handoff.error}</p> : null}<p className="mt-2 text-[10px] text-[#8aa0bb]">{new Date(handoff.replied_at || handoff.created_at).toLocaleString()}</p></div>)}
        </div>{error ? <Alert tone="danger">{error}</Alert> : null}{voiceError ? <Alert tone="warning">{voiceError}</Alert> : null}</div>
      <form onSubmit={sendDraft} className="border-t border-[#334a67] bg-[#101c2d] px-3 pb-3 pt-3 sm:px-5 sm:pb-5"><div className="flex items-end gap-2 rounded-2xl border border-[#435d7c] bg-[#080f1b] p-2 shadow-inner focus-within:border-[#6da6e8]"><textarea id="gemma-message" value={draft} onChange={(event) => setDraft(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); if (draft.trim() && !busy && !voiceBusy && !handoffBusy && voiceStatus !== "connected") { const text = draft; setDraft(""); void sendMessage(text).then((sent) => { if (!sent) setDraft((current) => current || text); }); } } }} maxLength={4000} rows={2} placeholder="Message Gemma…" aria-label="Message Gemma" className="max-h-36 min-h-[48px] flex-1 resize-y bg-transparent px-2 py-2 text-sm text-white outline-none placeholder:text-[#74869d]" disabled={busy || voiceBusy || recording || handoffBusy || voiceStatus === "connected"}/>{recording ? <Button type="button" variant="danger" size="sm" onClick={stopRecording} aria-label="Stop recording">Stop</Button> : <Button type="button" variant="ghost" size="sm" onClick={() => void startRecording()} disabled={busy || voiceBusy || handoffBusy || voiceStatus === "connected"} aria-label="Record a voice message"><span className="text-lg">🎙</span></Button>}<Button type="submit" size="sm" className="size-9 px-0" disabled={!draft.trim() || busy || voiceBusy || recording || handoffBusy || voiceStatus === "connected"} aria-label="Send message"><svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 19V5M5 12l7-7 7 7"/></svg></Button></div><div className="mt-3 flex flex-wrap items-center justify-between gap-3"><p className="text-[10px] text-[#7186a0]">Enter to send · Shift + Enter for a new line</p><div className="flex items-center gap-2"><Button type="button" size="sm" variant="secondary" onClick={() => void askGrokBot()} disabled={!draft.trim() || busy || voiceBusy || recording || handoffBusy || voiceStatus === "connected"} loading={handoffBusy}>Ask Grok Bot</Button><Button type="button" size="sm" onClick={() => void startVoiceCall()} disabled={voiceStatus === "connecting" || voiceStatus === "connected" || busy || voiceBusy || recording || handoffBusy} className="rounded-full bg-[#1d4f91] text-white hover:bg-[#2867b7]"><span className="mr-1">☎</span>{voiceStatus === "connecting" ? "Connecting…" : "Live call"}</Button></div></div></form>
      {assistantMode === "voice" || voiceStatus === "connecting" ? <div className="flex items-center justify-between gap-3 border-t border-[#334a67] bg-[#14243a] px-4 py-3" role="status" aria-live="polite"><div className="flex min-w-0 items-center gap-3"><span className={"size-2 shrink-0 rounded-full " + (voiceStatus === "speaking" ? "bg-sky-300 animate-ping" : "bg-emerald-400 animate-pulse")}/><div className="min-w-0"><p className="text-sm font-semibold text-white">Gemma live call</p><p className="truncate text-xs text-[#a9bfd9]">{voiceStatus === "connecting" ? "Connecting securely…" : voiceStatus === "speaking" ? "Gemma is speaking" : voiceStatus === "listening" ? "Listening to you…" : voiceStatus === "connected" ? "Connected · Speak naturally" : "Starting your private voice session…"}</p></div></div><Button type="button" variant="danger" size="sm" onClick={() => void endVoiceCall()}>End call</Button></div> : null}
    </div>
  );
}
