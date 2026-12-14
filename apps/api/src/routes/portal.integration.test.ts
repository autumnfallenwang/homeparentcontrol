import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../app.js";
import { closeDb, db } from "../db/index.js";
import {
  calendarExceptions,
  children,
  devices,
  enrollments,
  householdMembers,
  households,
  overrides,
  policySets,
  policyVersions,
  tripwires,
  users,
} from "../db/schema.js";
import { signedIn, testPortal } from "../test/portal.js";

/**
 * ADR 0016 — parents come through homeportal. Who is admitted to the
 * household, and the one-time move of the parent from before the portal.
 */
const hasDb = Boolean(process.env.DATABASE_URL);
const d = hasDb ? describe : describe.skip;

const portal = testPortal();
const app = createApp({ portal });

const visit = (cookie: string, path = "/me", init: RequestInit = {}) =>
  app.request(`/api/parent/v1${path}`, {
    ...init,
    headers: { cookie, ...(init.headers as Record<string, string>) },
  });

async function wipe(): Promise<void> {
  await db.execute(sql`TRUNCATE TABLE users, households RESTART IDENTITY CASCADE`);
}

const members = () =>
  db
    .select({
      householdId: householdMembers.householdId,
      personId: householdMembers.personId,
      role: householdMembers.role,
    })
    .from(householdMembers);

beforeEach(async () => {
  if (hasDb) await wipe();
});

afterAll(async () => {
  if (hasDb) {
    await wipe();
    await closeDb();
  }
});

d("who comes in (ADR 0016)", () => {
  it("nobody signed in to the portal gets the portal's 401, and nothing is created", async () => {
    const res = await app.request("/api/parent/v1/today");
    expect(res.status).toBe(401);
    expect(await res.json()).toMatchObject({ error: "signed_out" });
    expect(await db.select().from(households)).toEqual([]);
  });

  it("a role other than parent is refused before any household is touched", async () => {
    const kid = signedIn({ role: "child" });
    expect((await visit(kid.cookie)).status).toBe(403);
    expect(await members()).toEqual([]);
  });

  it("the first parent creates the household, with its service user, as owner", async () => {
    const alex = signedIn({ name: "Alex" });
    const res = await visit(alex.cookie);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      user: { id: alex.id, name: "Alex", email: alex.email },
      portalUrl: "http://portal.test",
    });
    const [household] = await db
      .select({ name: households.name, isService: users.isService })
      .from(households)
      .innerJoin(users, eq(users.id, households.serviceUserId));
    expect(household).toEqual({ name: "Alex's household", isService: true });
    expect((await members()).map((m) => [m.personId, m.role])).toEqual([[alex.id, "owner"]]);
  });

  it("anyone else the portal lets in as a parent joins that household, once", async () => {
    const alex = signedIn();
    const sam = signedIn();
    await visit(alex.cookie);
    expect((await visit(sam.cookie, "/today")).status).toBe(200);
    expect((await visit(sam.cookie, "/today")).status).toBe(200);
    const all = await members();
    expect(all.map((m) => [m.personId, m.role])).toEqual([
      [alex.id, "owner"],
      [sam.id, "parent"],
    ]);
    expect(new Set(all.map((m) => m.householdId)).size).toBe(1);
    expect(await db.select().from(households)).toHaveLength(1);
  });

  it("a page's requests arriving together make one household and one membership each", async () => {
    const alex = signedIn();
    const sam = signedIn();
    const statuses = await Promise.all(
      [alex, sam, alex, sam, alex, sam].map(async (p) => (await visit(p.cookie, "/today")).status),
    );
    expect(statuses.every((s) => s === 200)).toBe(true);
    expect(await db.select().from(households)).toHaveLength(1);
    expect(await members()).toHaveLength(2);
  });

  it("Lock goes to the portal with the browser's cookie, and needs no household", async () => {
    const alex = signedIn();
    const res = await visit(alex.cookie, "/lock", { method: "POST" });
    expect(res.status).toBe(200);
    expect(portal.locked.at(-1)).toBe(alex.cookie);
    expect(await db.select().from(households)).toEqual([]);
  });
});

d("the parent from before the portal (ADR 0016, until deploy 2)", () => {
  /** The database as it was: an old sign-in user who owns the household, and things they did. */
  async function before(email: string) {
    const oldId = randomUUID();
    const serviceUserId = randomUUID();
    const householdId = randomUUID();
    await db.insert(users).values([
      { id: oldId, name: "Old", email },
      { id: serviceUserId, name: "Device service account", email: "s@hpc.local", isService: true },
    ]);
    await db.insert(households).values({ id: householdId, name: "Old's household", serviceUserId });
    await db.insert(householdMembers).values({ householdId, personId: oldId, role: "owner" });
    const [child] = await db
      .insert(children)
      .values({ householdId, displayName: "Lucy" })
      .returning({ id: children.id });
    const childId = child?.id as string;
    const [set] = await db
      .insert(policySets)
      .values({ householdId, childId })
      .returning({ id: policySets.id });
    const [device] = await db
      .insert(devices)
      .values({ householdId, childId, label: "Mac" })
      .returning({ id: devices.id });
    const deviceId = device?.id as string;
    await db
      .insert(calendarExceptions)
      .values({ householdId, day: "2026-12-25", effect: "no_bedtime", createdBy: oldId });
    await db.insert(enrollments).values({
      householdId,
      deviceId,
      codeHash: "x",
      codeHint: "HPC-X",
      expiresAt: new Date(),
      createdBy: oldId,
    });
    await db.insert(overrides).values({
      householdId,
      childId,
      effectiveDate: "2026-12-13",
      expiresAt: new Date(),
      grantedBy: oldId,
      revokedBy: oldId,
    });
    await db.insert(policyVersions).values({
      householdId,
      deviceId,
      policySetId: set?.id as string,
      version: 1,
      documentHash: "h",
      etag: "e",
      document: {},
      publishedBy: oldId,
    });
    await db.insert(tripwires).values({ householdId, deviceId, kind: "k", acknowledgedBy: oldId });
    return { oldId, householdId };
  }

  const authors = async () => [
    ...(await db.select({ by: calendarExceptions.createdBy }).from(calendarExceptions)),
    ...(await db.select({ by: enrollments.createdBy }).from(enrollments)),
    ...(await db.select({ by: overrides.grantedBy }).from(overrides)),
    ...(await db.select({ by: overrides.revokedBy }).from(overrides)),
    ...(await db.select({ by: policyVersions.publishedBy }).from(policyVersions)),
    ...(await db.select({ by: tripwires.acknowledgedBy }).from(tripwires)),
  ];

  it("moves their membership and everything they did to their portal ID, matched by email", async () => {
    const { oldId, householdId } = await before("Parent@Example.com");
    const me = signedIn({ email: "parent@example.com" });
    expect((await visit(me.cookie)).status).toBe(200);
    expect(await members()).toEqual([{ householdId, personId: me.id, role: "owner" }]);
    const by = (await authors()).map((row) => row.by);
    expect(by).toHaveLength(6);
    expect(by.every((id) => id === me.id)).toBe(true);
    expect(by).not.toContain(oldId);
    // Once: the next visit changes nothing, and nobody new became an owner.
    expect((await visit(me.cookie, "/today")).status).toBe(200);
    expect(await members()).toHaveLength(1);
  });

  it("someone with a different email joins as a parent and takes nothing over", async () => {
    const { oldId } = await before("parent@example.com");
    const other = signedIn({ email: "someone@example.com" });
    expect((await visit(other.cookie)).status).toBe(200);
    expect((await members()).map((m) => [m.personId, m.role])).toEqual([
      [oldId, "owner"],
      [other.id, "parent"],
    ]);
    expect((await authors()).every((row) => row.by === oldId)).toBe(true);
  });
});
