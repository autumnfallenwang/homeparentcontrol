import type { ReactNode } from "react";
import { SessionGate } from "../../components/auth/session-gate.js";
import { AppShell } from "../../components/shell/app-shell.js";

/**
 * Every signed-in page. A route group, so the URLs are unchanged — `/`,
 * `/rules`, `/settings/…`. The gate sends anyone who isn't in to the portal
 * (ADR 0016).
 */
export default function AppLayout({ children }: { children: ReactNode }) {
  return (
    <SessionGate>
      <AppShell>{children}</AppShell>
    </SessionGate>
  );
}
