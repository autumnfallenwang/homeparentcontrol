import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { apiKey } from "better-auth/plugins";
import { config } from "./config.js";
import { db } from "./db/index.js";
import * as schema from "./db/schema.js";
import { log } from "./lib/logger.js";

/**
 * ⚠️ Since ADR 0016, the Macs' device keys only: `x-api-key: hpc_dk_…` under
 * /api/agent/v1/*. Parents sign in through homeportal (`portal.ts`), and none
 * of Better Auth's own routes are mounted. Its email and password, admin and
 * bearer plugins are gone; its tables go in the second deploy, when the
 * device-key check moves into this app (`lib/device-key-check.ts`).
 *
 * `enableSessionForAPIKeys` is what turns a key into a Session for
 * `requireAgentAuth`.
 */
export const auth = betterAuth({
  /**
   * Better Auth's own output, as one JSON line through pino rather than its
   * coloured console text — which was the only non-JSON line left at start.
   * Only the message and an Error travel: its other arguments can be request
   * data, and nothing here is allowed to guess what is safe to log.
   */
  logger: {
    log: (level, message, ...args) => {
      const err = args.find((arg) => arg instanceof Error);
      log[level]({ event: "auth.log", detail: message, ...(err ? { err } : {}) }, "better-auth");
    },
  },
  database: drizzleAdapter(db, {
    provider: "pg",
    // better-auth resolves the apiKey model as `schema.apikeys` (plural) under
    // this flag. Singular `apikey` produces "model not found in the schema
    // object" — homecal's lessons.md records losing time to it.
    usePlural: true,
    schema,
  }),
  trustedOrigins: config.corsOrigins,
  user: {
    additionalFields: {
      // A.21 — marks the one-per-household machine identity that owns every
      // device API key. Declared here so better-auth reads and writes it;
      // `createHousehold()` sets it via a raw insert.
      isService: { type: "boolean", required: false, defaultValue: false },
    },
  },
  session: {
    expiresIn: 60 * 60 * 24 * 7, // 7 days
    updateAge: 60 * 60 * 24, // refresh daily
  },
  advanced: {
    // Postgres generates the UUIDs (`uuid().primaryKey().defaultRandom()`),
    // not better-auth.
    database: { generateId: false },
  },
  plugins: [
    apiKey({
      apiKeyHeaders: "x-api-key",
      defaultPrefix: "hpc_dk_",
      requireName: true,
      // Lets `auth.api.getSession` resolve an x-api-key header into a Session,
      // so one middleware serves both cookie and key callers.
      enableSessionForAPIKeys: true,
      // Off by default; without it `createApiKey` throws "Metadata is
      // disabled." The mint stamps deviceId and householdId onto the key so a
      // credential can be traced back to the Mac it belongs to without a join
      // through `devices.api_key_id`.
      enableMetadata: true,
      // ⚠️ X2, PLACE 1 OF 4. DO NOT ENABLE.
      //
      // The plugin's default is 10 requests per 24h, and exhaustion throws an
      // APIError that is indistinguishable from a bad credential — it reads as
      // 401 unless `lib/auth-errors.ts` classifies it (measured on 1.4.19;
      // see that file). Composed with the agent's
      // `401 -> halt_sync_keep_enforcing`, an agent making 1,440 syncs a day
      // would halt permanently about ten minutes after enrolment while
      // reporting itself as "credential revoked" — and keep enforcing a policy
      // it can never update again. homecal hit this in production; it bricked
      // their Kindle display.
      //
      // Place 2 is `lib/device-keys.ts` (row level at mint), place 3 is
      // `lib/assert-x2.ts` (boot assertion), place 4 is B2 in
      // `auth.integration.test.ts`.
      rateLimit: { enabled: false },
    }),
  ],
});
