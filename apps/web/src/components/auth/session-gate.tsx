"use client";

import { MoonStar } from "lucide-react";
import { createContext, type ReactNode, useContext, useEffect, useState } from "react";
import { getSession, type Me, ParentApiError } from "../../lib/parent-api.js";
import { leaveFor } from "../../lib/portal.js";
import { sessionRetryDelay } from "../../lib/session-retry.js";
import { APP_NAME } from "../shell/nav.js";

const MeContext = createContext<Me | null>(null);

/** The signed-in parent, inside a `SessionGate`. */
export function useMe(): Me {
  const me = useContext(MeContext);
  if (!me) throw new Error("useMe() used outside a SessionGate");
  return me;
}

type Gate =
  | { kind: "checking"; waiting: null | "api" | "portal" }
  | { kind: "no_access"; portalUrl: string }
  | { kind: "in"; me: Me };

/**
 * Renders its children only for a parent signed in to homeportal, with the
 * password given in the last 15 minutes of use (ADR 0016). Signed out, it goes
 * to the portal's sign-in; the password needed again, to the portal's password
 * page; both come back to this page. Without access, it says so. Routing
 * convenience only: the API asks the portal on every request.
 *
 * Only the portal's own refusals leave the page. When the API or the portal
 * doesn't answer, as for about 15 seconds while a deploy restarts one, the
 * page waits and asks again instead of losing its place.
 */
export function SessionGate({ children }: { children: ReactNode }) {
  const [gate, setGate] = useState<Gate>({ kind: "checking", waiting: null });

  useEffect(() => {
    let cancelled = false;
    let retry: ReturnType<typeof setTimeout> | undefined;
    const check = async (attempt: number) => {
      try {
        const session = await getSession();
        if (cancelled) return;
        if (session.status === "ok") return setGate({ kind: "in", me: session.me });
        if (session.refusal.error === "no_access")
          return setGate({ kind: "no_access", portalUrl: session.refusal.portalUrl });
        leaveFor(session.refusal);
      } catch (err) {
        if (cancelled) return;
        const portal = err instanceof ParentApiError && err.status === 503;
        setGate({ kind: "checking", waiting: portal ? "portal" : "api" });
        retry = setTimeout(() => void check(attempt + 1), sessionRetryDelay(attempt));
      }
    };
    void check(0);
    return () => {
      cancelled = true;
      clearTimeout(retry);
    };
  }, []);

  if (gate.kind === "in")
    return <MeContext.Provider value={gate.me}>{children}</MeContext.Provider>;
  if (gate.kind === "no_access") return <NoAccess portalUrl={gate.portalUrl} />;
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-2 px-4">
      <p role="status" className="text-sm text-muted-foreground">
        {gate.waiting === "portal"
          ? "Sign-in isn't answering right now. Trying again…"
          : gate.waiting === "api"
            ? `Can't reach ${APP_NAME} right now. Trying again…`
            : "Loading…"}
      </p>
    </main>
  );
}

/** Signed in to the portal, but not as a parent here. */
function NoAccess({ portalUrl }: { portalUrl: string }) {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-sm flex-col items-center justify-center gap-5 px-4 text-center">
      <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-primary/10">
        <MoonStar className="h-5 w-5 text-primary" />
      </div>
      <div className="space-y-1">
        <h1 className="font-heading text-2xl font-medium tracking-tight">
          No access to {APP_NAME}
        </h1>
        <p className="text-sm text-muted-foreground">
          You're signed in, but {APP_NAME} isn't one of your apps. A portal admin can give you
          access as a parent.
        </p>
      </div>
      <a
        href={portalUrl}
        className="inline-flex min-h-11 items-center justify-center rounded-lg border border-border bg-card px-4 text-sm font-medium hover:bg-secondary"
      >
        Back to the portal
      </a>
    </main>
  );
}
