CREATE TABLE "reason_embeddings" (
	"id" text PRIMARY KEY NOT NULL,
	"work_id" text NOT NULL,
	"exhibition_id" text NOT NULL,
	"source" text NOT NULL,
	"source_id" text NOT NULL,
	"text" text NOT NULL,
	"text_hash" text NOT NULL,
	"model" text NOT NULL,
	"vector" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "recommendation_models" (
	"version" text PRIMARY KEY NOT NULL,
	"weights" jsonb NOT NULL,
	"metrics" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"sample_count" integer DEFAULT 0 NOT NULL,
	"active" boolean DEFAULT false NOT NULL,
	"note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "work_links" (
	"id" text PRIMARY KEY NOT NULL,
	"from_work_id" text NOT NULL,
	"to_work_id" text NOT NULL,
	"relation" text NOT NULL,
	"source" text NOT NULL,
	"source_property" text NOT NULL,
	"confidence" real NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "work_reason_vectors" (
	"work_id" text NOT NULL,
	"model" text NOT NULL,
	"vector" jsonb NOT NULL,
	"reason_count" integer NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "work_reason_vectors_work_id_model_pk" PRIMARY KEY("work_id","model")
);
--> statement-breakpoint
ALTER TABLE "works" ADD COLUMN "wikidata_id" text;--> statement-breakpoint
ALTER TABLE "works" ADD COLUMN "wikidata_matched_by" text;--> statement-breakpoint
ALTER TABLE "reason_embeddings" ADD CONSTRAINT "reason_embeddings_work_id_works_id_fk" FOREIGN KEY ("work_id") REFERENCES "public"."works"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reason_embeddings" ADD CONSTRAINT "reason_embeddings_exhibition_id_exhibitions_id_fk" FOREIGN KEY ("exhibition_id") REFERENCES "public"."exhibitions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "work_links" ADD CONSTRAINT "work_links_from_work_id_works_id_fk" FOREIGN KEY ("from_work_id") REFERENCES "public"."works"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "work_links" ADD CONSTRAINT "work_links_to_work_id_works_id_fk" FOREIGN KEY ("to_work_id") REFERENCES "public"."works"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "work_reason_vectors" ADD CONSTRAINT "work_reason_vectors_work_id_works_id_fk" FOREIGN KEY ("work_id") REFERENCES "public"."works"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "reason_embeddings_uq" ON "reason_embeddings" USING btree ("source_id","model");--> statement-breakpoint
CREATE INDEX "reason_embeddings_work_idx" ON "reason_embeddings" USING btree ("work_id");--> statement-breakpoint
CREATE UNIQUE INDEX "recommendation_models_active_uq" ON "recommendation_models" USING btree ("active") WHERE "recommendation_models"."active" = true;--> statement-breakpoint
CREATE UNIQUE INDEX "work_links_uq" ON "work_links" USING btree ("from_work_id","to_work_id","relation");--> statement-breakpoint
CREATE INDEX "work_links_from_idx" ON "work_links" USING btree ("from_work_id");--> statement-breakpoint
CREATE INDEX "work_links_to_idx" ON "work_links" USING btree ("to_work_id");--> statement-breakpoint
CREATE INDEX "works_wikidata_idx" ON "works" USING btree ("wikidata_id");