// Runs against the Firebase emulators (npm run test:rules). Exercises the real room code + database.rules.json.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { deleteApp, initializeApp, type FirebaseApp } from "firebase/app";
import { connectAuthEmulator, getAuth, signInAnonymously } from "firebase/auth";
import { connectDatabaseEmulator, get, getDatabase, goOffline, push, ref, serverTimestamp, set, update, type Database } from "firebase/database";
import {
  clearReadyCheck, createParty, endBreak, joinParty, leaveParty, maybeTakeOverHost, setReady, startCountdown, startReadyCheck, takeBreak,
  writeState, type Who,
} from "../../web/src/lib/rooms";
import { SLOT_CLAIM_GRACE_MS } from "../../web/src/lib/types";
import type { Member, RoomMeta } from "../../web/src/lib/types";

const NS = "demo-popcorn-default-rtdb";
const PROJECT = "demo-popcorn";
const DB_URL = `http://127.0.0.1:9000`;
const CODE = "test-access-code-0123456789";
const apps: FirebaseApp[] = [];

async function admin(path: string, method: "PUT" | "DELETE", body?: unknown) {
  const r = await fetch(`${DB_URL}/${path}.json?ns=${NS}`, {
    method, headers: { Authorization: "Bearer owner" }, body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!r.ok) throw new Error(`admin ${method} ${path}: ${r.status}`);
}

async function user(name: string): Promise<{ db: Database; who: Who }> {
  const app = initializeApp({ apiKey: "demo-key", projectId: PROJECT, databaseURL: `${DB_URL}?ns=${NS}` }, `${name}-${Math.random()}`);
  apps.push(app);
  const auth = getAuth(app);
  connectAuthEmulator(auth, "http://127.0.0.1:9099", { disableWarnings: true });
  const db = getDatabase(app);
  connectDatabaseEmulator(db, "127.0.0.1", 9000);
  const cred = await signInAnonymously(auth);
  return { db, who: { uid: cred.user.uid, name, avatar: "🍿" } };
}

const party = (db: Database, who: Who) =>
  createParty(db, {
    who, accessCode: CODE, service: "youtube", videoId: "vid1", pageUrl: "https://www.youtube.com/watch?v=vid1",
    initial: { playing: false, position: 0 }, serverNow: () => Date.now(),
  });

beforeAll(async () => {
  // Fail fast with a clear message if the emulator isn't running.
  await fetch(`${DB_URL}/.json?ns=${NS}`).catch(() => { throw new Error("Database emulator not running: use npm run test:rules"); });
});

beforeEach(async () => {
  await admin("", "PUT", {
    config: { [CODE]: { dailyRooms: { party1: "https://x.daily.co/party1", party2: "https://x.daily.co/party2" } } },
  });
});

afterAll(async () => {
  for (const a of apps) { goOffline(getDatabase(a)); await deleteApp(a); }
});

describe("config and listing", () => {
  it("can't list config, slots or rooms", async () => {
    const { db } = await user("eve");
    await expect(get(ref(db, "config"))).rejects.toThrow();
    await expect(get(ref(db, "rooms"))).rejects.toThrow();
    await expect(get(ref(db, `slots/wrong-code-000000000000`))).rejects.toThrow();
  });
  it("rejects a wrong access code", async () => {
    const { db, who } = await user("eve");
    const r = await createParty(db, {
      who, accessCode: "not-the-code-00000000000", service: "youtube", videoId: "v", pageUrl: "https://www.youtube.com/watch?v=v",
      initial: { playing: false, position: 0 }, serverNow: () => Date.now(),
    });
    expect(r).toEqual({ ok: false, error: "bad-code" });
  });
});

describe("slots", () => {
  it("claims free slots, then reports all busy", async () => {
    const a = await user("asha"), b = await user("ben"), c = await user("cy");
    const r1 = await party(a.db, a.who), r2 = await party(b.db, b.who), r3 = await party(c.db, c.who);
    expect(r1.ok && r1.meta.slotId).toBe("party1");
    expect(r2.ok && r2.meta.slotId).toBe("party2");
    expect(r1.ok && r1.meta.dailyUrl).toBe("https://x.daily.co/party1");
    expect(r3).toMatchObject({ ok: false, error: "all-busy" });
    expect((r3 as { parties: unknown[] }).parties).toHaveLength(2);
  });
  it("reuses a stale slot whose room is empty", async () => {
    await admin(`slots/${CODE}/party1`, "PUT", { roomCode: "old-room-code-00000000", lastSeen: Date.now() - 5 * 60_000 });
    await admin(`slots/${CODE}/party2`, "PUT", { roomCode: "busy-room-code-0000000", lastSeen: Date.now() });
    const a = await user("asha");
    const r = await party(a.db, a.who);
    expect(r.ok && r.meta.slotId).toBe("party1");
  });
  it("keeps a stale slot whose room still has people", async () => {
    await admin(`slots/${CODE}/party1`, "PUT", { roomCode: "live-room-code-0000000", lastSeen: Date.now() - 5 * 60_000 });
    await admin(`rooms/live-room-code-0000000/members/someone`, "PUT", { name: "X", avatar: "🍿", joinedAt: 1 });
    const a = await user("asha");
    const r = await party(a.db, a.who);
    expect(r.ok && r.meta.slotId).toBe("party2");
  });
});

describe("slot release", () => {
  it("the last person leaving frees the slot at once", async () => {
    const a = await user("asha"), b = await user("ben");
    const r1 = await party(a.db, a.who), r2 = await party(b.db, b.who);
    if (!r1.ok || !r2.ok) throw new Error();
    const c = await user("cy");
    expect(await party(c.db, c.who)).toMatchObject({ ok: false, error: "all-busy" });
    await leaveParty(a.db, r1.roomCode, a.who, { accessCode: CODE, slotId: r1.meta.slotId });
    const r3 = await party(c.db, c.who);
    expect(r3.ok && r3.meta.slotId).toBe("party1");
  });
  it("doesn't free the slot while others remain", async () => {
    const host = await user("host"), g = await user("g");
    const r = await party(host.db, host.who);
    if (!r.ok) throw new Error();
    await joinParty(g.db, r.roomCode, g.who);
    await leaveParty(host.db, r.roomCode, host.who, { accessCode: CODE, slotId: r.meta.slotId });
    expect((await get(ref(g.db, `slots/${CODE}/party1/roomCode`))).val()).toBe(r.roomCode);
  });
  it("an empty room's slot is protected only for the short grace period", async () => {
    await admin(`slots/${CODE}/party1`, "PUT", { roomCode: "fresh-room-code-000000", lastSeen: Date.now() });
    await admin(`slots/${CODE}/party2`, "PUT", { roomCode: "empty-room-code-000000", lastSeen: Date.now() - SLOT_CLAIM_GRACE_MS - 5000 });
    const a = await user("asha");
    const r = await party(a.db, a.who);
    expect(r.ok && r.meta.slotId).toBe("party2");
  });
});

describe("room clean-up", () => {
  it("the last person leaving deletes the room and its chat", async () => {
    const host = await user("host"), g = await user("g");
    const r = await party(host.db, host.who);
    if (!r.ok) throw new Error();
    await joinParty(g.db, r.roomCode, g.who);
    await leaveParty(g.db, r.roomCode, g.who);
    expect((await get(ref(host.db, `rooms/${r.roomCode}/meta`))).exists()).toBe(true); // host still there
    await leaveParty(host.db, r.roomCode, host.who, { accessCode: CODE, slotId: r.meta.slotId });
    const other = await user("other");
    expect((await get(ref(other.db, `rooms/${r.roomCode}/meta`))).exists()).toBe(false);
    expect((await get(ref(other.db, `rooms/${r.roomCode}/messages`))).exists()).toBe(false);
  });
  it("nobody can delete a room that still has members", async () => {
    const host = await user("host"), eve = await user("eve");
    const r = await party(host.db, host.who);
    if (!r.ok) throw new Error();
    await expect(set(ref(eve.db, `rooms/${r.roomCode}`), null)).rejects.toThrow();
    // and a non-deleting write at room level is never allowed
    await expect(set(ref(eve.db, `rooms/${r.roomCode}`), { meta: { hostUid: eve.who.uid } })).rejects.toThrow();
  });
  it("reusing a slot sweeps away its old empty room", async () => {
    await admin(`rooms/old-room-code-0000000`, "PUT", { meta: { hostUid: "x" }, messages: { a: { text: "old chat" } } });
    await admin(`slots/${CODE}/party1`, "PUT", { roomCode: "old-room-code-0000000", lastSeen: Date.now() - 60_000 });
    const a = await user("asha");
    const r = await party(a.db, a.who);
    expect(r.ok && r.meta.slotId).toBe("party1");
    expect((await get(ref(a.db, `rooms/old-room-code-0000000/meta`))).exists()).toBe(false);
  });
});

describe("joining and members", () => {
  it("lets 4 in and refuses a 5th", async () => {
    const host = await user("host");
    const r = await party(host.db, host.who);
    if (!r.ok) throw new Error("create failed");
    for (const n of ["b", "c", "d"]) {
      const u = await user(n);
      expect((await joinParty(u.db, r.roomCode, u.who)).ok).toBe(true);
    }
    const fifth = await user("e");
    expect(await joinParty(fifth.db, r.roomCode, fifth.who)).toEqual({ ok: false, error: "full" });
  });
  it("refuses writing someone else's member entry", async () => {
    const host = await user("host");
    const r = await party(host.db, host.who);
    if (!r.ok) throw new Error();
    const eve = await user("eve");
    await expect(set(ref(eve.db, `rooms/${r.roomCode}/members/${host.who.uid}/name`), "pwned")).rejects.toThrow();
  });
  it("reports a missing room", async () => {
    const a = await user("a");
    expect(await joinParty(a.db, "no-such-room-0000000", a.who)).toEqual({ ok: false, error: "not-found" });
  });
});

describe("playback state", () => {
  it("members can write; outsiders can't; seq must increase", async () => {
    const host = await user("host"), guest = await user("guest"), eve = await user("eve");
    const r = await party(host.db, host.who);
    if (!r.ok) throw new Error();
    await joinParty(guest.db, r.roomCode, guest.who);
    expect(await writeState(guest.db, r.roomCode, guest.who.uid, { playing: true, position: 10, videoId: "vid1" })).toBe(true);
    await expect(writeState(eve.db, r.roomCode, eve.who.uid, { playing: true, position: 99, videoId: "vid1" })).rejects.toThrow();
    const s = (await get(ref(host.db, `rooms/${r.roomCode}/state`))).val();
    expect(s.seq).toBe(2);
    expect(s.byUid).toBe(guest.who.uid);
    // replaying an old seq is refused
    await expect(set(ref(guest.db, `rooms/${r.roomCode}/state`), { playing: false, position: 0, updatedAt: serverTimestamp(), byUid: guest.who.uid, seq: 1 })).rejects.toThrow();
  });
  it("host-only mode blocks guests", async () => {
    const host = await user("host"), guest = await user("guest");
    const r = await party(host.db, host.who);
    if (!r.ok) throw new Error();
    await joinParty(guest.db, r.roomCode, guest.who);
    await update(ref(host.db, `rooms/${r.roomCode}/meta`), { controlMode: "host" });
    await expect(writeState(guest.db, r.roomCode, guest.who.uid, { playing: true, position: 5, videoId: "vid1" })).rejects.toThrow();
    expect(await writeState(host.db, r.roomCode, host.who.uid, { playing: true, position: 5, videoId: "vid1" })).toBe(true);
    // and guests can't flip the mode back
    await expect(update(ref(guest.db, `rooms/${r.roomCode}/meta`), { controlMode: "anyone" })).rejects.toThrow();
  });
});

describe("host handover", () => {
  it("the earliest remaining member becomes host after the host leaves", async () => {
    const host = await user("host"), g1 = await user("g1"), g2 = await user("g2");
    const r = await party(host.db, host.who);
    if (!r.ok) throw new Error();
    await joinParty(g1.db, r.roomCode, g1.who);
    await joinParty(g2.db, r.roomCode, g2.who);
    await leaveParty(host.db, r.roomCode, host.who);
    const meta = (await get(ref(g2.db, `rooms/${r.roomCode}/meta`))).val() as RoomMeta;
    const members = (await get(ref(g2.db, `rooms/${r.roomCode}/members`))).val() as Record<string, Member>;
    expect(await maybeTakeOverHost(g2.db, r.roomCode, meta, members, g2.who.uid)).toBe(false); // not first in line
    expect(await maybeTakeOverHost(g1.db, r.roomCode, meta, members, g1.who.uid)).toBe(true);
    expect((await get(ref(g1.db, `rooms/${r.roomCode}/meta/hostUid`))).val()).toBe(g1.who.uid);
  });
  it("a guest can't take over while the host is present", async () => {
    const host = await user("host"), g = await user("g");
    const r = await party(host.db, host.who);
    if (!r.ok) throw new Error();
    await joinParty(g.db, r.roomCode, g.who);
    await expect(update(ref(g.db, `rooms/${r.roomCode}/meta`), { hostUid: g.who.uid })).rejects.toThrow();
  });
});

describe("messages", () => {
  it("validates sender, length and immutability", async () => {
    const host = await user("host"), eve = await user("eve");
    const r = await party(host.db, host.who);
    if (!r.ok) throw new Error();
    const msgs = ref(host.db, `rooms/${r.roomCode}/messages`);
    const ok = push(msgs);
    await set(ok, { uid: host.who.uid, name: "host", avatar: "🍿", type: "text", text: "hi", at: serverTimestamp() });
    await expect(set(ok, { uid: host.who.uid, name: "host", avatar: "🍿", type: "text", text: "edited", at: serverTimestamp() })).rejects.toThrow();
    await expect(set(push(msgs), { uid: host.who.uid, name: "host", avatar: "🍿", type: "text", text: "x".repeat(501), at: serverTimestamp() })).rejects.toThrow();
    await expect(set(push(msgs), { uid: "someone-else", name: "host", avatar: "🍿", type: "text", text: "spoof", at: serverTimestamp() })).rejects.toThrow();
    await expect(set(push(ref(eve.db, `rooms/${r.roomCode}/messages`)), { uid: eve.who.uid, name: "eve", avatar: "🍿", type: "text", text: "hi", at: serverTimestamp() })).rejects.toThrow();
    // reactions are short (a single emoji), system/text lines can be longer
    await set(push(msgs), { uid: host.who.uid, name: "host", avatar: "🍿", type: "reaction", text: "👍🏽", at: serverTimestamp() });
    await expect(set(push(msgs), { uid: host.who.uid, name: "host", avatar: "🍿", type: "reaction", text: "this is not an emoji at all", at: serverTimestamp() })).rejects.toThrow();
  });
});

describe("breaks", () => {
  it("members (even guests in host-only mode) take and end their own break; nobody else's", async () => {
    const host = await user("host"), guest = await user("guest"), eve = await user("eve");
    const r = await party(host.db, host.who);
    if (!r.ok) throw new Error();
    await joinParty(guest.db, r.roomCode, guest.who);
    await update(ref(host.db, `rooms/${r.roomCode}/meta`), { controlMode: "host" });
    await takeBreak(guest.db, r.roomCode, guest.who);
    expect((await get(ref(host.db, `rooms/${r.roomCode}/breaks/${guest.who.uid}`))).val().name).toBe("guest");
    // can't end someone else's break, outsiders can't take one
    await expect(set(ref(host.db, `rooms/${r.roomCode}/breaks/${guest.who.uid}`), null)).rejects.toThrow();
    await expect(takeBreak(eve.db, r.roomCode, eve.who)).rejects.toThrow();
    await endBreak(guest.db, r.roomCode, guest.who);
    expect((await get(ref(host.db, `rooms/${r.roomCode}/breaks`))).exists()).toBe(false);
  });
  it("leaving removes your break", async () => {
    const host = await user("host"), guest = await user("guest");
    const r = await party(host.db, host.who);
    if (!r.ok) throw new Error();
    await joinParty(guest.db, r.roomCode, guest.who);
    await takeBreak(guest.db, r.roomCode, guest.who);
    await leaveParty(guest.db, r.roomCode, guest.who);
    expect((await get(ref(host.db, `rooms/${r.roomCode}/breaks`))).exists()).toBe(false);
  });
});

describe("ready check", () => {
  it("controllers start and cancel; each member marks only themselves", async () => {
    const host = await user("host"), guest = await user("guest"), eve = await user("eve");
    const r = await party(host.db, host.who);
    if (!r.ok) throw new Error();
    await joinParty(guest.db, r.roomCode, guest.who);
    await startReadyCheck(guest.db, r.roomCode, guest.who); // anyone mode: a guest can start it
    await expect(startReadyCheck(host.db, r.roomCode, host.who)).rejects.toThrow(); // already running
    await setReady(host.db, r.roomCode, host.who.uid, true);
    await setReady(guest.db, r.roomCode, guest.who.uid, true);
    await expect(setReady(host.db, r.roomCode, guest.who.uid, false)).rejects.toThrow();
    await expect(setReady(eve.db, r.roomCode, eve.who.uid, true)).rejects.toThrow();
    await startCountdown(guest.db, r.roomCode, Date.now() + 3000);
    await expect(startCountdown(guest.db, r.roomCode, Date.now() + 60_000)).rejects.toThrow(); // too far ahead
    const ready = (await get(ref(host.db, `rooms/${r.roomCode}/ready`))).val();
    expect(Object.keys(ready.uids).length).toBe(2);
    expect(ready.by).toBe(guest.who.uid);
    await clearReadyCheck(host.db, r.roomCode);
    expect((await get(ref(host.db, `rooms/${r.roomCode}/ready`))).exists()).toBe(false);
    // marking ready with no check running is refused
    await expect(setReady(guest.db, r.roomCode, guest.who.uid, true)).rejects.toThrow();
  });
  it("host-only mode: guests can't start, cancel or count down", async () => {
    const host = await user("host"), guest = await user("guest");
    const r = await party(host.db, host.who);
    if (!r.ok) throw new Error();
    await joinParty(guest.db, r.roomCode, guest.who);
    await update(ref(host.db, `rooms/${r.roomCode}/meta`), { controlMode: "host" });
    await expect(startReadyCheck(guest.db, r.roomCode, guest.who)).rejects.toThrow();
    await startReadyCheck(host.db, r.roomCode, host.who);
    await setReady(guest.db, r.roomCode, guest.who.uid, true); // but can mark themselves ready
    await expect(startCountdown(guest.db, r.roomCode, Date.now() + 3000)).rejects.toThrow();
    await expect(clearReadyCheck(guest.db, r.roomCode)).rejects.toThrow();
  });
});
