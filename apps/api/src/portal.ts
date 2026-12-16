// Parents sign in through homeportal (ADR 0016). The Macs don't: they keep their device keys (routes/agent.ts).
// A portal session is enough: no password again here (ADR 0017).

import { createPortalClient, type PortalEnv, portalAuth } from "@homeportal/client";
import type { MiddlewareHandler } from "hono";
import { log } from "./lib/logger.js";

/** What the parent routes need from the portal. Route tests stand in for it (test/portal.ts). */
export interface Portal {
  /** Signed in to the portal, with access to homeparentcontrol. Otherwise 401, 403 or 503, as @homeportal/client answers. */
  check: MiddlewareHandler<PortalEnv>;
  /** The portal's web address, for the Portal link. */
  webUrl: string;
}

export function realPortal(): Portal {
  const client = createPortalClient({ app: "homeparentcontrol" });
  return {
    check: portalAuth({
      app: "homeparentcontrol",
      client,
      onUnavailable: (err) =>
        log.warn({ event: "portal.unavailable", err }, "the portal couldn't be asked"),
    }),
    webUrl: client.webUrl,
  };
}
