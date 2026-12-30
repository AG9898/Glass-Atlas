# Glass Atlas — Architectural Decisions

Tracks open questions and resolved design decisions for Glass Atlas.

---

## Open Decisions

### OPEN-01 — Should the draft-review score ever gate publishing, and at what threshold?

**Raised:** 2026-06-08
**Question:** The `/write-post` draft-review scorer (`src/lib/server/ai/draft-review.ts`) produces a 0–100 voice/AI-tell score. Today it is **recorded and shown but never enforced** — no draft is blocked by a low score. Should a minimum score ever become a soft gate (warn-and-confirm) or hard gate (block save) once the scoring is calibrated against real published posts? If so, what threshold, and on which dimension(s)?
**Why deferred:** The scorer is new and uncalibrated. Thresholds set before we have a corpus of human-approved posts would be guesswork and would risk blocking good writing or rubber-stamping bad writing. We need real score distributions across genuinely-good and genuinely-AI-leaning drafts first.
**Resolution criteria:** Revisit after enough posts have gone through the flow to plot score distributions. Decide gate type (none / soft / hard), threshold value(s), and which dimensions count.
**Affects:** `src/lib/server/ai/draft-review.ts`, `.claude/skills/write-post/SKILL.md`, docs/CONVENTIONS.md, docs/VOICE.md

---

## Resolved Decisions

### RESOLVED-37 — The Chat Knows the Portfolio, and Runs Its Guide

**Resolved:** 2026-12-24 (was OPEN-02)
**Decision:** Glass Atlas stays a blog. Its chat may also answer questions about the author's work and resume, from a content file that the portfolio publishes, and then offers to continue on adenguo.com with the conversation kept. The same server answers for the assistant on adenguo.com through a separate API, [GUIDE_API.md](GUIDE_API.md).

- Notes stay the source for what the author thinks. The content file is the source for what the author has built and where they have worked. An answer never mixes in general knowledge.
- Project pages, project lists and a resume page still don't belong on this site.
- A conversation moves by a one-time code after the `#` of the link, which no server gets to see, and is copied rather than shared.
- Code decides which of the two answers, before the model is asked. In doubt, the notes do.
- Both sites share the limit of 50 messages a day once a conversation has been handed over.
- **2026-12-30:** the same works the other way. A conversation from the portfolio is added to the one a visitor has here, by a code of its own kind, and a new session made from it uses the same limit. The portfolio's Glass Atlas window is for reading: a question asked there opens the full chat in a new tab.

**Why:** Visitors ask the chat about the author's work, and the portfolio is the better place to show it. One backend means one model key and one limit. A code in the link works in Safari, which blocks cookies between two sites.
**Alternatives rejected:** A second chat backend in the portfolio; a cookie shared by both sites; the conversation itself in the address; searching the content file with embeddings, which would add a request to every question for a file that is small enough to choose from directly.
**Affects:** docs/GUIDE_API.md, docs/PRD.md, docs/ARCHITECTURE.md, docs/ENV_VARS.md, `src/routes/api/guide/**`, `src/routes/api/chat/**`, `src/lib/server/personality.ts`, the portfolio repository. Amends RESOLVED-03 for the chat only.

### RESOLVED-36 — Nemotron 3.5 Super Answers When Ultra Can't

**Resolved:** 2026-12-24
**Decision:** The chat asks Nemotron 3 Ultra first, then Nemotron 3.5 Super (`nvidia/nemotron-3.5-super-vl:free`), then `openrouter/free`. All are free. A model with another one behind it has 12 seconds for its first text, the last one 30. A model that failed is left out for five minutes. This replaces the single fallback of RESOLVED-32 and the 30 seconds for each model of RESOLVED-35.
**Why:** On 2026-12-24 Ultra was gone (`404`), and the free router took 27 seconds for one answer and gave none to the next. Super answered 16 of the 17 questions sent to it through the site that day, nearly always with its first word within 3 seconds.
**Consequences:** On a slow day Ultra loses answers that would have begun after 12 seconds: on 2026-12-23 that was 7 of the 16 that began at all. Super answers those much sooner, but copies more wording, often puts links after a sentence, and sometimes picks a reading path where a map fits. One round of prompt changes against that didn't help and was taken back. The block of a small model may lack its last bracket, so that alone is now repaired.
**Alternatives rejected:** Super first, because Ultra follows the instructions better when it is there. Gemma was rate-limited, and Nemotron 3.5 Lightning wrote nothing in 150 seconds.
**Affects:** `src/lib/server/ai/openrouter.ts`, `src/lib/server/chat-components.ts`, docs/ARCHITECTURE.md, docs/ENV_VARS.md

### RESOLVED-35 — The Chat Model Answers Without Thinking First

**Resolved:** 2026-12-23
**Decision:** Requests to Nemotron 3 Ultra turn its hidden thinking off. The limits of 30 seconds for the first text and 60 for both models stay.
**Why:** The model thinks at its highest effort by default. The site's real prompt was sent five times in turn, for "I'm new to working with coding agents. Where should I start?":

| Thinking | First hidden text | First readable text | Finished |
|---|---|---|---|
| Off | none | 4.4 s | 95.6 s |
| Off | none | 8.4 s | 50.9 s |
| Default (high) | 37.0 s | none after 150 s | stopped at 150 s |
| Default (high) | 68.0 s | none after 150 s | stopped at 150 s |
| Medium | 41.8 s | 121.0 s | stopped at 150 s |

The free service was slow that evening, at about 7 tokens a second. On a fast day the default took 2.5 to 17.8 seconds, so thinking is what makes a slow day unusable.
**Consequences:** Without thinking, the model misses rules that it read long before the question, so a short reminder now ends the message. It doesn't cure a slow day: some questions still passed 30 seconds and went to the fallback. On 2026-12-24 the model was gone altogether for at least the time of testing, so a `404` now goes to the fallback too.
**Alternatives rejected:** Medium effort was still four times over the limit. A shorter first limit would have thrown away answers that began after 21 to 29 seconds. Sending the setting to the fallback router too was rejected because OpenRouter refuses it for models that must think.
**Affects:** `src/lib/server/ai/openrouter.ts`, `src/lib/server/personality.ts`, docs/ARCHITECTURE.md, docs/CONVENTIONS.md

### RESOLVED-34 — Graphite Chat Pane in Dark Mode

**Resolved:** 2026-12-23
**Decision:** In dark mode the chat pane is graphite, a little lighter than the page, and only its question box is light. Light mode doesn't change. This replaces the "always-inverted chat pane" of RESOLVED-29.
**Why:** Aden found the light pane far too bright against the dark page, and picked this from several versions.
**Consequence:** Text on the pane is light in both themes, so the topic colours for answer components have to stay dark enough where two of them overlap. The mock-up in `reference/UI/redesign-2026-12/combined/` still shows the light pane.
**Affects:** `src/app.css`, docs/styleguide.md, docs/PRD.md

### RESOLVED-33 — One Page for Notes, One for the Full Chat; Node View Retired

**Resolved:** 2026-12-22
**Decision:** `/` stays home with the chat embedded, `/home` redirects to it, and `/ask` is the full-page chat. Notes gets a List / Map switch and `/node-view` redirects to the map. Similarity-based relationships move to a labelled Similar notes list on each note page. The D3 graphs and `GET /api/note-graph` are removed.
**Why:** The dot graph showed that notes were related but not how, and it looked like a different site. The map uses the same panes as everything else and shows the actual linking words. The author asked for Node view to be kept only if it could blend into the new design.
**Alternatives rejected:** Restyling the force graph was rejected because dots and lines have no place in a design made of panes. Mapping every note at once was rejected because it gets harder to read with each new note.
**Affects:** docs/PRD.md, docs/ARCHITECTURE.md, docs/styleguide.md, `src/routes/**`, graph components. Replaces the Node view parts of RESOLVED-24.

### RESOLVED-32 — Fifty Messages a Day, Nemotron 3 Ultra

**Resolved:** 2026-12-22
**Decision:** Raise the limit to 50 messages per anonymous session in 24 hours, with no hourly limit. Nemotron 3 Ultra (free) stays the primary chat model, with the free router as fallback.
**Why:** The models are free, so ten an hour was stricter than needed and cut real conversations short. In a four-question test on 2026-12-22 Nemotron gave a sensible answer and component choice each time, in 7–12 seconds, while the Gemma model set in production was rate-limited on all eight requests.
**Consequences:** OpenRouter also caps free requests for the whole account (50 a day, or 1,000 once $10 of credit has ever been bought). On the lower cap one busy visitor could use up everyone's day, so the author should add the credit before launch. Production's `OPENROUTER_MODEL` override must be removed or changed. One visitor message must cost one model request.
**Affects:** docs/PRD.md, docs/ENV_VARS.md, `.env.example`, `src/routes/api/chat/+server.ts`. Updates the numbers in RESOLVED-17.

### RESOLVED-31 — Answer Components Chosen by the Model, Filled In by the Site

**Resolved:** 2026-12-22
**Decision:** An answer may include one of six preset components or none. The model names the component and refers to notes and passages by id at the end of its normal streamed reply. The server checks it and fills in every quote, title, date and link from the database. An invalid component is dropped and the text is kept.
**Why:** The author wants the chat to assemble interface pieces, not only text. Presets keep the design consistent, and ids make a made-up quote impossible.
**Alternatives rejected:** Letting the model write markup was rejected as unsafe and inconsistent. A separate request to choose the component was rejected because it doubles the use of a shared daily cap. Returning the whole answer as structured data was rejected because nothing could be shown until it finished.
**Affects:** docs/ARCHITECTURE.md, docs/CONVENTIONS.md, `src/lib/server/chat-components.ts`, `src/lib/server/personality.ts`, chat components. The verbatim quote in a component is allowed; the paraphrase rule in RESOLVED-25 still applies to the model's own text.

### RESOLVED-30 — Conversations Saved for 24 Hours

**Resolved:** 2026-12-22
**Decision:** Save each visitor's messages on the server against the hash of their anonymous session cookie, and delete each one 24 hours after it was sent. Send the model a moving window of recent messages. Tell visitors on the Ask page.
**Why:** The chat forgot everything between questions, so follow-ups failed and nothing could carry from page to page. Server storage also makes the later handoff to the portfolio site possible.
**Alternatives rejected:** Browser-only storage was rejected because the server would have to trust history sent by the client. Keeping conversations longer was rejected because the site promises to hold no personal data and visitors may type some. Sending the full conversation to the model was rejected for cost and focus.
**Affects:** docs/PRD.md, docs/ARCHITECTURE.md, `src/lib/server/db/schema.ts`, `src/routes/api/chat/+server.ts`

### RESOLVED-29 — Glass-Pane Redesign (Graphite), Replacing Soft Editorial Brutalism

**Resolved:** 2026-12-22
**Decision:** Adopt the design in `reference/UI/redesign-2026-12/combined/`: flat tinted panes for notes, overlaps that mean links, an always-inverted chat pane, Wittgenstein and Radio Canada Big as the two voices, and graphite as the one dark colour. Remove the splash, page wipe, smooth scrolling and wave grid in favour of three small animations that explain something. Admin takes the tokens and fonts only.
**Why:** The author chose it from several directions and asked for clean rectangular panes with the chat as the special part of the site. The 1.5-second loading screen existed only so the wave animation would not flash past (author request, 2026-07-06); without that animation it has no purpose.
**Alternatives rejected:** Midnight, plum and green dark colours were rejected by the author in favour of graphite. Redesigning admin at the same time was rejected to keep the scope on what visitors see.
**Affects:** docs/styleguide.md (rewritten), docs/MOTION.md (the motion guide; it was docs/GSAP.md until 2026-12-23, when the `gsap` package was removed), docs/PRD.md, docs/CONVENTIONS.md, docs/TESTING.md, all public components

### RESOLVED-28 — Corpus Index Steer on the Low-Confidence Chat Path

**Resolved:** 2026-09-18
**Decision:** When retrieval fails the confidence gate, show the model a metadata index of the published notes (title, slug, category, tags, takeaway, date) and have it compose a steer, replacing the fixed `"I don't have a note on that yet."` string. Four scoping choices: (1) the index is added on the **low tier only** — high and borderline paths are untouched; (2) the model may **name and characterize notes but never answer the asked question from a takeaway**, and must say so plainly and stop when nothing is plausibly adjacent rather than reciting the corpus; (3) notes are linked with inline `[[slug|Title]]` wiki-links and the path emits **no** `sources` SSE event; (4) the LLM composes the steer, with a deterministic index-derived response served on failure, empty output, or an in-band provider error.
**Why:** The fixed string is identical whether the corpus is genuinely silent on a topic or whether embedding search simply missed a note that plainly covers it, so a reader gets a dead end and no way to discover what exists. At the current corpus size the full index is ~580 tokens, cheap enough to show the model the whole table of contents and let it pick the most useful redirect. This supersedes the "Follow-on (not implemented)" note on RESOLVED-27.
**What is being traded away:** RESOLVED-21 and the earlier confidence-gate work made this path structurally safe — no LLM call meant fabrication was impossible. That property is deliberately given up. The replacement guarantee is narrower and rests on two things rather than on structure: the index carries no evidence to fabricate from (metadata only, no bodies or chunk prose), and the prompt forbids answering from it. Any future change that puts evidence-like text into this block reopens this decision.
**Alternatives rejected:** An always-on index in every prompt was rejected because it changes grounding conditions on paths that currently work, to fix a problem only the low tier has. Extending it to the borderline path was rejected for the same reason. Allowing a hedged one-line answer from a takeaway was rejected because a summary used to answer a question is evidence regardless of hedging, and it would overstate coverage. Two-step re-retrieval (model picks a slug, server fetches that note's chunks, model answers grounded) was rejected for now as the most useful but most expensive option: it adds an LLM round-trip to the slowest path on a provider documented as intermittently failing (RESOLVED-25, `CHAT-08A`) — it remains the natural upgrade if the steer proves valuable. A `sources` popup on this path was rejected because it would redefine source metadata from "notes this answer was grounded in" to "notes that were nearby".
**Affects:** `src/lib/server/chat.ts`, `src/routes/api/chat/+server.ts`, `docs/PRD.md`, `docs/ARCHITECTURE.md`, `docs/CONVENTIONS.md`, `docs/TESTING.md`
**Assumptions recorded:** The index is not filtered by semantic-index freshness, consistent with the catalog lane — so the steer can point at a note that a follow-up question cannot yet answer about, if that note is mid-reindex. The index includes category and tags, since topical surface is what makes a steer accurate, at roughly 15% more block size.
**Implemented (2026-12-22, `CHAT-09F`):** Until then the site still sent the fixed string. Settled while building it:
- **Conversation:** the model gets the visitor's earlier questions but not earlier answers, which hold evidence-like text. The open note isn't named either.
- **Failures:** the fixed reply replaces anything that ends before its first word. After that a reply can't be replaced, so one that breaks off is shown as it is and not saved.
- **Links:** checked on the server while streaming. Since `CHAT-09E` this covers every answer the model writes.
- **Fixed reply:** picks notes by whole tags, not by titles or takeaways, whose everyday words matched the wrong notes.
- **Index size:** seven notes are about 730 tokens.
- **Small talk:** matched as whole phrases, because parts of longer questions got a canned reply. "What is this site about?" now reaches the catalog lane, as RESOLVED-27 intended.

### RESOLVED-27 — Chat Catalog Lane for Collection-Level Questions

**Resolved:** 2026-09-18
**Decision:** Answer questions about the note *collection* (most recent note, how many notes, what topics are covered) through a dedicated metadata lane in `POST /api/chat`, placed after the social-intent lane and before retrieval. The lane matches a conservative phrase allowlist (`detectCatalogIntent`), reads published-note metadata via `listPublishedNoteCatalog()` — slug, title, takeaway, category, publication date, never body or embedding — and passes that index block to the LLM with a per-intent instruction so the reply explains the notes conversationally instead of printing titles. `buildCatalogFallbackResponse()` serves a deterministic factual answer if the LLM call fails. The lane emits source metadata but records no citations, and is not filtered by semantic-index freshness.
**Why:** These questions were structurally unanswerable, not merely poorly retrieved. Publication order and corpus size live in table columns, not in chunk prose, so semantic search embeds them to noise and lexical search finds no title/tag/category match; both branches miss and the confidence gate returns "I don't have a note on that yet" for a fact one indexed query away. Verified live before the fix: "What is the most recent note that the author wrote about?" returned the no-coverage fallback. No amount of additional reading or context would fix this, because the ordering fact is not in the text being read.
**Alternatives rejected:** A deterministic template as the primary response was rejected because it answers with a title and hands the reader off rather than telling them what the note says; it is kept only as an outage safety net. Giving the model a `search_notes` tool and letting it loop was rejected on three grounds: it adds round-trips to a path that is already the worst experience, it breaks the "always stream, never buffer" contract (no token can ship until the tool loop resolves), and free-model tool-calling reliability is worse than plain completion on a provider already documented as intermittently failing. Filtering the lane by semantic-index freshness (as chat retrieval does per RESOLVED-25/`CHAT-07B`) was rejected because that filter exists to keep stale *chunk vectors* out of grounded answers; this lane reads live table columns and carries no chunk prose, so applying it would make the chat misreport what is published during a reindex.
**Affects:** `src/lib/server/chat.ts`, `src/lib/server/db/notes.ts`, `src/routes/api/chat/+server.ts`, `docs/ARCHITECTURE.md`, `docs/CONVENTIONS.md`, `docs/TESTING.md`
**Follow-on (not implemented):** An always-on corpus index block in every prompt — the same metadata, carried on the normal retrieval path so that ordinary retrieval misses can still name adjacent notes. At the current corpus size the full index is ~580 tokens, so it is affordable, but it changes grounding behavior on every request (the model could synthesize from a one-line takeaway and overstate coverage) and therefore needs its own task and its own decision.

### RESOLVED-26 — Canonical Production Domain (`glassatlas.dev`)

**Resolved:** 2026-09-18
**Decision:** Use `https://glassatlas.dev` as the only canonical production origin. Attach both the apex and `www` hostnames to the Railway service, permanently redirect `www` to the apex in the first server hook, and retain `glass-atlas-production.up.railway.app` as a non-canonical rollback/diagnostic path. Set Railway's `PUBLIC_SITE_URL` to the apex origin, keep `AUTH_URL` unset per RESOLVED-20, allow the exact apex callback in the production GitHub OAuth app, and include the apex origin in Railway Bucket CORS.
**Why:** A single canonical origin prevents split SEO signals and avoids host-specific OAuth/session ambiguity, while retaining the Railway-provided hostname gives operations a safe fallback during DNS or certificate incidents. The apex is shorter and was selected explicitly as the public hostname.
**Alternatives rejected:** Making `www` canonical was rejected in favor of the shorter apex. Serving both hosts without a redirect was rejected because it would duplicate public URLs and split cookies and canonical signals. Redirecting the Railway-provided hostname was rejected so it remains useful during domain incidents.
**Affects:** Railway custom domains and `PUBLIC_SITE_URL`, Railway Bucket CORS, GitHub OAuth app settings, `src/hooks.server.ts`, `.env.example`, `docs/ARCHITECTURE.md`, `docs/ENV_VARS.md`, `docs/CONVENTIONS.md`, `docs/TESTING.md`

### RESOLVED-25 — Chat Response Quality and Model Fallback Refresh

**Resolved:** 2026-07-07
**Decision:** Tune chat for conversational synthesis over excerpt repetition while preserving strict grounding. Retrieved chunks remain the only factual source, but the prompt should explicitly tell the model to paraphrase, connect evidence, and be more talkative/verbose when the retrieved notes support a fuller answer; verbatim quotation should be reserved for quote-seeking user requests. Retrieval should exclude stale/pending/failed semantic indexes from answer context, strengthen lexical/topic support for natural-language questions, and avoid showing irrelevant nearest-neighbor notes in low-confidence fallback copy. Switch the primary chat model to `nvidia/nemotron-3-ultra-550b-a55b:free` and add `openrouter/free` as a last-resort fallback for provider rate limits/outages. The fallback may emit reasoning fields; the app consumes visible `delta.content` only and ignores reasoning tokens.
**Why:** The July 2026 chat audit found direct-topic vector retrieval generally mapped well, but natural full-question lexical support was weak, some published index state was stale/pending, low-confidence fallback could surface odd related links, and the current default model (`google/gemma-4-31b-it:free`) was returning upstream `429`. Raw `Excerpt:` prompt context also leaves room for the model to answer by repeating the note rather than speaking conversationally.
**Alternatives rejected:** Keeping the current default model without fallback was rejected because free-provider availability is unstable. Using `openrouter/free` as the primary model was rejected because it may route to reasoning-heavy providers with delayed visible content. Allowing low-confidence related links for any nearest-neighbor result was rejected because it can reduce trust on unrelated questions. Forcing terse answers was rejected because the desired assistant should feel more conversational when the retrieved notes have enough evidence.
**Affects:** docs/PRD.md, docs/ARCHITECTURE.md, docs/CONVENTIONS.md, docs/ENV_VARS.md, docs/TESTING.md, `src/lib/server/ai/openrouter.ts`, `src/lib/server/personality.ts`, `src/lib/server/chat.ts`, `src/routes/api/chat/+server.ts`, `src/lib/utils/chat-format.ts`, `src/lib/components/Chat.svelte`
**Implementation status (2026-07-07):** `CHAT-07A` implemented the model switch and OpenRouter fallback adapter; `CHAT-07B`/`CHAT-07C` tightened retrieval/index readiness; `CHAT-07D` tuned synthesis prompt wording and low-confidence fallback behavior. Remaining chat-quality refinements, if any, should preserve the same split: high/borderline paths may cite citable evidence, while low-confidence fallback omits nearest-neighbor source/related links entirely.
**Audit outcome (2026-07-07, `CHAT-07E` via `npm run chat:audit`):** Retrieval, confidence tiers, and fallback behavior all verified correct — direct questions tiered high (best distances 0.33–0.42) with accurate cited/source slugs, adjacent questions tiered borderline (0.54–0.55) and the answer explicitly flagged limited coverage, and all unrelated questions tiered low (0.90–0.92) with the deterministic fallback and **no** sources event. Both configured models probed available. Two gaps remain, recorded as `CHAT-08A`/`CHAT-08B` instead of fixed in the audit: (1) `nvidia/nemotron-3-ultra-550b-a55b:free` intermittently (3 of 7 citable questions, plus one >60s stall) returns HTTP 200 with a single in-band SSE `error` event (`502 ResourceExhausted`, `provider_unavailable`) and zero content — the adapter treats 200 as success, so the fallback model never engages and the client renders an empty answer bubble that still carries a Sources control; (2) quote-copy runs of 31 and 18 shared words were observed despite the `CHAT-07D` paraphrase instruction.
**`CHAT-08A` fix (2026-07-07):** `src/lib/server/ai/openrouter.ts` no longer treats an HTTP 200 response as automatically successful. Before returning a stream to the caller, it now reads the primary model's SSE body itself: an in-band `{ "error": ... }` event, a stream that completes with zero visible `delta.content`, or a stream that stalls past a new 15s inactivity timeout (`DEFAULT_OPENROUTER_STREAM_STALL_TIMEOUT_MS`) all trigger the existing single fallback-model retry, exactly like the pre-existing HTTP-level retry conditions (rate limit/provider failure/timeout). Once at least one visible content chunk has been forwarded to the client, the same failure modes instead close the stream gracefully with `[DONE]` and log the detail — a retry at that point would duplicate or garble an answer already in flight. If both models fail, the adapter logs combined provider detail and throws, so `POST /api/chat`'s existing catch returns its `503` JSON error rather than an empty `200` SSE stream with a sources event. `src/routes/api/chat/+server.ts` needed no code changes — its existing error handling already satisfied this contract once the adapter stopped silently swallowing in-band failures.
**`CHAT-08B` fix (2026-07-07):** The prior `CHAT-07D` instruction ("treat retrieved excerpts as evidence to paraphrase, not prose to copy") was directionally correct but not concrete enough — the model still lifted long contiguous spans on strong-match sources. `src/lib/server/personality.ts` adds an explicit, numeric ceiling: "Never carry over more than about 8 consecutive words from any excerpt... a strong, highly relevant source is a reason to use the idea, not a license to quote its wording" — a quantitative rule a model can follow more reliably than a qualitative one, set below the audit's 12-word flag threshold with margin. `src/lib/server/chat.ts`'s per-chunk context label was also strengthened from `Evidence to paraphrase:` to `Evidence to paraphrase (rewrite in your own words, do not copy wording):` so the reminder sits immediately next to the excerpt text itself, not only in the system prompt. Retrieval, confidence gating, and low-confidence fallback logic were untouched. A post-fix `npm run chat:audit` sweep against the same 10-question set showed zero quote-copy flags: the previously-flagged `the-inspiration` (direct, high-tier) question dropped from a 31-word shared run to 7 words, and every other citable answer measured 0–8 words, all below the 12-word flag threshold.

### RESOLVED-24 — Reader Trust and Navigation Polish Scope

**Resolved:** 2026-06-29
**Decision:** Add a reader trust/navigation polish phase focused on recruiter/developer evaluation. The homepage remains chat-first and automatically populated. Chat assistant messages with retrieved sources should expose a subtle source button that opens a popup with note titles and brief snippets from the retrieval context; source links navigate to the relevant note, and confidence/coverage language stays subtle. Note detail pages should prioritize semantic related notes plus explicit backlinks/outlinks, while keeping the graph small but more fluid/polished. Admin quality checks live inside editor pages and are warning-only for stale embeddings, missing takeaways, no internal links, and weak titles. Add a `/how-it-works` page that is both reader-friendly and technical-colophon style, includes stack/architecture, and does not include chat privacy/rate-limit details. Technical block polish should add Mermaid rendering plus richer code controls using the blueprint panel recipe.
**Why:** The core blog/RAG/admin system exists; the next leverage point is making the author's thinking easier to inspect and trust. Source transparency and reader paths help visitors move from one answer or note into the underlying work. Warning-only admin checks improve publishing quality without turning the editor into a gatekeeper.
**Alternatives rejected:** Topic/tag/series landing pages were rejected for now because the published corpus is not large enough to support curated entry points. Open Graph image generation was deferred because it needs a separate visual/product planning pass. Publish-blocking quality checks were rejected; warnings are enough for a single-author workflow.
**Affects:** docs/PRD.md, docs/ARCHITECTURE.md, docs/CONVENTIONS.md, docs/styleguide.md, docs/TESTING.md, future `CHAT`, `PUBLIC`, `ADMIN`, and `POLISH` workboard tasks
**Implementation status (2026-06-29):** Decision accepted and documented; implementation tasks to be drafted.

### RESOLVED-23 — Agent-Assisted Note Authoring (`/write-post`, Draft-Only, Interview-Grounded, Non-Blocking Score)

**Resolved:** 2026-06-08
**Decision:** Add an inline `/write-post` skill that lets the author direct an agent to write a full note in the canonical blog voice and persist it. The flow is: load `docs/VOICE.md` + category list + existing note slugs, run an **extensive interview** (structured `AskUserQuestion` batches + free-form follow-ups), draft the post in voice, run a **non-blocking** voice/AI-tell review score, then write the note via a local node script (`scripts/create-note.js`) that calls `createNote()` + `reindexNoteAfterSave()`. Persisted notes are **always `status: 'draft'`** — the script hard-forces it; nothing in this path can publish. The author reviews and publishes in the existing `/admin` editor. Grounding rule: the factual spine comes from the interview (plus existing notes); the agent **may** add outside knowledge but must **flag every such passage in the terminal report** for verification — flags are terminal-only and are never written into the note body. Relational links are author-directed: the agent emits `[[slug]]` only for slugs that already exist (auto-synced into `note_links` by `createNote`), and reports any named targets that don't yet exist. Embedding + chunking happen for free via the existing `reindexNoteAfterSave()` pipeline. A new draft-review module (`src/lib/server/ai/draft-review.ts`), **separate** from the in-editor critique (`ai/review.ts`), produces a calibratable 0–100 score that is recorded/shown but enforced by nothing for now (see OPEN-01).
**Why:** The author wants to maximize output without losing their voice or the grounding guarantees the rest of the system depends on. Draft-only keeps publishing a deliberate human act and makes the whole authoring lane non-destructive. Interview-grounding with flagged outside knowledge is the strongest practical defense against AI-slop and fabricated personal anecdotes while still letting the agent fill in real technical context. Reusing `createNote`/`reindexNoteAfterSave` means embeddings, chunks, and the wiki-link graph stay identical to hand-authored notes with zero new pipeline. A dedicated voice spec and scorer keep "the voice" in one auditable place rather than buried in a prompt.
**Alternatives rejected:** Writing through the admin HTTP form/action was rejected because it needs an authenticated browser session and adds no value over a local script for a single author. Letting the agent publish directly was rejected as too easy to misfire on an irreversible, outward-facing action. Letting the agent research freely / weave outside knowledge silently was rejected as the highest fabrication-risk option. Extending the existing `ai/review.ts` critique was rejected in favor of a separate `draft-review.ts` so the authoring scorer can be tuned and (eventually) gated independently of the editor critique. Enforcing a score threshold now was deferred to OPEN-01 because the scorer is uncalibrated. Keeping the voice spec only in code or only in the skill prompt was rejected in favor of `docs/VOICE.md` as a human-editable single source.
**Affects:** docs/VOICE.md (new), docs/INDEX.md, docs/ARCHITECTURE.md, docs/CONVENTIONS.md, docs/ENV_VARS.md, docs/PRD.md, docs/TESTING.md, CLAUDE.md, `.claude/skills/write-post/SKILL.md` (new), `src/lib/server/ai/draft-review.ts` (new), `scripts/create-note.js` (new)
**Implementation status (2026-06-08):** Decision accepted and documented; implementation queued as the `AUTHOR` workboard group. No code shipped yet.

---

### RESOLVED-22 — Fail-Soft Reindexing Preserves Previous Embeddings

**Resolved:** 2026-05-04
**Decision:** Admin note saves should preserve the previous note-level and chunk-level embeddings when a fresh embedding run fails. New vectors replace old vectors only after generation succeeds. The admin experience should expose stale-index state so the author can see when saved note content is newer than the semantic index.
**Why:** The author workflow should not lose edits because an embedding provider is temporarily unavailable, but silent stale vectors make chat behavior hard to reason about. Keeping old vectors preserves the last known good retrieval state, while admin-visible status makes the mismatch actionable.
**Alternatives rejected:** Wiping the note-level embedding to `null` on failure was rejected because it removes a useful previous index. Blocking save/publish on embedding failure was rejected because it makes writing depend too tightly on external AI availability. Server-only logs were rejected as insufficient for a single-author admin workflow.
**Affects:** docs/ARCHITECTURE.md, docs/CONVENTIONS.md, docs/TESTING.md, admin embedding workflow tasks
**Implementation status (2026-05-04):** Implemented. Admin note create/save/publish now call `reindexNoteAfterSave()`, which preserves previous note-level and chunk-level vectors unless the fresh note embedding and every chunk embedding are generated successfully. Notes now record `semantic_index_status`, `semantic_index_error`, `semantic_indexed_at`, and `semantic_index_source_updated_at` so admin surfaces can distinguish current, failed, and stale semantic indexes.

### RESOLVED-21 — Chat Confidence Tiers and Playful Grounded Voice

**Resolved:** 2026-05-04
**Decision:** Chat retrieval should use numeric confidence tiers derived primarily from semantic chunk cosine distance, with lexical matches as supporting evidence. High-confidence retrieval proceeds to the normal LLM answer path. Borderline retrieval still calls the LLM, but with explicit limited-coverage instructions so the assistant can discuss related note material without pretending the exact answer is documented. Low-confidence retrieval skips the LLM and returns the deterministic insufficient-coverage SSE fallback. The assistant voice should remain first-person and grounded, but lean more relaxed, informal, friendly, and lightly playful than the current rigid knowledge-base tone.
**Why:** The embedding model separates relevant and irrelevant chunks well enough to support a cutoff, but with a small corpus the nearest neighbor for an unrelated question is still a published chunk. Tiered gating preserves trust while letting borderline evidence produce a more natural human response than a canned fallback. The voice change better matches the site's personal editorial premise without weakening the grounding boundary.
**Alternatives rejected:** Treating any non-empty retrieval as sufficient was rejected because unrelated questions can reach the LLM. A hard cutoff for all borderline cases was rejected because it can feel too brittle and wastes useful adjacent note context. General-purpose personality role-play was rejected because the assistant must stay a guide to published notes, not an unconstrained character.
**Affects:** docs/PRD.md, docs/ARCHITECTURE.md, docs/CONVENTIONS.md, docs/TESTING.md, chat confidence/personality implementation tasks
**Implementation status (2026-05-04):** Partially implemented. `CHAT-04G` ships centralized semantic-distance confidence tiers and exposes high/borderline/low metadata from `assembleContext()`. High and borderline evidence can still reach the LLM, while low-confidence or empty retrieval returns the deterministic fallback without an LLM call. The stricter limited-coverage prompt path and more playful grounded voice remain planned for `CHAT-04H`.

### RESOLVED-20 — Production Auth Routing Failure (`UnknownAction`) Root Cause and Fix

**Resolved:** 2026-05-01
**Decision:** Reserve `/auth/*` exclusively for Auth.js action endpoints and host custom sign-in UI outside that prefix (`/signin`), configured via `pages.signIn`. Keep provider initiation delegated to the Auth.js `signIn` action from `/signin`, now with immediate client-side auto-submit for direct GitHub redirect UX while retaining a manual fallback button. Also remove `AUTH_URL` from Railway for this `@auth/sveltekit@1.0.0` setup to avoid redundant base-path warnings and ambiguous action URL construction.
**Why:** Production login failed with `error=Configuration` and deploy logs showed `UnknownAction: Unsupported action` plus `env-url-basepath-redundant`. Root cause was twofold: (1) custom route collision (`/auth/signin` page under the same prefix Auth.js intercepts for actions), which made SvelteKit client data requests like `/auth/signin/__data.json` hit Auth.js and parse as unsupported sign-in action variants; (2) `AUTH_URL` remained set in Railway, producing redundant base-path warnings and increasing auth-route ambiguity during troubleshooting. After stabilizing route ownership, `/signin` auto-submit was added to preserve a direct-to-provider experience without reintroducing `/auth/*` collisions.
**Alternatives rejected:** Keeping custom UI under `/auth/signin` and attempting to special-case requests in hooks was rejected as brittle and contrary to Auth.js route ownership. Renaming environment keys (for example changing `AUTH_GITHUB_ID`) was rejected because provider env key names were not the failure mode.
**Affects:** `src/auth.ts` (`pages.signIn`), `src/hooks.server.ts` (admin redirect target), `src/routes/signin/*` (custom sign-in UI/action + auto-submit guard), `src/lib/components/Nav.svelte` (login link), Railway production variables (`AUTH_URL` removed), docs/ARCHITECTURE.md, docs/CONVENTIONS.md, docs/TESTING.md, AGENTS.md discoveries

### RESOLVED-19 — Inline Body Media Strategy (Markdown Token + Shared Renderer Pass)

**Resolved:** 2026-05-01
**Decision:** Keep the note body markdown-first and add inline media embeds via a structured token format: `{{media ...}}`. Transform these tokens with a shared remark pass (`remarkInlineMediaEmbeds`) in both admin live preview and the public note renderer. Reuse the existing admin media upload endpoint to insert embed snippets into note `body`.
**Why:** This preserves the existing raw-markdown authoring model while enabling inline image/MP4 placement with high preview/public parity. It avoids introducing a block-composer data model or storing layout JSON while still supporting practical editorial control in a single-column article flow.
**Alternatives rejected:** Full block-composer UI was rejected as disproportionate complexity for current scope. Raw HTML embeds in author markdown were rejected for lower safety/predictability and weaker renderer consistency.
**Affects:** docs/PRD.md, docs/ARCHITECTURE.md, docs/CONVENTIONS.md, docs/TESTING.md, `src/lib/utils/inline-media.ts`, `src/lib/utils/markdown-preview.ts`, `src/lib/server/markdown.ts`, admin note forms

### RESOLVED-18 — Chat Retrieval Orchestration (Always-On Light Hybrid + Confidence-Gated Fallback)

**Resolved:** 2026-04-30
**Decision:** For chat retrieval, use an always-on light hybrid strategy: run semantic retrieval (chunk similarity once chunk model ships) and topic/lexical retrieval in parallel, fuse/rerank a small candidate set server-side, and only answer directly when confidence is sufficient. The original fallback design allowed related-topic note links for low-confidence results rather than speculation; current behavior supersedes that link portion below.
**Why:** Chunked semantic retrieval improves granularity but can still surface near-neighbor context that is semantically adjacent yet not answer-complete. Always-on hybrid retrieval improves precision/recall balance and reduces wrong-but-confident responses. Confidence gating preserves trust by preferring transparent fallback over speculative completion.
**Alternatives rejected:** Fallback-only lexical/topic retrieval was rejected because it still allows borderline semantic misses to be answered too confidently before fallback logic runs. Pure vector-only retrieval was rejected for insufficient precision on topic-framed questions. LLM-driven DB/tool queries were rejected for higher latency variance, weaker determinism, and unnecessary complexity at this scale.
**Affects:** docs/PRD.md, docs/ARCHITECTURE.md, docs/CONVENTIONS.md, docs/TESTING.md, docs/workboard.json (CHAT retrieval tasks)
**Implementation status (2026-07-07):** Superseded in part by RESOLVED-25 and `CHAT-07D`: low-confidence fallback still avoids speculation and skips the LLM, but it no longer presents related-topic note links because those can be irrelevant nearest-neighbor matches. High and borderline citable paths remain responsible for source/related-note links.

### RESOLVED-17 — Chat Quota Identity Strategy (Anonymous Cookie Session, DB-Backed Counter)

**Resolved:** 2026-04-30
**Decision:** Enforce `/api/chat` quota per anonymous browser session cookie, not per IP. Use an opaque random `chat_session` token stored in an HTTP-only cookie and persist counters in Neon (`chat_rate_limits`) keyed by a hash of that token. Keep the quota at 10 requests per 60 minutes by default.
**Why:** Per-IP limiting can unfairly throttle multiple users behind the same network and does not map to "one visitor = one quota bucket." Anonymous cookie sessions better match user-level fairness without adding visitor accounts or PII. DB-backed counters survive deploy/restart and support consistent enforcement.
**Alternatives rejected:** In-memory IP map was rejected because it is tied to process lifetime and remains unfair for shared IPs. Redis-backed counters were rejected for now to avoid adding another paid service/dependency at this scale. Visitor login/accounts were rejected because public chat is intentionally anonymous.
**Accepted tradeoff:** Clearing browser cookies resets the anonymous session quota; this is explicitly accepted for the no-login visitor model.
**Affects:** docs/PRD.md, docs/ARCHITECTURE.md, docs/CONVENTIONS.md, docs/ENV_VARS.md, docs/TESTING.md, chat rate-limit implementation tasks
**Implementation status (2026-05-01):** Mostly implemented. `CHAT-05A` shipped the DB layer migration (`chat_rate_limits.ip_hash` -> `session_hash`) and atomic quota persistence helper (`consumeChatRateLimit`), and `CHAT-05B` shipped `/api/chat` cookie issuance + per-session enforcement before retrieval/LLM work with route-level coverage. Additional quota test hardening remains queued in `CHAT-05C`.

### RESOLVED-16 — Semantic Retrieval Upgrade Direction (Chunked + OpenRouter)

**Resolved:** 2026-04-30
**Decision:** Keep OpenRouter-hosted embeddings for now (`text-embedding-3-small`, `vector(1536)`) and evolve retrieval from one-vector-per-note to section-aware chunk embeddings. Chunk payloads should include note metadata context (`title`, `category`, `tags`, `series`) alongside chunk text, and chat context should use a hybrid format: note summary (`takeaway`/fallback) plus top retrieved chunk excerpt(s).
**Why:** The current body-level single vector is cheap and simple but can blur intent for targeted queries. Section-aware chunk vectors improve semantic precision and recall without introducing a new provider or inference infrastructure. Metadata inclusion helps taxonomy-driven matching while preserving semantic body grounding.
**Alternatives rejected:** Staying with one vector per full note was rejected due lower retrieval granularity. Switching to self-hosted embeddings now was rejected due operational overhead and migration complexity for this phase.
**Affects:** docs/workboard.json, docs/ARCHITECTURE.md, docs/CONVENTIONS.md, docs/TESTING.md
**Implementation status (2026-05-01):** `CHAT-04A` shipped the chunk storage/retrieval foundation (`note_chunks` schema + indexes, `replaceNoteChunks`, `searchChunksBySimilarity`). Chat orchestration still uses note-level retrieval in production; chunk generation, prompt integration, and hybrid rerank steps remain queued in later CHAT tasks.

---

### RESOLVED-15 — Admin Split-Pane Preview Strategy (Live Typing, Client-Local)

**Resolved:** 2026-04-30
**Decision:** Implement admin markdown preview as a live split-pane on both `/admin/notes/new` and `/admin/notes/[slug]/edit`, updating on every editor change with a client-local pipeline (`body` state -> `renderWikiLinks` -> markdown-to-HTML preview render). Do not call server endpoints while typing.
**Why:** The authoring workflow needs immediate structural feedback without save/preview navigation loops. Keeping preview rendering local avoids avoidable latency and avoids coupling typing UX to network/auth state. It also preserves the raw-markdown source-of-truth model from RESOLVED-09.
**Alternatives rejected:** Server-roundtrip preview endpoints were rejected because keystroke-driven network requests add latency/failure modes and provide no value for single-author admin UX. Exact public-renderer parity in the editor pane (including server-side highlight details) was rejected as unnecessary complexity for typing-time feedback.
**Affects:** docs/ARCHITECTURE.md, docs/CONVENTIONS.md, docs/TESTING.md, admin note form routes, `src/lib/components/MarkdownEditor.svelte`

---

### RESOLVED-14 — Media Type Scope for Notes (JPEG/PNG/SVG/GIF/MP4)

**Resolved:** 2026-04-28
**Decision:** Support these cover media types only: JPEG, PNG, SVG, GIF, and MP4 video. Implement with a `media_type` column that accepts `'image-jpeg' | 'image-png' | 'image-svg' | 'image-gif' | 'video-mp4'`.
**Why:** This set covers current editorial needs (still captures, lightweight diagrams, animated GIF demos, and short MP4 demos) without introducing broad codec/embed complexity. Restricting to explicit formats keeps validation, rendering behavior, and accessibility requirements deterministic across admin and public surfaces.
**Alternatives rejected:** Third-party video embeds were rejected (no iframe provider dependency, no autoplay/embed policy complexity). Open-ended "any image/video URL" support was rejected due validation and UX inconsistency risk.
**Affects:** docs/ARCHITECTURE.md, docs/PRD.md, docs/styleguide.md, docs/workboard.json (ADMIN-06 chain)
**Implementation status (2026-04-30):** `ADMIN-06a` + `ADMIN-06b` are shipped. `notes.media_type` is persisted through admin create/edit form actions, admin forms expose the five-option media type selector beside the cover URL input, and public note renderers dispatch by `media_type` (`<img>` for image types, `<video controls preload="metadata">` for `video-mp4`) inside 16/9 containers with no autoplay.

### RESOLVED-13 — Asset Storage Strategy (Railway Bucket + Presigned URLs)

**Resolved:** 2026-04-28
**Decision:** Use Railway Storage Buckets for first-party note media uploads, with presigned URLs for both upload and public delivery. Bucket objects remain private; public media access is granted via time-limited presigned GET URLs (or backend proxy only when transformation/access-control logic is required).
**Why:** The app already deploys on Railway, so bucket credentials and environment scoping integrate cleanly with current operations. Railway Buckets are S3-compatible and align with project scale/cost goals. S3 was rejected due higher bandwidth cost profile for this use case; adding an extra external provider (R2) was rejected because Railway now offers native buckets with the required functionality.
**Alternatives rejected:** URL-reference-only was rejected as the long-term default because it keeps hosting responsibility outside the app and blocks first-party upload UX. Cloudflare R2 was rejected for now because it adds another provider without enough upside over Railway-native buckets for this project. AWS S3 was rejected for higher expected egress cost and added account/policy overhead.
**Affects:** docs/ARCHITECTURE.md, docs/ENV_VARS.md, docs/styleguide.md, ADMIN-06 planning assumptions
**Implementation status (2026-05-01):** `ADMIN-07` ships this decision with `POST /api/admin/media/upload-url` (admin-only MIME-validated presigned `PUT`) and `GET /api/admin/media/access-url?key=...` (public redirect to presigned `GET`). `/admin/notes/new` now stages cover/inline files locally (`blob:` URLs for preview) and uploads them only when Create is submitted; `/admin/notes/[slug]/edit` keeps immediate upload behavior. Browser direct-upload requires bucket CORS to allow app origins + `PUT` + `Content-Type`.

### RESOLVED-12 — Audit-Driven Dependency Remediation Scope

**Resolved:** 2026-04-28
**Decision:** Apply `npm audit` remediation for direct high-risk dependencies now (`drizzle-orm` and `drizzle-kit`), and intentionally defer the remaining low/moderate transitive advisories tied to the `cookie` chain and Drizzle tooling internals.
**Why:** `drizzle-orm@0.39.3` was below the patched threshold for GHSA-gpj5-g38j-94v9, so moving to `0.45.2` was a required production-safety fix. `drizzle-kit` was also upgraded (`0.30.6` -> `0.31.10`) to reduce tooling exposure while preserving current project compatibility. Remaining advisories are either low-severity and transitive via `@sveltejs/kit`/`cookie@0.6.x`, or moderate findings on dev tooling internals that do not currently have a clean, non-breaking path under the existing stack constraints.
**Alternatives rejected:** Forcing `cookie` overrides or major framework shifts purely to silence low audit noise was rejected due to avoidable compatibility risk and unclear security payoff for this deployment profile.
**Affects:** package.json, package-lock.json, AGENTS.md

### RESOLVED-08 — Wiki-link Implementation Approach (Both Render-time + Link Table)

**Resolved:** 2026-04-27
**Decision:** Option 3 — parse `[[slug]]` / `[[slug|text]]` at render time for display and maintain the `note_links` join table for backlinks and graph capability.
**Why:** Render-time parsing alone cannot support backlinks or graph views without a full-table scan on every request. The join table enables `getBacklinks()` and `getOutlinks()` efficiently. The extra write cost (one `syncNoteLinks()` call per note save) is negligible for a single-author blog.
**Alternatives rejected:** Render-time-only was rejected because it makes backlinks impractical at scale. Link-table-only was rejected because a render-time fallback is still needed for forward references (target note may not exist yet).
**Affects:** `src/lib/utils/wiki-links.ts`, `src/lib/server/db/notes.ts` (`syncNoteLinks`), `src/lib/server/db/schema.ts` (`note_links` table), ARCHITECTURE.md

---

### RESOLVED-09 — Admin Markdown Editor: CodeMirror 6 + Split-Pane

**Resolved:** 2026-04-27
**Decision:** Use CodeMirror 6 with `@codemirror/lang-markdown` as the admin note editor, displayed as a split-pane layout (markdown source left, rendered preview right). TipTap WYSIWYG was rejected.
**Why:** Note bodies are stored and processed as raw markdown throughout the pipeline — `parseWikiLinks`, `renderWikiLinks`, and the embedding pipeline all operate on the raw string. CodeMirror sources markdown natively with no serialization round-trip. The `@codemirror/autocomplete` package provides a first-class API for the `[[` wiki-link completion trigger. The split-pane tradeoff (author sees syntax) is acceptable for a single-author admin tool where source precision is more valuable than WYSIWYG feel.
**Alternatives rejected:** TipTap was rejected because its `@tiptap/extension-markdown` serialization layer adds a format conversion step with no benefit here, and its Svelte 5 integration requires more boilerplate. Plain textarea + split-pane was rejected because it offers no wiki-link autocomplete without significant custom work.
**Affects:** ARCHITECTURE.md, CONVENTIONS.md, `src/lib/components/MarkdownEditor.svelte` (to be created), admin note form routes

---

### RESOLVED-10 — LLM Note Critique: Free OpenRouter Model, Non-Blocking

**Resolved:** 2026-04-27
**Decision:** Add an optional manual "Review" button to both admin note editors (new + edit) that streams an LLM critique via `POST /api/admin/notes/review`, using a free-tier OpenRouter model/router (`openrouter/free` by default, overrideable with `OPENROUTER_REVIEW_MODEL`). The endpoint accepts `{ title, takeaway, body }` from current form state so unsaved drafts can be reviewed. Critique is never a gate on saving or publishing.
**Why:** A single author triggers at most a handful of reviews per day — well within the 200 req/day free-tier limit. Making critique optional and non-blocking means free model unavailability or rate-limit hits (`429`, `503`) never interrupt the authoring flow. Paid models were rejected for a quality-of-life feature on a personal tool.
**Alternatives rejected:** Blocking save on critique was rejected — it couples publishing to free model availability. Running critique on every save automatically was rejected as wasteful and disruptive to flow. A slug-only endpoint was rejected because it cannot serve new unsaved drafts cleanly.
**Affects:** ARCHITECTURE.md, CONVENTIONS.md, `src/lib/server/ai/review.ts` (to be created), `src/routes/api/admin/notes/review/+server.ts` (to be created)

---

### RESOLVED-06 — Database Schema Strategy (Shared Neon, Separate Postgres Schema)

**Resolved:** 2026-04-27
**Decision:** Use the same Neon project and database as the Techy project, but scope all Glass Atlas tables to a dedicated `glass_atlas` Postgres schema. Techy continues to use the default `public` schema.
**Why:** Keeps a single Neon compute tier (lower cost) while maintaining full table isolation. Postgres schemas allow cross-schema SQL queries when needed (e.g. importing or referencing Techy notes). Drizzle's `pgSchema('glass_atlas')` scopes all ORM operations automatically.
**Alternatives rejected:** Separate Neon databases were rejected because they don't support cross-database SQL in Postgres, requiring HTTP API calls to cross-reference data. Fully merged tables (shared schema with an `app` discriminator) were rejected as too tightly coupled.
**Affects:** ARCHITECTURE.md, ENV_VARS.md, src/lib/server/db/schema.ts, src/lib/server/db/index.ts

---

### RESOLVED-07 — Deployment Platform (Railway + Bun, not Vercel)

**Resolved:** 2026-04-27
**Decision:** Deploy to Railway using the SvelteKit node adapter with Bun as the runtime, instead of Vercel serverless functions.
**Why:** The RAG chat endpoint streams long-lived responses — a poor fit for serverless function timeout limits and cold starts. A persistent Bun server on Railway eliminates both problems. Railway's Hobby plan (~$5/mo) is sufficient for blog-scale traffic. Bun's fast startup and lower memory overhead are a natural fit for the node adapter output.
**Alternatives rejected:** Vercel was rejected because serverless cold starts degrade streaming chat UX and function timeouts are a risk for long completions. Fly.io, Render, and Hetzner+Coolify were considered; Railway was chosen for the best DX/cost tradeoff at this scale.
**Affects:** ARCHITECTURE.md, ENV_VARS.md, svelte.config.js, package.json (adapter swap), CLAUDE.md

---

### RESOLVED-01 — LLM Model Choice

**Resolved:** 2026-04-25 · **Superseded:** 2026-06-07 and again on 2026-07-07 (see RESOLVED-25)
**Decision:** Use `google/gemma-4-31b-it:free` via OpenRouter as the default chat model.
**Why:** As of 2026-06-07, `google/gemini-2.0-flash-001` returns `404 No endpoints found` (the original default was retired from OpenRouter), and paid successors like `google/gemini-2.5-flash` return `402 Payment Required` because the OpenRouter account holds no credits. `google/gemma-4-31b-it:free` is the closest free drop-in: same vendor/tone, 262k context, streams clean `content`-only deltas (no reasoning leakage), and obeyed the grounding system prompt in testing.
**Alternatives rejected:** `openai/gpt-oss-120b:free` works but interleaves `reasoning` tokens that stall visible output; several free Llama/Qwen/Kimi endpoints returned `429`. Adding account credits to keep a paid Gemini was deferred — free model is adequate at blog scale.
**Original (2026-04-25) decision:** Use `google/gemini-2.0-flash-001` for ~400–600 ms TTFT and reliable personality injection. Retired upstream; preserved here for history.
**Affects:** ARCHITECTURE.md, ENV_VARS.md, src/lib/server/ai/openrouter.ts
**Current status:** Superseded by RESOLVED-25, which switches the primary default to `nvidia/nemotron-3-ultra-550b-a55b:free` and adds `openrouter/free` as a fallback router.

---

### RESOLVED-02 — Authentication Scope

**Resolved:** 2026-04-25
**Decision:** Auth.js with GitHub OAuth for admin access only. All visitors are permanently anonymous.
**Why:** Only one author exists, so visitor accounts add no value. GitHub OAuth is simple to configure and is familiar to the target audience of the blog.
**Alternatives rejected:** Email/password auth was rejected as overkill for a single-user system. Supabase Auth was rejected to avoid adding an extra dependency.
**Affects:** ARCHITECTURE.md, hooks.server.ts

---

### RESOLVED-03 — Site Framing (Blog vs. Portfolio)

**Resolved:** 2026-04-25
**Decision:** Glass Atlas is an editorial and knowledge blog, not a portfolio site.
**Why:** A portfolio communicates finished work; a blog communicates how the author thinks. A separate portfolio site already exists, so duplicating that framing here would be redundant and dilute the editorial identity.
**Alternatives rejected:** Portfolio-first framing was rejected because the author has an explicit dedicated portfolio site and wants this project to serve a distinct purpose.
**Affects:** PRD.md

---

### RESOLVED-04 — Chat Response Delivery (Streaming vs. Buffered)

**Resolved:** 2026-04-25
**Decision:** Deliver chat responses as a ReadableStream over Server-Sent Events (SSE), not as a buffered JSON response.
**Why:** Time-to-first-token is the primary chat UX metric. Streaming makes a 3-second full-generation feel fast by showing text immediately. A buffered response forces the user to wait for the entire generation before seeing anything.
**Alternatives rejected:** Buffered JSON response was rejected because the resulting perceived latency is unacceptable for a conversational interface.
**Affects:** ARCHITECTURE.md, CONVENTIONS.md, src/routes/api/chat/+server.ts

---

### RESOLVED-05 — Prompt Context Content (Takeaway + First Paragraph vs. Full Bodies)

**Resolved:** 2026-04-25
**Decision:** Inject only the Takeaway section and the first paragraph of each retrieved note into the chat prompt, not full note bodies.
**Why:** Reduces prompt token count, which lowers generation latency and cost. The Takeaway section is explicitly designed to be the LLM's anchor — a dense summary of the note's core argument — making it the highest-signal content per token.
**Alternatives rejected:** Sending full note bodies was rejected for higher latency, higher per-request cost, and context dilution that can degrade response quality.
**Affects:** ARCHITECTURE.md, src/lib/server/chat.ts

---

### RESOLVED-11 — Public Note Renderer: unified + remark-gfm + rehype-shiki

**Resolved:** 2026-04-28
**Decision:** Render public note bodies using `unified` with `remark-gfm` and `rehype-shiki` for syntax-highlighted code blocks. Use the bundled Shiki `dark_plus` theme with the current legacy `rehype-shiki@0.0.9` stack.
**Why:** The wiki-link pipeline (`renderWikiLinks`) already requires an AST-aware pass to avoid matching inside code fences. A `remark` plugin integrates at the AST level and eliminates that fragility. `rehype-shiki` produces high-quality, theme-aware syntax highlighting with no extra configuration. `unified` is the most future-proof foundation — additional plugins (footnotes, callouts, etc.) can be added without changing the rendering architecture.
**Alternatives rejected:** `marked` was rejected because its plugin system is thin and wiki-link handling would remain a regex pass. `markdown-it` was rejected as a smaller ecosystem with less idiomatic Svelte/Vite integration.
**Affects:** src/routes/notes/[slug]/+page.svelte, PUBLIC-02 workboard task
