import { afterEach, describe, expect, it, vi } from "vitest";
import { leaveFor, portalHref, refusalOf } from "./portal.js";
import { sessionRetryDelay } from "./session-retry.js";

describe("refusalOf", () => {
  it("reads the portal's three refusals, and only from the right status", () => {
    expect(refusalOf(401, { error: "signed_out", signInUrl: "http://p/sign-in" })).toEqual({
      error: "signed_out",
      signInUrl: "http://p/sign-in",
    });
    expect(refusalOf(403, { error: "confirm_needed", confirmUrl: "http://p/confirm" })).toEqual({
      error: "confirm_needed",
      confirmUrl: "http://p/confirm",
    });
    expect(refusalOf(403, { error: "no_access", portalUrl: "http://p" })).toEqual({
      error: "no_access",
      portalUrl: "http://p",
    });
    expect(refusalOf(403, { error: "signed_out", signInUrl: "http://p/sign-in" })).toBeNull();
    expect(refusalOf(401, { error: "confirm_needed", confirmUrl: "http://p/confirm" })).toBeNull();
  });

  it("is not fooled by the app's own errors", () => {
    expect(refusalOf(403, { error: "no household for this account" })).toBeNull();
    expect(refusalOf(403, { error: "wrong_origin" })).toBeNull();
    expect(refusalOf(401, null)).toBeNull();
    expect(refusalOf(503, { error: "portal_unavailable" })).toBeNull();
  });
});

describe("leaving for the portal", () => {
  afterEach(() => vi.unstubAllGlobals());

  const browser = (href: string) => {
    const location = { href, assign: vi.fn(), reload: vi.fn() };
    vi.stubGlobal("window", { location });
    return location;
  };

  it("comes back to this page, encoded", () => {
    expect(portalHref("http://p/sign-in", "http://hpc/rules?x=1&y=2")).toBe(
      "http://p/sign-in?return=http%3A%2F%2Fhpc%2Frules%3Fx%3D1%26y%3D2",
    );
  });

  it("signed out goes to sign-in, a password needed to the password page, no access reloads", () => {
    let at = browser("http://hpc/rules");
    leaveFor({ error: "signed_out", signInUrl: "http://p/sign-in" });
    expect(at.assign).toHaveBeenCalledWith("http://p/sign-in?return=http%3A%2F%2Fhpc%2Frules");

    at = browser("http://hpc/");
    leaveFor({ error: "confirm_needed", confirmUrl: "http://p/confirm" });
    expect(at.assign).toHaveBeenCalledWith("http://p/confirm?return=http%3A%2F%2Fhpc%2F");

    at = browser("http://hpc/");
    leaveFor({ error: "no_access", portalUrl: "http://p" });
    expect(at.reload).toHaveBeenCalled();
    expect(at.assign).not.toHaveBeenCalled();
  });
});

describe("sessionRetryDelay", () => {
  it("doubles from a second, up to ten", () => {
    expect([0, 1, 2, 3, 4, 9].map(sessionRetryDelay)).toEqual([
      1_000, 2_000, 4_000, 8_000, 10_000, 10_000,
    ]);
  });
});
