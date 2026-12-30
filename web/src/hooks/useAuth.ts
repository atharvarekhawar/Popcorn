import { useEffect, useState } from "react";
import type { User } from "firebase/auth";
import { ensureSignedIn, firebaseConfigured } from "../lib/firebase";

export function useAuth() {
  const [user, setUser] = useState<User | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!firebaseConfigured) return;
    ensureSignedIn().then(setUser, (e) => setError(String(e?.message ?? e)));
  }, []);
  return { user, error };
}
