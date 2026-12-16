import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "./app.js";

/**
 * ADR 0016 — the real portal check as wired in `portal.ts`, against a stand-in
 * for the portal's API behind `fetch`. Only refusals: anything that gets in
 * reaches the household, which needs a database
 * (routes/portal.integration.test.ts).
 */
const COOKIE = "homeportal.session_token=abc.def";
const sent: Array<{ url: string; body: unknown; cookie: string | null }> = [];
let answer: () => Response = () => Response.json({ status: "signed_out" });

beforeEach(() => {
  sent.length = 0;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit) => {
      sent.push({
        url,
        body: JSON.parse(String(init.body ?? "null")),
        cookie: new Headers(init.headers).get("cookie"),
      });
      return answer();
    }),
  );
});
afterEach(() => vi.unstubAllGlobals());

const parent = (path: string, init: RequestInit = {}) =>
  createApp().request(`/api/parent/v1${path}`, {
    ...init,
    headers: { cookie: COOKIE, ...(init.headers as Record<string, string>) },
  });

describe("the portal check on the parent routes", () => {
  it("asks as homeparentcontrol, and never for the password again (ADR 0017)", async () => {
    answer = () => Response.json({ status: "signed_out" });
    const res = await parent("/today");
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({
      error: "signed_out",
      signInUrl: "http://homeportal.arch.internal/sign-in",
    });
    expect(sent[0]?.url).toMatch(/\/internal\/check$/);
    expect(sent[0]?.body).toEqual({ app: "homeparentcontrol" });
    expect(sent[0]?.cookie).toBe(COOKIE);
  });

  it("no access is 403, and a portal that doesn't answer is 503, never a way in", async () => {
    answer = () => Response.json({ status: "no_access" });
    expect((await parent("/today")).status).toBe(403);
    answer = () => new Response("down", { status: 502 });
    const res = await parent("/today");
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: "portal_unavailable" });
  });

  it("a portal role other than parent is refused", async () => {
    answer = () =>
      Response.json({
        status: "ok",
        person: { id: "p1", name: "Kid", email: "kid@hpc.test" },
        role: "child",
        appUrl: "http://homeparentcontrol.arch.internal",
      });
    const res = await parent("/today");
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: "wrong_role" });
  });

  it("a change from another site's page is refused, even for a parent", async () => {
    answer = () =>
      Response.json({
        status: "ok",
        person: { id: "p1", name: "Alex", email: "alex@hpc.test" },
        role: "parent",
        appUrl: "http://homeparentcontrol.arch.internal",
      });
    const res = await parent("/devices", {
      method: "POST",
      headers: { origin: "http://homenews.arch.internal" },
    });
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: "wrong_origin" });
  });

  it("the Macs' routes, enrolment and health never ask the portal", async () => {
    const app = createApp();
    expect((await app.request("/health")).status).toBe(200);
    expect((await app.request("/api/agent/v1/health")).status).toBe(200);
    expect((await app.request("/api/agent/v1/enroll", { method: "POST" })).status).not.toBe(401);
    expect(sent).toEqual([]);
  });

  it("the old sign-in's routes are gone", async () => {
    const res = await createApp().request("/api/auth/sign-up/email", { method: "POST" });
    expect(res.status).toBe(404);
  });
});
