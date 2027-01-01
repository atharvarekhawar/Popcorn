// Shapes stored in the Realtime Database (see plan section 7 and database.rules.json).
import type { ServiceId } from "../../../shared/protocol";

export type ControlMode = "anyone" | "host";

export interface RoomMeta {
  hostUid: string;
  service: Exclude<ServiceId, "unknown">;
  videoId: string;
  pageUrl: string;
  controlMode: ControlMode;
  slotId: string;
  dailyUrl: string;
  createdAt: number;
}

export interface RoomState {
  playing: boolean;
  position: number; // seconds at updatedAt
  updatedAt: number; // server ms
  byUid: string;
  seq: number;
  videoId?: string;
}

export interface Member {
  name: string;
  avatar: string;
  joinedAt: number;
  buffering?: boolean;
  inCall?: boolean;
}

/** rooms/{room}/ready: a ready check. Controllers start/cancel it; each member marks only themselves. */
export interface ReadyCheck {
  by: string;
  at: number;
  goAt?: number; // server ms when the countdown ends and everyone plays
  uids?: Record<string, boolean>;
}

/** rooms/{room}/breaks/{uid}: while any exist, everyone stays paused. */
export interface BreakEntry {
  name: string;
  at: number;
}

export const COUNTDOWN_MS = 3000;

export interface Slot {
  roomCode: string;
  lastSeen: number;
}

export const MAX_MEMBERS = 4;
/** A claimed slot is protected this long even before its room has members (party being created). */
export const SLOT_CLAIM_GRACE_MS = 20 * 1000;
export const SLOT_HEARTBEAT_MS = 30 * 1000;
