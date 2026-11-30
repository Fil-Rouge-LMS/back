-- Existing accounts only have a full name: the first word becomes the first
-- name and the rest the last name. Check these rows by hand after migrating.
ALTER TABLE "user" ADD COLUMN "first_name" text;--> statement-breakpoint
ALTER TABLE "user" ADD COLUMN "last_name" text;--> statement-breakpoint
UPDATE "user" SET
  "first_name" = split_part(btrim("name"), ' ', 1),
  "last_name" = btrim(substr(btrim("name"), length(split_part(btrim("name"), ' ', 1)) + 1));--> statement-breakpoint
ALTER TABLE "user" ALTER COLUMN "first_name" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "user" ALTER COLUMN "last_name" SET NOT NULL;
