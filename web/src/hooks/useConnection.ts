// Whether we're connected to the party database. "offline" only after a few seconds without a
// connection (following a first successful connect), so brief blips don't flash a banner.
import { useEffect, useState } from "react";
import { onValue, ref } from "firebase/database";
import { db } from "../lib/firebase";

const GRACE_MS = 3000;

export function useConnection(enabled: boolean) {
  const [offline, setOffline] = useState(false);
  useEffect(() => {
    if (!enabled || !db) return;
    let seen = false;
    let timer: number | undefined;
    const off = onValue(ref(db, ".info/connected"), (s) => {
      clearTimeout(timer);
      if (s.val() === true) {
        seen = true;
        setOffline(false);
      } else if (seen) {
        timer = window.setTimeout(() => setOffline(true), GRACE_MS);
      }
    });
    return () => {
      off();
      clearTimeout(timer);
    };
  }, [enabled]);
  return offline;
}
