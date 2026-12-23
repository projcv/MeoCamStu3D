import { describe, expect, it } from "vitest";
import { secondsToFrame } from "../src/index.ts";

describe("timeline secondsToFrame", () => {
  it("converts seconds to rounded integer frames at 30fps", () => {
    expect(secondsToFrame(0, 30)).toBe(0);
    expect(secondsToFrame(1, 30)).toBe(30);
    expect(secondsToFrame(0.5, 30)).toBe(15);
    expect(secondsToFrame(1.017, 30)).toBe(31);
  });
});
