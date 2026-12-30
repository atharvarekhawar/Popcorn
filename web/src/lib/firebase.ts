// Firebase app, anonymous auth and Realtime Database.
// Set VITE_FB_EMULATOR=1 to use the local emulators (no real project needed).
import { initializeApp } from "firebase/app";
import { connectAuthEmulator, getAuth, onAuthStateChanged, signInAnonymously, type User } from "firebase/auth";
import { connectDatabaseEmulator, getDatabase, onValue, ref } from "firebase/database";

const env = import.meta.env;
const useEmulator = env.VITE_FB_EMULATOR === "1";

const config = useEmulator
  ? { apiKey: "demo-key", projectId: "demo-popcorn", databaseURL: "http://127.0.0.1:9000?ns=demo-popcorn-default-rtdb" }
  : {
      apiKey: env.VITE_FB_API_KEY,
      authDomain: env.VITE_FB_AUTH_DOMAIN,
      databaseURL: env.VITE_FB_DATABASE_URL,
      projectId: env.VITE_FB_PROJECT_ID,
      appId: env.VITE_FB_APP_ID,
    };

export const firebaseConfigured = useEmulator || !!(config.apiKey && config.databaseURL && config.projectId);

export const app = firebaseConfigured ? initializeApp(config) : null;
export const auth = app ? getAuth(app) : null;
export const db = app ? getDatabase(app) : null;

if (useEmulator && auth && db) {
  connectAuthEmulator(auth, "http://127.0.0.1:9099", { disableWarnings: true });
  connectDatabaseEmulator(db, "127.0.0.1", 9000);
}

let signedIn: Promise<User> | null = null;

/**
 * Resolves with the signed-in anonymous user, signing in if needed.
 * The database is first touched only after this resolves, so its connection opens with our
 * auth token already attached (otherwise the first reads can be refused as "not signed in").
 */
export function ensureSignedIn(): Promise<User> {
  if (!auth) return Promise.reject(new Error("Firebase is not configured"));
  signedIn ??= new Promise<User>((resolve, reject) => {
    const off = onAuthStateChanged(auth, (u) => {
      if (u) {
        off();
        resolve(u);
      }
    }, reject);
    // Only sign in if there's no saved session; onAuthStateChanged reports a restored one.
    void auth.authStateReady().then(() => {
      if (!auth.currentUser) signInAnonymously(auth).catch((e) => { off(); reject(e); });
    });
  }).then(async (u) => {
    await u.getIdToken(); // make sure a token exists before the database asks for one
    startServerClock();
    return u;
  });
  signedIn.catch(() => { signedIn = null; }); // allow a retry after a failure
  return signedIn;
}

// Server clock: serverNow() = Date.now() + offset, kept fresh by Firebase.
let serverOffset = 0;
let clockStarted = false;
function startServerClock() {
  if (clockStarted || !db) return;
  clockStarted = true;
  onValue(ref(db, ".info/serverTimeOffset"), (s) => { serverOffset = Number(s.val()) || 0; });
}
export const serverNow = () => Date.now() + serverOffset;

/** True for Firebase's "permission denied" errors. */
export const isPermissionDenied = (e: unknown) => /permission[_ ]denied/i.test(String((e as Error)?.message ?? e));
