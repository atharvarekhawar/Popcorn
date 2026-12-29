// Remembers which player events we expect as a result of a command we just applied,
// so they can be tagged "command" instead of "user" (and not re-broadcast by sync later).
import type { PlayerEvent } from "../../../shared/protocol";

const WINDOW_MS = 1500;

export class EchoGuard {
  private pending: { event: PlayerEvent; until: number }[] = [];

  expect(event: PlayerEvent) {
    this.pending.push({ event, until: Date.now() + WINDOW_MS });
  }

  /** True if this event was expected (and consumes the expectation). */
  consume(event: PlayerEvent): boolean {
    const now = Date.now();
    this.pending = this.pending.filter((p) => p.until > now);
    const i = this.pending.findIndex((p) => p.event === event);
    if (i < 0) return false;
    this.pending.splice(i, 1);
    return true;
  }
}
