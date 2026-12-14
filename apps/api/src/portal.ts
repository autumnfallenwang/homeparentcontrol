// Parents sign in through homeportal (ADR 0016). The Macs don't: they keep their device keys (routes/agent.ts).

import { createPortalClient, type PortalEnv, portalAuth } from "@homeportal/client";
import type { MiddlewareHandler } from "hono";
import { config } from "./config.js";
import { log } from "./lib/logger.js";

/** What the parent routes need from the portal. Route tests stand in for it (test/portal.ts). */
export interface Portal {
  /**
   * Signed in to the portal, with access to homeparentcontrol, and the password given within the last
   * `confirmAfterIdleMinutes` of use. Otherwise 401, 403 or 503, as @homeportal/client answers.
   */
  check: MiddlewareHandler<PortalEnv>;
  /** The Lock button: the next request asks for the password again. */
  lock: (cookieHeader: string | undefined) => Promise<void>;
  /** The portal's web address, for the Portal link. */
  webUrl: string;
}

export function realPortal(): Portal {
  const client = createPortalClient({
    app: "homeparentcontrol",
    confirmAfterIdleMinutes: config.confirmAfterIdleMinutes,
  });
  return {
    check: portalAuth({
      app: "homeparentcontrol",
      client,
      onUnavailable: (err) =>
        log.warn({ event: "portal.unavailable", err }, "the portal couldn't be asked"),
    }),
    lock: (cookie) => client.lock(cookie),
    webUrl: client.webUrl,
  };
}
