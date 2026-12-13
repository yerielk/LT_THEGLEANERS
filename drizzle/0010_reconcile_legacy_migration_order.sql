-- Custom SQL migration file, put your code below! --
-- Some databases applied the branch's former 0006 draft migration before main's 0006 and 0007.
-- Drizzle uses created_at ordering, so those earlier main migrations are skipped on that history.
-- Reconcile their schema here without dropping or rewriting existing data.
ALTER TABLE "works" ADD COLUMN IF NOT EXISTS "genres" jsonb;
--> statement-breakpoint
ALTER TABLE "exhibitions" ADD COLUMN IF NOT EXISTS "is_in_progress" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
DO $$ BEGIN
  CREATE TYPE "public"."work_request_status" AS ENUM('PENDING', 'ADDED', 'DECLINED');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "work_requests" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"medium" "medium" NOT NULL,
	"title" text NOT NULL,
	"creator" text,
	"release_year" integer,
	"note" text,
	"status" "work_request_status" DEFAULT 'PENDING' NOT NULL,
	"work_id" text,
	"reply" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"resolved_at" timestamp with time zone,
	"seen_at" timestamp with time zone
);
--> statement-breakpoint
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.work_requests'::regclass AND conname = 'work_requests_user_id_users_id_fk') THEN
    ALTER TABLE "work_requests" ADD CONSTRAINT "work_requests_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.work_requests'::regclass AND conname = 'work_requests_work_id_works_id_fk') THEN
    ALTER TABLE "work_requests" ADD CONSTRAINT "work_requests_work_id_works_id_fk" FOREIGN KEY ("work_id") REFERENCES "public"."works"("id") ON DELETE set null ON UPDATE no action;
  END IF;
END $$;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "work_requests_user_idx" ON "work_requests" USING btree ("user_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "work_requests_status_idx" ON "work_requests" USING btree ("status");
--> statement-breakpoint
ALTER TYPE "public"."tag_category" ADD VALUE IF NOT EXISTS 'SETTING';
--> statement-breakpoint
ALTER TYPE "public"."tag_category" ADD VALUE IF NOT EXISTS 'FORM';
