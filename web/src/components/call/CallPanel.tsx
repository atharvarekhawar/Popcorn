// The party's video call. Camera and mic start only when the viewer clicks "Join call".
import type { DailyCall } from "@daily-co/daily-js";
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { Tip } from "../ui";
import { CamIcon } from "./Icons";

const CallRoom = lazy(() => import("./CallRoom"));

export interface CallMember {
  uid: string;
  name: string;
  avatar: string;
  inCall?: boolean;
}

export default function CallPanel(props: {
  dailyUrl: string;
  me: { uid: string; name: string; avatar: string };
  members?: CallMember[]; // party members (to show who's in the call before joining)
  onInCall?: (inCall: boolean) => void;
  autoJoin?: boolean;
  lowerMovie?: boolean; // fade the movie while friends talk
}) {
  const [call, setCall] = useState<DailyCall | null>(null);
  const [joining, setJoining] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const callRef = useRef<DailyCall | null>(null);
  const { onInCall } = props;

  const leave = useCallback(async () => {
    const c = callRef.current;
    callRef.current = null;
    setCall(null);
    onInCall?.(false);
    if (c) {
      await c.leave().catch(() => {});
      await c.destroy().catch(() => {});
    }
  }, [onInCall]);

  const join = useCallback(async () => {
    if (callRef.current || joining) return;
    setJoining(true);
    setError(null);
    let c: DailyCall | null = null;
    try {
      // Created on click (never at load): Daily allows only one call object per page.
      const { default: Daily } = await import("@daily-co/daily-js");
      c = Daily.createCallObject({ subscribeToTracksAutomatically: true });
      callRef.current = c;
      setCall(c);
      await c.join({ url: props.dailyUrl, userName: props.me.name, userData: { uid: props.me.uid, avatar: props.me.avatar } });
      onInCall?.(true);
    } catch (e) {
      setError(`Couldn't join the call: ${String((e as Error)?.message ?? e)}`);
      await leave();
    } finally {
      setJoining(false);
    }
  }, [joining, props.dailyUrl, props.me, onInCall, leave]);

  // Leaving the party (unmount) leaves the call.
  useEffect(() => () => {
    const c = callRef.current;
    callRef.current = null;
    if (c) void c.leave().catch(() => {}).finally(() => c.destroy().catch(() => {}));
  }, []);

  const autoJoined = useRef(false);
  useEffect(() => {
    if (props.autoJoin && !autoJoined.current) {
      autoJoined.current = true;
      void join();
    }
  }, [props.autoJoin, join]);

  if (!call) {
    const inCall = (props.members ?? []).filter((m) => m.inCall && m.uid !== props.me.uid);
    return (
      <section aria-label="Video call" className="space-y-1.5 border-b border-white/5 px-3 py-2">
        {error && <p role="alert" className="text-xs text-danger">{error}</p>}
        <Tip label={inCall.length ? "Turn on your camera and mic and join your friends" : "Start a video call with your party"} className="flex w-full">
          <button onClick={join} disabled={joining}
            className="flex flex-1 items-center justify-center gap-2 rounded-md bg-emerald-600 px-3 py-1.5 text-sm font-semibold text-white hover:brightness-110 disabled:opacity-60">
            <CamIcon className="h-4 w-4" /> {joining ? "Joining…" : inCall.length ? "Join call" : "Start call"}
          </button>
        </Tip>
        <p className="text-[11px] text-muted">
          {inCall.length
            ? <>{inCall.map((m) => `${m.avatar} ${m.name}`).join(", ")} {inCall.length === 1 ? "is" : "are"} in the call</>
            : "Camera and mic only turn on when you join."}
        </p>
      </section>
    );
  }

  return (
    <Suspense fallback={<p className="border-b border-white/5 px-3 py-2 text-xs text-muted">Starting the call…</p>}>
      <CallRoom call={call} onLeave={leave} members={props.members} myUid={props.me.uid} onInCall={onInCall} lowerMovie={!!props.lowerMovie} />
    </Suspense>
  );
}
