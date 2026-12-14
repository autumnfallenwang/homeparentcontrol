import { createMiddleware } from "hono/factory";
import { type DeviceKey, findDeviceKey } from "../lib/device-key-check.js";
import { ProblemError } from "../lib/problem.js";

/** Context set by `requireAgentAuth`: the device key the Mac presented (ADR 0016). */
export type AuthVariables = { deviceKey: DeviceKey };

/**
 * The agent sub-app's auth: the Mac's device key, checked by this app itself
 * (ADR 0016). Better Auth made every key there was; `findDeviceKey` reads them
 * exactly as it stored them, so no Mac needed a new one.
 *
 * It throws so the agent-scoped `onError` can emit `problem+json` with an
 * `hpc_action`. That matters most for 401 — X1b makes
 * `halt_sync_keep_enforcing` the single most important mapping on the wire,
 * and a flat `{ error }` carries no action at all, leaving a revoked device
 * with no defined behaviour.
 */
export const requireAgentAuth = createMiddleware<{ Variables: AuthVariables }>(async (c, next) => {
  const key = await findDeviceKey(c.req.header("x-api-key"));
  if (!key) throw new ProblemError("unauthorized");
  c.set("deviceKey", key);
  return next();
});
