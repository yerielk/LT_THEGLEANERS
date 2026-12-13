ALTER TABLE "exhibitions" ADD COLUMN IF NOT EXISTS "is_in_progress" boolean DEFAULT false NOT NULL;
