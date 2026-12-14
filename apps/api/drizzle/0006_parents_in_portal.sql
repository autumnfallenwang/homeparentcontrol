ALTER TABLE "calendar_exceptions" DROP CONSTRAINT "calendar_exceptions_created_by_users_id_fk";
--> statement-breakpoint
ALTER TABLE "enrollments" DROP CONSTRAINT "enrollments_created_by_users_id_fk";
--> statement-breakpoint
ALTER TABLE "household_members" DROP CONSTRAINT "household_members_user_id_users_id_fk";
--> statement-breakpoint
ALTER TABLE "overrides" DROP CONSTRAINT "overrides_granted_by_users_id_fk";
--> statement-breakpoint
ALTER TABLE "overrides" DROP CONSTRAINT "overrides_revoked_by_users_id_fk";
--> statement-breakpoint
ALTER TABLE "policy_versions" DROP CONSTRAINT "policy_versions_published_by_users_id_fk";
--> statement-breakpoint
ALTER TABLE "tripwires" DROP CONSTRAINT "tripwires_acknowledged_by_users_id_fk";
