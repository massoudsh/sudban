import { describe, expect, it } from "vitest";
import { isOriginAllowed } from "./corsPolicy";

describe("isOriginAllowed", () => {
  it("allows requests without an Origin header", () => {
    expect(isOriginAllowed(undefined, "localhost:3000", [])).toBe(true);
  });

  it("allows a same-origin browser POST", () => {
    // مرورگر روی POST همین origin هم هدر Origin می‌فرستد.
    expect(isOriginAllowed("http://localhost:3000", "localhost:3000", [])).toBe(true);
    expect(isOriginAllowed("https://sudban.example", "sudban.example", [])).toBe(true);
  });

  it("matches same-origin regardless of scheme", () => {
    expect(isOriginAllowed("https://sudban.example", "sudban.example", [])).toBe(true);
    expect(isOriginAllowed("http://127.0.0.1:3000", "127.0.0.1:3000", [])).toBe(true);
  });

  it("rejects a foreign origin when the allowlist is empty", () => {
    expect(isOriginAllowed("https://evil.example", "localhost:3000", [])).toBe(false);
  });

  it("allows a foreign origin that is explicitly listed", () => {
    expect(isOriginAllowed("https://admin.example", "localhost:3000", ["https://admin.example"])).toBe(true);
  });

  it("rejects a foreign origin that is not listed", () => {
    expect(isOriginAllowed("https://evil.example", "localhost:3000", ["https://admin.example"])).toBe(false);
  });

  it("treats loopback hostnames as the same machine", () => {
    expect(isOriginAllowed("http://localhost:3000", "127.0.0.1:3000", [])).toBe(true);
    expect(isOriginAllowed("http://127.0.0.1:3000", "localhost:3000", [])).toBe(true);
  });

  it("accepts any port when the Host header carries none (proxy/TLS)", () => {
    expect(isOriginAllowed("https://sudban.example", "sudban.example", [])).toBe(true);
  });

  it("still separates different ports on the same host", () => {
    expect(isOriginAllowed("http://localhost:3001", "localhost:3000", [])).toBe(false);
  });

  it("does not treat a similar hostname as the same origin", () => {
    expect(isOriginAllowed("https://sudban.example.evil.test", "sudban.example", [])).toBe(false);
  });

  it("handles malformed values without throwing", () => {
    expect(isOriginAllowed("not a url", "localhost:3000", [])).toBe(false);
  });
});
