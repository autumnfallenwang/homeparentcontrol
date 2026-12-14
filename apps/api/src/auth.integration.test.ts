import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "./app.js";
import { closeDb, db } from "./db/index.js";
import { apikeys, children, devices, households, users } from "./db/schema.js";
import { assertNoRateLimitedDeviceKeys } from "./lib/assert-x2.js";
import { findDeviceKey, hashDeviceKey } from "./lib/device-key-check.js";
import { mintDeviceKey } from "./lib/device-keys.js";
import { signedIn, testPortal } from "./test/portal.js";

/**
 * Device keys and the X2 carve-out, against real Postgres. Since ADR 0016 the
 * Macs' keys are the only thing Better Auth still checks; parents sign in
 * through homeportal (routes/portal.integration.test.ts).
 *
 * Self-skips without DATABASE_URL so `test:fast` and CI stay DB-free.
 */
const hasDb = Boolean(process.env.DATABASE_URL);
const d = hasDb ? describe : describe.skip;

const app = createApp({ portal: testPortal() });

/**
 * A device row for the key to hang off. `/whoami` resolves the caller through
 * `devices.api_key_id` (§5.9 — scope is the security control), so a key bound
 * to nothing is a 403 by design.
 */
async function deviceFor(householdId: string): Promise<string> {
  const childId = randomUUID();
  const deviceId = randomUUID();
  await db.insert(children).values({ id: childId, householdId, displayName: "Lucy" });
  await db.insert(devices).values({ id: deviceId, householdId, childId, label: "Lucy's Mac mini" });
  return deviceId;
}

/** The household a first parent's first visit creates, with its service user resolved. */
async function claimedHousehold(): Promise<{ id: string; serviceUserId: string }> {
  const parent = signedIn({ name: "Parent" });
  const res = await app.request("/api/parent/v1/me", { headers: { cookie: parent.cookie } });
  if (res.status !== 200) throw new Error(`first visit failed: ${res.status}`);
  const [h] = await db
    .select({ id: households.id, serviceUserId: households.serviceUserId })
    .from(households);
  if (!h?.serviceUserId) throw new Error("the first-run claim did not run");
  return { id: h.id, serviceUserId: h.serviceUserId };
}

/** ⚠️ Wipes the database. Test DB only. */
async function wipe(): Promise<void> {
  await db.execute(sql`TRUNCATE TABLE users, households RESTART IDENTITY CASCADE`);
}

beforeEach(async () => {
  if (hasDb) await wipe();
});

afterAll(async () => {
  if (hasDb) {
    await wipe();
    await closeDb();
  }
});

d("X2 — the carve-out", () => {
  async function enrolledKey(): Promise<{ token: string; keyId: string }> {
    const h = await claimedHousehold();
    const deviceId = await deviceFor(h.id);
    const key = await mintDeviceKey({
      serviceUserId: h.serviceUserId,
      deviceId,
      householdId: h.id,
      label: "Lucy's Mac mini",
    });
    await db.update(devices).set({ apiKeyId: key.keyId }).where(eq(devices.id, deviceId));
    return key;
  }

  it("PLACE 2 — a minted device key has rate_limit_enabled = false", async () => {
    const { keyId } = await enrolledKey();
    const [row] = await db
      .select({ rateLimitEnabled: apikeys.rateLimitEnabled, prefix: apikeys.prefix })
      .from(apikeys)
      .where(eq(apikeys.id, keyId));
    expect(row?.rateLimitEnabled, "the column DEFAULTS to true — the mint must override").toBe(
      false,
    );
  });

  it("PLACE 3 — the boot assertion passes clean, and fires on a throttled row", async () => {
    const { keyId } = await enrolledKey();
    await expect(assertNoRateLimitedDeviceKeys()).resolves.toBeUndefined();

    await db.update(apikeys).set({ rateLimitEnabled: true }).where(eq(apikeys.id, keyId));
    await expect(assertNoRateLimitedDeviceKeys()).rejects.toThrow(/X2 violated/);
  });

  /**
   * A fast canary on the credential path.
   *
   * ⚠️ NOT B2 any more. The gate proper lives in
   * `routes/sync.integration.test.ts` — the spec always named `/sync`, and
   * since step 4b that endpoint exists. This stays because it isolates the
   * credential path from everything `/sync` also does (scope check, tripwires,
   * six writes, a policy read), so if both fail the difference says where.
   */
  it("30 consecutive authenticated calls all return 200", async () => {
    const { token } = await enrolledKey();

    const statuses: number[] = [];
    for (let i = 0; i < 30; i++) {
      const res = await app.request("/api/agent/v1/whoami", {
        headers: { "x-api-key": token },
      });
      statuses.push(res.status);
    }

    expect(statuses).toHaveLength(30);
    expect(statuses.filter((s) => s === 200)).toHaveLength(30);
    expect(
      statuses.filter((s) => s === 401),
      "a 401 here IS the X2 trap",
    ).toHaveLength(0);
    expect(statuses.filter((s) => s === 429)).toHaveLength(0);
  });
});

d("agent credential path", () => {
  it("rejects a missing key with 401", async () => {
    const res = await app.request("/api/agent/v1/whoami");
    expect(res.status).toBe(401);
  });

  it("rejects a bogus key with 401, not a 500", async () => {
    // better-auth throws APIError out of getSession for an unknown key;
    // requireAgentAuth has to catch it or Hono's default handler returns 500.
    const res = await app.request("/api/agent/v1/whoami", {
      headers: { "x-api-key": "hpc_dk_definitely-not-real" },
    });
    expect(res.status).toBe(401);
  });

  it("resolves a real key to the service user", async () => {
    const h = await claimedHousehold();
    const deviceId = await deviceFor(h.id);
    const key = await mintDeviceKey({
      serviceUserId: h.serviceUserId,
      deviceId,
      householdId: h.id,
      label: "Lucy's Mac mini",
    });
    await db.update(devices).set({ apiKeyId: key.keyId }).where(eq(devices.id, deviceId));
    const token = key.token;

    const res = await app.request("/api/agent/v1/whoami", { headers: { "x-api-key": token } });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ user_id: h.serviceUserId, is_service: true });
  });
});

d("A.21 — device keys survive deleting a parent", () => {
  it("deleting every human user does NOT cascade to the device key", async () => {
    const h = await claimedHousehold();
    const { keyId } = await mintDeviceKey({
      serviceUserId: h.serviceUserId,
      deviceId: await deviceFor(h.id),
      householdId: h.id,
      label: "Lucy's Mac mini",
    });

    // apikeys.userId is NOT NULL ON DELETE CASCADE. If keys hung off a
    // parent, removing a parent would silently revoke every Mac in the house.
    // (Since ADR 0016 parents aren't users here at all; the old one is.)
    await db.insert(users).values({ name: "Old parent", email: "old@hpc.local" });
    await db.delete(users).where(eq(users.isService, false));

    const [row] = await db.select({ id: apikeys.id }).from(apikeys).where(eq(apikeys.id, keyId));
    expect(row?.id, "the device key must outlive the parent").toBe(keyId);
  });
});

/**
 * A throwaway key better-auth 1.4.19 minted in a local test database on
 * 2026-12-13, and the row it stored, before this app stopped using it. It
 * opens nothing anywhere: it pins the format every Mac's key is in.
 */
const MADE_BY_BETTER_AUTH = {
  token: "hpc_dk_FuuurpVruyVfoSHgVnloXmyXJnmrjWPXVGDehpYceSWAtxEihoiWKFlhIBRrwZTQ",
  key: "4VjqSZAcLOY0utEshYA03FTZZCdtQP_UgRAmmpLv5rc",
  start: "hpc_dk",
  prefix: "hpc_dk_",
  permissions: '{"device":["sync","policy:read","events:write"]}',
} as const;

d("ADR 0016 — this app's own device-key check", () => {
  async function minted() {
    const h = await claimedHousehold();
    const deviceId = await deviceFor(h.id);
    const key = await mintDeviceKey({
      serviceUserId: h.serviceUserId,
      deviceId,
      householdId: h.id,
      label: "Lucy's Mac mini",
    });
    await db.update(devices).set({ apiKeyId: key.keyId }).where(eq(devices.id, deviceId));
    return { ...key, serviceUserId: h.serviceUserId, deviceId };
  }

  it("★ reads a key better-auth made, as better-auth stored it", async () => {
    const h = await claimedHousehold();
    const deviceId = await deviceFor(h.id);
    const [row] = await db
      .insert(apikeys)
      .values({
        name: "Fixture Mac",
        start: MADE_BY_BETTER_AUTH.start,
        prefix: MADE_BY_BETTER_AUTH.prefix,
        key: MADE_BY_BETTER_AUTH.key,
        userId: h.serviceUserId,
        rateLimitEnabled: false,
        permissions: MADE_BY_BETTER_AUTH.permissions,
      })
      .returning({ id: apikeys.id });
    await db.update(devices).set({ apiKeyId: row?.id }).where(eq(devices.id, deviceId));
    expect(hashDeviceKey(MADE_BY_BETTER_AUTH.token)).toBe(MADE_BY_BETTER_AUTH.key);
    expect((await findDeviceKey(MADE_BY_BETTER_AUTH.token))?.id).toBe(row?.id);
    const res = await app.request("/api/agent/v1/whoami", {
      headers: { "x-api-key": MADE_BY_BETTER_AUTH.token },
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ device_id: deviceId, key_id: row?.id });
  });

  it("★ mints keys in better-auth's format: prefix, 64 letters, hash, start, scopes", async () => {
    const { token, keyId, serviceUserId } = await minted();
    expect(token).toMatch(/^hpc_dk_[A-Za-z]{64}$/);
    const [row] = await db.select().from(apikeys).where(eq(apikeys.id, keyId));
    expect(row).toMatchObject({
      key: hashDeviceKey(token),
      start: token.slice(0, 6),
      prefix: "hpc_dk_",
      userId: serviceUserId,
      enabled: true,
      rateLimitEnabled: false,
      expiresAt: null,
    });
    expect(row?.key).toHaveLength(43);
    expect(JSON.parse(row?.permissions ?? "null")).toEqual({
      device: ["sync", "policy:read", "events:write"],
    });
    const second = await minted();
    expect(second.token).not.toBe(token);
  });

  it("★ refuses a changed, short, missing, disabled or expired key, with 401", async () => {
    const { token, keyId } = await minted();
    const flipped = `${token.slice(0, -1)}${token.endsWith("a") ? "b" : "a"}`;
    for (const bad of [flipped, token.slice(0, 40), "", undefined])
      expect(await findDeviceKey(bad), String(bad)).toBeNull();
    const call = () => app.request("/api/agent/v1/whoami", { headers: { "x-api-key": token } });

    // The rotation overlap: an old key with an expiry still ahead still works.
    await db
      .update(apikeys)
      .set({ expiresAt: new Date(Date.now() + 60_000) })
      .where(eq(apikeys.id, keyId));
    expect((await call()).status).toBe(200);

    await db
      .update(apikeys)
      .set({ expiresAt: new Date(Date.now() - 1_000) })
      .where(eq(apikeys.id, keyId));
    expect((await call()).status).toBe(401);

    await db.update(apikeys).set({ expiresAt: null, enabled: false }).where(eq(apikeys.id, keyId));
    expect((await call()).status).toBe(401);
    expect(
      (await app.request("/api/agent/v1/whoami", { headers: { "x-api-key": flipped } })).status,
    ).toBe(401);
  });
});
