/**
 * Vitest spec proving the auth path works end-to-end.
 * Run: pnpm vitest run scripts/validate-init-data.test.ts
 */
import { describe, it, expect, beforeAll } from "vitest";
import { createHmac } from "node:crypto";
import { validate, parse, sign } from "@telegram-apps/init-data-node";

const BOT_TOKEN = "1234567890:ABCdefGHIjkl-MNOpqrsTUV-WXyz_test";

function makeInitData(opts: { authDate?: number; user?: object } = {}): string {
  const authDate = opts.authDate ?? Math.floor(Date.now() / 1000);
  const user = opts.user ?? {
    id: 12345,
    first_name: "Test",
    username: "testuser",
    language_code: "en",
  };
  // Use the library's sign function — it implements the canonical algorithm
  return sign(
    {
      user,
      auth_date: new Date(authDate * 1000),
    },
    BOT_TOKEN,
    new Date(authDate * 1000),
  );
}

describe("initData validation", () => {
  it("validates a fresh, correctly-signed initData", () => {
    const initData = makeInitData();
    expect(() => validate(initData, BOT_TOKEN, { expiresIn: 3600 })).not.toThrow();
  });

  it("rejects expired initData", () => {
    const initData = makeInitData({ authDate: Math.floor(Date.now() / 1000) - 7200 });
    expect(() => validate(initData, BOT_TOKEN, { expiresIn: 3600 })).toThrow();
  });

  it("rejects initData signed with the wrong token", () => {
    const initData = makeInitData();
    expect(() => validate(initData, "9999:WRONG", { expiresIn: 3600 })).toThrow();
  });

  it("rejects initData with tampered user", () => {
    const initData = makeInitData();
    const tampered = initData.replace(/"id":12345/, '"id":99999');
    expect(() => validate(tampered, BOT_TOKEN, { expiresIn: 3600 })).toThrow();
  });

  it("parse() returns the user object", () => {
    const initData = makeInitData({ user: { id: 42, first_name: "Alice" } });
    const parsed = parse(initData);
    expect(parsed.user).toEqual({ id: 42, first_name: "Alice" });
  });

  it("payment-grade freshness window (5 min) rejects 6-min-old data", () => {
    const initData = makeInitData({ authDate: Math.floor(Date.now() / 1000) - 360 });
    expect(() => validate(initData, BOT_TOKEN, { expiresIn: 300 })).toThrow();
  });

  it("payment-grade freshness window (5 min) accepts 4-min-old data", () => {
    const initData = makeInitData({ authDate: Math.floor(Date.now() / 1000) - 240 });
    expect(() => validate(initData, BOT_TOKEN, { expiresIn: 300 })).not.toThrow();
  });
});
