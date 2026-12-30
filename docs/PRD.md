# PRD — Glass Atlas

> **Status** (2026-12-24)
>
> | Track | State |
> |---|---|
> | Shipped | Phases 1–9 |
> | Shipped, 24 December 2026 | Smoother chat answers, and windows and light or dark on request for the assistant on adenguo.com |

---

## Objective

Glass Atlas is a blog and editorial site for a single software developer to publicly document their experience, workflow, process, and knowledge. It is not a portfolio. Its primary differentiator is an LLM chat interface grounded strictly in the site's published notes — a recruiter or developer can ask "What does this person know about CI/CD?" and receive an answer sourced from real, linked notes rather than a generic summary.

---

## Users

| Role | Access | Auth |
|---|---|---|
| Visitor (public) | Read published notes, use the chat interface | None — always anonymous |
| Author / Admin | Create, edit, publish, and delete notes via `/admin` | GitHub OAuth (Auth.js) — one account only |

Visitors are never asked to log in. No visitor accounts exist. Session IDs for rate limiting are anonymous and contain no PII.

---

## Scope

### Phase 1 — Scaffold
Project skeleton: `package.json`, `svelte.config.js`, `vite.config.ts`, Drizzle schema (notes table, pgvector embeddings, Auth.js session/account tables), `hooks.server.ts` auth middleware.

### Phase 2 — Admin Notes CRUD
Protected `/admin` routes (redirect to GitHub OAuth if unauthenticated). Note editor with Markdown input, section scaffolding, inline body media embeds (`{{media ...}}` tokens rendered in preview/public notes), and an optional cover media URL field (supported formats: JPEG, PNG, SVG, GIF, MP4 — see DECISIONS.md RESOLVED-14). First-party upload storage is Railway Buckets with presigned URL flow (see DECISIONS.md RESOLVED-13): `/admin/notes/new` stages uploads locally for preview and uploads on Create submit; `/admin/notes/[slug]/edit` uploads immediately. Embedding generated and stored on save.

### Phase 3 — Public Notes
`/notes` — browsable, filterable, and text-searchable note index (title and tag ILIKE search via `?q=` param). `/notes/[slug]` — individual note detail page. `/notes?focus=search` opens the index with the search field focused. The list shows no cover media. On the note page it renders when a URL is set: JPEG/PNG/SVG/GIF via `<img>`, MP4 via `<video controls>` (no autoplay).

### Phase 4 — Chat
`/api/chat` RAG endpoint with anonymous browser-session rate limiting (50 messages a day). Session identity is stored in an opaque cookie and enforced server-side. Hybrid semantic/lexical retrieval uses pgvector chunk embeddings and confidence tiers: high-confidence evidence gets a direct streamed answer, borderline evidence gets a streamed limited-coverage answer with genuine adjacent sources, and low-confidence retrieval streams an index-grounded steer: the model is shown a metadata index of the published notes (title, slug, category, tags, takeaway, date) and may name the closest notes and say what ground they cover, but may not answer the asked question from that metadata, and may not recite the corpus when nothing is plausibly adjacent — it says so plainly and stops. This path shows no nearest-neighbor sources or related links and emits no source metadata; a deterministic index-derived response is served if the model call fails. `personality.ts` system prompt enforces grounding while using a relaxed, friendly, lightly playful first-person author voice. Answers should synthesize retrieved notes conversationally and may be more talkative when the retrieved evidence supports it; they should not copy retrieved excerpts verbatim unless the user explicitly asks for a quote.

### Phase 5 — Landing + Polish
`/` landing page with chat front-and-center and note preview cards. Every public page has its own title and description, for search engines and for shared links; a note's description is its takeaway. They name the author, and so does the structured data of `/` and of each note. There is no separate page about the author: home introduces them in its heading and at its end. `sitemap.xml` has `/`, `/ask`, `/notes`, `/how-it-works`, and each published note. The canonical visual target for all pages is `docs/styleguide.md`. The chat-first hierarchy holds on both desktop and mobile: the collapsed single-column mobile layout shows the chat panel before the headline/CTA copy, not after (`POLISH-06`).

### Phase 6 — Agent-Assisted Authoring
A local `/write-post` skill lets the author direct an agent to draft a full note in the canonical blog voice (`docs/VOICE.md`) and persist it as a **draft** for review in `/admin`. The flow runs an extensive interview to nail the angle and factual spine, drafts in voice, scores the draft for voice fit / AI-tells (non-blocking — see DECISIONS.md OPEN-01), and writes via a local script through the existing `createNote()` + `reindexNoteAfterSave()` pipeline (so embeddings, chunks, and `[[wiki-link]]` graph are populated identically to hand-authored notes). The factual spine comes from the author's interview answers plus existing notes; any agent-added outside knowledge is flagged in the terminal for verification. This path is **draft-only** and never publishes (see DECISIONS.md RESOLVED-23).

### Phase 7 — Reader Trust + Navigation Polish
This phase keeps the site optimized for recruiters and developers evaluating the author's thinking. The landing page remains chat-first and automatically populated from published notes, but the surrounding reading experience becomes more connected and more transparent. Chat answers show the notes they are based on, each linked to the section that came closest. Note pages show the notes the author linked, with the sentences that link them, and separately a few similar notes found by the site. A notes map shows how the notes link (Phase 8 replaced the first version, a dot graph at `/node-view`). Admin note editors show warning-only quality checks for stale semantic indexes, missing takeaways, no internal links, and weak titles. A public `/how-it-works` page explains the site in both reader-friendly and technical-colophon terms, including the stack and architecture without presenting the project as a portfolio page. Technical writing polish includes rendered Mermaid diagrams and richer code block controls (copy, language labels, optional filename labels, and wrapping controls).

### Phase 8 — Redesign and Chat Overhaul
Where this phase differs from an earlier one, this phase wins.

- **Look.** The whole public site moves to the glass-pane design in [styleguide.md](styleguide.md): notes are tinted panes, panes overlap only where notes link, and the chat is a graphite pane in both themes. The dark colour is graphite. Admin keeps its layout and takes the new colours and fonts.
- **Pages.** `/` is home with the chat embedded. `/ask` is the full-page chat. Every published note page has the chat beside it, or behind a bottom bar on small screens. `/home` redirects to `/`. How it works moves from the header to the footer.
- **Chat memory.** A visitor's conversation follows them between pages and survives a reload. It is saved on the server against the anonymous session and each message is deleted 24 hours after it was sent. Follow-up questions take the recent conversation into account. On a note page, the chat knows which note is open.
- **Answer components.** An answer can include one of six interactive components (Compare, Reading path, Timeline, Passage, Map, Steps), or none. The model chooses; the site supplies every quote, title, date and link. An invalid choice is dropped and the text still shows.
- **Notes map.** Notes gets a List / Map switch. The map replaces Node view, and `/node-view` redirects to it. Relationships inferred from similarity become a labelled Similar notes list on each note page.
- **Limit.** 50 messages a day per visitor, with no hourly limit.
- **Motion.** Three small animations that show how notes and answers connect. The forced loading screen, page wipe, smooth scrolling and wave grid are removed.

### Phase 9 — The Chat and the Portfolio
See DECISIONS.md RESOLVED-37 and [GUIDE_API.md](GUIDE_API.md).

- The chat can answer questions about the author's projects and work history, in the same first-person voice, from content the portfolio publishes. Such an answer offers one link that continues the conversation on adenguo.com, at the project it was about.
- A conversation with the assistant on adenguo.com comes along to this site when the visitor follows a link here, and a question asked in the portfolio's Glass Atlas window opens in the full chat.
- The assistant on adenguo.com is answered from here. It opens the project being discussed, compares two, switches views and gives tours, and can point to published notes.
- Questions about salary or availability are pointed to the contact page. The phone number is never sent to either site's chat.
- If the portfolio's content can't be read, the chat works from the notes as before.

---

## Out of Scope

- Real-time collaboration on notes
- Public user accounts or any visitor login flow
- Native mobile app
- Personal project showcase (handled by a separate portfolio site)
- Obsidian import pipeline — authoring happens through the admin editor or the local `/write-post` agent flow (Phase 6), not bulk import
- Topic/series/tag landing pages — deferred until the published corpus is large enough to support curated or filtered entry points
- Open Graph image generation — deferred for a separate planning pass

---

## Success Criteria

| # | Criterion | How to verify |
|---|---|---|
| 1 | Chat cites actual notes with working links | Manually ask a covered topic; response includes slug links that resolve |
| 2 | Chat handles insufficient coverage safely | Ask covered, borderline, and unrelated topics; covered topics answer from notes, borderline topics clearly frame related-but-limited coverage, and unrelated topics skip speculation |
| 3 | Admin publish flow works end-to-end | Create a note in `/admin`, publish it, confirm it appears on `/notes` immediately |
| 4 | Embedding is stored on save | Inspect the Neon console; embedding column is non-null after save |
| 5 | Limit is 50 messages a day per anonymous browser session | Send 51 chat messages from one browser session; the 51st returns HTTP 429 and says when more are available |
| 6 | `/admin` requires authentication | Visit `/admin` without a GitHub session; confirm redirect to OAuth |
| 7 | Public routes work without auth | Open `/notes` and chat in incognito; confirm full functionality |
| 8 | Chat source transparency links to real notes | Ask a covered topic; the notes shown beside the answer link to the right sections |
| 9 | A note leads to others | Open a linked note; notes the author linked and similar notes are shown after the body, labelled separately |
| 10 | Admin editor quality checks warn without blocking | Open an imperfect draft; warnings appear, but save and publish remain available |
| 11 | Technical diagrams/code blocks are readable and usable | Open a note with Mermaid and code fences; diagram renders and code controls work |
| 12 | `/how-it-works` explains the site without portfolio framing or quota detail | Open `/how-it-works` without auth; page loads, covers notes/chat/stack/architecture, says what changing between the two sites copies and when that is deleted, and omits the message limit |
| 13 | The Notes map explains how notes link | Open `/notes#map`; choose notes, press an overlap and read the linking sentence; confirm `/node-view` redirects there |
| 14 | A new note needs no design work | Publish a note; it takes a topic colour and appears on home, in the list and on the map with no code change |
| 15 | The conversation follows the visitor | Ask on home, open `/ask` and a note page, reload; the conversation is there. After 24 hours it is gone |
| 16 | Follow-ups work | Ask about a note, then "what about the second point?"; the answer stays on that note |
| 17 | Components are always accurate | For each component, every quote, title, date and link matches the published note; a broken model reply still shows its text |
| 18 | A visitor can tell whose blog this is | Open `/`: the heading names the author, the line under it says that it is a blog, and "Who writes this" ends the page with ways to reach them. Every note names its author and links there |

---

## Constraints

- **LLM grounding** — all chat responses must be derived from retrieved notes, or from the portfolio's published content (Phase 9), only. Hallucination outside that context is not acceptable. Note *metadata* (the index of titles and takeaways used by the catalog and low-confidence steer paths) is navigation surface, not an answer source: it may be used to name and characterize notes, never to make a factual claim about the question asked.
- **No visitor PII** — visitor session IDs must be random, opaque, and anonymous (no account linkage, no personal identifiers). Chat messages are stored against a hash of that ID and deleted 24 hours after they are sent. They are never used for anything except continuing that visitor's conversation, and message text is never written to logs.
- **Rate limiting** — 50 chat messages per anonymous browser session per day, enforced server-side. The OpenRouter account has its own daily cap on free requests shared by all visitors (see [ENV_VARS.md](ENV_VARS.md)), so one visitor message should cost one model request.
- **Session reset behavior** — clearing browser cookies may reset the anonymous chat quota. This is an accepted tradeoff for a no-login public visitor model.
- **Auth scope** — GitHub OAuth is for the single author only. No OAuth flows for visitors.
- **Stateless deployment** — hosted on Railway as a persistent Bun HTTP server. In-memory state may survive between requests on one instance, but chat quota correctness must not depend on process memory. State that must survive across deploys (including chat quota counters) lives in Neon PostgreSQL.
- **Stack is fixed** — SvelteKit + Svelte 5 (runes), TypeScript, Tailwind CSS v4, Bits UI, Neon PostgreSQL + pgvector, Drizzle ORM, OpenRouter (free chat models only, with two fallbacks), Auth.js, Vitest.
- **Production migrations** — any task that introduces a database schema change must include generating the Drizzle migration and applying that migration to the production Neon database in the same task before it can be marked done.

---

## Non-Goals

- This site will not showcase personal projects — that is the role of the separate portfolio site. The chat may answer questions about them and take the visitor there (Phase 9).
- This site will not support multiple authors or any collaborative editing workflow.
- This site will not provide a native mobile app or PWA offline mode.
- The chat will not answer questions outside the published notes and the portfolio's published content, and will not be tuned to act as a general-purpose assistant.
