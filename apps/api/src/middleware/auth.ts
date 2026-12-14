import { createMiddleware } from "hono/factory";
import { auth } from "../auth.js";
import { isRateLimitError } from "../lib/auth-errors.js";
import { compareWithBetterAuth } from "../lib/device-key-check.js";
import { ProblemError } from "../lib/problem.js";

type Session = typeof auth.$Infer.Session;

/** Context set by `requireAgentAuth`: the device key's service user, and the key as a Session. */
export type AuthVariables = {
  user: Session["user"];
  session: Session["session"];
};

/**
 * Resolve a session from request headers, classifying the two failure modes.
 *
 * `enableSessionForAPIKeys` makes the apiKey plugin synthesise a Session from
 * an `x-api-key` header. Since ADR 0016 the device keys are the only callers:
 * parents go through the portal's check. Telling a throttle apart from a bad
 * credential (X2) still matters.
 */
export async function resolveSession(
  headers: Headers,
): Promise<
  | { ok: true; session: NonNullable<Awaited<ReturnType<typeof auth.api.getSession>>> }
  | { ok: false; reason: "unauthorized" | "rate_limited" }
> {
  try {
    const session = await auth.api.getSession({ headers });
    if (!session) return { ok: false, reason: "unauthorized" };
    return { ok: true, session };
  } catch (err) {
    // A quota error is not an auth failure — an exhausted key must stay
    // distinguishable from an invalid one. See X2.
    return { ok: false, reason: isRateLimitError(err) ? "rate_limited" : "unauthorized" };
  }
}

/**
 * The agent sub-app's auth.
 *
 * It throws so the agent-scoped `onError` can emit `problem+json` with an
 * `hpc_action`. That matters most for 401 — X1b makes `halt_sync_keep_enforcing` the single most
 * important mapping on the wire, and a flat `{ error }` carries no action at
 * all, leaving a revoked device with no defined behaviour.
 */
export const requireAgentAuth = createMiddleware<{ Variables: AuthVariables }>(async (c, next) => {
  const result = await resolveSession(c.req.raw.headers);
  // ADR 0016, deploy 1: our own check runs beside Better Auth's and only counts. Better Auth's answer is the one used.
  await compareWithBetterAuth(
    c.req.header("x-api-key"),
    result.ok ? (result.session.session.id as string) : null,
  );
  if (!result.ok) {
    throw new ProblemError(result.reason === "rate_limited" ? "rateLimited" : "unauthorized");
  }
  c.set("user", result.session.user);
  c.set("session", result.session.session);
  return next();
});
