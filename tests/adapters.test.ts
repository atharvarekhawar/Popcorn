import { describe, expect, it } from "vitest";
import {
  OffsetEstimator, netflixVideoId, parseClock, parsePrimeTimeIndicator, primeEpisodeKey, primeTitleIdFromUrl, primeVideoId,
} from "../extension/src/content/adapters/parse";

describe("Netflix", () => {
  it("reads the title ID from /watch URLs only", () => {
    expect(netflixVideoId("https://www.netflix.com/watch/80100172?trackId=14170286")).toBe("80100172");
    expect(netflixVideoId("https://www.netflix.com/browse")).toBe("");
    expect(netflixVideoId("https://www.netflix.com/title/80100172")).toBe("");
  });
});

describe("Prime Video IDs", () => {
  it("reads title IDs from the supported URL shapes", () => {
    expect(primeTitleIdFromUrl("https://www.primevideo.com/detail/0QSA9L2TI8NV0W5XAWBOYIY5V1/ref=atv_hm")).toBe("0QSA9L2TI8NV0W5XAWBOYIY5V1");
    expect(primeTitleIdFromUrl("https://www.amazon.in/gp/video/detail/B0B8TL5XXF/ref=x")).toBe("B0B8TL5XXF");
    expect(primeTitleIdFromUrl("https://www.amazon.com/dp/B08WJP55PR")).toBe("B08WJP55PR");
    expect(primeTitleIdFromUrl("https://www.primevideo.com/region/eu/detail/X?gti=amzn1.dv.gti.abc-123")).toBe("amzn1.dv.gti.abc-123");
    expect(primeTitleIdFromUrl("https://www.primevideo.com/storefront")).toBe("");
  });
  it("tells episodes apart", () => {
    expect(primeEpisodeKey("Season 1, Ep. 3 The Long Night")).toBe("s1e3");
    expect(primeEpisodeKey("S2 E10")).toBe("s2e10");
    expect(primeEpisodeKey("Staffel 1, Folge 4")).toBe("s1e4");
    expect(primeEpisodeKey("")).toBe("");
    const a = primeEpisodeKey("Director's cut"), b = primeEpisodeKey("Extended edition");
    expect(a).not.toBe(b);
    expect(a).toMatch(/^x[0-9a-z]+$/);
  });
  it("builds protocol-safe video IDs", () => {
    expect(primeVideoId("B0B8TL5XXF", "s1e3")).toBe("B0B8TL5XXF:s1e3");
    expect(primeVideoId("B0B8TL5XXF", "")).toBe("B0B8TL5XXF");
    expect(primeVideoId("bad id/<x>", "s1e1")).toMatch(/^[A-Za-z0-9._:-]+$/);
  });
});

describe("Prime time indicator", () => {
  it("parses clocks", () => {
    expect(parseClock("12:04")).toBe(724);
    expect(parseClock("1:02:05")).toBe(3725);
    expect(parseClock("-1:32:56")).toBe(5576);
    expect(parseClock("soon")).toBeNaN();
  });
  it("handles elapsed/total and elapsed/remaining", () => {
    expect(parsePrimeTimeIndicator("12:04 / 1:45:00")).toEqual({ elapsed: 724, total: 6300 });
    expect(parsePrimeTimeIndicator("12:04 / -1:32:56")).toEqual({ elapsed: 724, total: 6300 });
    expect(parsePrimeTimeIndicator("12:04")).toBeNull();
  });
  it("estimates the video-clock offset robustly", () => {
    const est = new OffsetEstimator();
    // Stream clock runs 30 s ahead of the on-screen time; one glitchy sample is ignored by the median.
    expect(est.sample(754.6, "12:04 / 1:45:00")).toBeCloseTo(30.1, 1);
    est.sample(755.6, "12:05 / 1:45:00");
    est.sample(900, "12:06 / 1:45:00"); // glitch
    est.sample(757.5, "12:07 / 1:45:00");
    expect(est.estimate()!).toBeGreaterThan(29.5);
    expect(est.estimate()!).toBeLessThan(30.6);
    // Same text again doesn't add samples
    est.sample(9999, "12:07 / 1:45:00");
    expect(est.estimate()!).toBeLessThan(30.6);
  });
});
