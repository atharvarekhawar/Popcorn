// Room operations against the Realtime Database. Every function takes the Database so tests
// can run it against the emulator.
import {
  get, onDisconnect, push, ref, remove, runTransaction, serverTimestamp, set, update,
  type Database,
} from "firebase/database";
import { randomCode } from "./ids";
import { MAX_MEMBERS, SLOT_CLAIM_GRACE_MS, type ControlMode, type Member, type RoomMeta, type RoomState, type Slot } from "./types";

export type CreateResult =
  | { ok: true; roomCode: string; meta: RoomMeta }
  | { ok: false; error: "bad-code" }
  | { ok: false; error: "all-busy"; parties: BusyParty[] };

/** A party holding a slot, so the "busy" message can say who is in it and offer to join. */
export interface BusyParty {
  roomCode: string;
  service: RoomMeta["service"] | null;
  names: string[];
  includesMe: boolean;
}

async function describeParty(db: Database, roomCode: string, myUid: string): Promise<BusyParty> {
  const [meta, members] = await Promise.all([
    get(ref(db, `rooms/${roomCode}/meta`)).catch(() => null),
    get(ref(db, `rooms/${roomCode}/members`)).catch(() => null),
  ]);
  const m = (members?.val() ?? {}) as Record<string, Member>;
  return {
    roomCode,
    service: (meta?.val() as RoomMeta | null)?.service ?? null,
    names: Object.values(m).map((x) => x.name),
    includesMe: !!m[myUid],
  };
}

export type JoinResult =
  | { ok: true; meta: RoomMeta }
  | { ok: false; error: "not-found" | "full" };

export interface Who {
  uid: string;
  name: string;
  avatar: string;
}

/**
 * A slot is free if empty, or if its room has nobody in it and it wasn't claimed/refreshed in the last
 * 20 s (so a party that is still being created keeps it). Members vanish via onDisconnect, so a crashed
 * or closed browser frees its slot within about a minute.
 */
export async function isSlotFree(db: Database, slot: Slot | null, serverNow: number): Promise<boolean> {
  if (!slot) return true;
  if (serverNow - slot.lastSeen < SLOT_CLAIM_GRACE_MS) return false;
  const members = await get(ref(db, `rooms/${slot.roomCode}/members`));
  return !members.exists();
}

/** Frees our slot at once (last person leaving). Needs the access code; no-op if reassigned. */
export async function releaseSlot(db: Database, accessCode: string, slotId: string, roomCode: string) {
  await runTransaction(ref(db, `slots/${accessCode}/${slotId}`), (cur: Slot | null) => {
    // cur is null on the first pass (nothing cached): writing null is harmless, and if the server has
    // a value the transaction re-runs with it.
    if (cur && cur.roomCode !== roomCode) return; // someone else's now: abort
    return null;
  }, { applyLocally: false });
}

export async function createParty(
  db: Database,
  opts: {
    who: Who;
    accessCode: string;
    service: RoomMeta["service"];
    videoId: string;
    pageUrl: string;
    initial: { playing: boolean; position: number };
    serverNow: () => number;
  },
): Promise<CreateResult> {
  const { who, accessCode } = opts;
  const cfg = await get(ref(db, `config/${accessCode}/dailyRooms`));
  if (!cfg.exists()) return { ok: false, error: "bad-code" };
  const rooms = cfg.val() as Record<string, string>;
  const slots = ((await get(ref(db, `slots/${accessCode}`))).val() ?? {}) as Record<string, Slot>;

  const roomCode = randomCode(20);
  let claimed: string | null = null;

  for (const slotId of Object.keys(rooms).sort()) {
    const seen = slots[slotId] ?? null;
    if (!(await isSlotFree(db, seen, opts.serverNow()))) continue;
    // Claim with a transaction: only succeeds if nobody changed the slot since we looked.
    const res = await runTransaction(
      ref(db, `slots/${accessCode}/${slotId}`),
      (cur: Slot | null) => {
        if (cur && cur.roomCode !== seen?.roomCode) return; // someone else took it: abort
        return { roomCode, lastSeen: serverTimestamp() };
      },
      { applyLocally: false },
    );
    if (res.committed) {
      claimed = slotId;
      break;
    }
  }
  if (!claimed) {
    const parties = await Promise.all(Object.keys(rooms).sort().flatMap((id) => (slots[id] ? [describeParty(db, slots[id].roomCode, who.uid)] : [])));
    return { ok: false, error: "all-busy", parties };
  }
  // The slot's previous room is over (it was empty): sweep it away.
  const previous = slots[claimed]?.roomCode;
  if (previous && previous !== roomCode) await deleteRoomIfEmpty(db, previous);

  const metaRef = ref(db, `rooms/${roomCode}/meta`);
  await set(metaRef, {
    hostUid: who.uid,
    service: opts.service,
    videoId: opts.videoId,
    pageUrl: opts.pageUrl,
    controlMode: "anyone",
    slotId: claimed,
    dailyUrl: rooms[claimed],
    createdAt: serverTimestamp(),
  });
  await addMember(db, roomCode, who);
  await set(ref(db, `rooms/${roomCode}/state`), {
    playing: opts.initial.playing,
    position: opts.initial.position,
    videoId: opts.videoId,
    updatedAt: serverTimestamp(),
    byUid: who.uid,
    seq: 1,
  });
  const meta = (await get(metaRef)).val() as RoomMeta;
  return { ok: true, roomCode, meta };
}

export async function joinParty(db: Database, roomCode: string, who: Who): Promise<JoinResult> {
  const metaSnap = await get(ref(db, `rooms/${roomCode}/meta`));
  if (!metaSnap.exists()) return { ok: false, error: "not-found" };
  const members = ((await get(ref(db, `rooms/${roomCode}/members`))).val() ?? {}) as Record<string, Member>;
  // Soft limit: the rules can't count children, so two people joining at the same instant could both get in.
  if (!members[who.uid] && Object.keys(members).length >= MAX_MEMBERS) return { ok: false, error: "full" };
  const rejoin = !!members[who.uid];
  await addMember(db, roomCode, who);
  if (!rejoin) await postSystem(db, roomCode, who, `${who.name} joined`);
  return { ok: true, meta: metaSnap.val() as RoomMeta };
}

/** Writes our member entry and arranges for it (and our typing flag) to vanish if we disconnect. */
export async function addMember(db: Database, roomCode: string, who: Who, extra: Partial<Member> = {}) {
  const memberRef = ref(db, `rooms/${roomCode}/members/${who.uid}`);
  await onDisconnect(memberRef).remove(); // registered first, so we never linger as a ghost
  await set(memberRef, { name: who.name, avatar: who.avatar, joinedAt: serverTimestamp(), buffering: false, inCall: false, ...extra });
  await onDisconnect(ref(db, `rooms/${roomCode}/typing/${who.uid}`)).remove();
  await onDisconnect(ref(db, `rooms/${roomCode}/breaks/${who.uid}`)).remove();
  await onDisconnect(ref(db, `rooms/${roomCode}/ready/uids/${who.uid}`)).remove();
}

export async function leaveParty(db: Database, roomCode: string, who: Who, slot?: { accessCode: string; slotId: string }) {
  const memberRef = ref(db, `rooms/${roomCode}/members/${who.uid}`);
  await postSystem(db, roomCode, who, `${who.name} left`).catch(() => {});
  await onDisconnect(memberRef).cancel();
  await remove(ref(db, `rooms/${roomCode}/typing/${who.uid}`)).catch(() => {});
  await remove(ref(db, `rooms/${roomCode}/breaks/${who.uid}`)).catch(() => {});
  await remove(ref(db, `rooms/${roomCode}/ready/uids/${who.uid}`)).catch(() => {});
  await remove(memberRef);
  // Last one out deletes the room (chat included) and frees the Daily room for the next party.
  const left = await get(ref(db, `rooms/${roomCode}/members`)).catch(() => null);
  if (left && !left.exists()) {
    await deleteRoomIfEmpty(db, roomCode);
    if (slot?.accessCode) await releaseSlot(db, slot.accessCode, slot.slotId, roomCode).catch(() => {});
  }
}

// ---- breaks and ready check (Milestone 7) ------------------------------------------------------

export async function takeBreak(db: Database, roomCode: string, who: Who) {
  await set(ref(db, `rooms/${roomCode}/breaks/${who.uid}`), { name: who.name, at: serverTimestamp() });
  await postSystem(db, roomCode, who, `${who.name} is taking a break`).catch(() => {});
}

export async function endBreak(db: Database, roomCode: string, who: Who) {
  await remove(ref(db, `rooms/${roomCode}/breaks/${who.uid}`));
  await postSystem(db, roomCode, who, `${who.name} is back`).catch(() => {});
}

/** Starts a ready check (controllers only). Fails if one is already running. */
export async function startReadyCheck(db: Database, roomCode: string, who: Who) {
  await set(ref(db, `rooms/${roomCode}/ready`), { by: who.uid, at: serverTimestamp() });
  await postSystem(db, roomCode, who, `${who.name} started a ready check`).catch(() => {});
}

export function setReady(db: Database, roomCode: string, uid: string, ready: boolean) {
  const r = ref(db, `rooms/${roomCode}/ready/uids/${uid}`);
  return ready ? set(r, true) : remove(r);
}

/** Everyone is ready: start the countdown (server time). */
export function startCountdown(db: Database, roomCode: string, goAt: number) {
  return set(ref(db, `rooms/${roomCode}/ready/goAt`), Math.round(goAt));
}

/** Cancel (or finish) the ready check. */
export function clearReadyCheck(db: Database, roomCode: string) {
  return remove(ref(db, `rooms/${roomCode}/ready`));
}

/** Deletes a whole room (meta, state, chat). The rules only allow it once nobody is in it. */
export async function deleteRoomIfEmpty(db: Database, roomCode: string) {
  await remove(ref(db, `rooms/${roomCode}`)).catch(() => {});
}

export function postSystem(db: Database, roomCode: string, who: Who, text: string) {
  return set(push(ref(db, `rooms/${roomCode}/messages`)), {
    uid: who.uid, name: who.name, avatar: who.avatar, type: "system", text: text.slice(0, 500), at: serverTimestamp(),
  });
}

export function setInCall(db: Database, roomCode: string, uid: string, inCall: boolean) {
  return set(ref(db, `rooms/${roomCode}/members/${uid}/inCall`), inCall);
}

export function setBuffering(db: Database, roomCode: string, uid: string, buffering: boolean) {
  return set(ref(db, `rooms/${roomCode}/members/${uid}/buffering`), buffering);
}

/** Host only: keeps our slot marked as in use. Only works for someone who knows the access code. */
export async function heartbeatSlot(db: Database, accessCode: string, slotId: string, roomCode: string) {
  await runTransaction(ref(db, `slots/${accessCode}/${slotId}`), (cur: Slot | null) => {
    if (cur && cur.roomCode !== roomCode) return; // slot was reassigned: leave it alone
    return { roomCode, lastSeen: serverTimestamp() };
  }, { applyLocally: false });
}

export function setControlMode(db: Database, roomCode: string, mode: ControlMode) {
  return update(ref(db, `rooms/${roomCode}/meta`), { controlMode: mode });
}

export function setVideo(db: Database, roomCode: string, videoId: string, pageUrl: string) {
  return update(ref(db, `rooms/${roomCode}/meta`), { videoId, pageUrl });
}

/** If the host is gone, the longest-present member takes over. Returns true if we became host. */
export async function maybeTakeOverHost(db: Database, roomCode: string, meta: RoomMeta, members: Record<string, Member>, myUid: string) {
  if (members[meta.hostUid] || !members[myUid]) return false;
  const next = Object.entries(members).sort((a, b) => (a[1].joinedAt ?? 0) - (b[1].joinedAt ?? 0) || a[0].localeCompare(b[0]))[0];
  if (next?.[0] !== myUid) return false;
  await update(ref(db, `rooms/${roomCode}/meta`), { hostUid: myUid });
  return true;
}

/** Writes a new playback state with seq + 1. Rejects if the rules refuse (e.g. host-only mode). */
export async function writeState(db: Database, roomCode: string, uid: string, s: { playing: boolean; position: number; videoId: string }) {
  const res = await runTransaction(ref(db, `rooms/${roomCode}/state`), (cur: RoomState | null) => ({
    playing: s.playing,
    position: Math.max(0, Math.min(86400, s.position)),
    videoId: s.videoId,
    updatedAt: serverTimestamp(),
    byUid: uid,
    seq: (cur?.seq ?? 0) + 1,
  }));
  return res.committed;
}
