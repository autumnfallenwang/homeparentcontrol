import { randomUUID } from "node:crypto";
import { isNull } from "drizzle-orm";
import { db } from "../db/index.js";
import { householdMembers, households, users } from "../db/schema.js";
import { log } from "./logger.js";

/**
 * §5.5 — the first-run claim, since ADR 0016 made by the first parent the portal lets in.
 *
 * Nothing is seeded by a migration. The first household is *claimed* when the
 * first parent opens the app, because a migration-seeded singleton is a
 * hardcoded identity wearing a costume (§5.1 rule 4). Called by
 * `routes/parent-context.ts`, under its lock, only when no household exists.
 */

/**
 * The default bedtime windows for a newly created child.
 *
 * ⚠️ NOT seeded at claim time, despite §5.5's wording. A `schedule_windows`
 * row needs a `policySetId` -> `policy_sets` -> a non-null `childId`, so
 * seeding a window transitively demands inventing a child — and a child named
 * "Child 1" is precisely the hardcoded identity §5.1 rule 4 forbids. The
 * values are pinned here and applied when a parent creates a real child.
 *
 * §4.3 illustrates the school-night window and gives no weekend example at
 * all, so the weekend row is chosen: together they cover all seven nights with
 * no overlap.
 *
 * ⚠️ `action` is `lock`, not §4.3's `shutdown`. A DEFAULT that can power off a
 * machine mid-homework is the wrong default — the schema default is already
 * `lock`, and a parent can escalate to `shutdown` deliberately.
 */
export const DEFAULT_SCHEDULE_WINDOWS = [
  {
    label: "School nights",
    days: ["sun", "mon", "tue", "wed", "thu"],
    restrictedFrom: "21:30",
    restrictedUntil: "07:00",
    action: "lock",
    shutdownGraceS: 300,
    escalateAfterFailures: 3,
    sortOrder: 0,
    warnings: [
      { leadMinutes: 30, channel: "banner" },
      { leadMinutes: 15, channel: "banner" },
      { leadMinutes: 5, channel: "modal" },
      { leadMinutes: 1, channel: "modal" },
    ],
  },
  {
    label: "Weekends",
    days: ["fri", "sat"],
    restrictedFrom: "22:30",
    restrictedUntil: "08:00",
    action: "lock",
    shutdownGraceS: 300,
    escalateAfterFailures: 3,
    sortOrder: 1,
    warnings: [
      { leadMinutes: 30, channel: "banner" },
      { leadMinutes: 15, channel: "banner" },
      { leadMinutes: 5, channel: "modal" },
      { leadMinutes: 1, channel: "modal" },
    ],
  },
] as const;

export interface ClaimResult {
  householdId: string;
  serviceUserId: string;
}

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/**
 * Create the household, its service user and the owner's membership, inside
 * the caller's transaction.
 */
export async function createHousehold(
  tx: Tx,
  owner: { id: string; name: string },
): Promise<ClaimResult> {
  // Generating both ids up front removes the ordering problem entirely:
  // `users` has no FK back to `households`, so the service user can be
  // inserted FIRST and `households.serviceUserId` is never transiently null.
  const householdId = randomUUID();
  const serviceUserId = randomUUID();

  // A.21 — a raw insert, NOT through better-auth. This is not an auth
  // subject: no password, no `accounts` row, no session, it never signs in.
  // It exists only so `apikeys.userId` has an owner that outlives any human
  // parent, because that column is NOT NULL ON DELETE CASCADE.
  await tx.insert(users).values({
    id: serviceUserId,
    name: "Device service account",
    email: `service+${householdId}@hpc.local`,
    isService: true,
  });
  await tx.insert(households).values({
    id: householdId,
    name: `${owner.name}'s household`,
    serviceUserId,
  });
  await tx.insert(householdMembers).values({ householdId, personId: owner.id, role: "owner" });

  log.info(
    { event: "household.claimed", household_id: householdId, person_id: owner.id },
    "first-run claim: household created",
  );
  return { householdId, serviceUserId };
}

/**
 * Boot-time check, safe to call unconditionally. Logs loudly if it finds a
 * household with no service user, which should be impossible via the
 * transaction above but would silently break every enrolment if it happened.
 */
export async function checkHouseholdsAtBoot(): Promise<void> {
  const orphans = await db
    .select({ id: households.id })
    .from(households)
    .where(isNull(households.serviceUserId));
  for (const o of orphans) {
    log.error(
      { event: "household.no_service_user", household_id: o.id },
      "household has no service user — device enrolment will fail (A.21)",
    );
  }
}
