CREATE TABLE "glass_atlas"."chat_handoffs" (
	"id" serial PRIMARY KEY NOT NULL,
	"session_hash" text NOT NULL,
	"code_hash" text,
	"guide_session_hash" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "chat_handoffs_code_hash_unique" UNIQUE("code_hash"),
	CONSTRAINT "chat_handoffs_guide_session_hash_unique" UNIQUE("guide_session_hash")
);
