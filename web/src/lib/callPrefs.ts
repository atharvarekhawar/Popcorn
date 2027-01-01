// Per-viewer call settings, remembered locally. They change only what *this* viewer hears/sees.
const KEY = "popcorn:call-prefs";

export interface CallPrefs {
  friendsVolume: number; // 0..1, all voices
  perPerson: Record<string, number>; // party uid -> 0..1
  hideVideo: boolean;
}

const DEFAULTS: CallPrefs = { friendsVolume: 1, perPerson: {}, hideVideo: false };
const clamp = (n: unknown) => (typeof n === "number" && Number.isFinite(n) ? Math.max(0, Math.min(1, n)) : 1);

export function loadCallPrefs(): CallPrefs {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "{}");
    const perPerson: Record<string, number> = {};
    for (const [k, n] of Object.entries(v.perPerson ?? {})) if (typeof k === "string" && k.length <= 128) perPerson[k] = clamp(n);
    return { friendsVolume: clamp(v.friendsVolume ?? 1), perPerson, hideVideo: v.hideVideo === true };
  } catch {
    return { ...DEFAULTS };
  }
}

export function saveCallPrefs(p: CallPrefs) {
  try {
    localStorage.setItem(KEY, JSON.stringify(p));
  } catch {
    /* storage blocked: settings just won't persist */
  }
}

// "Lower movie when friends talk": its own key, so the call panel saving its prefs never overwrites it.
const LOWER_KEY = "popcorn:lower-movie";

export function loadLowerMovie(): boolean {
  try {
    return localStorage.getItem(LOWER_KEY) === "1";
  } catch {
    return false;
  }
}

export function saveLowerMovie(on: boolean) {
  try {
    localStorage.setItem(LOWER_KEY, on ? "1" : "0");
  } catch {
    /* storage blocked */
  }
}
