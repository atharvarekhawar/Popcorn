import { describe, expect, it } from "vitest";
import { NS, detectService, isContentToRelay, isPlayerCommand, isWebToExt, type PlayerState } from "../shared/protocol";
import { youtubeVideoId } from "../extension/src/content/adapters/youtube";

const state: PlayerState = { attached: true, videoId: "dQw4w9WgXcQ", playing: true, position: 12.5, duration: 212, buffering: false, ad: false, volume: 0.8, at: Date.now() };

describe("detectService", () => {
  it("recognises supported sites", () => {
    expect(detectService("https://www.youtube.com/watch?v=abc")).toBe("youtube");
    expect(detectService("https://www.netflix.com/watch/8011")).toBe("netflix");
    expect(detectService("https://www.primevideo.com/detail/X")).toBe("prime");
    expect(detectService("https://www.amazon.in/gp/video/detail/B0X")).toBe("prime");
  });
  it("ignores Amazon retail and lookalike hosts", () => {
    expect(detectService("https://www.amazon.com/dp/B000")).toBe("unknown");
    expect(detectService("https://youtube.com.evil.io/watch")).toBe("unknown");
    expect(detectService("not a url")).toBe("unknown");
  });
});

describe("youtubeVideoId", () => {
  it("parses watch, shorts and live URLs", () => {
    expect(youtubeVideoId("https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=10")).toBe("dQw4w9WgXcQ");
    expect(youtubeVideoId("https://www.youtube.com/shorts/abcDEF12345")).toBe("abcDEF12345");
    expect(youtubeVideoId("https://www.youtube.com/live/abcDEF12345?si=x")).toBe("abcDEF12345");
    expect(youtubeVideoId("https://www.youtube.com/")).toBe("");
  });
});

describe("validators", () => {
  it("accepts good player messages", () => {
    expect(isContentToRelay({ ns: NS, type: "player-event", event: "seek", cause: "user", state })).toBe(true);
    expect(isWebToExt({ ns: NS, type: "player-command", command: { cmd: "seek", seconds: 42 } })).toBe(true);
  });
  it("rejects bad ranges and shapes", () => {
    expect(isPlayerCommand({ cmd: "seek", seconds: -1 })).toBe(false);
    expect(isPlayerCommand({ cmd: "seek", seconds: Infinity })).toBe(false);
    expect(isPlayerCommand({ cmd: "set-volume", volume: 2 })).toBe(false);
    expect(isPlayerCommand({ cmd: "eval" })).toBe(false);
    expect(isContentToRelay({ ns: NS, type: "player-state", state: { ...state, videoId: "<script>" } })).toBe(false);
    expect(isContentToRelay({ ns: "other", type: "player-state", state })).toBe(false);
    expect(isWebToExt({ ns: NS, type: "open-call-window", dailyUrl: "https://evil.com/x" })).toBe(false);
  });
});

describe("asUser flag", () => {
  it("is optional and must be boolean", () => {
    expect(isWebToExt({ ns: NS, type: "player-command", command: { cmd: "play" }, asUser: true })).toBe(true);
    expect(isWebToExt({ ns: NS, type: "player-command", command: { cmd: "play" } })).toBe(true);
    expect(isWebToExt({ ns: NS, type: "player-command", command: { cmd: "play" }, asUser: "yes" })).toBe(false);
  });
});
