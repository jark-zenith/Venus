/** Device-local preferences: avatar identity, quality, host keys and meeting history. */
export type Quality = "low" | "medium" | "high";
export type HairStyle = "short" | "fade" | "bun" | "long" | "braids" | "bald";
export interface Avatar { skin: string; hair: string; hairStyle: HairStyle; outfit: string; accent: string; build: "slim" | "regular" | "broad"; attire: "suit" | "blazer" | "casual" | "dress"; }
export interface Identity { name: string; avatar: Avatar; }
export interface HistoryEntry { code: string; title: string; roomId: string; role: "host" | "guest"; at: number; }

const KEY = "venushq.";
const read = <T,>(k: string, d: T): T => { try { const v = localStorage.getItem(KEY + k); return v ? (JSON.parse(v) as T) : d; } catch { return d; } };
const write = (k: string, v: unknown) => { try { localStorage.setItem(KEY + k, JSON.stringify(v)); } catch { /* storage unavailable */ } };

export const SKIN_TONES = ["#3b2219", "#5a3825", "#7a4a2e", "#8d5524", "#a86b3c", "#c68642", "#e0ac69", "#f1c27d"];
export const HAIR_COLOURS = ["#141414", "#2b1d14", "#4a2f1d", "#8a5a2b", "#b8b8b8", "#d4b062"];
export const OUTFITS = ["#1f2a44", "#20242c", "#3a3f4b", "#5b2333", "#1e4d45", "#6b5b3e", "#e8e4dc", "#2f3e66"];
export const ACCENTS = ["#1f6fff", "#e0263a", "#c3cad4", "#6fb3a8", "#e0675d", "#8fa8d8", "#eef0f3", "#b48ad6"];
export const HAIR_STYLES: HairStyle[] = ["short", "fade", "bun", "long", "braids", "bald"];

const pick = <T,>(a: T[]) => a[Math.floor(Math.random() * a.length)];
export function randomAvatar(): Avatar {
  return { skin: pick(SKIN_TONES), hair: pick(HAIR_COLOURS.slice(0, 5)), hairStyle: pick(HAIR_STYLES), outfit: pick(OUTFITS), accent: pick(ACCENTS), build: pick(["slim", "regular", "broad"] as const), attire: pick(["suit", "blazer", "casual", "dress"] as const) };
}

export const getIdentity = () => read<Identity | null>("identity", null);
export const saveIdentity = (i: Identity) => write("identity", i);

/** MVP default: low quality on every device for smooth performance. Users can raise it in the Graphics menu. */
export function detectQuality(): Quality {
  return "low";
}
export const getQuality = (): Quality => {
  // MVP: start everyone on low 3D quality once (even if a higher level was saved earlier) so devices aren't overwhelmed.
  if (!read<boolean>("qualityMvp", false)) { write("qualityMvp", true); write("quality", "low"); return "low"; }
  return read<Quality | null>("quality", null) ?? detectQuality();
};
export const setQuality = (q: Quality) => { write("quality", q); window.dispatchEvent(new Event("venushq:quality")); };
export const prefersReducedMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
export const introSeen = () => read<boolean>("introSeen", false);
export const markIntroSeen = () => write("introSeen", true);

let webglCache: boolean | null = null;
/** Probes WebGL support once per page load and releases the probe context immediately.
 *  (Creating a context on every call exhausts the browser's context limit and kills live 3D views.) */
export function webglAvailable(): boolean {
  if (webglCache !== null) return webglCache;
  try {
    const c = document.createElement("canvas");
    const gl = (c.getContext("webgl2") || c.getContext("webgl")) as WebGLRenderingContext | null;
    webglCache = Boolean(gl);
    gl?.getExtension("WEBGL_lose_context")?.loseContext();
  } catch { webglCache = false; }
  return webglCache;
}

// Host keys stay on the host's own device. They are never placed in invitations.
export const getHostKey = (code: string) => read<Record<string, string>>("hostKeys", {})[code] ?? null;
export const saveHostKey = (code: string, key: string) => write("hostKeys", { ...read<Record<string, string>>("hostKeys", {}), [code]: key });

export const getHistory = () => read<HistoryEntry[]>("history", []);
export function addHistory(e: HistoryEntry) {
  write("history", [e, ...getHistory().filter((h) => !(h.code === e.code && h.role === e.role))].slice(0, 40));
}
export const clearHistory = () => write("history", []);

/** Stable per-tab id so a dropped connection can resume the same seat. */
export function clientId(): string {
  let id = sessionStorage.getItem(KEY + "clientId");
  if (!id) { id = crypto.randomUUID(); sessionStorage.setItem(KEY + "clientId", id); }
  return id;
}

// The host's own copy of the meeting password, so "Copy invitation" works inside the meeting.
export const getHostPassword = (code: string) => read<Record<string, string>>("hostInvites", {})[code] ?? null;
export const saveHostPassword = (code: string, pw: string) => write("hostInvites", { ...read<Record<string, string>>("hostInvites", {}), [code]: pw });
