// Each remote voice plays through its own <audio>, so volumes can differ per person.
// Volume = Friends slider x that person's slider. Only affects this viewer.
import { DailyAudioTrack, useParticipantProperty } from "@daily-co/daily-react";
import { useEffect, useRef } from "react";
import { participantInfo } from "./CallTile";

export function RemoteAudio({ sessionId, friendsVolume, perPerson, onPlayFailed }: {
  sessionId: string;
  friendsVolume: number;
  perPerson: Record<string, number>;
  onPlayFailed: () => void;
}) {
  const el = useRef<HTMLAudioElement>(null);
  const [userName, userData] = useParticipantProperty(sessionId, ["user_name", "userData"]) as [string, unknown];
  const { uid } = participantInfo(userData, userName);
  const volume = Math.max(0, Math.min(1, friendsVolume * (perPerson[uid] ?? 1)));
  useEffect(() => {
    if (el.current) el.current.volume = volume;
  }, [volume]);
  return <DailyAudioTrack ref={el} sessionId={sessionId} onPlayFailed={onPlayFailed} />;
}
