// What the extension told us: page, service, invite, saved profile, and whether the page is linked.
import { useEffect, useState } from "react";
import type { ExtToWeb, Profile } from "../../../shared/protocol";
import { announceReady, isFramed, onExtMessage, send } from "../lib/bridge";

type Hello = Extract<ExtToWeb, { type: "hello" }>;

const LS_PROFILE = "popcorn:profile"; // only used when the app is opened directly (dev), not framed

export function useExtension() {
  const [hello, setHello] = useState<Hello | null>(null);
  const [linked, setLinked] = useState(false);
  const [collapsed, setCollapsed] = useState(false);

  useEffect(() => {
    const off = onExtMessage((m) => {
      if (m.type === "hello") setHello(m);
      else if (m.type === "link") setLinked(m.content);
      else if (m.type === "panel") setCollapsed(m.collapsed);
      else if (m.type === "player-state" || m.type === "player-event") setLinked(true);
    });
    announceReady();
    return () => void off();
  }, []);

  const standaloneProfile = (): Profile | null => {
    try {
      return JSON.parse(localStorage.getItem(LS_PROFILE) ?? "null");
    } catch {
      return null;
    }
  };

  const [localProfile, setLocalProfile] = useState<Profile | null>(isFramed ? null : standaloneProfile);

  const profile = isFramed ? hello?.profile ?? null : localProfile;
  const saveProfile = (p: Profile) => {
    if (isFramed) send({ type: "save-profile", profile: p });
    else {
      localStorage.setItem(LS_PROFILE, JSON.stringify(p));
      setLocalProfile(p);
    }
  };

  return { hello, linked, collapsed, profile, profileLoaded: !isFramed || !!hello, saveProfile };
}
