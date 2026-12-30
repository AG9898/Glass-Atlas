# Architecture — Glass Atlas

## Overview

Glass Atlas is a SvelteKit-based editorial site where the author publishes notes (markdown content) and visitors can explore them via browse/search or through an LLM-powered chat interface. All server-side logic runs as a persistent Bun HTTP server deployed on Railway (SvelteKit node adapter); the database is Neon PostgreSQL with the pgvector extension for semantic search, using the `glass_atlas` Postgres schema. Admin authoring is gated behind GitHub OAuth via Auth.js; all visitor interactions, including chat, are anonymous.

---

## System Topology

| Service | Where it runs |
|---|---|
| SvelteKit app (UI + API routes) | Railway (persistent Bun HTTP server; SvelteKit node adapter; auto-deploy on push to `main`) |
| PostgreSQL database (notes, note_chunks, citation_events, chat_messages, chat_rate_limits, chat_handoffs, Auth.js tables) | Neon (serverless HTTP driver; `glass_atlas` Postgres schema; production project + dev branch) |
| Object storage (note media uploads) | Railway Storage Buckets (private, S3-compatible; presigned URL upload + delivery) |
| LLM inference (chat completions, streaming) | OpenRouter API (remote, HTTP) |
| Embedding generation (query + note body vectors) | OpenRouter API (remote, HTTP) |
| GitHub OAuth provider | GitHub (remote, HTTP) |
| Local development server | localhost:5173 (SvelteKit dev server) |

The server is a persistent Bun process. In-memory state survives between requests on the same instance. Any state that must survive across deploys (conversation history, note data) is stored in Neon.

---

## Component Responsibilities

### SvelteKit route handlers (`src/routes/`)

- Serve static protocol files: `GET /robots.txt` (allows public routes, disallows `/admin` and `/api/`, links to sitemap), `GET /sitemap.xml` (home, `/ask`, `/notes`, `/how-it-works` and every published note).
- Render public pages: home (`/`), the full-page chat (`/ask`), notes list and map (`/notes`), note detail (`/notes/[slug]`), and how-it-works (`/how-it-works`). The former `/chat` redirect stub was removed. `/home` (`src/routes/home/+server.ts`) permanently redirects (308) to `/`, and `/node-view` to `/notes#map`; both keep the query string.
- `/` is the chat with the latest seven notes around it, and the newest one large below. Publishing a note is all it takes to change it. See [Home page](#home-page).
- `/how-it-works` (`src/routes/how-it-works/+page.svelte`) is a page of fixed text with no server load. In the author's first person it explains the notes, the chat, how a question becomes an answer, and the stack. It says what continuing on the portfolio copies and when that is deleted. It names OpenRouter but no model, and leaves out the message limit. **When the chat changes, check this text against it**, including the sentence about the notes an answer shows. Linked from the footer.
- `src/routes/+error.svelte` is the error page for every route. A 404 says the page or note wasn't found; anything else says something went wrong and offers another try, which is a full load of the same address. Both link to `/notes`. It never shows the error's own message. It needs no database, because the root layout reads only the session cookie.
- `/notes` is the notes list, with the notes map as its second view. `+page.server.ts` reads every published note and `getNoteConnections()`, plus `listNotes()` with the filters when there are any. It sends what a list row and the map show; bodies and embeddings stay on the server. The filters are in the URL: `?topic=` (a category), `?q=` (part of a title or tag) and `?sort=oldest`. They are a plain GET form and links, so they work without scripts; with scripts the page changes in place. `?focus=search` puts the cursor in the search field. Which notes link is shown by a row picture, `NotePicture.svelte`. See [Notes map](#notes-map) for the other view.
- Render admin pages: dashboard (`/admin`), new note form, edit/delete note forms, and authenticated draft preview. The `/admin` dashboard loads all notes with `listNotes()` and deletes rows through a named SvelteKit form action that calls `deleteNote(slug)`. The new note form posts to a named `create` action, generates the slug from the title with `slugify.ts`, calls `createNote()`, attempts to generate/store an embedding, and redirects to `/admin/notes/[slug]/edit`. The edit form loads the existing note with `getNoteBySlug(slug)`, saves field patches through `updateNote(slug, data)`, regenerates the embedding after Save draft/Publish, preserves status on Save draft, and sets `status: 'published'` only through the Publish action. `/admin/notes/[slug]/preview` shows drafts through the same loader and component as the public note page (see [Note page](#note-page)); it remains protected by the `/admin` route guard and marks itself `noindex`.
- Own the request/response boundary; delegate all business logic to server-side lib modules

**Does not:** contain any direct database queries, LLM HTTP clients, or embedding HTTP clients — those live in `src/lib/server/`

### Server-side lib (`src/lib/server/`)

- `db/index.ts` — Drizzle ORM client wired to the Neon HTTP driver; all SQL goes through here
- `db/schema.ts` — Drizzle table definitions: `notes`, `note_chunks`, `note_links`, `citation_events`, `chat_rate_limits`, `chat_messages`, `chat_handoffs`, Auth.js tables. `notes` stores semantic index metadata (`semantic_index_status`, `semantic_index_error`, `semantic_indexed_at`, `semantic_index_source_updated_at`) alongside the note-level vector.
- `db/notes.ts` — note CRUD helpers: `listNotes(filter?)`, `getNoteBySlug`, `createNote`, `updateNote`, `deleteNote`, `getOutlinks` (only for the `/write-post` skill); `listPublishedNoteTexts()` (every published note with its body, and a null date when none was recorded; bodies never leave the server); `getNoteConnections()` (see [Note connections](#note-connections)); RAG helpers: `searchNotesBySimilarity` (published notes ordered by pgvector cosine distance), `replaceNoteChunks`, `searchChunksBySimilarity` (chunk-level cosine similarity over published notes with current semantic indexes only, or over one such note), `getOpenNote(slug)` (the note a chat visitor is reading; a draft gives null, like a slug that doesn't exist), `searchNotesByLexical` (natural-language topic/token matching against title/tags/category, filtered to published notes with current semantic indexes), `recordCitations`, `getTotalCitations`; semantic maintenance helpers: `hasCurrentSemanticIndex()` (central freshness predicate) and `getNoteChunkCount()`; chat quota helper: `consumeChatRateLimit` (atomic window-reset + increment keyed by `chat_rate_limits.session_hash`); similar-notes helper: `getRelatedNotes(slug, limit)` (looks up the source note's own current embedding, then returns published/current notes ordered by pgvector cosine distance to it, excluding the source note — empty when the source has no current semantic index; kept separate from the links the author wrote). Exports plain-object types `Note`, `CreateNoteInput`, `UpdateNoteInput`, `RetrievedLexicalNote`, `RelatedNote`, including note metadata (`image`, `mediaType`, `publishedAt`, `series`) and semantic index state.
- `db/chat-messages.ts` — a visitor's saved conversation: `listChatMessages()`, `saveChatExchange()`, `deleteChatMessages()`, and `deleteExpiredChatMessages()` with its timer (see [Conversations](#conversations)); `saveHandoffCode()`, `exchangeHandoffCode()`, `mergeHandoffCode()` and `findLimitSessionHash()` for conversations that move between the two sites (see [Handoffs](#handoffs))
- `chat-session.ts` — the tokens, their hashing, the chat's cookie, and `consumeMessage()` with the daily limit. Shared by the chat and the guide
- `guide-session.ts` — who may call `/api/guide` and who is asking: `forGuide()` wraps every guide route with the origin check and its CORS headers, `answerPreflight` is their `OPTIONS`, and `readGuideSessionHash()` reads the `Authorization` header
- `guide.ts` — what the guide says without a model, and the messages for the model; `guide-actions.ts` — reads commands, and decides or checks the one action and the links; `guide-block.ts` — hides and reads the line the model writes first (see [How the guide answers](#how-the-guide-answers))
- `portfolio-content.ts` — `getPortfolioContent()`, the checked content file of adenguo.com, or null without a good copy; `hasPlace()`, whether an app, section and spot exist (see [What the guide answers from](#what-the-guide-answers-from))
- `portfolio-choice.ts` — `choosePortfolioText()`, the parts of that file that a question needs, ready for a prompt; `findNamedApps()` and `findNamedOrganisation()`, the apps and the employers, universities or labs a text names
- `chat-portfolio.ts` — the chat's questions about the author's work: `findPortfolioUse()` decides whether the portfolio answers, `buildPortfolioMessages()` is the request, `linkToPortfolio()` the link (see [Questions about the author's work](#questions-about-the-authors-work))
- `answer-stream.ts` — how an answer gets to the visitor, for the chat and the guide: `startReply()` gives `askModel()` and `send()`, which share whether the visitor is still there and whether the answer broke off; the event order, saving, and `checkAnswerLinks()`
- `small-talk.ts` — `detectSocialIntent()`, messages that are only small talk. Each site has its own replies
- `db/describe-error.ts` — `describeError()`, an error as text that is safe to log. Drizzle puts a failed query's parameters in its message, which for the chat are the visitor's words
- `chat-follow-up.ts` — `recentExchanges()` cuts a saved conversation to what the model may see; `readQuestion()` decides in code whether a question points back, has a subject of its own, or is about the open note
- `chat.ts` — `assembleContext(question, { previous, openNote, published })` finds the evidence for a question (see [Follow-ups and the open note](#follow-ups-and-the-open-note)). Each search runs semantic and lexical/topic retrieval in parallel, fuses candidates (semantic-first, lexical support/fill, capped at 5 notes), and assembles a compact context block per note; never injects full note bodies. Context labels frame snippets as evidence to paraphrase/synthesize, not prose to copy: assistant answers should paraphrase and connect retrieved chunks conversationally unless the user asks for a quote. `citedNotes` lists the notes used, as `{ slug, title }`; what the visitor sees of them is filled in by `chat-components.ts`.
- `chat-steer.ts` — the reply when no note covers the question (see [Questions no note covers](#questions-no-note-covers)): `buildNoteIndex()`, the published notes' metadata for the prompt; `buildFixedSteer()`, the reply used when the model gives none; `createLinkCheck()`, which keeps only links to published notes
- `chat-components.ts` — what an answer can show besides text (see [Answer components](#answer-components)): the ids the model may use, keeping its block out of the stream, checking it, and filling it in from the notes. `describeFound()` gives the notes that were found, each with a quote; `buildExtras()` the ones used, with the section, and the suggested questions
- `note-page.ts` — `loadNotePage(slug, { drafts })`: everything the note page shows (see [Note page](#note-page))
- `markdown.ts` — `renderMarkdown(markdown, noteTitles, noteCategories)` for note bodies; `mermaid-render.ts` draws the diagrams, with `svg-box.ts` working out sizes that a real browser would measure
- `embeddings.ts` — calls the OpenRouter-compatible `/embeddings` endpoint with `OPENROUTER_API_KEY` from `$env/dynamic/private`; provides note-level embeddings plus section-aware chunk generation/payload helpers for `note_chunks` indexing
- `personality.ts` — exports the system prompt personality block as a string constant; never inlined elsewhere. The prompt keeps strict grounding while allowing fuller, more conversational answers when the retrieved notes support them.
- `ai/openrouter.ts` — sends chat completion requests to OpenRouter. Up to three free models are asked in turn: the configured one, the configured fallback, and `openrouter/free` as the last resort. The next is asked when one is rate-limited, gone, temporarily unavailable, or times out at the HTTP/connect level, and a model that failed is left out for a while; see [Models](#the-stream). The app consumes visible `delta.content` tokens only; reasoning fields from fallback providers are ignored. Beyond connect-level failures, the adapter also probes each model's SSE body itself before handing a stream back to the caller: an in-band `{ "error": ... }` event arriving on an HTTP 200 stream, a stream that completes with zero visible content, a stream that goes quiet for longer than `DEFAULT_OPENROUTER_STREAM_STALL_TIMEOUT_MS` (15s), or no readable text in time (12s, or 30s for the last model) all move on to the next model too, since nothing has been forwarded to the client yet; see [Time limits](#the-stream). Once readable text has been forwarded, a later error or stall closes the stream with `[DONE]` instead, reports it through `onInterrupted`, and logs the provider detail; a retry would garble an answer already on screen. If every model fails, the adapter logs each reason and throws. An optional `AbortSignal` ends the request to OpenRouter at once, and so does cancelling the stream; both reject with `StoppedError`, which is neither logged nor retried.
- `ai/review.ts` — builds the note critique prompt from `{ title, takeaway, body }`, calls a free-tier OpenRouter model, returns a `ReadableStream`; never reads from or writes to the database
- `ai/draft-review.ts` — voice/AI-tell **scorer** for the agent-authoring flow; builds a prompt from the draft + the `docs/VOICE.md` rubric, calls a free-tier OpenRouter model, and returns a structured non-streaming score (0–100 plus per-dimension breakdown and flagged lines). Separate from `ai/review.ts` (the in-editor streaming critique) so the authoring scorer can be tuned/gated independently. Never reads from or writes to the database. The score is recorded/shown but enforced by nothing (see DECISIONS.md OPEN-01)

**Does not:** run in the browser; none of these modules are imported by client components

### Agent-assisted authoring (local, offline)

A separate authoring lane lets the author direct an agent to write a full note in the canonical blog voice and persist it as a draft, without using the admin browser UI. It is a **local developer/CLI path**, not a deployed runtime surface.

- `.claude/skills/write-post/SKILL.md` — the `/write-post` skill. Runs inline in the agent session: loads `docs/VOICE.md` + the category list (`note-taxonomy.ts`) + existing note slugs from `listNotes()` through the same Vite SSR pattern used by local scripts, then runs an extensive interview (structured `AskUserQuestion` batches + free-form follow-ups), drafts the note in voice, runs the `draft-review.ts` scorer, and invokes the write script. Emits `[[slug]]` links only for slugs that already exist and reports any named targets that do not. If the current note list cannot be loaded, the skill stops before drafting rather than guessing link targets. Flags every passage drawing on outside (non-author) knowledge in the **terminal report only** — flags are never written into the note body.
- `scripts/review-draft.js` — Node script that reads a draft payload (title, body, takeaway), loads `ai/draft-review.ts` through Vite SSR, and prints the structured score object as JSON for skill consumption. It never reads from or writes to the database.
- `scripts/create-note.js` — Node script that reads a draft payload (title, body, takeaway, category, tags, series), generates the slug via `slugify`, and persists through `createNote()` + `reindexNoteAfterSave()`. **Status is hard-forced to `draft`** — this path cannot publish. Because it goes through those helpers, the note's wiki-link graph (`note_links`), note-level embedding, and section/paragraph chunks are populated identically to a hand-authored note.
- `scripts/semantic-index.js` — local maintenance CLI for published-note chat readiness. `npm run semantic-index:audit` reports whether every published note has a current semantic index and at least one chunk row; `npm run semantic-index:refresh` reindexes non-current notes through `reindexNoteAfterSave()` and then reports the post-refresh state. It never writes vectors or chunks directly.

> **Implementation gotcha — SvelteKit aliases in a plain-Node script.** `createNote()`/`reindexNoteAfterSave()` and their imports use SvelteKit virtual modules and aliases (`$env/dynamic/private`, `$lib/*`) that plain `node` cannot resolve. `scripts/create-note.js` and `scripts/review-draft.js` therefore boot Vite in SSR middleware mode, load local `.env` values into `process.env`, then import the existing server helpers through Vite's resolver. Reusing those helpers (not re-implementing insert, embedding, chunk, or link logic) is the contract.

**Does not:** publish notes; run in production; bypass the embedding/chunk/link pipeline; write outside-knowledge flags into note content.

### API routes

- `POST /api/chat` — public; accepts `{ message, noteSlug? }` (`message` max 2 000 characters, rejected with 400 otherwise; `noteSlug` is the note the visitor is reading, and anything but a published note's slug is ignored without saying so); reads/sets an anonymous `chat_session` cookie, enforces 50 messages a day per anonymous browser session (past that, a 429 with `{ error, limit, resetAt }`, `resetAt` being an ISO time), serves the author-curated showcase reply when the message is an exact case-insensitive match for the suggested prompt (`SUGGESTED_CHAT_PROMPT` in `chat-format.ts`, "How does this site work?" — a static, factually accurate description of the stack and grounding contract, same trust level as the /how-it-works page; added because the notes corpus does not document the site's own build, so the real RAG path answers this thinly), serves an allowlisted social-intent reply for lightweight small-talk turns (greeting/thanks/capability/identity prompts), serves a **catalog answer** for allowlisted questions about the collection itself (most recent note, how many notes, what topics exist) by querying note metadata directly instead of running retrieval, otherwise embeds query, runs hybrid retrieval, and streams either an index-grounded steer or a normal grounded LLM answer via SSE. An answer based on notes comes with its sources, and may show a component; see [The stream](#the-stream) and [Answer components](#answer-components). The curated, social and not-covered replies are text only, and the not-covered reply says plainly that no note covers the question. A finished answer is then saved.
- `GET /api/chat` and `DELETE /api/chat` — public; return or delete the caller's own saved messages, chosen by the cookie alone (see [Conversations](#conversations)). Neither counts towards the message limit.
- `POST /api/chat/handoff` — public, for this site's own pages; returns `{ code }` for the caller's conversation (see [Handoffs](#handoffs))
- `POST /api/chat/return` — public, for this site's own pages; exchanges a code from the portfolio
- `POST`, `GET` and `DELETE /api/guide`, `POST /api/guide/handoff`, `POST /api/guide/return` — for the guide on adenguo.com only; an answer (see [How the guide answers](#how-the-guide-answers)), its conversation, starting over, exchanging a code, and making one for the way back. The contract is [GUIDE_API.md](GUIDE_API.md)
- `POST /api/admin/media/upload-url` — admin-only; accepts `{ filename, contentType }`; validates MIME allowlist (`image/jpeg`, `image/png`, `image/svg+xml`, `image/gif`, `video/mp4`) and returns a short-lived presigned `PUT` URL for direct browser upload to Railway Buckets
- `GET /api/admin/media/access-url?key=...` — public redirect endpoint; converts a stored object key into a short-lived presigned `GET` URL so bucket objects remain private while note media stays embeddable from stable app URLs
- `POST /api/admin/notes/review` — admin-only; accepts `{ title, takeaway, body }` from current editor state (new or edit page); calls `ai/review.ts`; streams critique via SSE; does not read from or write to the database; free-tier OpenRouter model; returns `429` or `503` transparently when the model is unavailable

Admin note create, update, and delete are handled by **SvelteKit form actions** in `+page.server.ts` files (not API routes). Form actions are the correct pattern for these mutations: they use progressive enhancement, integrate with SvelteKit's redirect flow, and do not require a separate client-side fetch.

### Auth middleware (`src/hooks.server.ts`)

- `canonicalHostRedirect` is the first request-handling handle in the `sequence(...)`, short-circuiting alternate public hostnames to the canonical production origin before Auth.js sees the request (see "Production origins" below)
- Runs before every `/admin` route and `/api/admin/**` handler
- Verifies the Auth.js session and rejects unauthenticated requests with a redirect to the OAuth flow
- All other routes pass through without auth checks
- Applies security response headers to every response that `handle` returns — including short-circuit responses such as the `www` 308 redirect and the `/api/admin` 401 — via the `securityHeaders` handle, which wraps the whole `sequence(...)`: `X-Content-Type-Options: nosniff`, `Content-Security-Policy: frame-ancestors 'self' https://adenguo.com https://my-portfolio-sepia-xi-89.vercel.app` (only the author's portfolio may show the site in a frame), `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy: camera=(), microphone=(), geolocation=()`, and `Strict-Transport-Security` (production only, max-age 1 year). Three kinds of response never pass through it, because SvelteKit or the adapter answers them first or a redirect is thrown past it: static files, the trailing-slash redirect, and the redirect of a signed-out visitor from `/admin` to `/signin`.
- `adminGuard` covers both `/admin/**` (redirect to sign-in) and `/api/admin/**` (401 JSON) as a catch-all, with an explicit public exception for `GET /api/admin/media/access-url` which must remain accessible to anonymous visitors for note media rendering

### Client components (`src/lib/components/`)

- Render UI only; send fetch/SSE requests to API routes
- `Nav.svelte` — the skip link and site header, rendered in `+layout.svelte` on every page. It links to Home, Ask and Notes, and to Admin when the author is signed in; `aria-current` is `page` on the page itself and `true` on pages inside it. Receives `session` prop from `+layout.server.ts` (loaded via `event.locals.auth()`). An inline script in `src/app.html` puts `.light` or `.dark` on `<html>` before first paint, from `localStorage('ga-theme')` and then the system setting; the class sets `color-scheme`, which picks the value of every `light-dark()` token in `src/app.css`. The theme switch swaps that class and saves the choice; CSS picks its label from the class, so it is right before any script runs. The switch itself (`POLISH-07I`) plays a left-to-right wipe via the native View Transitions API (`document.startViewTransition`, gated on feature support + `canUseSpatialMotion()`) — CSS in `src/app.css` (`::view-transition-old(root)`/`::view-transition-new(root)`) sweeps the new theme in left-to-right instead of the API's default cross-fade; falls back to an instant swap when unsupported or reduced motion is preferred. Sign out posts to the Auth.js sign-out action (`/auth/signout`).
- `Footer.svelte` — rendered in `+layout.svelte` on every page outside `/admin`. Links to How it works and, when signed out, the custom sign-in page (`/signin`, configured via Auth.js `pages.signIn` and `pages.error`). That page submits itself to GitHub on load, except when the address has `?error=`: then it says signing in didn't work, or that the account can't sign in here (`AccessDenied`), and waits for a click.
- The chat is in `src/lib/components/chat/`; see [The chat pane](#the-chat-pane)
- `NoteHero.svelte` — a note's own large pane with up to three linked notes over its lower edge, used by the note page and by home for the latest note. `tag` sets the heading level, and `href` makes the title a link. Without `href` it is the note's own page, and also names the author.
- `WhoWritesThis.svelte` — the introduction that ends home, at `/#who-writes-this`. Each note's "By Aden Guo" links to it. When the notes arrive above it, home brings a visitor who came for it back to it, since not every browser holds the place. In the portfolio's Glass Atlas window its links open a new window.
- `PageHead.svelte` — what search engines and link previews get of a page. Home describes itself as a `WebSite` and a note as a `BlogPosting`, both with the author.
- `LinkedPanes.svelte` — notes in a column, where two neighbours that link overlap with the linking words in the overlap. It is given notes in order and their connections; the caller says what a pane shows. `NoteColumns.svelte` uses it for the two columns beside the chat on home.
- `NoteDetail.svelte` — the note page, shared by `/notes/[slug]` and the admin draft preview: the note's pane with up to three linked notes over its edge, cover, contents with a progress strip, body, linked notes with their sentences, and similar notes. It shows what `loadNotePage()` chose and loads nothing itself. `withChat` adds the chat, on the public page only. The Copy and Wrap buttons inside the body are wired up here.
- `ui/Sheet.svelte` — a panel over the bottom of the page, in the page's or the chat's colours. Note pages use it for the chat and the contents.
- `MarkdownEditor.svelte` — CodeMirror 6 split-pane editor for admin note forms (`/admin/notes/new` and `/admin/notes/[slug]/edit`); left pane is the CodeMirror instance (initialized via `onMount`, torn down in cleanup), right pane is a live preview that updates while typing (`body` state -> wiki-link transform -> inline-media transform -> markdown-to-HTML render). No network calls are made on keystrokes. Note slug list for `[[` autocomplete/preview resolution is injected from `+page.server.ts` data loaded once per page request
- Admin note editors expose a manual `Review` action that streams optional critique and never blocks save/publish actions. They also expose warning-only quality checks for stale semantic indexes, missing takeaways, no internal links, and weak titles; these warnings never block save or publish.
- `NotePane.svelte` — a note's glass surface: tint from its category plus the thin inner edge, nothing else. Size, padding and position come from the caller through `class` and `style`, and `tag` picks the element.
- `NotePicture.svelte` — the small picture in a notes list row: the note's pane, taller for a longer note, with up to four linked panes over its edges. Linked panes overlap the note's own pane and never each other. It takes categories, not notes, and scales with `--u`. The linked panes drift into place once, as the picture comes into view (see [MOTION.md](MOTION.md)).
- `PaneMap.svelte` — how a few notes link: a pane each, the linking words in every overlap, and the sentence behind the chosen one with a link to its section. It takes notes and connections and nothing about the page around it, picks its layout with `layoutFor()`, and follows the width of its container, so the chat's Map answer uses the same one. `titleLink` changes what a title does; by default it opens the note. `choice` and `onchoose` let the caller remember which sentence is open; the caller then also says it to screen readers. Colours are `--ink`, `--page`, `--soft` and `--line`, so a pane with other colours sets those. Long titles and words shrink to 12.5px at least, and after that the rows get taller. A word is broken only when it is too long for its box even then.
- No direct access to DB, LLM, or secrets

### Note panes and map layouts (`src/lib/utils/`)

Client-safe, pure, and the only place that decides a note's colour, its place on a map, or the order of a column. The notes list, the maps and the columns on home all use it.

- `note-panes.ts` works on slugs plus links (`{ sourceSlug, targetSlug }`; direction, repeats and links to other notes don't matter):
  - `topicColour(category)` and `topicTint(category)` — one of four colours, or its CSS value for `--g`. Blue when the category is missing or unknown. A new category in `note-taxonomy.ts` fails the type check until it has a colour.
  - `mapSet(slugs, links)` — `{ kept, left }`: the five notes that link to most of the others, and the ones left out. Both keep the given order.
  - `layoutFor(slugs, links)` — the prepared layout for two to five notes at both widths, or `null` for any other number. `panes` and `titles` follow `slugs`; `words` follows the returned `links`.
  - `chain(slugs, links, columnStart?)` — orders notes so neighbours link as often as possible. Give it newest first: the first note stays first. It tries every order of up to seven notes and leaves any after that where they are.
  - `withUsedNotes(latest, used)` — the latest notes with every used one among them. An older one takes the place of the oldest that wasn't used, so the newest is the last to go.
- `map-layouts.ts` is generated by `node scripts/build-map-layouts.mjs` (about a minute, same result every time) and never edited by hand. It holds one layout for each of the 51 ways that two to five notes can link, 10 columns wide and 6 columns narrow, in 22px rows.
  - Unlinked notes never overlap. Their boxes can share an edge, so every box is drawn 2px in on each side, which leaves a 4px gap.
  - Every title has clear space on its own pane, and every overlap has clear space for the linking words.
  - In 12 dense patterns not every link fits at one width or both. Those pairs don't overlap, their entry in `words` is `null`, and the link is listed under the map.

---

## Data Flow

### RAG chat flow (public)

The sequence below describes the retrieval orchestration as shipped through CHAT-04D.

```
1. User submits query in the chat UI
2. The chat pane shows the question and a moving bar
3. It POSTs `{ message, noteSlug }` to `POST /api/chat` (`noteSlug` is null outside a note page); the browser sends the existing `chat_session` cookie automatically
4. API route checks a narrow social-intent allowlist (greeting/thanks/capability/identity/how-it-works).
   Every sentence of the message has to be one of the listed phrases, whole:
   - if matched: returns a short templated conversational SSE response, skips retrieval + LLM,
     and records no citations
   - if not matched: continue to step 4b
   - a request for the portfolio itself ("Can I see your portfolio?") is handled the same way, with a
     written reply and the link; see "Questions about the author's work"
4b. API route checks a narrow catalog-intent allowlist (most recent note / how many notes / what topics):
   - if matched: queries published-note metadata via `listPublishedNoteCatalog()` (slug, title,
     takeaway, category, publication date — never body or embedding), builds a note-index prompt
     block, and streams an LLM answer grounded in that block; on LLM failure it serves a
     deterministic factual answer instead of an `error` event. Retrieval and the confidence gate are skipped;
     no citations are recorded
   - if not matched (or nothing is published): continue to step 5
4c. API route loads the recent conversation and the open note, then searches as described under
    "Follow-ups and the open note". Steps 5 and 6 are one search; a follow-up can take two
5. API route expands narrow site-specific aliases for semantic retrieval (`creator`, `Aden`, `RAG`, `LLM`) and embeds that search query → vector(1536) via OpenRouter embedding API (~300 ms)
6. API route runs retrieval — both branches execute in parallel:
   a. Semantic: chunk-level cosine similarity search via `searchChunksBySimilarity` (top 20 candidates), filtered to published notes whose semantic index is current and non-stale
      chunks grouped by note slug (≤2 chunks per note)
   b. Lexical/topic: bounded natural-language topic tokens extracted from the query, matched via title/tags/category ILIKE search in `searchNotesByLexical` (top 10 candidates), also filtered to published notes with current semantic indexes
   c. Candidate fusion: semantic results fill slots first (ranked by cosine distance); lexical-only notes
      (not already in the semantic set) append in publication-date order; combined slate capped at 5 notes
7. API route applies confidence gating from semantic cosine-distance tiers:
   - high confidence: continues to the normal grounded LLM answer path
   - borderline confidence: continues to the LLM path with an explicit limited-coverage instruction that frames the evidence as adjacent or partial
   - low confidence or empty retrieval: the reply says that no note covers the question and points to
     the closest ones, without answering it (see "Questions no note covers"). Nothing that was
     retrieved is used, and the flow ends here, apart from step 16
   Lexical/topic matches support candidate selection and can make lexical-only retrieval borderline, but semantic distance remains the primary cutoff for blocking irrelevant nearest-neighbor chunks.
   High and borderline requests continue to step 8.
   Before the gate, a question about the author's work may leave for the portfolio's text: see
   "Questions about the author's work"
8. API route builds the LLM prompt:
     [system message: personality block + COMPONENT_PROMPT, both from personality.ts]
     + [recent conversation as earlier turns — context, never evidence]
     + [last message: the open note's name, retrieved note evidence to paraphrase/synthesize (publication
       date, chunks with section headings, lexical-only notes with takeaway, numbered lists, and the ids of
       everything a component can show), then the quoted question and a short reminder]
9. API route calls OpenRouter with the primary free chat model (`nvidia/nemotron-3-ultra-550b-a55b:free` by default, overrideable via `OPENROUTER_MODEL`) and `stream: true`; the adapter moves on to `OPENROUTER_FALLBACK_MODEL` (`nvidia/nemotron-3.5-super-vl:free` by default) and then to `openrouter/free` for rate limits, temporary provider failures, timeouts, in-band SSE `error` events, zero-visible-content stream completions, stalled streams (no data for 15s), and no readable text in time. For the first two defaults the request also has `reasoning: { effort: 'none' }`; see [Thinking](#the-stream). The notes that were found are sent to the visitor before this request
10. OpenRouter streams tokens → the adapter forwards only visible `delta.content` SSE chunks (reasoning fields are ignored) → API route holds back the model's block, checks the links, and sends the text on. If every model fails, or nothing readable comes, the stream ends with an `error` event. Retrieval failures return a `503`: embedding the query also calls OpenRouter, so a rejected key or an outage surfaces there first. The client has fixed words for both and never shows the response body.
11. Frontend renders tokens as they arrive
12. Before starting the stream, API route calls `recordCitations(citedSlugs)` to insert
    citation_events rows for each retrieved note slug (fire-and-forget; does not block streaming)
13. The events go out in the order given under "The stream"
14. The chat pane shows the notes: "Reading now" from `sources`, then "From these notes" from `used`,
    each linked to its section. Without notes there are none
15. Links in the text go to published notes only; see "The stream"
16. Once the last event is sent, API route saves the question and answer, then closes the stream
    (see Conversations).
```

**Latency strategy:** Streaming is the primary UX fix for perceived latency. Gemini Flash targets ~400–600 ms TTFT. Semantic and lexical/topic retrieval execute in parallel via `Promise.all`, so hybrid fusion adds no serial latency. Retrieval limits remain small (20 semantic chunks, 10 lexical notes, 5 fused notes) and deterministic for bounded latency control. Prompt size stays compact (note summary + bounded evidence excerpts), not full bodies.

**Current retrieval (CHAT-04D through CHAT-07D shipped):** `POST /api/chat` now has a short social-intent lane before retrieval for lightweight conversational turns, followed by a catalog lane for questions about the note collection itself. Non-social requests continue through `assembleContext()`, which expands narrow local aliases for semantic embedding, then runs semantic chunk retrieval and lexical/topic note retrieval in parallel. Both retrieval branches are filtered to published notes whose semantic index is `current`, has note-level embedding metadata, has an indexed/source timestamp, and is not older than the saved note content. Semantic chunks are grouped by note (≤2 chunks per note) and ranked by cosine distance. Lexical/topic retrieval reduces the original query to a bounded set of meaningful lowercase terms, dropping stop words, duplicates, and punctuation before matching title, category, and tags; this lets full questions provide support for terms such as RAG, embeddings, security, documentation, agents, and loop prompts without turning the entire question into a noisy substring. Lexical-only notes not already in the semantic set are appended in publication-date order. The combined slate is capped at 5 distinct notes. Semantic notes contribute title, section headings, and chunk evidence labeled for paraphrase; lexical-only notes contribute title and takeaway evidence labeled for synthesis. Full note bodies are never sent to the LLM. Confidence gating uses semantic distance tiers exposed on assembled context metadata: high-confidence evidence proceeds to the normal LLM answer path, borderline evidence proceeds to a stricter limited-coverage prompt that must identify the evidence as adjacent or partial, and low-confidence retrieval streams an index-grounded steer without nearest-neighbor related/source links. The steer's index is built from the same `listPublishedNoteCatalog()` helper the catalog lane uses, so there is one corpus-listing query in the codebase, and it is scoped to the low tier only — the high and borderline paths are unchanged and never receive it. Lexical/topic matches are supporting evidence; they do not override a clearly irrelevant semantic distance.

**Source transparency:** the notes shown with an answer come from what was retrieved, never from the model's prose. `describeFound()` in `chat-components.ts` turns the evidence into `sources`: published notes only, each with the author's own words from its closest passage. The model may narrow these down to the ones it used, by slug. High, borderline and catalog answers have them; the not-covered, curated and social replies never do. Full note bodies never reach the browser.

### Questions about the author's work

Notes say what the author thinks. What they built, where they work and how to reach them is in the portfolio's content file. `chat-portfolio.ts` decides from the words of the question, the search result and the last answer, before the one model request:

| The question | Answered from |
|---|---|
| Is about what I wrote, or about the open note | Notes |
| Names a project ("Tell me about BFR") | The notes, if every named project is in a found note's title or takeaway or at least twice in its text. Otherwise the portfolio. For what a project is built with, only a high-confidence match keeps it with the notes |
| Names an employer, a university or a lab from the content file ("What did you build at Canada West Land?") | The portfolio, unless a found note is about it, by the same measure |
| Goes on about an answer from the portfolio ("What is it built with?") | The portfolio, unless it has a subject of its own that the notes cover |
| Is only about who the author is, their work, studies, projects as a set, skills, contact, pay or availability | The portfolio, whatever the search found |
| Is about one of those and something else ("Do you know Rust?") | The notes with high confidence. With borderline confidence too, unless the portfolio has all of those words and the found notes none. Otherwise the portfolio |
| Anything else | As before |

- **Asking for the portfolio itself** ("Can I see your portfolio?") is none of these. `asksForPortfolioItself()` runs before the catalog lane, so there is no search and no model request. The reply is `PORTFOLIO_REPLY`, with a link to the front page: no `label`, and `isSource: false`. It never waits for the content file, because the address is fixed. A question after it goes on from the portfolio.
- **The words that only ask to be shown something** ("can I see", "take me to", "where can I find") don't count as a subject of their own. `ASKS_TO_BE_SHOWN` takes them out before a question is read.
- **The names of employers, universities and labs** come from the lines of the file: dated entries in the resume, and headings such as "UBC Department of Psychology". `findNamedOrganisation()` needs the full name. One of a single word also needs its capital, or "at", "for" or "from" before it.
- **The request** has `PORTFOLIO_PROMPT`, the earlier turns, and `choosePortfolioText()` with the quoted question. No notes. Any link the model writes is taken out.
- **The answer** has no `sources`, records no citation, and has `portfolio: { label, url, isSource: true }` in its extras, which are saved with it. An answer from notes gets the link too, with `isSource: false`, when the question names a project and the answer does as well.
- **The content file** is read while the search runs, for questions that get that far. A question for the notes uses the copy in memory or none. Only a question the notes may not answer waits, 1.5 seconds at most. Without a copy, or with a `site` other than `https://adenguo.com` (or localhost in development), everything works as if there were no portfolio.
- **When changing the rules**, print the choice for a list of questions at every confidence and read it. See [TESTING.md](TESTING.md#testing-questions-about-the-authors-work).

### The stream

An answer is a series of `data:` events, in this order:

| Event | When |
|---|---|
| `{ sources: [{ slug, title, category, publishedAt, minutes, quote }] }` | At once, before the model is asked, if the answer is based on notes: high, borderline and catalog answers |
| Text, in OpenAI's streaming format | As the model writes it |
| `{ used, component, suggestions }` | Once, after the text, for the same answers as `sources` |
| `[DONE]` | Last, after a complete answer |
| `{ error: { message } }` | Last, in place of the two above, when there is no answer or it was cut short |

- **`sources`** is every note that was found. `quote` is `{ text, section }` from the closest passage that can be quoted, or null.
- **`used`** is the notes the model says it used, in the order of the prompt: the same fields with a `section` in place of `quote`. The section is the one the component shows for that note, or else the closest passage's; it is null when there is none. If it doesn't say, or says it wrongly, these are the notes in `sources`.
- **`component`** is filled in and ready to show, or null; see [Answer components](#answer-components).
- **`suggestions`** are up to two questions, `How does "A" connect to "B"?`, built in code from the links between the used notes. There is one per pair, and none for a pair that the visitor already asked about, with both titles in the question, or that a comparison or map in this answer already shows.
- Only text events have `choices`, so a client that doesn't know the others reads them as empty text.

**When there is no answer.** The reply is already on its way when the model is asked, so a failure can't change its status code. If every model fails, takes too long or writes only a block or white space, a retrieval answer ends with an `error` event, a catalog answer becomes `buildCatalogFallbackResponse()`, and a not-covered reply becomes the fixed one. An answer that breaks off later ends with an `error` event too. After `error` nothing follows and nothing is saved. An answer whose text is complete, and which breaks off inside the model's block, counts as complete. The message in the event is fixed text; tell the two apart by whether any text came before.

**Models.** All are free, and no model is asked twice for one question:

1. `OPENROUTER_MODEL`, Nemotron 3 Ultra by default
2. `OPENROUTER_FALLBACK_MODEL`, Nemotron 3.5 Super (`nvidia/nemotron-3.5-super-vl:free`) by default
3. `openrouter/free`, which picks any free model that is available

A model that fails before any readable text is left out for five minutes (`MODEL_FAILURE_MEMORY_MS`), which saves visitors the wait and the account a request. When the first two have both failed, all are asked in the usual order, so the weak last resort never answers alone after a passing error. A model that answers is back at once. This is kept in the server's memory, so a restart forgets it. A visitor who stops, or an answer that breaks off, doesn't count as a failure.

**Time limits.** They are constants in `openrouter.ts`:

| Limit | Time | Restarts when data arrives |
|---|---|---|
| Response headers | 20 seconds | No |
| Silence while reading, before and after the first text | 15 seconds | Yes, on any data |
| First text, counted from sending the request | 12 seconds, or 30 for the last model to be asked | No |
| Next text, once an answer has started | 30 seconds | Only on readable text or part of the block |

- **A model that is gone:** a `404` means that no provider offers the model, for now or for good. The next one is asked at once. The server log names each model that failed and why, and never holds text from a question, an answer or a note.
- **Thinking:** the default model thinks at its highest effort unless told not to, which visitors would only see as a wait: with it on, it had written nothing to read after 150 seconds. So the request turns it off, for the models in `CAN_SKIP_THINKING` alone. OpenRouter answers `400` when a model that must think is told not to, a `400` isn't retried, and `openrouter/free` can pick such a model.
- **What passes for text:** only what the visitor could read. Keep-alive lines, hidden reasoning, white space, the block and an unfinished link don't count. The route says so through `isReadable`, with the same checks that the text goes through later.
- **When a limit passes** before the first text, the request is cancelled and the next model is asked. If the last one runs out of time too, the reply is the one described above for when every model fails.
- **Longest wait:** 54 seconds from the first model request: 12, 12 and 30. So the last resort always has its full time within a minute. Counting the message, loading the conversation and searching the notes come before that and have no limit of their own.
- **After the first text** there is no limit on the whole answer, so a long one is never cut off for its length. The limit on the next text ends an answer that hangs while keep-alive lines still arrive. It is as long as the one for the first text because the model may think again halfway, and only time spent waiting for the model counts, not a slow reader.
- **A visitor who stops or leaves** ends the request to OpenRouter. On Node the stream is cancelled at once. Bun doesn't report it, so `watchVisitor()` in `answer-stream.ts` checks every half second whether the connection still has a remote address.

**Links.** The model writes them, so `createLinkCheck()` goes over the text of every answer as it streams. A link to a published note goes through; any other keeps its words and loses the link. All other square brackets are dropped. A link waits until it is complete. If the published notes can't be loaded, the answer has no links, no component and no suggestions.

### Follow-ups and the open note

Only questions that reach retrieval get this; the curated, social and catalog lanes ignore the conversation. It is all done in code, because rewriting the question with the model would double the cost of every message.

**Recent conversation** (`recentExchanges()`): at most the last 8 messages and 6,000 characters, with each earlier answer cut to 800. Whole exchanges are dropped, oldest first, so it always starts with a visitor message. If it can't be loaded, the question is answered on its own.

**Search.** The question is searched for alone. It may also be searched for together with the last question and the titles of the notes that answer used (its saved `used`), skipping small talk. Those two distances can't be compared: titles bring any question close to those notes, even one about pasta. So the question's own distance decides:

| The question | Evidence |
|---|---|
| Has no subject of its own ("what about the second one?", "why?") | The search with the last question |
| Is further than 0.85 from every note | Its own search, which means not covered |
| Is a high-confidence match and doesn't point back | Its own search |
| Is a high-confidence match and points back ("how does that compare with…") | Its own search, plus the best note of the other |
| Is a weaker match, and points back, has three words or fewer, or is closest to the note that led the last answer | The search with the last question, as limited coverage. The question's own best note is added if it was at least borderline |
| Any other | Its own search |

If the search with the last question is itself low confidence, the question's own search is used. The confidence thresholds are the same for both.

**Open note.** Without a conversation, the open note takes the place of the last question's notes.

- A question about "this note" always counts as covered and is answered from that note: its takeaway and two best passages. With no other subject, those are the two passages closest to the note as a whole, and nothing is searched for. Another note is added only for a high-confidence match, to compare with. If the question matches the note's passages poorly, the answer is limited coverage.
- "What should I read after this one?" and a few questions like it get the open note and up to four published notes that it is linked with, by takeaway: first the ones it links to, then the ones that link to it. The links are the same as in [Note connections](#note-connections). Nothing is searched for, and all of these notes are cited. The phrases are whole questions (`READ_NEXT` in `chat-follow-up.ts`), so one with a subject of its own is searched for as usual, and so is one about a note without links.
- For any other covered question, the takeaway and two best passages go in the prompt. The note is cited only if the search found it too.
- While the note's semantic index is out of date, only its takeaway is used.

**Prompt.** Earlier turns come before the last message, and all evidence is in the last message. `personality.ts` says that earlier turns, including the assistant's own answers, are never evidence. The code guarantees that separation; whether the model obeys can only be judged with the live audit.

### Questions no note covers

When retrieval fails the confidence gate, the model gets a list of the published notes instead of evidence. It may point to the closest ones and never answers the question itself (RESOLVED-28).

**What the model gets**

- **System prompt:** the personality block plus `NOT_COVERED_INSTRUCTION` from the route. Say plainly that no note covers this, link one to three close notes and say what each covers, or stop there if none is close. Never answer, not even from a takeaway.
- **Index** (`buildNoteIndex()`): title, slug, date, category, tags and takeaway of every published note, from `listPublishedNoteCatalog()`. No bodies, no passages, no drafts, and nothing that the search found.
- **The visitor's earlier questions**, at most four, so that "what about that?" makes sense.

**What it doesn't get**

- **Earlier answers.** They repeat what the notes say, so the model could answer from them.
- **The open note.** It is in the index like any other note, but not named as the one on screen: the personality block says to answer from an open note, which is wrong here. The reply can therefore link to the note the visitor is already reading.

**Links** are checked as in [every other answer](#the-stream). The reply can link to any published note, because all of them are in the index. A block the model writes anyway is held back and dropped.

**The fixed reply** (`buildFixedSteer()`) names up to three notes that have a tag whose every word is in the question, or says that none is close. It is used when:

- every model fails or takes too long, or the reply is empty, only white space or only a block
- an error or a lost connection ends the reply before its first word
- the index can't be loaded or nothing is published, in which case the model isn't asked

Nothing is sent before the first word, so the visitor gets one reply or the other and never parts of both. Once words are out they stay. A reply that breaks off after that is shown as it is and isn't saved, like any other answer. The fixed reply is saved.

The model is asked once per message, plus the usual retry with the second model. The code guarantees everything above except that the model obeys its instruction, which only the live audit can show.

### Conversations

The server keeps each visitor's conversation for 24 hours. The chat pane loads it, and `POST /api/chat` uses the recent part of it for follow-ups.

- **Table `chat_messages`** in the `glass_atlas` schema: `id`, `session_hash`, `role` (`user` or `assistant`), `content`, `note_slug` (the published note that was open, on both the question and the answer, or null), `extras` (JSON: `{ sources, used, component, suggestions }`, exactly as sent, or `{ action, links }` for the guide's own answers, or null for an answer without them), `created_at`. Indexed on (`session_hash`, `created_at`) and on `created_at`. All access goes through `db/chat-messages.ts`. The Techy project has its own `public.chat_messages`; the two are unrelated.
- **Identity** is the `chat_session` cookie, which lasts a year. Only its hash is stored.
- **Saving:** the question and its answer are saved together, in one statement, when the answer finishes. Both rows get the time the question was sent, so they stay together and expire together. This covers every kind of answer, including the curated, social, catalog and not-covered ones. The stream stays open while saving, for 3 seconds at most. A save that fails is logged without message text and never changes the answer.
- **What isn't saved:** an answer that fails, comes back empty, is cut short by the provider, or is stopped by the visitor, whether by the button or by leaving the site.
- **Reading:** `GET /api/chat` returns `{ messages: [{ role, content, noteSlug, extras, createdAt }] }`, oldest first, from the last 24 hours. The cookie is the only way to choose a conversation. Without a valid cookie the list is empty and the database isn't asked.
- **Starting over:** `DELETE /api/chat` deletes the caller's messages and returns 204. It does not reset the message limit. An answer to a question asked before that, in another tab for example, isn't saved any more: `chat-messages.ts` remembers for an hour when each visitor started over, and checks before and after saving. That memory belongs to one server process, which is all the site runs. While a deploy swaps two processes, an answer from the old one could still be saved.
- **Deleting:** every read ignores messages that are 24 hours old. One timer, set for the moment the oldest message expires, deletes them; with nothing stored there is no timer. The same clean-up runs once at server start (`init` in `hooks.server.ts`), without delaying it. After a failure it tries again in a minute, then waits twice as long each time, up to a day. Never poll the database on a fixed interval: that kept the shared Neon compute awake and used up its monthly hours (see AGENTS.md, 2026-07-14).

### Handoffs

A visitor can take their conversation to the guide on adenguo.com, and the guide's conversation back here. The two sites share no cookie, so the guide has a session of its own and gets a copy. What the portfolio sees is in [GUIDE_API.md](GUIDE_API.md).

1. `POST /api/chat/handoff` makes a random code and stores its hash. It refuses a request whose `Origin` isn't this site, and one without a saved conversation.
2. `PortfolioLink.svelte` asks for the code when the visitor presses the link under an answer, waits two seconds at most, and goes to `https://adenguo.com<path>#handoff=<code>`. The `href` itself never has a code. In the portfolio's Glass Atlas window, a frame on another site, the `SameSite=Lax` chat cookie isn't sent, so there the link is plain and opens a new window.
3. The visitor arrives on adenguo.com with the code, and the portfolio sends it to `POST /api/guide/handoff`.
4. `exchangeHandoffCode()` uses the code and copies the messages in one SQL statement. The database locks the row, so of two simultaneous requests one gets the copy and the other a 404. If the copy fails, the code isn't used up.

The way back mirrors it:

1. `POST /api/guide/return` makes the code, for the token's conversation. Its hash has a prefix (`hashReturnCode()`), so neither exchange takes the other's codes.
2. The script at the top of `app.html` takes `#handoff=` and `#question=` out of the address and leaves them for `arrival.ts`. The layout loads the conversation on every page that has a code, also one without a chat.
3. `conversation.load()` sends the code to `POST /api/chat/return` before it reads the saved conversation. Questions asked meanwhile wait for that, so they go out with the right cookie.
4. Without a valid chat cookie, `exchangeHandoffCode()` fills a new session, and the response sets the cookie. With one, `mergeHandoffCode()` adds the messages that conversation lacks: those without a message of the same time, role and words. Merges into one conversation wait for each other in memory, because two at once would both find the same message missing. The site runs as one process.

- **In the portfolio's window** the chat doesn't load the conversation. `askInNewTab()` opens `/ask` in a new tab with the question, and with a code if the portfolio around the frame gives one. The rules for its messages and for a question in an address are in [GUIDE_API.md](GUIDE_API.md#the-way-back).
- **An answer the guide gave** is saved with `{ action, links }`, also when both are empty. That is how the chat here knows it: it shows the buttons and says that the answer comes from the portfolio, and a follow-up goes to the portfolio's text. In place of an answer that was only an action, it shows "My portfolio was asked to close every window."
- **Table `chat_handoffs`** in the `glass_atlas` schema: `id`, `session_hash`, `code_hash`, `guide_session_hash`, `created_at`. `code_hash` and `guide_session_hash` are unique. While a code is unused, `session_hash` is the session it copies from. Using it for a new session empties `code_hash`, fills `guide_session_hash` with the new session, of either site (`newSessionHash` in the code), and sets `session_hash` to the one whose limit counts. A merge deletes the row.
- **Copies** are ordinary rows in `chat_messages` under the other session, with the original times and extras. Reading, starting over and deleting work as described above, and the two copies don't affect each other.
- **The limit:** `consumeMessage()` looks every session up in `chat_handoffs`, of the chat and of the guide, and counts against the row in `chat_rate_limits` of the session it finds. A session that no handoff made has a row of its own. An exchange passes on the first session of a chain, so one lookup is enough however often a visitor changes sites. A merge changes no limits: each of the two sessions keeps the one it has. The link between the two sessions therefore stays after the messages are gone, like the counters in `chat_rate_limits`. It holds two hashes and a time, nothing else.
- **Unused codes** stop working after five minutes. They are deleted when the next code is made, when the visitor starts over, and with the clean-up of expired messages and at server start. They have no timer of their own, which would wake the database.
- **Guide tokens** are hashed with a prefix, so a guide token and a chat cookie never open each other's conversation.

### What the guide answers from

The portfolio publishes its content as one file, described in [GUIDE_API.md](GUIDE_API.md#the-content-file). `portfolio-content.ts` keeps a checked copy in memory.

`choosePortfolioText()` picks what goes in the prompt, without any request, because every question would wait for it. It returns the text, the apps the question names, the apps it is about, and the sections in the text.

- **The limit** is 10,000 characters, about 2,500 tokens. The whole file is about 14,000 tokens, which the free models read slowly and use badly. If a file ever fits the limit, all of it is sent.
- **Always:** one line for each app with its id, summary and section ids. When nothing fits the question, that is all, and `sections` is empty.
- **What a question is about:** the apps it names. Without a name, "this" is the open app, and "it", a question of three words or fewer, or one without a subject goes on about the app last talked about. "How does it compare to Cloo?" is about both.
- **An app the question is about** gets its sections until its part of the room is full, best match first. Compared apps get equal parts, and a small one leaves the rest of its part to the others.
- **Other questions** are matched by their words against every section. Rare words and words in a section's name count more. No section gets more than 1,700 characters, so several apps fit.
- **`TOPICS`** covers what visitors ask in other words than the pages use: work, studies, skills, contact and pay, projects, the author. It names sections by id, and one that no longer exists is skipped.
- **A section that is too long** keeps its first line and the whole lines that match best, with their headings, and is marked "Shortened".
- **How the portfolio itself was made** isn't in the file. A question about that gets no section, because its words would only find how the projects were made.

### How the guide answers

`POST /api/guide`, in this order. It uses the chat's models, limits and stream; see [The stream](#the-stream).

1. **Check** the body (400), the content file (503) and the message limit (429, or 503). The file comes before the count, so an outage costs a visitor nothing.
2. **Small talk** gets a fixed reply. Asked who answers, it says that it is an AI.
3. **A plain command** is done without a model: open one place or two, switch view, close, minimise, maximise or tidy up windows, light or dark. It is one only if nothing is left after the verb, the names and filler words, so "close BFR and tell me about Cloo" goes to the model. Except for closing one app, a window or theme command goes out without text (`comesAlone()`), because only the portfolio knows what came of it. "My portfolio was asked to close every window." is saved in its place. The model gets that as the earlier answer, and `GET /api/guide` leaves it out.
4. **A clear question** has its action decided in code, and sent before the model is asked: a comparison of two apps, or how to reach the author, which includes pay and availability.
5. **The model** answers from `choosePortfolioText()`, the last turns and the place on screen, with `GUIDE_PROMPT` and `GUIDE_REMINDER`, and `HOW_IT_IS_MADE` when it asks what something is built with. There is no search, so no embedding request. When the question isn't about an app, it also gets the titles of up to 50 published notes, only to offer them as links.

**The first line.** Before its answer the model writes `<<<{"covered":true,"open":"bfr/scaling","links":["bfr-site"]}>>>`, or `"compare"` with two places in place of `"open"`. It comes first, unlike the chat's block, because the site should open something while the answer is still being read. `guide-block.ts` hides it from the visitor:

- Anything from `<<<`, a code fence or `{` to its end is hidden, wherever it is. An answer of a few sentences has no use for those.
- Only a block before the text counts. Code fences, missing marks and missing last brackets are accepted. One that breaks off is hidden up to the answer, or up to the end.
- `isReadable` uses the same function, so a model that writes only this line is followed by the next model.

**The action.** Every place the model names is looked up in the content file. An unknown app or section drops the action, and an unknown spot is left out. When the line is missing, or its action was dropped, the best section opens if the question is about exactly one app. `"covered":false` opens nothing, and neither does "don't open anything".

**The links** are ids from the content file's list, or published notes. The model never sees an address. The text itself goes through `createIdCheck()`, which writes an address or title where the model put an id, and `createLinkCheck([])`, which leaves no link in it. An answer that says something isn't on here gets the email address as well.

**What can't be changed by text.** The rules are in the system message and at the very end. The visitor's words are quoted. Content, titles, earlier turns and the question can still persuade a small model to write something odd, but the only things it can cause are a valid place being opened and a listed link. It can't close, move or restyle anything: `chooseAction()` returns only `open` and `compare`.

### The chat pane

Everything is in `src/lib/components/chat/`, in layers that don't know the ones above them:

| Layer | File | What it does |
|---|---|---|
| Reader | `src/lib/utils/chat-stream.ts` | Turns a response body into typed events: `sources`, `text`, `extras`, `error`, `end`. Checks every field, also of saved messages, and skips what it doesn't know. An answer component with anything wrong in it is left out whole |
| Store | `conversation.svelte.ts` | The one conversation, shared by every page: `exchanges`, `draft`, `limit`, `announcement`, `pickedId`, `readMarks`, `isLoaded`, `isArriving`, `arrivalError`, and `load()`, `ask()`, `retry()`, `stop()`, `delete()`, `choose()`, `makeHandoffCode()` |
| Arrival | `arrival.ts` | What a visitor brings from the portfolio, `isFramed`, and asking in a new tab from its window |
| Text | `src/lib/utils/chat-markdown.ts`, `answer-words.ts`, `answer-parser.svelte.ts`, `AnswerText.svelte` | Markdown as a small tree, cut to the words that show, then as elements. No HTML string is ever made from it. While an answer arrives, marks that can still become something else are left out |
| Pace | `src/lib/utils/answer-pacing.ts`, `answer-flow.ts`, `follow-end.ts` | How many characters of the words to show, frame by frame; when that applies to an exchange; keeping the end in view. Rules: [MOTION.md](MOTION.md) section 3 |
| Pieces | `QuestionBox`, `StorageNotice`, `QuestionChips`, `Answer`, `UsedNotes`, `PortfolioLink`, `FoundPassages`, `EarlierExchanges`, `LimitReached` | One part of the chat each |
| Answer components | `AnswerComponent.svelte`, with `Compare`, `ReadingPath`, `Timeline`, `Passage`, `NoteMap` and `Steps` | The first picks the component and gives it colours and room. `NoteTitle`, `Quote`, `SectionLink` and `OneAtATime` are the parts they share. `NoteMap` is `PaneMap.svelte` in the pane's colours |
| Pane | `ChatPane.svelte` | Puts the pieces together, newest answer on top, with a link to `/ask`. `example` is an answer to show while there is no conversation, `beside` draws the page's own notes at both sides, and `place` fits it to the page, a column or a sheet. Used on home and on note pages; the error page uses only the question box and notice |
| Note page | `NoteChat.svelte` | `ChatPane` in a column or a sheet, and the bar that opens it (see [Chat on a note page](#chat-on-a-note-page)) |
| Full page | `FullChat.svelte` | The same pieces as a whole page, oldest question first. Used on `/ask` |

- **An exchange** is a question with its answer and one `state`: `waiting`, `waiting-long` (3 seconds without text), `writing`, `done`, `stopped`, `cut-short`, `no-answer`, `search-down` (503) or `unreachable`. A `429` leaves no exchange: the question goes back in the box and `limit` holds the words from `formatChatLimitMessage()`.
- **`text` and `shown`:** `text` is always everything that arrived. `shown` is how many characters of its words are on screen, and is only set while they flow in, or after Stop. Anything that copies, saves or compares uses `text`.
- **Loading** starts after the page is on screen, once per visit. A failed load is silent, because the chat works without it. A page that the browser brings back from its cache loads again.
- **Moving to another page** of the site keeps an answer coming. A reload or closing the tab stops it. Another question stops the one before.
- **Next question:** it is only sent once the last answer or deletion is finished on the server, so follow-ups always see the saved conversation.
- **Other tabs:** deleting the conversation empties it in every open tab, through a `chat-deleted` entry in `localStorage` that holds only a time.
- **For screen readers:** one `role="status"` line says that the notes are being searched, then that the answer is ready and from which notes. The answer is outside it. The focus stays in the question box; if the button that has it goes away, it moves to the question's heading.
- **Components** show once the answer is complete and its last word is on screen. A new one needs three things: reading in `readComponent()` (`chat-stream.ts`), a branch in `AnswerComponent.svelte`, and words for the announcement in `describeComponent()` (`conversation.svelte.ts`). Until then it is skipped and the text still shows. The pane is a size container named `chat`, and sets `--pad` and `--out` for pieces that reach its edge.
- **What a visitor chose** in a component (a point in Compare, a note on a timeline, a step, a link on a map, an opened passage) is `exchange.choice`, and the earlier answer they brought back is `conversation.pickedId`. Both are only in memory: they survive a visit to a note and Back, not a reload.
- **Timeline positions** come from `placeDates()` in `src/lib/utils/timeline.ts`, for the width the line has. Days are never moved; only their buttons are, as little as needed, and into a second row when one is too short.
- **Read marks** (`read-marks.svelte.ts`) survive a reload too. `localStorage` holds the ticked notes' slugs and an end time 24 hours ahead, under `chat-read`, and nothing goes to the server. A mark is dropped when no reading path in the conversation has the note, so deleting the conversation or its expiry clears them. A failed load keeps them.

### Ask page

`src/routes/ask/` shows the whole conversation with `FullChat.svelte`. It reads no notes and no messages on the server: its `load` only says whether the visitor has the chat's cookie (`mayHaveChat`). Without it the page starts with the suggested questions; with it, it says that the conversation is loading until `conversation.isLoaded`, so a returning visitor never sees the empty chat first.

- **Place:** the page scrolls, not a box inside it. It opens with the newest question at the top of the window, and so does every new question. The last question's block is at least as tall as the window, so its answer grows into empty room. Once the text reaches the dock, the page follows it. Scrolling up stops that, so earlier messages can be read in peace. Back from a note returns to the place the reader left.
- **Question box:** docked with `position: sticky`. A phone's keyboard covers the bottom of the page without making it smaller, so the dock is raised by what `visualViewport` says is covered (`phoneKeyboard()` in `src/lib/utils/phone-keyboard.svelte.ts`, which the sheet on note pages uses too). A zoomed page is not mistaken for a keyboard.
- **Focus:** it stays in the question box after asking. With a phone's keyboard open, or after choosing a suggested question, it moves to the new question's heading, which also closes the keyboard. `scroll-margin` keeps whatever has the focus clear of the dock.
- **Headings:** a hidden `h1` and `h2`, then every question as an `h3`. A button before the conversation, visible when focused, skips to the question box.

### Home page

`src/routes/+page.server.ts` returns the promise of `loadHomePage()` (`src/lib/server/home-page.ts`) without awaiting it. The heading, the question box and the suggested questions are therefore on screen before the database answers, and the chat already works. If reading the notes fails, the promise gives `null`: the page says so, offers another try, and the chat stays usable.

- **What is sent:** how many notes are published; title, takeaway, category, date and reading minutes of the latest seven; the connections between all published notes, because an answer can bring in an older one; up to three notes that the latest links with; and the example answer. All from one query. Bodies and embeddings stay on the server.
- **Beside the chat** (from 1240px): the page gives `ChatPane` a `beside` snippet, which gets the notes of the answer on screen and whether they are `still` (see [MOTION.md](MOTION.md)). `NoteColumns.svelte` puts them in two columns with `withUsedNotes()` and `chain()`. Every pane is already wide enough to reach into the chat and is clipped at its column until an answer uses it, so nothing is measured in JavaScript. The columns and the answer share a grid row, so long columns make the chat pane taller. The answer's column is then its own `chat` container, because components have less room than the pane.
- **The example answer** is one the chat really gave, with its first sentence left out, in `src/lib/server/home-example.json`: `question`, `answer`, and `extras` as they are saved with a message. To change it, replace that file. It goes through `readExtras()` like a saved answer, and is left out when any note in its text, used notes or component isn't published. It is labelled "An example", and shows only once `conversation.isLoaded` says there is no conversation, so a returning visitor never sees it.
- **Back:** the page keeps the last notes it got in memory (browser only), so it is as tall as before at once and Back finds its place.

### Answer components

An answer can come with one of six components. The model only picks: it never writes quotes, titles, dates or links. `POST /api/chat` checks its choice, fills it in and sends it. The filled-in result is saved with the answer, so a later note edit can't break an open conversation.

`COMPONENT_PROMPT` in `personality.ts` says which kind of question gets which component, and that most get none. It is in the system message of high, borderline and catalog answers. `ANSWER_REMINDER` repeats that choice, and the rules that were missed most, right after the question at the very end of the message. The model answers without thinking first, so it acts on what it read last. The question is sent as a quoted JSON string, so it can't pass for the reminder. After its answer the model adds one block, with `component` null when there is none:

```
<<<atlas
{"used":["slug-a"],"component":{"use":"compare","notes":["slug-a","slug-b"],"points":[{"about":"What it saves","passages":["P2","P5"]}]}}
atlas>>>
```

| `use` | Fields |
|---|---|
| `compare` | `notes` (2), `points` (1–3: `about`, `passages` with one from each note) |
| `path` | `notes` (2–4: `note`, `why`) |
| `timeline` | `notes` (3–7, at least two of them dated) |
| `passage` | `passage` |
| `map` | `notes` (2–5) |
| `steps` | `list` |

Everything is in `src/lib/server/chat-components.ts`, in three steps. It is pure: the caller loads `listPublishedNoteTexts()` once and passes it in. The types the browser gets are in `src/lib/utils/chat-components.ts`.

**1. Ids: `labelEvidence()`.** Notes go by slug, passages by `P1`, `P2`…, and numbered lists by `L1`, `L2`…. Only what can be shown gets an id:

- A passage is a retrieved chunk that holds a paragraph, in a quote or not. Lists, tables, code, pictures and lines that only lead into something ("They have:") have none, and neither has a chunk that no longer matches the note.
- A numbered list has 2 to 20 steps and starts at 1. If the author breaks off and carries on the numbers in the same section, that is one list in several parts. Five lists at most per prompt.
- In the prompt, an id stands next to what it is for: `Passage P1` above the evidence, `List L1` with its steps cut to 80 characters. A quote that will be much shorter than its passage is written out as well. The open note has ids too; catalog notes have none, because their text isn't in the prompt.
- Notes that aren't published are left out. So is any text that would show the slug of one, from a `[[slug]]` without words of its own.

**2. The stream: `holdBackBlock()`.** Text goes out as it arrives. Nothing from `<<<atlas` onward does, in any letter case and however the bytes are split. Spaces, and anything that could be the start of the marker, wait for the next text. The held block is handed over just before the stream closes. A stream that fails or is stopped never hands one over.

**3. The block: `readBlock()`.** Every id must be one from step 1, counts must be in range, nothing may be repeated, and unknown fields are refused. `about` is at most 40 characters and `why` at most 140, both plain text: no markup, links, line breaks or invisible characters. Anything else drops the component, keeps the text and logs the reason, never the model's words. That includes a block that is unfinished, repeated, over 4,000 characters or followed by more text. `used` is checked on its own, and is null when missing or invalid.

What is shown then comes from the notes:

- **Quotes** are word for word, as the reader sees them, from the start of the passage to the last sentence end within 320 characters. They link to the nearest heading above them in the note. The heading stored with a chunk isn't used, because it can be a `#` line inside a code block.
- **Dates** are the publication date or null, never the creation date. A timeline puts undated notes last.
- **Timeline quotes** are the note's first passage in the prompt, or else its takeaway.
- **Links between notes** come from `findNoteConnections()`.

### Note save flow (admin)

```
1. Admin submits the note form in the browser
   - Cover media controls include a `media_type` selector (`image-jpeg` / `image-png` / `image-svg` / `image-gif` / `video-mp4`) paired with the cover media URL field
   - New-note route (`/admin/notes/new`): optional cover/inline file picks are staged locally (`blob:` preview URLs) and not uploaded immediately
   - On `Create note`, staged files call `POST /api/admin/media/upload-url`, upload to Railway Bucket via presigned `PUT`, then replace staged URLs with stable `/api/admin/media/access-url?key=...` paths before the form action posts
   - Edit route (`/admin/notes/[slug]/edit`): optional cover/inline uploads still use immediate presigned upload and URL insertion
2. Browser submits a SvelteKit form action (create or update) to the admin +page.server.ts handler
3. Auth.js session verified by middleware before the handler runs
4. Create actions generate the slug from the title with `slugify.ts`; edit actions keep the slug immutable and patch the note row in the notes table through `db/notes.ts` helpers, which also sync wiki-link rows when the body changes
5. Form action calls `reindexNoteAfterSave()` to regenerate semantic indexes in fail-soft mode:
   - Note-level: calls `embedText(body)` and stores the result in `notes.embedding` only after the fresh note vector is generated successfully
   - Chunk-level: splits body into section/paragraph chunks, builds metadata-enriched embedding payloads (`title`, `category`, `tags`, `series` + chunk text), embeds each chunk, then calls `replaceNoteChunks()` only after every chunk embedding is ready
   - Success records `semantic_index_status = 'current'`, clears `semantic_index_error`, writes `semantic_indexed_at`, and records `semantic_index_source_updated_at` from the saved note row's `updated_at` without advancing the content `updated_at`
6. If embedding calls fail or return malformed data, the action logs the error, preserves the previous note-level vector and chunk rows, records `semantic_index_status = 'failed'` plus an error message/source timestamp, and still completes the note save. Admin server loads shape these fields through `getSemanticIndexDisplay()` so `/admin` and `/admin/notes/[slug]/edit` warn when an index is pending, failed, or older than the saved note content; save and publish actions remain available while the warning is visible.
7. Form action calls SvelteKit redirect() to send the browser to /admin/notes/[slug]/edit
8. Browser navigates to the edit page
```

**Cover media and publication metadata:** The `image` column on the `notes` table stores either a pasted external URL or a stable app access path (`/api/admin/media/access-url?key=...`) generated after first-party upload. The `media_type` column stores one of `image-jpeg`, `image-png`, `image-svg`, `image-gif`, or `video-mp4` and defaults to `image-jpeg`. `published_at` and `series` store optional admin-entered publication metadata. First-party uploads use Railway Storage Buckets with short-lived presigned `PUT` URLs from `POST /api/admin/media/upload-url`, then render through short-lived presigned `GET` redirects from `GET /api/admin/media/access-url?key=...`. Public note surfaces dispatch by `media_type`: image types render with `<img>`, `video-mp4` renders with `<video controls preload="metadata">` (no autoplay), and cover containers enforce `aspect-ratio: 16/9`. If `image` is unset, no placeholder media is rendered. Bucket objects remain private; no permanent public bucket URLs are assumed.

**Inline body media embeds:** Markdown bodies may include `{{media ...}}` tokens for inline assets. Tokens are transformed in both admin preview and public note rendering by the shared `remarkInlineMediaEmbeds()` pass (`src/lib/utils/inline-media.ts`) before markdown is serialized to HTML. Supported keys are `src`, `type` (`image|video`), `align` (`left|center|wide|wrap`), `caption`, and `alt`; `.mp4` URLs infer `video` when `type` is omitted.

### Admin live preview flow (split-pane)

```
1. Admin types in the left CodeMirror pane
2. CodeMirror update listener syncs the full markdown string to Svelte `body` state
3. Preview pipeline transforms `body` locally via `renderPreview(body, resolvedSlugs)` in `src/lib/utils/markdown-preview.ts`:
   - applies `renderWikiLinks()` to convert `[[slug]]`/`[[slug|text]]` wiki-links (resolved → anchor; unresolved → `<span class="wiki-link-missing">`)
   - applies `remarkInlineMediaEmbeds()` to convert `{{media ...}}` tokens into semantic figure/img/video nodes
   - renders the resulting markdown to HTML using unified (remark-parse → remark-gfm → remark-rehype → rehype-stringify); no rehype-shiki (code is unhighlighted in preview — acceptable parity boundary)
   - returns a `PreviewResult`; on failure (`ok: false`) renders a non-blocking error notice
4. Preview pane updates immediately without route navigation, form submission, or API calls
5. If preview transform fails, editor input remains fully functional and save/publish actions are unaffected
```

**Preview fidelity boundary:** Admin live preview targets fast author feedback for structure and links (headings, lists, emphasis, blockquotes, tables, wiki-links). Minor visual differences versus the public note renderer (for example server-side code highlighting details) are acceptable.

### Note review flow (admin, optional)

```
1. Admin clicks Review in either /admin/notes/new or /admin/notes/[slug]/edit
2. Frontend POSTs { title, takeaway, body } to POST /api/admin/notes/review
3. API route validates payload and calls ai/review.ts with a free-tier OpenRouter model
4. OpenRouter streams critique tokens; API route forwards the stream to the client as SSE
5. Frontend renders compact structured critique and keeps Save draft/Publish fully independent
6. On upstream 429/503, client shows a visible error; no note data is mutated
```

The review UI is shared between both admin editors via `src/lib/components/admin/NoteReviewPanel.svelte`. Streaming transport/parsing lives in the client-safe utility `src/lib/utils/note-review.ts`, which consumes SSE tokens and updates panel state without touching save/publish flows.

### Admin quality warning flow

Editor-page quality checks are advisory only and split across a client-safe helper and a server-only composer so the same logic stays live while typing and reusable for any future server-only consumer:

- `getContentQualityWarnings()` (`src/lib/utils/quality-warnings.ts`) is a pure, client-safe mapper over current (possibly unsaved) `{ title, takeaway, body }` form state. It returns `missing-takeaway`, `no-internal-links` (zero `parseWikiLinks()` matches), and `weak-title` (via the deterministic `isWeakTitle()` heuristic: blank/too-short/single-word/placeholder-pattern, no LLM call) warnings. It has no `$lib/server` import, so it is called directly from `src/lib/components/admin/QualityWarningsPanel.svelte` and recomputes on every keystroke.
- `getNoteQualityWarnings()` (`src/lib/server/admin/quality-warnings.ts`) composes the same content warnings with a `semantic-index` warning reused from `getSemanticIndexDisplay()` (stale/failed/pending state derived from saved DB timestamps). It remains the full server-side mapper for any consumer that only has saved note state (e.g. a future admin list view).

`QualityWarningsPanel` renders inside `/admin/notes/new` and `/admin/notes/[slug]/edit` near the existing editor/status surfaces. The `new` editor has no saved note yet, so it only ever shows live content warnings; the `edit` editor additionally receives the semantic-index warning from its route `load` (computed once per page load from saved state, since that state doesn't change between saves) alongside the live content warnings. Save draft and Publish remain available when warnings are present.

### Agent authoring flow (`/write-post`, local, draft-only)

```
1. Author runs /write-post with a topic ("Let's do a post on X") and any targeting notes
2. Skill loads docs/VOICE.md, the category list, and existing note slugs (link targets) through `listNotes()`; if slugs cannot be loaded, it stops before drafting
3. Skill runs an extensive interview:
   - structured AskUserQuestion batches (angle, scope, audience, category/tags/series,
     length, which existing notes to link, where outside knowledge is welcome vs off-limits)
   - free-form follow-ups to capture the factual spine (claims, anecdotes, code) in the author's words
4. Skill drafts the full note in the canonical voice, grounded in the interview answers:
   - emits [[slug]] only for slugs that already exist; collects any named-but-missing targets
   - marks every passage drawing on outside (non-author) knowledge for the report
5. Skill calls the draft-review scorer (ai/draft-review.ts) → 0–100 score + per-dimension
   breakdown + flagged lines; the score is shown, never used to block (DECISIONS.md OPEN-01)
6. Skill invokes scripts/create-note.js with the draft payload:
   - slug generated via slugify; status HARD-FORCED to 'draft'
   - createNote() inserts the row and syncs [[...]] links into note_links
   - reindexNoteAfterSave() generates the note-level embedding and section/paragraph chunks
7. Skill verifies the saved draft via the app query layer: draft status, note-level embedding,
   semantic index status, chunk count, and outlink count
8. Skill reports to the terminal: slug, /admin/notes/<slug>/edit URL, review score,
   semantic index state, a "verify before publish" checklist of flagged outside-knowledge
   passages, any [[links]] whose targets don't exist yet, and suggested spots to add media manually
9. Author opens the draft in the admin editor to review, add images/media, and publish
```

This lane reuses the exact note-save pipeline (`createNote` + `reindexNoteAfterSave`), so an agent-authored draft is indistinguishable from a hand-authored one once saved — same wiki-link graph, same embeddings, same chunks. The only difference is the authoring surface. Nothing on this path publishes; publishing remains a deliberate human action in `/admin`.

### Wiki-link data model

Note bodies use Obsidian-style `[[slug]]` or `[[slug|display text]]` syntax to link between notes. These are stored as rows in the `note_links` table on every save:

- `source_slug` — the note being saved (FK → notes.slug, CASCADE DELETE)
- `target_slug` — the linked note slug (soft reference; target may not exist yet)
- `link_text` — display text when different from slug (null otherwise)

`getOutlinks(slug)` returns all links from a given note with their resolved `Note` objects (or null for unresolved). `renderWikiLinks(body, resolvedSlugs)` converts wiki-link syntax to markdown links (for resolved targets) or `<span class="wiki-link-missing">` (for forward references) in the admin live preview.

Public note pages and the admin draft preview page resolve wiki-links inside `renderMarkdown()` through the `remarkWikiLinks` plugin, which skips code. `noteTitles` holds published notes only: `[[slug]]` shows the target's title, and a link to anything unpublished or missing renders as plain text. Plain-text excerpts, such as note cards, use `stripWikiLinks()`.

### Note connections

`getNoteConnections()` in `db/notes.ts` returns every link between two published notes, with the author's words around it. Drafts and missing notes never appear. The notes list uses it for its row pictures, the notes map for its overlaps, and the note page for its linked notes; chat answers will use it too.

It takes one optional note to treat as published. Only the admin draft preview passes a draft.

| Field | Meaning |
|---|---|
| `sourceSlug`, `targetSlug` | The note with the link, and the note it goes to. The list can be passed straight to `note-panes.ts` |
| `words` | The author's link text, or the target's title when none was written |
| `sentence`, `wordsStart` | The sentence as plain text, and where `words` begins in it |
| `section` | `{ id, title }` of the nearest heading above the link, or `null` before the first heading. `/notes/{sourceSlug}#{id}` goes to that heading |

- **Read from the note bodies**, not from `note_links`, so the words are always the author's current text. Links written in code don't count, just as they aren't links on the page.
- **One connection per direction**, taken from the first link in the source note. Two notes that link both ways give two connections, so both sentences are available; `note-panes.ts` treats them as one pair.
- **Finding the sentence** happens in `src/lib/utils/note-connections.ts`, within one paragraph, list item, table cell or heading. Full stops inside links, code and common abbreviations don't end a sentence.
- **Section ids** are made in `src/lib/utils/note-markdown.ts`, the Markdown steps that `renderMarkdown()` also uses, so the two always agree. An id is `section-` plus the heading's words, with `-2`, `-3` for repeats. Rewording a heading changes its id. The admin live preview has no ids.
- Each call reads and parses every published note that contains a link: about 30 ms for the current seven notes. Call it once per page load.
- `readHeadings()` in `note-markdown.ts` lists a note's headings with the same ids, for the contents.

### Note page

`loadNotePage(slug, { drafts })` in `src/lib/server/note-page.ts` returns everything `NoteDetail.svelte` shows. Both routes that use it are thin wrappers.

- **Drafts:** it answers 404 for anything unpublished unless `drafts` is set, which only `/admin/notes/[slug]/preview` does. Every other note in the result is published in both cases, so a preview never shows a second draft and a public page never shows any.
- **`linked`** — notes the author linked, in either direction, from `getNoteConnections()`. The note's own links come first. Each note appears once, with the words and sentence of every link between the two.
- **`similar`** — up to three published notes from `getRelatedNotes()`, leaving out the ones already in `linked`. The page says they were found by the site.
- **`contents`** — first, second and third-level headings. "Opening" comes first when there is text before the first heading. A first heading that repeats the title is left out and hidden, but keeps its id.
- **Size:** no Markdown source, embeddings or index state reach the browser, and no other note's body.

### Chat on a note page

`NoteDetail.svelte` adds `NoteChat.svelte` when it is given `withChat`, which only `/notes/[slug]` does. The draft preview has no chat, because the server never answers about a draft.

- **From 1240px** the chat is a sticky column that scrolls inside itself. **Below that** a bar at the bottom opens it in a sheet, next to a button for the contents. The server can't know the width, so it sends the column and the bar and CSS shows one; in the browser a `MediaQuery` then keeps only one chat pane in the page, so there is one live region. Crossing 1240px closes the sheet; the conversation and what was typed stay.
- **Which note is open** is `note.slug`, passed down as `noteSlug` and read when a question is sent. Moving to another note keeps the component and changes the slug. Asking again after a failure uses the note the question was first asked on. An answer whose "this note" was another one is labelled "Asked on another note".
- **Questions to try** are `noteQuestions()` in `suggested-questions.ts`: what this note is about and, if it has links, what to read after it. The server recognises both (see [Follow-ups and the open note](#follow-ups-and-the-open-note)).
- **The sheet** (`src/lib/components/ui/Sheet.svelte`) is a native modal `<dialog>`: the browser traps the focus, closes it with Escape and gives the focus back. Its content is made when it first opens and then kept, so it reopens where the reader left it. A link to a place on the same page closes it at once. A link to another page closes it when that page is ready. It stays above a phone's keyboard, and asking with the keyboard open moves the focus to the question, which closes the keyboard.
- **An answer that arrives while the sheet is closed** is not announced, and the bar doesn't change. Closing the sheet means going back to reading, and everyone gets the same: the answer is there when the sheet opens.
- **By keyboard**, a button at the start of the page, visible when focused, goes straight to the chat, which otherwise comes after the whole note.
- **The bar** is fixed. The body gets padding of the same height, so the footer ends above it, and the page gets `scroll-padding`, so nothing with the focus is behind it. Without scripts there is no bar, and the contents fold out above the body as in the preview.

### Notes map

The second view of `/notes`: one note and the notes it links with, in `PaneMap.svelte`.

- **Address:** `/notes?note={slug}#map`. `#map` opens the map and `note` is the chosen note, so reload, back, forward and shared links all keep it. Without `note`, or with an unknown one, the map starts at the note that links with the most others. Filters stay in the address while the map is open and don't affect it.
- **No request to move:** the page already has every published note's title, takeaway, date and links, and the server load doesn't read `note`, so choosing another note only changes the address.
- **Before scripts run**, the server has already drawn the map for `note`, and CSS shows it when `#map` is the target. The server never sees the hash. This also keeps the switch and every choice of note working without scripts.
- **More than five notes:** `PaneMap.svelte` keeps the five that link to each other most (`mapSet()`), and the chosen note is always one of them. The others are named under the map.

---

## Auth Model

| Actor | Auth mechanism | What they can access |
|---|---|---|
| Anonymous visitor | None (no session) | All public routes, and `/api/chat` for their own conversation |
| Visitor of adenguo.com | A random token in the `Authorization` header, from an allowed origin | `/api/guide` for their own conversation |
| Admin (site author) | GitHub OAuth via Auth.js | All `/admin/**` routes and `/api/admin/**` endpoints |

**Credential issuance:** The author signs in via GitHub OAuth. Auth.js validates the OAuth callback and issues a **stateless JWT session** (no DrizzleAdapter; no database session storage). Sessions are signed with `AUTH_SECRET` and stored in an HTTP-only cookie. Only the author's GitHub account is permitted, matched by its permanent numeric ID in `src/lib/server/auth/author.ts` (never by username, which can change hands). The Auth.js `signIn` callback refuses every other account, which lands on `/signin?error=AccessDenied`, and the `jwt` callback puts the ID in the token and drops any token without it, including those issued before this check.

**`trustHost` handling:** `AUTH_TRUST_HOST` is NOT set on Railway. In this codebase (`@auth/sveltekit@1.0.0`), `src/auth.ts` sets `trustHost: true` explicitly to avoid production host validation failures. Never set `trustHost: Boolean(env.AUTH_TRUST_HOST)` — that can force `false` in production and break OAuth callbacks.

**Production origins:** `https://glassatlas.dev` is the canonical production origin. Railway also serves `www.glassatlas.dev`, which the first handle in `hooks.server.ts` permanently redirects to the apex origin with the path and query intact. The Railway-provided `glass-atlas-production.up.railway.app` domain remains attached as a rollback/diagnostic path and is not redirected.

**`AUTH_URL` handling:** Keep `AUTH_URL` unset on Railway for the installed `@auth/sveltekit@1.0.0` integration. Auth.js derives the callback origin from the request host; setting `AUTH_URL` previously produced redundant base-path warnings and contributed to ambiguous action routing (`UnknownAction`). The production GitHub OAuth app must allow the exact callback URL `https://glassatlas.dev/auth/callback/github`.

**Credential verification:** `src/hooks.server.ts` calls `event.locals.auth()` on every `/admin/**` request. The guard checks `isAuthorSession()`, not only that a session exists, and matches on `event.route.id` as well as the path, because SvelteKit decodes addresses such as `/%61dmin` before routing. Without the author's session, `/admin/**` redirects to `/signin` (the custom sign-in page that posts into Auth.js OAuth actions) and `/api/admin/**` returns 401. The one public exception is `GET /api/admin/media/access-url`.

**Visitor chat sessions:** Visitor identity for rate limiting is an anonymous browser cookie (`chat_session`) generated server-side and stored as an opaque random token. Messages are saved for 24 hours against the hash of that token (see [Conversations](#conversations)). Chat quota persistence uses `chat_rate_limits.session_hash` (hash only, never raw token) with atomic window-reset/increment logic in `consumeChatRateLimit`, and `/api/chat` issues/reads the cookie before retrieval and LLM calls. Clearing cookies can reset quota; this is an accepted no-login tradeoff. The only other chat-related data written per request is `citation_events` rows (one per note retrieved by the RAG search). No page shows them; `npm run chat:audit` counts them.

---

## External Dependencies

| Dependency | Role | Required | Notes |
|---|---|---|---|
| Neon PostgreSQL | Primary database (notes, chat messages and limits, auth tables) | Yes | Accessed via Neon serverless HTTP driver; pgvector extension required for embedding storage and cosine similarity search |
| Railway Storage Buckets | First-party note media object storage | Yes | Private-only buckets; media served via presigned URLs by default; browser upload requires bucket CORS configuration for app origins |
| OpenRouter API | LLM completions (streaming) + embedding generation | Yes | Default chat model: `nvidia/nemotron-3-ultra-550b-a55b:free` then `nvidia/nemotron-3.5-super-vl:free`, then `openrouter/free`; embedding model: `text-embedding-3-small` (vector dimension: 1536) |
| adenguo.com | The content file for the guide, and for the chat's answers about the author's work | Only for the guide | Read once a day; see [What the guide answers from](#what-the-guide-answers-from) |
| GitHub OAuth | Admin authentication provider | Yes | Only the author's GitHub account is permitted; OAuth app credentials stored as environment variables |
| Railway | Hosting, persistent Bun HTTP server | Yes | Auto-deploys on push to `main` via GitHub integration; Hobby plan (~$5/mo) |

---

## Deployment Targets

| Environment | Hosting | Database | Notes |
|---|---|---|---|
| Production | Railway (auto-deploy on push to `main`) at `https://glassatlas.dev` | Neon production project, `glass_atlas` schema | Apex is canonical; `www` permanently redirects to apex; Railway service domain remains available for rollback; environment variables are set in Railway dashboard |
| Local development | `localhost:5173` (SvelteKit dev server) | Neon dev branch or local PostgreSQL with pgvector | `.env.local` holds secrets; never committed |

---

## Constraints

- All external I/O — database queries, LLM calls, and embedding generation — must occur in server-side modules under `src/lib/server/` or in server-only route handlers. Client components must never import these modules or hold credentials.
- Embeddings are generated at write time (note save/update only). The only real-time embedding call per request is the query embedding in `POST /api/chat`. Note body embeddings are never recomputed at query time.
- Auth middleware in `src/hooks.server.ts` must run before any `/admin` route handler or `/api/admin/**` handler is executed. There are no client-side-only access guards — all enforcement is server-side.
- `POST /api/chat` is limited to 50 messages per anonymous browser session per day, with no hourly limit, to share out the site's free model requests. The day starts with the visitor's first message and lasts 24 hours. Both numbers can be overridden (see [ENV_VARS.md](ENV_VARS.md)). The session ID is an opaque cookie; only its hash is stored server-side. The limit check is enforced in the API route handler before any embedding or LLM call is made. A conversation handed over to adenguo.com keeps counting against the same 50.
- The LLM system prompt personality block lives exclusively in `src/lib/server/personality.ts`. It must never be inlined directly into chat logic or any other file.
- LLM responses must be strictly grounded in the notes retrieved by the vector search. The system prompt must include an explicit guardrail instructing the model not to answer from general knowledge when the retrieved notes do not support the answer. Borderline-confidence prompts may use the LLM for a natural limited-coverage response, but must frame adjacent evidence honestly instead of presenting it as an exact answer.
- Lightweight social turns are handled by an allowlisted template path before retrieval/LLM invocation. This path must stay non-factual and must not be expanded into general-purpose question answering.
- The not-covered reply may use note metadata only to point to notes. It must name and characterize them, never answer the asked question from a takeaway; it must stop plainly when nothing is plausibly adjacent instead of touring the corpus; it must not emit a `sources` event (source metadata continues to mean "notes this answer was grounded in", and links are inline `[[slug|Title]]` wiki-links); and it must not be extended to the high or borderline paths without a new decision, since those paths currently work and carry real evidence.
- The catalog lane answers questions *about the collection* (publication order, corpus size, topic coverage) that retrieval is structurally unable to reach, because those facts live in table columns rather than in chunk prose. It reads only note metadata — title, slug, category, takeaway, publication date — so the "never send full note bodies to the LLM" rule holds unchanged. Unlike chat retrieval, it is deliberately **not** filtered by semantic-index freshness: that filter exists to keep stale chunk vectors out of grounded answers, and this lane uses no chunk text, so excluding a mid-reindex note would make the chat report the published corpus incorrectly. It must stay an allowlist — a phrasing that could plausibly be a content question belongs on the retrieval path.
- The curated showcase lane (suggested-prompt chip) is the one sanctioned factual template: its reply is author-written static text about the site's own architecture, matched only by exact prompt equality. Do not add fuzzy matching or LLM-generated content to it, and do not fold it into the social-intent lane.
- The server is a persistent process — in-memory state survives between requests on the same instance. Any state that must survive across deploys (conversation history, note data) is stored in Neon. Do not rely on in-memory state for correctness if horizontal scaling is ever introduced.
- All database schema changes must be applied via Drizzle ORM migrations (`drizzle-kit`). Direct `ALTER TABLE` statements against the Neon database are not permitted. Any task that introduces a schema change must generate the migration and apply it to the production Neon database in the same task before being marked done. In WSL2 and non-interactive CI environments where `drizzle-kit migrate` hangs (websocket limitation), use `npm run db:migrate:http` (`scripts/migrate.js`) instead — it applies the same migrations via the Neon HTTP driver.
- All secrets (Neon connection string, OpenRouter API key, GitHub OAuth client ID/secret, Auth.js secret) are read exclusively from environment variables. No secret value may appear in source code or be committed to version control.
