CREATE TABLE "glass_atlas"."chat_messages" (
	"id" serial PRIMARY KEY NOT NULL,
	"session_hash" text NOT NULL,
	"role" text NOT NULL,
	"content" text NOT NULL,
	"note_slug" text,
	"extras" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "chat_messages_session_hash_created_at_idx" ON "glass_atlas"."chat_messages" USING btree ("session_hash","created_at");--> statement-breakpoint
CREATE INDEX "chat_messages_created_at_idx" ON "glass_atlas"."chat_messages" USING btree ("created_at");