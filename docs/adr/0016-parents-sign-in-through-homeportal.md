# 0016 — Parents sign in through homeportal; the Macs keep their keys

- **Status:** accepted. The password again and Lock were removed by [0017](./0017-a-portal-session-is-enough.md).
- **Date:** 2026-12-13
- **Deciders:** Aaron Wang

## Context

The home apps are moving to one sign-in, homeportal (its ADRs 0003–0004), which decides who each person is and which
apps they may open, as what role. This app offers one role there, `parent`.

Here, Better Auth did two jobs: the parent's email-and-password session, and the Macs' device keys (`hpc_dk_…`, owned
by the household's service user, A.21). The keys are the part that must not break. A Mac that gets a 401 halts sync
until its sync daemon restarts (X1b): it keeps enforcing bedtime with the rules it has, but nothing a parent changes
reaches it, and rolling the server back doesn't undo that.

A portal session opens every app for 30 days. A parent signed in on the family tablet to read News would also have
opened this app, where the children's bedtime is set. While it had its own sign-in, that couldn't happen.

At the time: one parent, one household, six children, two active Macs.

## Decision

**Parents come through the portal.**

- `portalAuth` from `@homeportal/client` runs on every `/api/parent/v1/*` route, then `requireRole("parent")`. The
  agent routes, `/enroll` and both health checks don't ask the portal.
- **The password again after 15 minutes unused** (homeportal's ADR 0013; removed by [0017](./0017-a-portal-session-is-enough.md)): the check passes
  `confirmAfterIdleMinutes: 15`, and the portal answers `confirm_needed` until it's given on the portal's page. Signing
  in counts. The menu's **Lock** asks for it at once, for handing the tablet back. `CONFIRM_AFTER_IDLE_MINUTES` can
  shorten it for a local test (1–60); anything else means 15, so it can't be switched off.
- **Who is in the household is the portal's answer.** The first time a parent comes, `withHousehold` admits them: on a
  fresh database the first one creates the household and its service user, as owner (§5.5's claim, now made by a
  portal person); after that, anyone the portal lets in as a parent joins as `parent`. The portal is also how a second
  parent is added, which this app couldn't do before.
- **People live in the portal.** `household_members.user_id` (`personId` in code) and the audit columns (`createdBy`,
  `grantedBy`, `revokedBy`, `publishedBy`, `acknowledgedBy`) hold a portal ID and lose their foreign keys (migration
  0006). The parent from before the portal is matched by email on their first visit, and their membership and
  everything they did move to their portal ID, once.
- **Gone:** the sign-in and sign-up page, Sign out (the portal signs out), the sign-up gate, the first-sign-up hook,
  `requireAdmin` (no route used it), and Better Auth's email-and-password, admin and bearer plugins. None of its routes
  is mounted.

**The Macs' keys don't change, in two deploys.**

1. Better Auth keeps checking them. Beside it, our own check (`lib/device-key-check.ts`) reads the same row Better
   Auth stored — SHA-256 of the key, base64url without padding, enabled, not expired — and only counts whether it
   agrees. `device_key.tally` is logged hourly; any difference is logged at once (`device_key.disagree`, key IDs only).
2. After a day in which both Macs' requests agreed every time, our check replaces Better Auth's, and our own mint
   writes keys in Better Auth's format. Better Auth leaves the code. Its tables stay one step longer, so the image from
   deploy 1 could still be rolled back to.
3. Then the tables, the service user's link, the X2 guards, the link by email, and `BETTER_AUTH_SECRET` go. The keys
   themselves stay as they are throughout: no Mac needs a new one.

## Consequences

- One sign-in for the family, with this app still asking for the password on a shared device.
- Removing someone's parent access in the portal shuts them out within a minute. Their membership row stays: there's
  nothing of theirs to delete, and the audit columns keep pointing at their portal ID.
- If the portal is down, parents can't open the app (503, and the page waits). The Macs don't notice: enforcement never
  depended on the server, and sync doesn't ask the portal.
- Until deploy 2, the old `users`, `sessions`, `accounts` and `verifications` rows stay, unused, and the transitional
  link by email stays in `routes/parent-context.ts`.
- X2's rate-limit trap belongs to Better Auth's key plugin, so its four guards go with it in deploy 2.

## Notes

- homeportal: ADR 0013 (the password again), `docs/app-migration.md` (the steps for each app).
- Backed up first: `private/backups/` (gitignored). This database had no backup at all before.
