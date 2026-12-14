import type { PortalPerson } from "@homeportal/client";
import { and, eq, sql } from "drizzle-orm";
import type { Context } from "hono";
import { createMiddleware } from "hono/factory";
import { db } from "../db/index.js";
import {
  calendarExceptions,
  enrollments,
  householdMembers,
  households,
  overrides,
  policyVersions,
  tripwires,
  users,
} from "../db/schema.js";
import { createHousehold } from "../lib/bootstrap.js";
import { log } from "../lib/logger.js";

/**
 * What every parent route has: the portal's person (ADR 0016), and the household they act in.
 */
export type ParentVariables = { person: PortalPerson; householdId: string; role: string };

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

const membershipOf = (tx: Tx | typeof db, personId: string) =>
  tx
    .select({ householdId: householdMembers.householdId, role: householdMembers.role })
    .from(householdMembers)
    .where(eq(householdMembers.personId, personId))
    .limit(1);

/**
 * ⚠️ Only until the old sign-in's tables are dropped (ADR 0016, deploy 2).
 *
 * A parent who signed in here before the portal: the same email, case aside. Their household membership, and every
 * rule, grant and code they made, move from the old user ID to their portal ID, once.
 */
async function linkOldAccount(tx: Tx, person: PortalPerson): Promise<boolean> {
  const [old] = await tx
    .select({ id: users.id })
    .from(users)
    .innerJoin(householdMembers, eq(householdMembers.personId, users.id))
    .where(and(eq(users.isService, false), sql`lower(${users.email}) = lower(${person.email})`))
    .limit(1);
  if (!old) return false;
  await tx
    .update(householdMembers)
    .set({ personId: person.id })
    .where(eq(householdMembers.personId, old.id));
  await tx
    .update(calendarExceptions)
    .set({ createdBy: person.id })
    .where(eq(calendarExceptions.createdBy, old.id));
  await tx
    .update(enrollments)
    .set({ createdBy: person.id })
    .where(eq(enrollments.createdBy, old.id));
  await tx.update(overrides).set({ grantedBy: person.id }).where(eq(overrides.grantedBy, old.id));
  await tx.update(overrides).set({ revokedBy: person.id }).where(eq(overrides.revokedBy, old.id));
  await tx
    .update(policyVersions)
    .set({ publishedBy: person.id })
    .where(eq(policyVersions.publishedBy, old.id));
  await tx
    .update(tripwires)
    .set({ acknowledgedBy: person.id })
    .where(eq(tripwires.acknowledgedBy, old.id));
  log.info(
    { event: "parent.linked", person_id: person.id, old_user_id: old.id },
    "a parent from before the portal now uses their portal ID",
  );
  return true;
}

/**
 * A parent the portal let in who isn't in a household yet: the one from before the portal is linked; anyone else
 * joins the household; on a fresh database, the first one creates it. One at a time, so two requests from the same
 * page can't both do it.
 */
async function admit(person: PortalPerson): Promise<void> {
  await db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('hpc.household_members'))`);
    if ((await membershipOf(tx, person.id)).length > 0) return;
    if (await linkOldAccount(tx, person)) return;
    const [household] = await tx.select({ id: households.id }).from(households).limit(1);
    if (!household) {
      await createHousehold(tx, person);
      return;
    }
    await tx
      .insert(householdMembers)
      .values({ householdId: household.id, personId: person.id, role: "parent" });
    log.info(
      { event: "parent.joined", household_id: household.id, person_id: person.id },
      "a parent joined the household",
    );
  });
}

/**
 * Which household is this parent acting in?
 *
 * ⚠️ **Every parent route is scoped by this and nothing else.** A route that
 * takes a `household_id` from the request body would let any authenticated
 * parent read another household's child's day. There is one household today,
 * which is exactly why this has to be structural now: the bug is unreachable
 * until the moment it is catastrophic.
 *
 * Who is a parent is the portal's answer (ADR 0016): anyone it lets in with the
 * `parent` role is admitted to the household the first time they come.
 */
export const withHousehold = createMiddleware<{ Variables: ParentVariables }>(async (c, next) => {
  const person = c.get("person");
  let [membership] = await membershipOf(db, person.id);
  if (!membership) {
    await admit(person);
    [membership] = await membershipOf(db, person.id);
  }
  if (!membership) return c.json({ error: "no household for this account" }, 403);
  c.set("householdId", membership.householdId);
  c.set("role", membership.role);
  return next();
});

/** The house's flat error shape (§5.8). Agent routes use problem+json instead. */
export function fail(c: Context, status: 400 | 403 | 404 | 409 | 422, error: string) {
  return c.json({ error }, status);
}
