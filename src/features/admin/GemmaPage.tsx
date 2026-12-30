import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useRouter } from "@/app/router";
import { Alert, Badge, Button, Card, CardContent, CardHeader, CardTitle, PageHeader } from "@/components/ui";
import { getSupabase } from "@/lib/supabase";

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

const WELCOME: ChatMessage = {
  role: "assistant",
  content: "I’m Gemma, your Venus operations assistant. I can review live business records, the service catalogue, quotations, orders, projects, meetings and finance reports. I can also prepare supported changes for your approval. What would you like me to check?",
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

function audioBlobFromBase64(value: string, mimeType: string): Blob {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return new Blob([bytes], { type: mimeType });
}

export default function GemmaPage() {
  const { navigate } = useRouter();
  const [ownerAccess, setOwnerAccess] = useState<"checking" | "allowed" | "denied">("checking");
  const [messages, setMessages] = useState<ChatMessage[]>([WELCOME]);
  const [pendingActions, setPendingActions] = useState<PendingAction[]>([]);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [voiceBusy, setVoiceBusy] = useState(false);
  const [recording, setRecording] = useState(false);
  const [actionBusy, setActionBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const audioUrlsRef = useRef<string[]>([]);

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
          if (active) setError(errorMessage(pendingError));
          return;
        }
        if (active && Array.isArray(pendingData?.pending_actions)) setPendingActions(pendingData.pending_actions as PendingAction[]);
      } catch (failure) {
        if (active) setError(errorMessage(failure));
      }
    }).catch(() => {
      if (active) setOwnerAccess("denied");
    });
    return () => {
      active = false;
      if (recorderRef.current?.state === "recording") recorderRef.current.stop();
      streamRef.current?.getTracks().forEach((track) => track.stop());
      audioUrlsRef.current.forEach((url) => URL.revokeObjectURL(url));
    };
  }, []);

  const speakReply = async (text: string, messageIndex: number) => {
    try {
      const client = await getSupabase();
      const { data, error: invokeError } = await client.functions.invoke("gemma-assistant", {
        body: { mode: "voice_speak", text: text.slice(0, 3000) },
      });
      if (invokeError) throw invokeError;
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
    if (!text || busy) return;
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
      if (invokeError) throw invokeError;
      if (!data?.ok) throw new Error(data?.message || data?.error || "Gemma could not complete the request.");
      const reply = String(data.reply || "I could not produce a response.");
      const assistantIndex = next.length;
      setMessages([...next, { role: "assistant", content: reply }]);
      if (Array.isArray(data.pending_actions) && data.pending_actions.length) {
        setPendingActions((current) => [...current, ...data.pending_actions as PendingAction[]]);
      }
      const navigation = Array.isArray(data.navigation) ? data.navigation as Array<{ section?: string }> : [];
      const requestedSection = navigation[navigation.length - 1]?.section;
      if (requestedSection && SECTION_PATHS[requestedSection]) {
        navigate(SECTION_PATHS[requestedSection]);
        return;
      }
      if (speak) await speakReply(reply, assistantIndex);
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setBusy(false);
    }
  };

  const sendDraft = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const text = draft;
    setDraft("");
    await sendMessage(text);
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
      if (invokeError) throw invokeError;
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

  const handleApproval = async (action: PendingAction, mode: "approve" | "reject") => {
    if (actionBusy) return;
    setActionBusy(action.id);
    setError(null);
    try {
      const client = await getSupabase();
      const { data, error: invokeError } = await client.functions.invoke("gemma-assistant", {
        body: { mode, action_id: action.id },
      });
      if (invokeError) throw invokeError;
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
    setPendingActions([]);
    setDraft("");
    setError(null);
    setVoiceError(null);
  };

  if (ownerAccess === "checking") {
    return <div className="grid min-h-[50vh] place-items-center text-sm text-mut">Verifying Venus owner access…</div>;
  }

  if (ownerAccess === "denied") {
    return (
      <div className="grid gap-4">
        <PageHeader eyebrow="Private assistant" title="Gemma" description="Gemma is available to the Venus owner account only." />
        <Alert tone="warning">This account does not have Venus owner access. The server also blocks non-owner requests.</Alert>
        <p><Link to="/admin/saas">Return to the admin workspace</Link></p>
      </div>
    );
  }

  const openActions = pendingActions.filter((action) => !action.status || action.status === "pending");

  return (
    <div className="grid gap-6">
      <PageHeader
        eyebrow="Private Venus assistant"
        title="Gemma"
        description="Ask questions about Venus operations, inspect live records, and prepare changes for your approval."
        actions={<Badge tone="success">Owner only</Badge>}
      />

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_320px]">
        <Card className="overflow-hidden">
          <CardHeader className="flex flex-row items-center justify-between gap-3">
            <div>
              <CardTitle>Conversation</CardTitle>
              <p className="mt-1 text-xs text-mut">Text chat uses Anthropic. Voice input and spoken replies use ElevenLabs.</p>
            </div>
            <Button type="button" variant="ghost" size="sm" onClick={clearConversation} disabled={busy || voiceBusy || recording}>Clear</Button>
          </CardHeader>
          <CardContent className="grid gap-4">
            <div className="grid max-h-[58vh] min-h-[320px] gap-3 overflow-y-auto rounded-xl border border-line bg-bg p-3" aria-live="polite">
              {messages.map((message, index) => (
                <div key={index} className={message.role === "user" ? "ml-auto max-w-[92%]" : "mr-auto max-w-[92%]"}>
                  <div className={message.role === "user" ? "rounded-2xl rounded-br-md bg-accent px-4 py-3 text-sm text-white" : "rounded-2xl rounded-bl-md border border-line bg-card px-4 py-3 text-sm leading-relaxed text-ink"}>
                    <p className="whitespace-pre-wrap break-words">{message.content}</p>
                    {message.audioUrl ? <audio className="mt-3 w-full" controls preload="none" src={message.audioUrl}>Audio playback is not supported by this browser.</audio> : null}
                  </div>
                  <p className={"mt-1 text-[11px] text-mut " + (message.role === "user" ? "text-right" : "text-left")}>{message.role === "user" ? "You" : "Gemma"}</p>
                </div>
              ))}
              {busy ? <p className="text-xs text-mut">Gemma is checking the live Venus workspace…</p> : null}
              {voiceBusy ? <p className="text-xs text-mut">Transcribing your recording and preparing a spoken reply…</p> : null}
            </div>

            {error ? <Alert tone="danger">{error}</Alert> : null}
            {voiceError ? <Alert tone="warning">{voiceError}</Alert> : null}

            <form onSubmit={sendDraft} className="grid gap-3">
              <label htmlFor="gemma-message" className="text-sm font-medium text-ink">Message Gemma</label>
              <textarea
                id="gemma-message"
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
                maxLength={4000}
                rows={3}
                placeholder="Ask about services, payments, orders, projects, meetings or a business decision…"
                className="w-full resize-y rounded-xl border border-line bg-bg px-3 py-3 text-sm text-ink outline-none transition focus:border-accent focus:ring-2 focus:ring-accent/20"
                disabled={busy || voiceBusy || recording}
              />
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap gap-2">
                  {recording ? (
                    <Button type="button" variant="danger" onClick={stopRecording}>Stop recording</Button>
                  ) : (
                    <Button type="button" variant="secondary" onClick={() => void startRecording()} disabled={busy || voiceBusy}>Speak to Gemma</Button>
                  )}
                  <span className="self-center text-xs text-mut">Record a voice turn, stop recording, and Gemma will transcribe and speak its reply.</span>
                </div>
                <Button type="submit" disabled={!draft.trim() || busy || voiceBusy || recording}>Send message</Button>
              </div>
            </form>
          </CardContent>
        </Card>

        <aside className="grid content-start gap-4">
          <Card>
            <CardHeader><CardTitle>Approval queue</CardTitle></CardHeader>
            <CardContent className="grid gap-3">
              {openActions.length ? openActions.map((action) => (
                <div key={action.id} className="rounded-xl border border-line bg-bg p-3">
                  <Badge tone="warning">Awaiting approval</Badge>
                  <p className="mt-2 text-sm font-medium text-ink">{action.summary}</p>
                  <p className="mt-2 text-xs text-mut">Expires {new Date(action.expires_at).toLocaleString()}</p>
                  <div className="mt-3 flex gap-2">
                    <Button type="button" size="sm" onClick={() => void handleApproval(action, "approve")} loading={actionBusy === action.id} disabled={Boolean(actionBusy) || busy || voiceBusy}>Approve</Button>
                    <Button type="button" size="sm" variant="secondary" onClick={() => void handleApproval(action, "reject")} disabled={Boolean(actionBusy) || busy || voiceBusy}>Reject</Button>
                  </div>
                </div>
              )) : <p className="text-sm text-mut">No pending changes. When Gemma proposes an edit, you will review it here before it is applied.</p>}
            </CardContent>
          </Card>

          <Card>
            <CardHeader><CardTitle>What Gemma can manage</CardTitle></CardHeader>
            <CardContent>
              <ul className="grid gap-2 text-sm text-mut">
                <li>• Live Venus services and package pricing</li>
                <li>• Clients, quotations, requests, team and career applications</li>
                <li>• Marketplace jobs, contracts, freelancers and account status</li>
                <li>• Venus Shop and Movie Shop catalogues, orders and enquiries</li>
                <li>• Projects, task updates, Host Meeting attendance and file metadata</li>
                <li>• Team directory, staff permission assignments, notifications and audit history</li>
                <li>• FX rates and the retail sources behind Venus Shop prices</li>
                <li>• Finance reports, payments, refunds and expenses (read-only)</li>
                <li>• Approval-gated updates to supported records and settings</li>
              </ul>
            </CardContent>
          </Card>

          <Card>
            <CardHeader><CardTitle>Security</CardTitle></CardHeader>
            <CardContent className="grid gap-2 text-sm text-mut">
              <p>Gemma is owner-only and the server checks the signed-in account and AAL2 session on every request.</p>
              <p>Provider API keys stay in Supabase Edge Function secrets, never in the browser.</p>
              <p>Conversation history is held in this page session and is cleared when you clear the conversation or leave the page.</p>
            </CardContent>
          </Card>
        </aside>
      </div>
    </div>
  );
}
