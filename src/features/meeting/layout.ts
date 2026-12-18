/** Pure meeting-room rules: capacity limits, seat positions and guest trimming. No three.js or DOM here, so they stay unit-testable. */

export const MIN_CAPACITY = 2;
export const MAX_CAPACITY = 20;
export const DEFAULT_CAPACITY = 12;

export interface SeatSpot {
  x: number;
  z: number;
  /** Rotation around Y so the occupant faces the table. */
  rotY: number;
}

export interface RoomLayout {
  seats: SeatSpot[];
  /** Length of the table along X, in metres. */
  tableLength: number;
}

/** Keep a host-chosen capacity inside the allowed range and make sure it is a whole number. */
export function clampCapacity(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_CAPACITY;
  return Math.min(MAX_CAPACITY, Math.max(MIN_CAPACITY, Math.round(value)));
}

const SEAT_SPACING = 0.95;
const TABLE_PADDING = 0.6;
const ROW_OFFSET = 1.05;

/**
 * Seats sit along both long sides of one table. An odd seat goes to the head of the table.
 * Seat order fills the +Z side first, then the -Z side, then the head, so the host always has a
 * reasonably full room whatever the capacity.
 */
export function seatLayout(capacity: number): RoomLayout {
  const cap = clampCapacity(capacity);
  const headSeat = cap % 2 === 1 ? 1 : 0;
  const perSide = Math.floor((cap - headSeat) / 2);
  const tableLength = Math.max(3, (Math.max(perSide, 1) - 1) * SEAT_SPACING + TABLE_PADDING * 2);
  const seats: SeatSpot[] = [];

  const rowX = (index: number) => (index - (perSide - 1) / 2) * SEAT_SPACING;

  for (let i = 0; i < perSide; i++) seats.push({ x: rowX(i), z: ROW_OFFSET, rotY: Math.PI });
  for (let i = 0; i < perSide; i++) seats.push({ x: rowX(i), z: -ROW_OFFSET, rotY: 0 });
  if (headSeat) seats.push({ x: tableLength / 2 + 0.7, z: 0, rotY: -Math.PI / 2 });

  return { seats, tableLength };
}

export interface GuestLike {
  id: string;
}

/**
 * When the host lowers capacity, the most recent arrivals are asked to leave.
 * The host always keeps one seat for themselves.
 */
export function fitGuests<T extends GuestLike>(guests: T[], capacity: number): { kept: T[]; removed: T[] } {
  const room = clampCapacity(capacity) - 1;
  if (guests.length <= room) return { kept: guests, removed: [] };
  return { kept: guests.slice(0, Math.max(0, room)), removed: guests.slice(Math.max(0, room)) };
}
