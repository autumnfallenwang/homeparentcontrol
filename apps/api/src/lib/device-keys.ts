import { randomInt } from "node:crypto";
import { db } from "../db/index.js";
import { apikeys } from "../db/schema.js";
import { hashDeviceKey } from "./device-key-check.js";

const PREFIX = "hpc_dk_";
const LETTERS = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ";
/** As better-auth made them before ADR 0016: the prefix, then 64 letters (about 365 bits). */
const KEY_LENGTH = 64;

/**
 * What a device credential may do. Nothing else in the system mints keys, so
 * this is the complete authority any agent ever holds.
 *
 * ⚠️ `deviceResolver` in routes/agent.ts checks these per route. Stamping them
 * without checking them would be theatre.
 */
export const DEVICE_PERMISSIONS = {
  device: ["sync", "policy:read", "events:write"],
} as const;

/** One scope per agent endpoint. */
export type DevicePermission = (typeof DEVICE_PERMISSIONS)["device"][number];

export interface MintDeviceKeyInput {
  /** The household's `isService` user. NEVER a human parent — A.21. */
  serviceUserId: string;
  deviceId: string;
  householdId: string;
  /** Shown in the parent UI's credential list, e.g. "Lucy's Mac mini". */
  label: string;
}

export interface MintedDeviceKey {
  /** The bearer token. Returned to the agent ONCE and never retrievable again. */
  token: string;
  keyId: string;
}

/**
 * ★ The only place a device credential is ever minted (ADR 0016).
 *
 * The row is written exactly as better-auth 1.4.19 wrote one — the prefix and
 * 64 letters, stored as SHA-256 base64url with the first 6 characters in
 * `start`, permissions and metadata as JSON text — so `findDeviceKey` reads
 * old and new keys alike, and the image from before ADR 0016 could still read
 * a key minted here if it ever had to be rolled back to.
 *
 * ⚠️ X2, PLACE 2 OF 4 — `rateLimitEnabled: false` stays for that rollback: the
 * column DEFAULTS to true, and better-auth would throttle such a key at 10
 * requests per 24h, which the agent reads as a revoked credential. This app's
 * own check ignores the column. The guards go once better-auth's tables do.
 */
export async function mintDeviceKey(input: MintDeviceKeyInput): Promise<MintedDeviceKey> {
  let token = PREFIX;
  for (let i = 0; i < KEY_LENGTH; i++) token += LETTERS[randomInt(LETTERS.length)];

  const [row] = await db
    .insert(apikeys)
    .values({
      name: input.label,
      start: token.slice(0, 6),
      prefix: PREFIX,
      key: hashDeviceKey(token),
      userId: input.serviceUserId,
      enabled: true,
      // ★ THE LINE. Do not remove, do not flip, do not "tidy up".
      rateLimitEnabled: false,
      // §5.9 — one scope per endpoint, so a leaked device key cannot do more
      // than a device needs to.
      permissions: JSON.stringify({ device: [...DEVICE_PERMISSIONS.device] }),
      metadata: JSON.stringify({ deviceId: input.deviceId, householdId: input.householdId }),
    })
    .returning({ id: apikeys.id });
  if (!row) throw new Error("the device key was not stored");
  return { token, keyId: row.id };
}
