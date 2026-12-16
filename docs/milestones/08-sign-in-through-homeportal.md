---
name: 08-sign-in-through-homeportal
status: open
opened: 2026-12-13
---

# Milestone 08 — Parents sign in through homeportal

> Later: the password again and Lock were removed on 2026-12-15 ([ADR 0017](../adr/0017-a-portal-session-is-enough.md)).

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

**Deploy 2 — after a day of agreement.** Our key check replaces Better Auth's, and our own mint
writes keys in its format; Better Auth leaves the code. Prepared on the branch
`deploy-2-own-key-check` (API 522 tests, a key Better Auth minted kept as a fixture; falsified with a
hex hash and with disabled keys accepted). Schema unchanged, so deploy 1's image stays a rollback.

**Then a cleanup deploy:** Better Auth's tables, the service user's link, the X2 guards, the
transitional email link, and `BETTER_AUTH_*`/`COOKIE_DOMAIN` in the chart and the secret.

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
- [x] Deploy 1 live, Ivy's Mac mini syncing through it
- [ ] The parent's first visit links them (`parent.linked` in the log)
- [ ] A day of `device_key.tally` with both Macs agreeing and no `device_key.disagree`
- [ ] Deploy 2 live: both Macs keep syncing on our check
- [ ] Cleanup deploy: Better Auth's tables and secret gone

## Progress notes

- 2026-12-13 — deploy 1 built and tested locally.
- 2026-12-14 01:15 UTC — deploy 1 live (`2846d85`), Synced and Healthy; migration 0006 applied. Ivy's
  Mac mini syncing through the new pod, no `device_key.disagree`. Aaron's Macbook asleep (last sync
  about two hours earlier). Waiting for the parent's first visit (the link by email) and the tally.
- 2026-12-15: The gate held: 28 hourly `device_key.tally` lines over 30 hours, about 2,000 agreements, no
  disagreement, both Macs' keys seen. Deploy 2 went live (`9d04baa`, rebased onto `470a25b`). The Mac that was awake
  kept syncing every minute on this app's own key check, with no refusals or errors; the other was asleep and is
  checked when it next syncs. The cleanup deploy waits for that.
