# 0017 — A portal session is enough: no password again, no Lock

- **Status:** accepted
- **Date:** 2026-12-15
- **Deciders:** the owner
- **Supersedes:** the password again and Lock in [0016](./0016-parents-sign-in-through-homeportal.md)

## Context

[ADR 0016](./0016-parents-sign-in-through-homeportal.md) had the portal ask for the password again when this app had
gone 15 minutes unused, with a **Lock** button to ask at once (homeportal's ADR 0013). A 30-day portal session on the
family tablet would otherwise open this app to whoever holds the tablet.

The owner found it read as a failed sign-in, and asked for every home app to work the same way: a live portal session
opens the app; without one, the app sends you to the portal's sign-in; signing out of the portal signs out of every
app. Who may open what is the portal admin's to decide, in the portal, not each app's.

## Decision

**This app asks the portal only whether the person is signed in, with the `parent` role.**

- The check no longer passes `confirmAfterIdleMinutes`, so the portal never answers `confirm_needed` here.
  `CONFIRM_AFTER_IDLE_MINUTES` is gone.
- The **Lock** button and `POST /api/parent/v1/lock` are gone.
- The web app's handling of a `confirm_needed` answer stays: it is one of the shared package's documented answers,
  and costs nothing.

## Consequences

- Opening the app from the portal no longer asks for anything while the portal session lasts.
- On a device where a parent is signed in to the portal, whoever holds it can open this app until that session ends.
  Signing out of the portal on a shared device is the way to close it.
- Argo CD dropped its password-again setting at the same time (homeportal's ADR 0018).
