const ABC = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_"; // 64 chars: no modulo bias

/** Random URL-safe code from crypto.getRandomValues. */
export function randomCode(len = 20): string {
  const bytes = crypto.getRandomValues(new Uint8Array(len));
  return Array.from(bytes, (b) => ABC[b & 63]).join("");
}
