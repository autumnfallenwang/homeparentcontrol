// The Macs' device keys, checked by this app itself (ADR 0016).
//
// Better Auth's apiKey plugin made and stored every key there is. This reads them exactly as it stored them, so no
// Mac needs a new key. Until the second deploy it only runs beside Better Auth's check and counts whether the two
// agree (`compareWithBetterAuth`); then it becomes the check.

import { createHash } from "node:crypto";
import { eq } from "drizzle-orm";
import { db } from "../db/index.js";
import { apikeys } from "../db/schema.js";
import { log } from "./logger.js";

/** Better Auth 1.4.19's `defaultKeyHasher`: SHA-256, base64url without padding (43 characters). */
export const hashDeviceKey = (key: string) => createHash("sha256").update(key).digest("base64url");

/** Better Auth refuses a key shorter than its key length (64) before looking it up. */
const MIN_LENGTH = 64;

export interface DeviceKey {
  id: string;
  userId: string;
  permissions: string | null;
}

/** The enabled, unexpired key behind this `x-api-key` value, or null. */
export async function findDeviceKey(
  presented: string | undefined,
  now = Date.now(),
): Promise<DeviceKey | null> {
  if (!presented || presented.length < MIN_LENGTH) return null;
  const [row] = await db
    .select({
      id: apikeys.id,
      userId: apikeys.userId,
      permissions: apikeys.permissions,
      enabled: apikeys.enabled,
      expiresAt: apikeys.expiresAt,
    })
    .from(apikeys)
    .where(eq(apikeys.key, hashDeviceKey(presented)))
    .limit(1);
  if (!row?.enabled) return null;
  if (row.expiresAt && now > row.expiresAt.getTime()) return null;
  return { id: row.id, userId: row.userId, permissions: row.permissions };
}

interface Tally {
  agree: number;
  disagree: number;
  /** Agreements per key ID, so a day of them shows each Mac, not just the busiest. */
  byKey: Record<string, number>;
}

let tally: Tally = { agree: 0, disagree: 0, byKey: {} };

/**
 * ⚠️ Deploy 1 only. Better Auth's answer stays the one that counts; this checks the same key our way and notes
 * whether the answer is the same key (or the same no). A difference is logged at once, with key IDs, never keys.
 */
export async function compareWithBetterAuth(
  presented: string | undefined,
  betterAuthKeyId: string | null,
): Promise<void> {
  try {
    const ours = (await findDeviceKey(presented))?.id ?? null;
    if (ours === betterAuthKeyId) {
      tally.agree++;
      if (ours) tally.byKey[ours] = (tally.byKey[ours] ?? 0) + 1;
      return;
    }
    tally.disagree++;
    log.warn(
      { event: "device_key.disagree", better_auth: betterAuthKeyId, ours },
      "our device-key check disagreed with Better Auth's",
    );
  } catch (err) {
    tally.disagree++;
    log.warn({ event: "device_key.disagree", err }, "our device-key check failed");
  }
}

/** The counts since the last call, then zero. Logged hourly by index.ts. */
export function takeTally(): Tally {
  const taken = tally;
  tally = { agree: 0, disagree: 0, byKey: {} };
  return taken;
}
