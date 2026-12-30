import { describe, expect, it } from "vitest";
import { isEmojiOnly } from "../web/src/lib/chat";
import { formatTime } from "../web/src/lib/format";

describe("isEmojiOnly (reactions)", () => {
  it("accepts single emoji, including skin tones and ZWJ sequences", () => {
    for (const e of ["😂", "❤️", "👍🏽", "👨‍👩‍👧", "🏳️‍🌈", "🍿"]) expect(isEmojiOnly(e)).toBe(true);
  });
  it("rejects text, digits and empty strings", () => {
    for (const e of ["", "hi", "a😂", "123", "<b>x</b>", "😂".repeat(10)]) expect(isEmojiOnly(e)).toBe(false);
  });
});

describe("formatTime", () => {
  it("formats positions for system lines", () => {
    expect(formatTime(5)).toBe("0:05");
    expect(formatTime(724)).toBe("12:04");
    expect(formatTime(3725)).toBe("1:02:05");
  });
});
