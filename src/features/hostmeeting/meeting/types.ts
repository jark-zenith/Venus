import type { Avatar } from "../lib/prefs";
import type { MeetingPublic } from "../lib/api";

export interface Participant {
  id: string; name: string; avatar: Avatar; role: "host" | "guest"; seat: number;
  mic: boolean; cam: boolean; screen: boolean; hand: boolean; connected: boolean; joinedAt: number;
  state?: "waiting" | "admitted" | "left" | "removed";
  streams: { mic: string | null; cam: string | null; screen: string | null };
}
export interface ChatEntry { id: string; from: string; name: string; text: string; at: number; }
export interface Presentation { kind: "file" | "screen"; by: string; byName: string; fileId: string | null; fileName: string; mime: string; page: number; pages: number; streamId: string | null; }
export interface Waiting { id: string; name: string; avatar: Avatar; since: number; }
export interface AttendanceRecord { id?: string; name: string; role: string; state?: string; joinedAt: number; leftAt: number | null; }

export type Phase =
  | { kind: "connecting" }
  | { kind: "waiting"; lobby: boolean; together: boolean; started: boolean; hostPresent: boolean }
  | { kind: "in" }
  | { kind: "reconnecting" }
  | { kind: "closed"; reason: "ended" | "rejected" | "removed" | "full" | "left" | "error"; message: string };

export interface MeetingState {
  phase: Phase;
  me: Participant | null;
  meeting: MeetingPublic;
  participants: Map<string, Participant>;
  chat: ChatEntry[];
  presentation: Presentation | null;
  waiting: Waiting[];
  started: boolean;
  inPerson: boolean;
  unread: number;
}
