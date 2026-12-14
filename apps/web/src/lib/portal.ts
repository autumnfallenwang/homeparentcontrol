// Parents sign in to homeportal, not here (ADR 0016). The API asks the portal on every parent request and passes on
// its refusals; these turn one into where the browser goes next.
//
//   401 { error: "signed_out", signInUrl }       the portal's sign-in, then back to this page
//   403 { error: "confirm_needed", confirmUrl }  the portal asks for the password again, then back to this page
//   403 { error: "no_access", portalUrl }        the "no access" screen (the session gate shows it)
//   503 { error: "portal_unavailable" }          wait and ask again: never a reason to sign in again

export type Refusal =
  | { error: "signed_out"; signInUrl: string }
  | { error: "confirm_needed"; confirmUrl: string }
  | { error: "no_access"; portalUrl: string };

/** The portal's refusal in an API answer, if it is one. */
export function refusalOf(status: number, body: unknown): Refusal | null {
  const b = body as {
    error?: unknown;
    signInUrl?: unknown;
    confirmUrl?: unknown;
    portalUrl?: unknown;
  } | null;
  if (status === 401 && b?.error === "signed_out" && typeof b.signInUrl === "string")
    return { error: "signed_out", signInUrl: b.signInUrl };
  if (status === 403 && b?.error === "confirm_needed" && typeof b.confirmUrl === "string")
    return { error: "confirm_needed", confirmUrl: b.confirmUrl };
  if (status === 403 && b?.error === "no_access" && typeof b.portalUrl === "string")
    return { error: "no_access", portalUrl: b.portalUrl };
  return null;
}

/** A portal page that comes back to `here` afterwards. The portal only returns to registered apps. */
export function portalHref(pageUrl: string, here: string): string {
  return `${pageUrl}?return=${encodeURIComponent(here)}`;
}

/**
 * Leave for wherever the refusal says: the portal's sign-in or its password page, coming back here. No access:
 * reload, to the session gate's screen.
 */
export function leaveFor(refusal: Refusal): void {
  if (refusal.error === "no_access") {
    window.location.reload();
    return;
  }
  const page = refusal.error === "signed_out" ? refusal.signInUrl : refusal.confirmUrl;
  window.location.assign(portalHref(page, window.location.href));
}
