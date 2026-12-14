---
name: 08-sign-in-through-homeportal
status: open
opened: 2026-12-13
---

# Milestone 08 — Parents sign in through homeportal

Parents sign in once, at homeportal, which asks for the password again after 15 minutes unused; the
Macs keep their keys. Decision: [ADR 0016](../adr/0016-parents-sign-in-through-homeportal.md). The
portal's side: its ADR 0013 and `@homeportal/client` 0.2.0.

## Scope

**Deploy 1 — parents through the portal, the Macs unchanged.** The portal's check and `parent` role
on every `/api/parent/v1/*` route; `/me` and `/lock`; admission to the household by the portal's
answer, with the parent from before the portal linked by email; migration 0006 (people's IDs lose
their foreign keys); Better Auth trimmed to the device keys; our own key check running beside it,
counting agreement. Web: the session gate, the portal's sign-in and password page, Lock and Portal in
the menu; the sign-in page, Sign out and the sign-up gate gone.

**Deploy 2 — after a day of agreement.** Our key check replaces Better Auth's; Better Auth, its
tables, the X2 guards, the transitional email link and `BETTER_AUTH_SECRET`/`COOKIE_DOMAIN` go (the
chart keeps what the running image needs until the image that doesn't is live).

## Exit criteria

- [x] Backed up first (`private/backups/`, gitignored)
- [x] Tests: API 528, web 90. New: who comes in (the first parent creates the household, others join,
      a page's requests together make one of each), the link by email moving all six audit columns,
      the real portal check's refusals and Lock, and our key check on keys Better Auth made. Falsified:
      no link → the link test fails; base64 instead of base64url → all four key tests fail.
- [x] Local end to end, against a restored copy of the live database and the portal from its own
      tree: the old parent linked by email on first sign-in (membership and 36 audit rows); a second
      parent joined the same household; a person without access saw "No access"; the password asked
      after the idle time, a wrong one refused there and logged; Lock asked at once; signing out from
      the password page; the portal stopped (the page waits, the Mac's key still works); a grant
      recorded under the portal ID. No errors, no key-check disagreement.
- [ ] Deploy 1 live: the parent's first visit links them; both Macs keep syncing
- [ ] A day of `device_key.tally` with both Macs agreeing and no `device_key.disagree`
- [ ] Deploy 2 live: both Macs keep syncing on our check; Better Auth gone

## Progress notes

- 2026-12-13 — deploy 1 built and tested locally.
