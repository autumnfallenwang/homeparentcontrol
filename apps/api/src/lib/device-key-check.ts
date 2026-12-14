// The Macs' device keys, checked by this app itself (ADR 0016).
//
// Better Auth's apiKey plugin made and stored every key there was. This reads them exactly as it stored them, so no
// Mac needed a new key. It ran beside Better Auth's check for a day, counting agreement, before it became the check.

import { createHash } from "node:crypto";
import { eq } from "drizzle-orm";
import { db } from "../db/index.js";
import { apikeys } from "../db/schema.js";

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
