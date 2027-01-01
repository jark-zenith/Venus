/**
 * Room catalogue. Every room is generated in 3D from a reusable template + style, so new rooms
 * are added here (configuration) rather than by writing new 3D code.
 */
export type RoomTemplate = "oval" | "rect" | "round" | "u-shape" | "classroom" | "theatre" | "studio" | "lounge" | "interview" | "war-room";
export type RoomStyle = "glass" | "wood" | "tech" | "minimal" | "warm" | "theatre";

export interface RoomDef {
  id: string;
  name: string;
  floor: number;
  template: RoomTemplate;
  style: RoomStyle;
  capacity: number;
  /** Interior dimensions in metres (width x depth x height). */
  size: [number, number, number];
  tagline: string;
  features: string[];
  /** Who may enter. The server enforces data access; this gates the 3D space in the UI. Default public. */
  access?: "public" | "client" | "employee" | "ceo";
  /** Department offices only. */
  department?: string;
  kind?: "meeting" | "office" | "announcements";
}

/** The one room in this build: the Venus meeting room that hosts every meeting. */
export const MEETING_ROOM_ID = "executive-boardroom";

/** Keep the catalogue cap aligned with the Host Meeting server limit. */
export const MEETING_ROOM_CAPACITY = 8;

export const ROOMS: RoomDef[] = [
  { id: "executive-boardroom", name: "Executive Boardroom", floor: 48, template: "oval", style: "wood", capacity: MEETING_ROOM_CAPACITY, size: [14, 10, 3.6], tagline: "Walnut, brass and a skyline view for decisions that matter.", features: ["Oval walnut table", "Twin 4K displays", "City-view glazing"] },
];

/** Department offices are not part of the meeting experience. */
export const DEPARTMENT_ROOMS: RoomDef[] = [];

export const MEETING_ROOM: RoomDef = ROOMS[0];

export const ALL_ROOMS: RoomDef[] = [...ROOMS, ...DEPARTMENT_ROOMS];
export const roomById = (id: string) => ALL_ROOMS.find((r) => r.id === id);

export interface FloorDef { level: number; name: string; summary: string; spaces: string[]; }

export const FLOORS: FloorDef[] = [
  { level: 50, name: "CEO Suite", summary: "The founder's private office. By appointment only.", spaces: ["CEO office", "Private terrace"] },
  { level: 48, name: "Executive Floor", summary: "Executive offices, boardrooms and private consultation.", spaces: ["Executive offices", "Executive lounge", "Private meeting rooms"] },
  { level: 44, name: "Technology & Development", summary: "Engineering for websites, apps, AI, cloud and security. Team members only.", spaces: ["Engineering pods", "Server lab"] },
  { level: 40, name: "Design & Creative", summary: "UI/UX, branding and creative production. Team members only.", spaces: ["Design studio", "Review room"] },
  { level: 36, name: "Marketing & Business Development", summary: "Growth, campaigns, proposals and partnerships. Team members only.", spaces: ["Campaign room", "Call booths"] },
  { level: 32, name: "Events Level", summary: "Presentation hall, auditorium and conference hall.", spaces: ["Pre-function foyer", "Green room"] },
  { level: 28, name: "Project Management", summary: "Milestones and delivery for every client project. Team members only.", spaces: ["PMO", "Stand-up area"] },
  { level: 24, name: "Meeting Floor — Innovation", summary: "Innovation, technology and strategy rooms.", spaces: ["Breakout lounge", "Digital noticeboard"] },
  { level: 18, name: "Meeting Floor — Conference", summary: "Conference, training, client and interview rooms.", spaces: ["Waiting area", "Coffee point"] },
  { level: 8, name: "Collaboration Commons", summary: "Shared lounges, creative studio and quiet rooms.", spaces: ["Shared lounge", "Informal discussion booths", "Digital noticeboards"] },
  { level: 2, name: "Venus Service Centre", summary: "Explore Venus Digital Solutions services.", spaces: ["Service displays", "Consultation desks"] },
  { level: 1, name: "Announcements Hall", summary: "Company news on the big screen. Open to all visitors.", spaces: ["Announcements screen", "Seating"] },
  { level: 0, name: "Reception & Lobby", summary: "Welcome, visitor information and building directory.", spaces: ["Reception desk", "Waiting lounge", "Lift lobby"] },
];

export const floorLabel = (level: number) => (level === 0 ? "G" : `L${level}`);
