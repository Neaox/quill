-- The other names a document is known by (index version 4), weight A beside
-- the title. The generated vector is rebuilt to read them, which drops its
-- GIN index with it, so the index is made again. Existing rows have no
-- aliases until they are next published or reindexed.
ALTER TABLE "document_search" ADD COLUMN "aliases" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "document_search" DROP COLUMN "search_vector";--> statement-breakpoint
ALTER TABLE "document_search" ADD COLUMN "search_vector" "tsvector" GENERATED ALWAYS AS (setweight(to_tsvector('english', coalesce("title", '')), 'A') || setweight(to_tsvector('english', coalesce("aliases", '')), 'A') || setweight(to_tsvector('english', coalesce("headings", '')), 'B') || setweight(to_tsvector('english', coalesce("body", '')), 'C')) STORED;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "document_search_vector_idx" ON "document_search" USING gin ("search_vector");
