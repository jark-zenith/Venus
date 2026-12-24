/** Device-local preferences: avatar identity, quality and meeting history. Host credentials are memory-only. */
export type Quality = "low" | "medium" | "high";
export type Persona = "male" | "female";
export type HairStyle = "afro" | "short" | "fade" | "bun" | "long" | "braids" | "ponytail" | "bald";
export type FaceStyle = "oval" | "round" | "angular";
export type Outerwear = "none" | "jacket" | "hoodie";
export type Top = "tee" | "crop" | "polo";
export type Bottoms = "cargo" | "jeans" | "joggers";
export type Shoes = "hightop" | "sneaker";
export type Build = "slim" | "regular" | "broad";
/**
 * A meeting persona: one of the two blueprint characters, dressed by the user.
 * `outfit` is the colour of the top and `accent` the trim colour; both are also used for the 2D participant chip.
 */
export interface Avatar {
  persona: Persona; face: FaceStyle; build: Build;
  skin: string; hair: string; hairStyle: HairStyle;
  outer: Outerwear; outerColor: string;
  top: Top; outfit: string; accent: string;
  bottoms: Bottoms; bottomColor: string;
  shoes: Shoes; shoeColor: string;
  glasses: boolean; cap: boolean; watch: boolean; earrings: boolean; bag: boolean;
}
export interface Identity { name: string; avatar: Avatar; }
export interface HistoryEntry { code: string; title: string; roomId: string; role: "host" | "guest"; at: number; }

const KEY = "venushq.";
const read = <T,>(k: string, d: T): T => { try { const v = localStorage.getItem(KEY + k); return v ? (JSON.parse(v) as T) : d; } catch { return d; } };
const write = (k: string, v: unknown) => { try { localStorage.setItem(KEY + k, JSON.stringify(v)); } catch { /* storage unavailable */ } };

export const SKIN_TONES = ["#3b2219", "#4a2c1e", "#5a3825", "#7a4a2e", "#8d5524", "#a86b3c", "#c68642", "#e0ac69", "#f1c27d"];
export const HAIR_COLOURS = ["#141414", "#2b1d14", "#4a2f1d", "#8a5a2b", "#b8b8b8", "#d4b062"];
export const OUTER_COLOURS = ["#15171c", "#f2f2f0", "#c01f2e", "#e0218a", "#1f3fae", "#3a3f4b"];
/** Top colours. */
export const OUTFITS = ["#111215", "#f4f4f2", "#2a2d34", "#6a2fd0", "#c01f2e", "#1f4fd8"];
export const BOTTOM_COLOURS = ["#17181c", "#3d5f8f", "#7fa3cf", "#ecebe6", "#4a4f3a", "#6b5b3e"];
export const SHOE_COLOURS = ["#1f4fd8", "#f4f4f2", "#c01f2e", "#f08ab8", "#17181c"];
export const ACCENTS = ["#1f6fff", "#e0263a", "#c3cad4", "#6fb3a8", "#e0675d", "#8fa8d8", "#eef0f3", "#b48ad6"];
export const PERSONAS: Persona[] = ["male", "female"];
export const HAIR_STYLES: HairStyle[] = ["afro", "short", "fade", "braids", "ponytail", "bun", "long", "bald"];
export const FACE_STYLES: FaceStyle[] = ["oval", "round", "angular"];
export const OUTERWEAR: Outerwear[] = ["none", "jacket", "hoodie"];
export const TOPS: Top[] = ["tee", "crop", "polo"];
export const BOTTOMS: Bottoms[] = ["cargo", "jeans", "joggers"];
export const SHOES: Shoes[] = ["hightop", "sneaker"];
export const BUILDS: Build[] = ["slim", "regular", "broad"];

/** The two blueprint characters as drawn: the starting point before the user changes anything. */
export const PERSONA_PRESETS: Record<Persona, Avatar> = {
  male: {
    persona: "male", face: "oval", build: "regular", skin: "#4a2c1e", hair: "#141414", hairStyle: "afro",
    outer: "jacket", outerColor: "#15171c", top: "tee", outfit: "#111215", accent: "#1f6fff",
    bottoms: "cargo", bottomColor: "#17181c", shoes: "hightop", shoeColor: "#1f4fd8",
    glasses: false, cap: false, watch: true, earrings: false, bag: false,
  },
  female: {
    persona: "female", face: "oval", build: "slim", skin: "#5a3825", hair: "#141414", hairStyle: "braids",
    outer: "none", outerColor: "#15171c", top: "crop", outfit: "#111215", accent: "#1f6fff",
    bottoms: "cargo", bottomColor: "#17181c", shoes: "sneaker", shoeColor: "#f4f4f2",
    glasses: false, cap: false, watch: true, earrings: true, bag: false,
  },
};

const isHex = (v: unknown): v is string => typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v);
/** Fills in anything missing or invalid, so characters saved before personas existed (or sent by an older client) still render. */
export function normalizeAvatar(a: Partial<Avatar> | null | undefined): Avatar {
  const persona: Persona = a?.persona === "female" ? "female" : "male";
  const d = PERSONA_PRESETS[persona];
  const pick = <T,>(v: unknown, list: readonly T[], def: T): T => (list.includes(v as T) ? (v as T) : def);
  const hex = (v: unknown, def: string) => (isHex(v) ? v : def);
  const flag = (v: unknown, def: boolean) => (typeof v === "boolean" ? v : def);
  return {
    persona, face: pick(a?.face, FACE_STYLES, d.face), build: pick(a?.build, BUILDS, d.build),
    skin: hex(a?.skin, d.skin), hair: hex(a?.hair, d.hair), hairStyle: pick(a?.hairStyle, HAIR_STYLES, d.hairStyle),
    outer: pick(a?.outer, OUTERWEAR, d.outer), outerColor: hex(a?.outerColor, d.outerColor),
    top: pick(a?.top, TOPS, d.top), outfit: hex(a?.outfit, d.outfit), accent: hex(a?.accent, d.accent),
    bottoms: pick(a?.bottoms, BOTTOMS, d.bottoms), bottomColor: hex(a?.bottomColor, d.bottomColor),
    shoes: pick(a?.shoes, SHOES, d.shoes), shoeColor: hex(a?.shoeColor, d.shoeColor),
    glasses: flag(a?.glasses, d.glasses), cap: flag(a?.cap, d.cap), watch: flag(a?.watch, d.watch), earrings: flag(a?.earrings, d.earrings), bag: flag(a?.bag, d.bag),
  };
}

const pick = <T,>(a: readonly T[]) => a[Math.floor(Math.random() * a.length)];
export function randomAvatar(): Avatar {
  const persona = pick(PERSONAS);
  return {
    ...PERSONA_PRESETS[persona],
    skin: pick(SKIN_TONES), hair: pick(HAIR_COLOURS.slice(0, 4)), hairStyle: pick(persona === "male" ? (["afro", "short", "fade", "bald"] as const) : (["braids", "ponytail", "bun", "long", "afro"] as const)),
    face: pick(FACE_STYLES), build: pick(BUILDS),
    outer: pick(OUTERWEAR), outerColor: pick(OUTER_COLOURS), top: pick(persona === "male" ? (["tee", "polo"] as const) : TOPS), outfit: pick(OUTFITS), accent: pick(ACCENTS),
    bottoms: pick(BOTTOMS), bottomColor: pick(BOTTOM_COLOURS), shoes: pick(SHOES), shoeColor: pick(SHOE_COLOURS),
    glasses: Math.random() < 0.25, cap: Math.random() < 0.2, watch: Math.random() < 0.6, earrings: persona === "female" && Math.random() < 0.7, bag: Math.random() < 0.2,
  };
}

export const getIdentity = (): Identity | null => { const i = read<Identity | null>("identity", null); return i ? { ...i, avatar: normalizeAvatar(i.avatar) } : null; };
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

// Import legacy browser-stored host credentials into memory once, then remove
// the persistent copies. New credentials never leave this page's JavaScript heap.
function importLegacySecretMap(key: string): Map<string, string> {
  const values = new Map<string, string>();
  if (typeof window === "undefined") return values;
  try {
    const raw = window.localStorage.getItem(KEY + key);
    if (raw) {
      const parsed: unknown = JSON.parse(raw);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        for (const [code, value] of Object.entries(parsed)) {
          if (typeof value === "string") values.set(code, value);
        }
      }
    }
    window.localStorage.removeItem(KEY + key);
  } catch {
    try { window.localStorage.removeItem(KEY + key); } catch { /* storage unavailable */ }
  }
  return values;
}

const hostKeys = importLegacySecretMap("hostKeys");
const hostPasswords = importLegacySecretMap("hostInvites");

export const getHostKey = (code: string) => hostKeys.get(code) ?? null;
export const saveHostKey = (code: string, key: string) => { hostKeys.set(code, key); };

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

// Meeting passwords are held in memory only; they are never written to browser storage.
export const getHostPassword = (code: string) => hostPasswords.get(code) ?? null;
export const saveHostPassword = (code: string, pw: string) => { hostPasswords.set(code, pw); };
