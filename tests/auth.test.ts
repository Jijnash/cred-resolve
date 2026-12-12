import { describe, expect, it } from "vitest";
import { signSessionToken, verifySessionToken } from "../lib/auth";

describe("auth session token", () => {
  it("signs and verifies a valid user id", () => {
    const token = signSessionToken("usr_riya");
    expect(verifySessionToken(token)).toBe("usr_riya");
  });

  it("rejects tampered tokens", () => {
    const token = signSessionToken("usr_riya");
    const tampered = token.replace("usr_riya", "usr_admin");
    expect(verifySessionToken(tampered)).toBeNull();
  });

  it("rejects malformed or empty tokens", () => {
    expect(verifySessionToken(undefined)).toBeNull();
    expect(verifySessionToken("")).toBeNull();
    expect(verifySessionToken("no-dot")).toBeNull();
  });
});
