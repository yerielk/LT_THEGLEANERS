CREATE TYPE "public"."work_request_status" AS ENUM('PENDING', 'ADDED', 'DECLINED');--> statement-breakpoint
CREATE TABLE "work_requests" (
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
ALTER TABLE "work_requests" ADD CONSTRAINT "work_requests_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "work_requests" ADD CONSTRAINT "work_requests_work_id_works_id_fk" FOREIGN KEY ("work_id") REFERENCES "public"."works"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "work_requests_user_idx" ON "work_requests" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "work_requests_status_idx" ON "work_requests" USING btree ("status");