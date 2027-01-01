/** Central, environment-driven configuration. All values can be changed without code edits. */
const env = import.meta.env;

const trimSlash = (s: string) => s.replace(/\/+$/, "");

export const config = {
  productName: "VenusHQ",
  companyName: "Venus Digital Solutions",
  /** Base URL for shareable links. Falls back to the current origin during development. */
  publicAppUrl: trimSlash((env.VITE_PUBLIC_APP_URL as string | undefined) || (typeof location !== "undefined" ? location.origin : "http://localhost:5173")),
  /** Intended production domain. Shown for information only — it is not assumed to be connected. */
  intendedDomain: "https://venuswork.co.ke",
  companyWebsite: ((env.VITE_COMPANY_WEBSITE as string | undefined) || "venuswork.co.ke").replace(/^https?:\/\//, ""),
  catalogUrl: (env.VITE_VENUS_CATALOG_URL as string | undefined) || "",
  catalogKey: (env.VITE_VENUS_CATALOG_KEY as string | undefined) || "",
};

export const billboardMessages = [
  { kicker: "VISIT", headline: `${config.companyWebsite.toUpperCase()}`, sub: "VENUS DIGITAL SOLUTIONS" },
  { kicker: "VENUS DIGITAL SOLUTIONS", headline: "YOUR DIGITAL FUTURE STARTS HERE.", sub: `VISIT ${config.companyWebsite.toUpperCase()}` },
  { kicker: "VENUSHQ · NAIROBI", headline: "HOST YOUR NEXT MEETING AT VENUS HQ.", sub: "MEET IN A ROOM, NOT A GRID" },
];

/** Shareable link to a meeting. The meeting page lives under the Venus site at /host-meeting/meeting. */
export const meetingUrl = (code: string) => `${config.publicAppUrl}/host-meeting/meeting?code=${encodeURIComponent(code)}`;

/** The one meeting room hosted in the Venus Tower. */
export const MEETING_ROOM_ID = "executive-boardroom";

/** Server-enforced participant cap for Host Meeting rooms. */
export const MAX_MEETING_CAPACITY = 8;
