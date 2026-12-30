# Glass Atlas — Conventions

This document is the authoritative style and architecture guide for the Glass Atlas codebase. All contributors and AI agents must follow these rules. Update this file whenever behavior, interfaces, or invariants change.

---

## Universal Rules

- TypeScript strict mode is on everywhere. No `any`, no `// @ts-ignore`.
- All secrets live in environment variables. Never commit `.env` files or API keys.
- Run `vitest` before marking any task done.
- Update `docs/` when you change behavior, a public interface, or an invariant.
- Use `bits-ui` as the default source of interactive UI primitives. Build custom interaction widgets only when no suitable Bits primitive exists.
- Use CSS transitions and the Web Animations API for motion. Add an animation library only for something they can't do (see [MOTION.md](MOTION.md)).
- Prefer explicit over clever. Readable code beats compact code.
- One concern per file. Keep files short and focused.

---

## SvelteKit + Svelte 5

See also:

- [bits-ui.md](bits-ui.md)
- [MOTION.md](MOTION.md)
- [styleguide.md](styleguide.md)

### Language & Types

- Use Svelte 5 runes everywhere. Never use legacy `$:` reactive declarations or `export let` for props in new components.
  - State: `let count = $state(0)`
  - Derived: `let doubled = $derived(count * 2)`
  - Side effects: `$effect(() => { ... })`
  - Props: `let { title, slug }: { title: string; slug: string } = $props()`
- All `.svelte` files must have a `<script lang="ts">` block.
- All TypeScript types and interfaces use PascalCase: `Note`, `ChatMessage`, `EmbeddingResult`.
- Constants use UPPER_SNAKE_CASE: `MAX_CONTEXT_NOTES`, `RATE_LIMIT_WINDOW_MS`.
- Never use `object`, `Function`, or untyped array literals as types.
- Prefer `type` over `interface` for plain data shapes; use `interface` when you need declaration merging (e.g., `App.Locals`).

### File Organization

```
src/
  lib/
    server/            — server-only modules (never imported client-side)
      db/
        schema.ts      — all Drizzle table definitions
        index.ts       — Neon DB connection export
        notes.ts       — note query helpers
      ai/
        openrouter.ts  — OpenRouter adapter (OpenAI-compatible interface)
      embeddings.ts    — embed on note create/update
      chat.ts          — embedding search + prompt assembly
      chat-components.ts — checks the component a model picks and fills it in from the notes
      note-page.ts     — everything the note page shows; the only check on who sees a draft
      personality.ts   — personality block (source of truth)
    components/
      ui/
        ConfirmDialog.svelte — asks before something is deleted
        Select.svelte
        Sheet.svelte
        index.ts
      LinkedPanes.svelte
      NoteColumns.svelte
      NoteHero.svelte
      NotePane.svelte
      NotePicture.svelte
      PageHead.svelte  — title, description, share tags and structured data of a public page
      PaneMap.svelte
      WhoWritesThis.svelte — the introduction at the end of home
      chat/            — the chat pane, its pieces and the shared conversation
    utils/
      site.ts             — this site's address, and the author's name and links
      slugify.ts
      note-taxonomy.ts    — canonical category list
      wiki-links.ts       — parseWikiLinks, renderWikiLinks, remarkWikiLinks, stripWikiLinks (client-safe, server-safe)
      note-markdown.ts    — shared Markdown steps and section ids (client-safe)
      chat-components.ts  — types for the components in an answer (client-safe)
      chat-stream.ts      — reads the chat's events in the browser
      timeline.ts         — where a timeline puts its dates (client-safe)
      chat-markdown.ts    — an answer's Markdown as a tree, for AnswerText.svelte
      answer-words.ts     — the words of that tree, and the tree cut to some of them
      answer-pacing.ts    — how much of an arriving answer to show, frame by frame
      note-connections.ts — findNoteConnections: linking words, sentence and section (client-safe)
      markdown-preview.ts — renderPreview / renderPreviewSync (client-safe preview transform)
  routes/
    +page.svelte                      — home
    notes/
      +page.svelte                    — browse/filter
      [slug]/+page.svelte             — note detail
    admin/
      +page.svelte                    — dashboard
      notes/
        new/+page.svelte
        [slug]/edit/+page.svelte
    api/
      chat/+server.ts                 — public; rate-limited streaming SSE, saved conversation
      chat/handoff/+server.ts         — makes a code that takes the conversation to adenguo.com
      chat/return/+server.ts          — exchanges a code that brings a conversation from there
      guide/                          — for adenguo.com only; its answers, conversation and both kinds of code
  hooks.server.ts                     — Auth.js middleware, admin route guard, start-up clean-up
```

### Naming

| Thing | Convention | Example |
|---|---|---|
| Svelte components | PascalCase | `NotePane.svelte`, `ChatPane.svelte` |
| Server modules | camelCase | `notes.ts`, `embeddings.ts`, `openrouter.ts` |
| Route files | SvelteKit conventions | `+page.svelte`, `+server.ts`, `+page.server.ts` |
| TypeScript types | PascalCase | `Note`, `ChatMessage` |
| Constants | UPPER_SNAKE_CASE | `MAX_CONTEXT_NOTES` |
| DB columns | snake_case | `created_at`, `note_id` |
| URL slugs | kebab-case, auto-generated | `stoic-resilience` |

### Patterns

**Server load functions** — always check the session before returning protected data:

```ts
// src/routes/admin/+page.server.ts
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => {
  const session = await locals.auth();
  if (!isAuthorSession(session)) redirect(303, '/signin');
  return { notes: await listNotes() };
};
```

**Form actions** — use SvelteKit `actions` in `+page.server.ts` for mutations. Never call the DB from a `+page.svelte` script block.

**API endpoints** — typed request/response, serialize explicitly:

```ts
// Generic admin API endpoint pattern — auth check first, serialize explicitly, never raw ORM
import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ request, locals }) => {
  if (!isAuthorSession(await locals.auth())) return json({ error: 'Unauthorized' }, { status: 401 });
  const body = await request.json();
  const note = await createNote(body);
  return json({ id: note.id, slug: note.slug }); // serialize — never return raw ORM object
};
```

**Streaming chat endpoint** — return a `ReadableStream` directly, never buffer:

```ts
// src/routes/api/chat/+server.ts
export const POST: RequestHandler = async ({ request }) => {
  const stream = await buildChatStream(await request.json());
  return new Response(stream, {
    headers: { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' },
  });
};
```

For `POST /api/chat`, keep the request flow ordered as:
1) quota check, 2) curated showcase lane (exact case-insensitive match on `SUGGESTED_CHAT_PROMPT` from `src/lib/utils/chat-format.ts` — the one sanctioned author-written factual template; never fuzzy-matched, never LLM-generated), 3) allowlisted social-intent handling (templated/non-factual only; every sentence must be one of the whole phrases in `SOCIAL_PHRASES`, never a part of a longer question), 4) a request for the portfolio itself (`asksForPortfolioItself()`, a written reply and the link), 5) allowlisted catalog lane (metadata questions about the collection itself), 6) recent conversation and open note, 7) retrieval, 8) portfolio lane (`findPortfolioUse()`, questions about the author's work), 9) confidence gate, 10) LLM stream, or a pointer to nearby notes when the gate fails. Do not route factual questions through the social-intent path.

**Chat retrieval confidence** — `assembleContext()` must expose confidence metadata with a high/borderline/low tier. Base the tier primarily on the best semantic chunk cosine distance using centralized named thresholds in `src/lib/server/chat.ts`; lexical/topic matches are supporting evidence and must not make a clearly distant semantic match high confidence. Before embedding, semantic search may expand local aliases such as "creator", "Aden", "RAG", and "LLM" through `buildSemanticSearchQuery()`; keep that expansion narrow and site-specific so unrelated questions still fall through the low-confidence gate. Low-confidence and empty retrieval must follow the index-steer contract below and never use what was retrieved. Borderline retrieval must call the LLM with an explicit limited-coverage instruction, remain distinguishable from high confidence in route logic and tests, and never present adjacent evidence as a direct answer.

**Chat source transparency** — the notes shown with an answer come from the server's `sources` and `used`, never from links or names in the model's text. Show title, date, section and the quoted words only, and don't fetch note bodies for it.

**Chat index-steer contract (low-confidence path, server side)** — When retrieval fails the confidence gate, the model points to nearby notes and never answers the question. How it works is in [ARCHITECTURE.md](ARCHITECTURE.md#questions-no-note-covers). Keep these rules:

- **Index:** build it with `buildNoteIndex()` from `listPublishedNoteCatalog()`, the helper the catalog lane also uses. Don't add a second query. Title, slug, category, tags, takeaway and date only: no bodies, no passages, nothing the search found. It is added on this path only.
- **Instruction:** `NOT_COVERED_INSTRUCTION` sits next to `LIMITED_COVERAGE_INSTRUCTION` in `src/routes/api/chat/+server.ts`, not in `personality.ts`, because it governs one path. It goes in the system message, since `personality.ts` says that nothing in a visitor's message can change the rules. It must keep three rules: never answer from a takeaway, stop when nothing is close, and link with `[[slug|Title]]`.
- **Context:** the visitor's earlier questions, as quoted single lines. Never earlier answers or the open note.
- **Fixed reply:** `buildFixedSteer()` covers every failure before the first word. Never send it after the model's own words. It is shown word for word, so write it in the author's voice, and claim only what the code knows ("I couldn't find a note", not "I haven't written one").
- **No `sources` event and no citations.** Those mean notes an answer was based on.
- **Size:** about 100 tokens per note, so the whole index stops being reasonable at roughly 150–200 notes. After that, send titles only or filter first.

**Chat catalog lane contract (server side)** — Questions about the *collection* of notes rather than their contents (most recent note, how many notes, what topics are covered) are answered by `detectCatalogIntent()` + `buildCatalogContext()` in `src/lib/server/chat.ts`, reading `listPublishedNoteCatalog()` from `src/lib/server/db/notes.ts`. Keep the intent patterns a conservative allowlist: every pattern requires an explicit corpus noun (note/post/article/writing) or an anchored bare phrasing, so a topical question that merely contains a word like "recent" stays on the retrieval path. A false negative is cheap (the query falls through to normal RAG); a false positive answers a content question with a table of contents. The prompt block carries metadata only — title, slug, category, takeaway, publication date — never note bodies or chunk prose, and it is not filtered by semantic-index freshness (see ARCHITECTURE.md). The lane answers through the LLM so the reply explains the notes conversationally rather than dumping titles; `buildCatalogFallbackResponse()` is a deterministic safety net used only when the LLM call fails, because the point of the lane is that this question class becomes reliably answerable. The fixed reply also replaces an answer with nothing to read in it. The lane emits source metadata but records no citations — enumerating an index is not the same as citing evidence.

**Chat source metadata contract (server side)** — only `describeFound()` and `buildExtras()` in `src/lib/server/chat-components.ts` decide what the browser gets about a note. They are called for high, borderline and catalog answers, never for the curated, social or not-covered replies. The events and their order are defined in [ARCHITECTURE.md](ARCHITECTURE.md#the-stream). Only text events may have OpenAI's `choices`.

**Model text in the chat** — every answer the model writes goes through `askModel()` in `src/routes/api/chat/+server.ts`, which holds back the block with `holdBackBlock()`, checks the links with `createLinkCheck()`, and waits for the first text. Never send a model stream to the visitor any other way: the chat turns any well-formed slug into a link, so an invented one would lead to a 404.

**Chat pane** — how it is built is in [ARCHITECTURE.md](ARCHITECTURE.md#the-chat-pane). Keep these rules:

- Read the stream only through `readChatStream()`, and talk to `/api/chat` only from `conversation.svelte.ts`. The body needs a `POST`, so `EventSource` can't be used.
- Never use `{@html}` for anything a visitor, the model or a note wrote. Text goes through `parseAnswer()`, whose links can only go to `/notes/{slug}`.
- A question box always comes with `StorageNotice.svelte`.
- Pieces may be on the page many times at once (`/ask` shows every answer), so make ids from the exchange's id or `$props.id()`, never fixed ones.
- Never have two chat panes in the page at once, even if one is hidden: each has the live region.
- Put words for screen readers in `conversation.announcement`. Don't add a second live region, and don't put one around the answer. A button's own name is read when it gets the focus, so announce only what it doesn't say.
- Inside an answer component, use the topic colours as usual (`topicTint()`). `AnswerComponent.svelte` gives them the values for the pane.
- When choosing something in a component swaps its text, use `OneAtATime.svelte`. It keeps room for the longest text, so the page never moves.
- Link to a place in a note with `placeInNote()`, and name it with `sectionName()`. Both know about the text before the first heading.
- Load the Markdown parser with `import()`; it is large, and most visitors never ask anything.

**Chat pane sizing** — inside the chat, pieces and answer components respond to their container (`@container chat`), never the window, because the same component appears on home, `/ask` and beside a note. Below 920px the used notes are under the answer, from 920px beside it, which needs 236px of page next to the pane; so a sheet stays at 900px. The one exception is the pane's own `beside` layout, which follows the window (1240px) together with the page that draws notes next to it. The pane has no fixed size; see [styleguide.md](styleguide.md) section 4.

**Shared conversation state** — home, `/ask` and note pages use one client-side conversation store. It loads from `GET /api/chat` in the browser after the page has rendered, never in a server `load`, so a cold database can't delay a page. Don't keep a second copy of messages in component state or in browser storage. The browser may store only the time of a deletion and the read marks.

**Phase 8 contracts** — defined once, in [ARCHITECTURE.md](ARCHITECTURE.md): history limits and follow-ups under "Follow-ups and the open note", what is saved and when it is deleted under "Conversations", component fields and limits under "Answer components", and event order under "The stream". Follow them exactly and don't restate the numbers elsewhere. Rules that are easy to break:

- Phrases for "what should I read next" (`READ_NEXT`) match whole questions only. Add each one with a close phrase that mustn't match, in `chat-follow-up.test.ts`.
- Never choose between two searches by comparing their distances if one had note titles added to its query: titles make every question look like a match. Judge by the question alone.
- Earlier answers are never evidence. Send them as earlier turns, and keep all evidence in the last message.
- An unknown `noteSlug` and a draft's must look the same in the response, the logs and the saved message. Look the note up with `getOpenNote()` only.
- Client code never sends history, a conversation ID, quotes or titles to the server.
- Model output is untrusted input. Only `src/lib/server/chat-components.ts` turns it into something the client renders, and nothing from the model is rendered as HTML. The model picks from ids it was given; anything it could state itself (a title, date, quote or link) must come from the notes. Reasons in its errors are fixed words, never the model's text or a parser's message, which quotes it.
- Never log message text, at any level. Log the reason and the counts. Error messages can carry it too: use `describeError()` for anything thrown on the chat path, because Drizzle puts query parameters in its errors, and `readProviderError()` for OpenRouter replies, because refusals can quote the visitor.
- Return every kind of chat answer through the route's `reply()`. It saves the answer once it is finished, and only then.
- Never add a second model request to a visitor's message.
- Never run a database query on a fixed timer. Deletion is scheduled only while there is something to delete, and only in `src/lib/server/db/chat-messages.ts`.
- Topic colour, pane layout and note order come from `src/lib/utils/note-panes.ts`. Don't write a second mapping, place a pane by hand, or edit the generated `map-layouts.ts`. Draw a note's glass with `NotePane.svelte`, and a map of linked notes with `PaneMap.svelte`.
- The words, sentence and section of a link come from `getNoteConnections()`. Don't write a second way to find sentences (`sentenceStarts()` in `note-connections.ts`) or make section ids anywhere else: `renderMarkdown()` and the connections share `noteMarkdown` in `src/lib/utils/note-markdown.ts`, so a step that changes what a note's text or headings say goes there.

**Auth session** — read with `await event.locals.auth()` (set by `hooks.server.ts`), and check it with `isAuthorSession()` from `src/lib/server/auth/author.ts`: being signed in is not enough. Never read cookies manually in load functions or endpoints.

**Post-sign-in redirect** — the admin guard in `hooks.server.ts` redirects unauthenticated `/admin` visits to `/signin?callbackUrl=<encoded-path>`. The custom sign-in page at `src/routes/signin/` reads `callbackUrl` from the query string (defaulting to `/admin`) and passes it as `redirectTo` to the Auth.js `signIn` action. This ensures the user lands back on the intended admin page after OAuth completes. When calling `signIn()` programmatically, pass `{ redirectTo: '/admin' }` as the options to get the same default behavior.

**Canonical host redirect** — `canonicalHostRedirect` must remain the first request-handling handle in `hooks.server.ts` (only `securityHeaders`, which just decorates the outgoing response, wraps it). It builds the target URL by assigning `pathname`/`search` onto the canonical origin — never by resolving the request path as a relative URL, which lets a protocol-relative path such as `//evil.com/x` escape to another origin. It redirects only `www.glassatlas.dev` to `https://glassatlas.dev` with status `308`, preserving the path and query. Do not redirect localhost or the Railway-provided domain; the latter is the production rollback/diagnostic path.

**Page heads** — every public page sets its title and description with `PageHead.svelte`, which also writes the share tags. The layout adds only what is the same everywhere, and never a description, or a page would have two. Structured data goes in through its `data`, which takes care of a title that could end the tag. `src/tests/page-heads.test.ts` checks both together.

**The author** — name, email and links come from `AUTHOR` in `src/lib/utils/site.ts`, and `siteUrl()` there gives this site's address. The links must be the ones the portfolio publishes; `src/tests/author.test.ts` compares them.

**Deleting** — ask first, with `ui/ConfirmDialog.svelte`. It names what will be deleted, and only its own button submits the form.

**Unused code** — before removing something from `src/lib/server/`, also search `scripts/` and the skills. They load app modules by path while they run, so the type check can't see them.

**Slugs** — always generate via `src/lib/utils/slugify.ts`. Never construct slugs by hand.

**Links and similar notes** — links the author wrote (`getNoteConnections()`) and notes the site found by comparing texts (`getRelatedNotes()`) are different things. Never merge them, always label them, and leave out a section with nothing in it. Pages link to published notes only. `loadNotePage()` in `src/lib/server/note-page.ts` is the one place that decides what a note page shows and who may see a draft; routes must not load a note some other way.

**CodeMirror 6 wiring** — initialize the CodeMirror `EditorView` inside `onMount` and tear it down with `onDestroy` or the returned mount cleanup. Svelte holds only the serialized markdown string; sync it from CodeMirror via an `updateListener` extension on every document change. `MarkdownEditor.svelte` exposes a bindable `value` prop, optional `placeholder`, and optional `onChange(value)` callback for non-binding consumers. Never wrap the `EditorView` instance in a Svelte store or reactive variable — it is not serializable.

```svelte
<script lang="ts">
  import { onDestroy, onMount } from 'svelte';
  import { EditorView, basicSetup } from 'codemirror';
  import { markdown } from '@codemirror/lang-markdown';
  import { placeholder as placeholderExtension } from '@codemirror/view';

  let {
    value = $bindable(''),
    placeholder = '',
    onChange,
  }: { value?: string; placeholder?: string; onChange?: (value: string) => void } = $props();
  let container: HTMLDivElement | undefined;
  let view: EditorView | undefined;

  onMount(() => {
    if (!container) return;

    view = new EditorView({
      doc: value,
      extensions: [
        basicSetup,
        markdown(),
        placeholderExtension(placeholder),
        EditorView.updateListener.of((update) => {
          if (!update.docChanged) return;
          value = update.state.doc.toString();
          onChange?.(value);
        }),
      ],
      parent: container,
    });
  });

  onDestroy(() => view?.destroy());
</script>

<div bind:this={container}></div>
```

**Wiki-link autocomplete (CodeMirror)** — register a `CompletionSource` from `@codemirror/autocomplete` that triggers on `[[`. The completion item list is the full set of note `{ slug, title }` pairs, injected as a prop from `+page.server.ts` (fetched once on load, not on every keystroke). On completion, insert `[[slug]]` and advance the cursor past the closing `]]`.

```ts
import { autocompletion, type CompletionSource } from '@codemirror/autocomplete';

function wikiLinkCompletions(notes: { slug: string; title: string }[]): CompletionSource {
  return (context) => {
    const match = context.matchBefore(/\[\[[^\]]*$/);
    if (!match) return null;
    const query = match.text.slice(2).toLowerCase();
    return {
      from: match.from + 2,
      options: notes
        .filter((n) => n.slug.includes(query) || n.title.toLowerCase().includes(query))
        .map((n) => ({ label: n.slug, detail: n.title, apply: `${n.slug}]]` })),
    };
  };
}
```

**Split-pane live preview contract (admin editors)** — both `/admin/notes/new` and `/admin/notes/[slug]/edit` use a two-pane authoring surface: left source editor + right rendered preview. Keep the preview pipeline client-local and synchronous with typing:

- Sync source of truth from CodeMirror to a plain `body` string in Svelte state on every `docChanged` event.
- Build preview from that `body` string only; no request/response cycle is allowed while typing.
- Call `renderPreview(body, resolvedSlugs)` (or `renderPreviewSync`) from `src/lib/utils/markdown-preview.ts` to obtain a `PreviewResult`. This helper applies `renderWikiLinks`, then `remarkInlineMediaEmbeds`, then converts markdown to HTML via unified (remark-parse → remark-gfm → remark-rehype → rehype-stringify). It is client-safe; do not substitute the server-only `src/lib/server/markdown.ts` renderer in admin `.svelte` files.
- Never import server-only modules (for example `src/lib/server/**`) into admin `.svelte` files for preview rendering.
- `renderPreview` never throws — it returns `{ ok: false, html, errorMessage }` on pipeline failure. Check `result.ok` before rendering; on `false`, show a lightweight preview error state without blocking form actions.
- Treat right-pane output as sanitized render output; do not inject untrusted raw HTML directly into the DOM.

**Preview parity boundary** — live preview must preserve markdown structure and wiki-link semantics used by public notes. Exact code highlighting/theme parity with the server-side public renderer is optional; correctness of headings/lists/links/emphasis/table structure is required.

**Inline media token syntax (`{{media ...}}`)** — markdown bodies may include one token per line to embed uploaded assets inline:

- Base format: `{{media src="/api/admin/media/access-url?key=..." type="image|video" align="left|center|wide|wrap" caption="Optional caption" alt="Optional alt"}}`
- `src` is required. `type` defaults from extension (`.mp4` => `video`, otherwise `image`).
- `align` defaults to `center`; `wide` is preferred for MP4 demos in long-form notes.
- `wrap` is for a small picture, such as an icon. It is 120px wide (96px on phones), and the text after it runs beside it until the next heading, quote, table, code block or picture. Put the token right before the paragraph.
- Use this token for inline media placement in note bodies; do not rely on raw HTML `<img>`/`<video>` blocks in author-written markdown.
- `/admin/notes/new` may use temporary `blob:` sources in these tokens before create-submit; preview must render these staged tokens as normal media.
- Keep token parsing tolerant of markdown AST linkification (`remark-gfm` can autolink `http://` segments inside `blob:` URLs). Do not assume token paragraphs are always a single plain text node.

### UI Primitives and Motion

- Prefer Bits wrappers in local component files (for example under `src/lib/components/ui/`) rather than ad-hoc route-level usage.
- Bits components must conform to the visual system in [styleguide.md](styleguide.md) (sharp geometry, line hierarchy, tokenized color/type).
- If a Bits primitive exists for the interaction pattern (dialog, select, menu, tabs, tooltip, etc.), use it by default. A panel from the bottom of a public page is the exception: use `ui/Sheet.svelte`, a native `<dialog>`, because the browser does the same work without adding code to the pages people read.
- Only use custom interaction implementations when a concrete limitation is documented.
- For animation:
  - Follow [MOTION.md](MOTION.md), the motion guide: three named moments, CSS and the Web Animations API first.
  - Set the final state in CSS and animate from the start state, so the page is right if a script fails.
  - Scrolling belongs to the browser. Don't add a plugin or script that sets the scroll position on load, navigation or resize.
  - In scripts, check reduced motion through `src/lib/motion/preferences.ts`. Styles use the media query, with a `0s` duration rather than `animation: none`.
  - Animate only `transform`, `clip-path` and `opacity`, at the shared speed `--move`. `moments.test.ts` lists every place that has an animation.
  - Stop observers and animations when a component is removed. Admin has no motion beyond hover and focus.

**Dropdown/Select design system**

- The shared `ga-select-*` CSS class system lives in `src/app.css` under `@layer components`. Never duplicate these classes in route-local `<style>` blocks.
- `Select.svelte` (`src/lib/components/ui/Select.svelte`) wraps Bits `Select` and applies `ga-select-trigger`, `ga-select-content`, and `ga-select-item` classes. Use this wrapper for all interactive selects in the codebase.
- `Select.svelte` props: `items` (required), `value` (bindable string, default `''`), `name` (form field name), `placeholder`, `disabled`, `onValueChange` (optional `(value: string) => void` callback for imperative reactions such as client-side navigation), `class`, `triggerClass`, `contentClass`.
- For context-specific trigger geometry, pass a modifier class name via `triggerClass` and define the override using `:global()` in the route's `<style>` block. Do not add route-specific trigger overrides to `app.css`.
- State styling uses Bits-emitted data attributes: `[data-state="open"]` on trigger, `[data-highlighted]` on items (keyboard/hover focus), `[data-selected]` on items (currently chosen), and `[data-disabled]` on items and trigger.
- Use a native `<select>` where a public form has to work before scripts load, such as the order on `/notes`. Native selects get their colours from `app.css` and inherit `color-scheme` from `<html>`, so the browser popup follows a saved theme. Never set `color-scheme` on a `<select>` or any other element: it would make every token on it follow the system setting instead.

**Colour, font and theme tokens**

- Tokens are written once in `src/app.css` with `light-dark()`; the list is in [styleguide.md](styleguide.md) section 2. Don't add `.dark` or `prefers-color-scheme` rules for colours.
- Set fonts with `var(--his)`, `var(--site)` or `var(--code)`, never a family name. Fonts are served from `static/fonts/`; never load one from another site.
- `src/app.html` sets `.light` or `.dark` on `<html>` before first paint. Components read that class; only the theme switch in `Nav.svelte` writes it and `localStorage('ga-theme')`.

**Page frame**

- `+layout.svelte` renders the skip link, header and footer. Every page, including an error page, renders one `<main id="main" tabindex="-1">` itself: the skip link goes there and does nothing without it.

---

## Database (Drizzle ORM / Neon)

### Connection

- Use the Neon serverless HTTP driver (`@neondatabase/serverless`). Never use a TCP/WebSocket pool — the HTTP driver is the established pattern for this project and avoids connection-pool lifecycle issues in the Bun server environment.
- The database client is exported from `src/lib/server/db/index.ts`. Import from there everywhere.

### Schema (`src/lib/server/db/schema.ts`)

- All table and column definitions live in a single `schema.ts`. No splitting schema across files.
- DB columns use snake_case. Drizzle maps them to camelCase TypeScript properties automatically.
- Tags are stored as `text[]` (Postgres array) on the notes table — not a separate join table.
- Note cover media and editorial metadata live directly on the `notes` table: `image` stores the pasted/presigned media URL, `published_at` maps to `publishedAt`, and `series` stores an optional series label.
- Semantic index health also lives on `notes`: `semantic_index_status` (`pending`/`current`/`failed`), `semantic_index_error`, `semantic_indexed_at`, and `semantic_index_source_updated_at`.
- Section-aware retrieval chunks are stored in `note_chunks` with `note_slug`, section/chunk ordering metadata, chunk text, and one `vector(1536)` embedding per chunk.
- Embeddings are stored as `vector(1536)` using pgvector. Only pgvector similarity queries may use raw SQL (via Drizzle `sql` template tag). All other queries use Drizzle query builders.

Example column conventions:

```ts
export const notes = pgTable('notes', {
  id:        serial('id').primaryKey(),
  slug:      text('slug').notNull().unique(),
  title:     text('title').notNull(),
  body:      text('body').notNull(),
  takeaway:  text('takeaway').notNull(),
  tags:      text('tags').array().notNull().default([]),
  category:  text('category').notNull(),
  image:     text('image'),
  publishedAt: timestamp('published_at'),
  series:    text('series'),
  embedding: vector('embedding', { dimensions: 1536 }),
  semanticIndexStatus: text('semantic_index_status').default('pending').notNull(),
  semanticIndexError: text('semantic_index_error'),
  semanticIndexedAt: timestamp('semantic_indexed_at'),
  semanticIndexSourceUpdatedAt: timestamp('semantic_index_source_updated_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});
```

### Migrations

- Generate migrations with `drizzle-kit generate`. Never hand-edit generated migration files.
- Apply migrations with `drizzle-kit migrate` (or the project's `npm run db:migrate` script).
- Migration files live in `drizzle/` at the project root.
- Never apply schema changes directly against the production Neon database without a migration file.
- Any task that includes a DB schema change must apply the generated migration to production in that same task before marking it done. If local/WSL migration tooling hangs, use the HTTP migration runner (`npm run db:migrate:http`) rather than direct SQL.

### Query Patterns

- All query helpers live in `src/lib/server/db/notes.ts` (or a peer file for other domains). No inline Drizzle queries in route files.
- Return plain serializable objects from query helpers, not raw Drizzle result types.
- Use Drizzle's type inference for return types: `typeof notes.$inferSelect`.
- Chunk indexing helpers must go through typed helpers (`replaceNoteChunks`, `searchChunksBySimilarity`) rather than inline route SQL.
- Current semantic-index freshness rules must stay centralized in `src/lib/server/db/notes.ts`: use `hasCurrentSemanticIndex()` for in-memory note checks and the DB helper predicates baked into `searchNotesBySimilarity()`, `searchChunksBySimilarity()`, `searchNotesByLexical()`, and `getRelatedNotes()`. A semantic index is current only when status is `current`, the note-level embedding and index timestamps exist, and `semantic_index_source_updated_at >= updated_at`.

```ts
// src/lib/server/db/notes.ts
import { db } from './index';
import { notes } from './schema';
import { eq } from 'drizzle-orm';

export async function getNoteBySlug(slug: string) {
  const [note] = await db.select().from(notes).where(eq(notes.slug, slug));
  return note ?? null;
}
```

- Similarity search (pgvector) is the one allowed exception for raw SQL — use the `sql` template tag:

```ts
import { sql } from 'drizzle-orm';

export async function searchNotesBySimilarity(embedding: number[], limit = 5) {
  return db.execute(
    sql`SELECT id, slug, title, takeaway
        FROM notes
        ORDER BY embedding <=> ${JSON.stringify(embedding)}::vector
        LIMIT ${limit}`
  );
}
```

### Embeddings

- Embeddings are generated in `src/lib/server/embeddings.ts` and called at note create/update time.
- Always regenerate the embedding when the note `body` changes.
- Embedding generation must not block the HTTP response — fire it synchronously as part of the save transaction, or enqueue it if latency is a concern.
- Chunk ingestion uses deterministic section/paragraph chunk ordering and a canonical payload template: note metadata (`title`, `category`, `tags`, `series`) plus chunk text.
- Admin save flows must call `reindexNoteAfterSave()` so note-level and chunk-level vectors share one fail-soft contract.
- Note-level embeddings must only be overwritten after a fresh note embedding and every fresh chunk embedding are generated successfully. On any embedding failure, log the failure and preserve the previous vector.
- Chunk rows must be replaced as one set via `replaceNoteChunks` only after all chunk embeddings are ready; on embedding failure, record `semantic_index_status = 'failed'` and skip replacement (fail-soft, no partial chunk churn).
- Successful indexing must record `semantic_index_status = 'current'`, clear `semantic_index_error`, set `semantic_indexed_at`, and store the saved note's `updated_at` in `semantic_index_source_updated_at`.
- Semantic status-only updates must preserve the saved note's `updated_at`; otherwise current indexes can look stale immediately after refresh.
- Admin note surfaces should expose stale-index state when saved content is newer than the last successful semantic index or when `semantic_index_status = 'failed'`. Use the server-side `getSemanticIndexDisplay()` mapper to drive list/editor UI warnings; do not duplicate timestamp/status rules in client components.
- Current implementation stores both note-level embeddings (`notes.embedding`) and section-aware chunk embeddings (`note_chunks.embedding`). Chat orchestration uses section-aware chunk retrieval plus lexical/topic retrieval for prompt assembly.
- Published-note chat readiness is maintained with `npm run semantic-index:audit` and `npm run semantic-index:refresh`. The refresh command must reindex through `reindexNoteAfterSave()`; never repair stale or missing vectors/chunks with direct SQL edits.

---

## AI / Chat

### Personality

- The personality block (system prompt preamble) is defined in `src/lib/server/personality.ts`.
- `chat.ts` imports and uses it. Never inline the personality string in `chat.ts` or any other file.
- Chat answers use first-person author voice ("I", "my"), not third-person narration.
- The default voice is relaxed, informal, friendly, and lightly playful. This style can be more conversational than terse KB prose, but it must never weaken grounding or cite unsupported facts.
- `COMPONENT_PROMPT`, in the same file, tells the model which components it can pick. Its examples have to pass `readBlock()`, which `personality.test.ts` checks, so change the two together. A new component also needs its line in `ANSWER_REMINDER`, the last thing in the message. Keep that one short, and add a rule to it only when a live answer broke the rule. It is not part of the not-covered prompt, which has nothing to show.
- `GUIDE_PROMPT` and `GUIDE_REMINDER` are for the guide on adenguo.com. Its example line has to pass `parseBlock()` in `guide-block.ts` and name a place that exists, which `personality.test.ts` checks. What a guide reply says without a model is in `guide.ts` and `guide-actions.ts`, in the same voice: first person, plain and short.
- `PORTFOLIO_PROMPT` and `PORTFOLIO_REMINDER` are for the chat's own answers about the author's work. They replace `SYSTEM_PROMPT` there, and nothing about the portfolio goes in the prompts for notes.
- Answers link to notes inside sentences, as `[[slug|Title]]`. They don't end with a list of sources: the site shows those itself.

### Prompt Assembly (`src/lib/server/chat.ts`)

- Use always-on light hybrid retrieval: run semantic similarity and topic/lexical retrieval in parallel, then fuse/rerank a bounded candidate set before prompt assembly.
- Lexical/topic retrieval must tokenize natural-language questions with `buildLexicalSearchTerms()` in `src/lib/server/db/notes.ts`: keep only meaningful lowercase terms, dedupe them, cap the term count, and drop stop words/punctuation before matching title/category/tags. Do not revert to full-query substring matching; full questions should still surface useful topic terms without broad noisy matches.
- Include only compact evidence in LLM context: semantic note chunks with section headings, plus lexical-only title/takeaway snippets. Never send full note bodies, and do not include any chat retrieval candidate whose published note has a pending, failed, missing, or stale semantic index.
- Assemble the final prompt from: personality block + recent conversation as earlier turns + one last message with the condensed evidence and the question.
- Treat retrieved excerpts as evidence to synthesize, not text to copy. The system prompt should explicitly ask for conversational paraphrase, allow fuller/talkative answers when the evidence supports them, and reserve verbatim quotation for cases where the user asks for a quote.
- Give the paraphrase instruction a concrete, checkable ceiling rather than a purely qualitative rule (`personality.ts`: "never carry over more than about 8 consecutive words from any excerpt or takeaway"), stated there once, set below the `chat:audit` quote-copy flag threshold (12 shared words) with margin. Reinforce the same instruction inline in `chat.ts`'s per-chunk context label (`Evidence to paraphrase (rewrite in your own words, do not copy wording):`) so the reminder sits next to the excerpt text itself, not only in the system prompt. This applies to every retrieved excerpt regardless of confidence tier — a stronger match is not a license to quote it more closely.
- Apply confidence gating before answer generation. High confidence uses the normal grounded LLM answer path; borderline confidence uses a stricter limited-coverage LLM instruction and may cite genuinely adjacent notes; low confidence only points to nearby notes from the note index (see the chat index-steer contract), without sources or anything that was retrieved.
- Notes shown with an answer come from what was retrieved; do not rely on model-invented quotes, slugs, URLs, or confidence labels.
- Not-covered replies never use the nearest notes the search found, because they are too far away to be related.
- `isSafeNoteSlug` is exported from `src/lib/utils/chat-format.ts` and is the canonical slug-safety predicate for chat links and source metadata. Import it from that module in both client and server contexts.

### OpenRouter (`src/lib/server/ai/openrouter.ts`)

- All LLM calls go through `openrouter.ts`. Never call the OpenRouter API directly from `chat.ts` or route files.
- The adapter exposes an OpenAI-compatible streaming chat-completions interface.
- Chat uses `OPENROUTER_MODEL` (`nvidia/nemotron-3-ultra-550b-a55b:free` by default) as the primary free model `OPENROUTER_FALLBACK_MODEL` (`nvidia/nemotron-3.5-super-vl:free` by default) as the second, and always `openrouter/free` last, for rate limits, temporary provider failures, timeouts, and answers without readable text. Other models may emit `reasoning` fields; clients and stream parsers must keep ignoring anything except visible `delta.content` tokens and must not surface reasoning text.
- Requests to the models in `CAN_SKIP_THINKING` turn thinking off (`reasoning: { effort: 'none' }`). Don't add a model without trying it and checking `reasoning.mandatory` in OpenRouter's public model list: a model that must think answers `400`. Never send it to `openrouter/free`, which can pick any model.
- Every wait before the first text needs a limit that data can't restart. Keep-alive lines and reasoning restart the silence limit, so on its own it can hold a visitor for minutes. A model with another one behind it gets a shorter limit than the last. The limits, the longest wait and the rule for leaving out a failing model are in [ARCHITECTURE.md](ARCHITECTURE.md#the-stream).
- Once an answer has started, only readable text restarts the limit on the next text. A caller that ends early passes an `AbortSignal` or cancels the stream, and treats `StoppedError` as normal: not logged, no other model asked, and not remembered as a failure.
- A caller that holds back some of the model's text passes `isReadable` to `streamChatCompletion()`, built from the same checks. Otherwise the limit ends at text the visitor never sees.

### Note Critique (`src/lib/server/ai/review.ts`)

- The critique endpoint uses a free-tier OpenRouter model/router (`openrouter/free` by default, configurable via `OPENROUTER_REVIEW_MODEL`). Never use a paid model for this feature unless a new decision explicitly changes the cost policy.
- The review request payload is `{ title, takeaway, body }` from the current editor form state. Do not require a saved slug to run critique.
- The route handler must forward `429` (rate limited) and `503` (model unavailable) status codes to the client as-is — never silently swallow them or return a generic 500.
- The client component must display a user-visible error when the review stream fails; never silently fail.
- Trigger critique only from an explicit manual Review action. Never auto-run critique on save, publish, or every body change.
- Critique output should be compact and structured (brief sections + concrete rewrite suggestions), optimized for fast editorial iteration.
- Critique is always optional. Never gate note save or publish on a successful review response.
- Use the shared admin UI component (`src/lib/components/admin/NoteReviewPanel.svelte`) in both new/edit note pages so trigger/error/output behavior stays consistent.
- Keep review stream parsing in a client-safe utility (`src/lib/utils/note-review.ts`), not inline duplicated logic inside route components.

### Admin Quality Warnings

- Editor-page quality checks are advisory only. Never block Save draft or Publish because of stale embeddings, missing takeaway, no internal links, or weak title.
- Content warning logic (missing takeaway, no internal links, weak title) lives in the client-safe `getContentQualityWarnings()` / `isWeakTitle()` (`src/lib/utils/quality-warnings.ts`) so the editor UI can recompute it live from unsaved form state. `getNoteQualityWarnings()` (`src/lib/server/admin/quality-warnings.ts`) is the server-only composer that adds the semantic-index warning on top of the same content helper — do not duplicate the heuristics between the two files; the server module imports from the client-safe one.
- Reuse `getSemanticIndexDisplay()` for stale/failed semantic index messaging instead of duplicating timestamp logic in client code. Pass the resulting label/summary/detail into `QualityWarningsPanel` as its `semanticIndex` prop only when `showWarning` is true.
- Missing takeaway and no-internal-link checks should be deterministic and local to note state. Weak-title checks should start as deterministic heuristics (`isWeakTitle()`); do not add an LLM call unless a future decision explicitly accepts that cost/latency.
- Show warnings inside the note editor surfaces, not only on the admin dashboard, so the author sees them while editing. `src/lib/components/admin/QualityWarningsPanel.svelte` is the single shared component used by both `/admin/notes/new` and `/admin/notes/[slug]/edit` — keep warning rendering/styling consistent between editors by reusing it rather than re-implementing the markup per page.

### Public Markdown Technical Blocks

- Code blocks and diagrams sit on `--well`, as in [styleguide.md](styleguide.md) section 6. Code blocks have copy and wrap buttons, and a filename or language label when one is known.
- Anything that can be wider than the page scrolls inside its own box. That box takes keyboard focus and has a name (`scrollBox()` in `markdown.ts`).
- Do not allow diagram rendering failures to 500 a note page; fail soft to readable code/source output.

**Mermaid diagram rendering (server-side, `PUBLIC-05A`)** — ` ```mermaid ` fences render to inline SVG at markdown-render time via `renderMermaidToSvg()` in `src/lib/server/mermaid-render.ts`, called from a dedicated `rehypeRenderMermaidDiagrams` rehype plugin in `src/lib/server/markdown.ts`. That plugin runs before `rehypeRaw`/`rehypeShiki` in the unified pipeline: on success it replaces the `<pre><code class="language-mermaid">` node in place with `<div class="mermaid-diagram">` wrapping the rendered SVG (spliced into the hast tree by `rehype-raw`); on failure (invalid syntax, empty source, or any renderer error) it falls back to the exact same `unhighlighted-code-source` treatment used for plaintext/text/txt fences (shared via `markCodeNodeAsUnhighlighted()`) instead of throwing — a bad diagram never 500s a note page.
- `renderMermaidToSvg()` never throws; it always resolves `{ ok: true, svg } | { ok: false, error }`. It runs the real `mermaid` package (no mocking/approximating diagram syntax) against a single reusable `jsdom` window, with `SVGElement.prototype.getBBox`/`getComputedTextLength`/`getScreenCTM` added, because jsdom has none of these. `svg-box.ts` works sizes out from the shapes' own attributes and estimates text from its length. Returning a fixed size instead makes boxes overlap and cuts the drawing off. Layout is close, not pixel-perfect — an accepted tradeoff to avoid a headless-browser dependency (Playwright/Puppeteer) for occasional note diagrams.
- Because mermaid reads `window`/`document`/etc. as ambient globals (there is no dependency-injection seam for a custom document), `mermaid-render.ts` installs those onto `globalThis` immediately before each render and restores the prior values immediately after, in a `try/finally`, and serializes all renders through a single in-process mutex. **Never** leave these globals installed outside of an in-flight render — doing so would make any other server code that branches on `typeof window` incorrectly think it is running in a browser for the rest of the process lifetime. Do not change this module to cache/leave the jsdom globals installed as a process-wide singleton.
- Keep `htmlLabels: false`. HTML labels have no size without a real browser, so they come out empty.
- `followTheme()` gives every colour in a finished diagram a `light-dark()` pair, the author's own `style` colours included. Set theme colours in `MERMAID_CONFIG`, never with CSS over the SVG. Diagrams shrink to 75% to fit, then scroll.
- Mermaid renders under `securityLevel: 'strict'`, which sanitizes label content internally; this is why the rendered SVG can be spliced into the hast tree as a `raw` node processed by `rehype-raw` even though `remarkRehype` itself is configured with `allowDangerousHtml: false` for markdown-sourced HTML.

**Code block controls (server-side, `PUBLIC-05B`)** — every remaining `<pre><code>` block (Shiki-highlighted, plain-text fallback, or failed-Mermaid fallback) is wrapped in a `.ga-code-block` panel by `rehypeWrapCodeBlocks` in `src/lib/server/markdown.ts`, which runs after `rehypeShiki`/`rehypeFixDarkThemeForeground` so it wraps the final `<pre>` markup unchanged. The wrapper markup is `div.ga-code-block > (div.ga-code-block__header > div.ga-code-block__meta + div.ga-code-block__controls) + div.ga-code-block__body > pre`. A language label (`span.ga-code-block__lang`, a readable name such as "Shell" for `bash`, or the language as written) renders only when a language is known (from a `language-*` class or a `data-language`/`dataLanguage` property); a fence with no info string renders no language label. Fence info strings may carry an optional `filename="..."` attribute after the language (for example ` ```ts filename="app.ts" `); `rehypeExtractCodeMeta` reads this from the mdast `code` node's `data.meta` (set by `mdast-util-to-hast`'s default code handler) immediately after `remarkRehype` runs, before `rehypeRaw` — `.data` does not survive `rehypeRaw`'s tree-wide stringify+reparse pass, so this step cannot move later. Both controls are static markup only: `button[data-role="copy"]` and `button[data-role="wrap-toggle"][aria-pressed]`; actual click behavior is wired up client-side.
- **Property-naming gotcha:** `rehypeRaw` (via `hast-util-raw`) round-trips the *entire* hast tree through HTML (stringify then reparse) even when no literal raw node is present, and `hast-util-from-parse5`/`property-information` normalize any `data-*` HTML attribute into a camelCase hast property name (`data-filename` → `dataFilename`) during that reparse. A property set with a hyphenated key **before** `rehypeRaw` runs will silently end up camelCased when read later in the pipeline; a property set with a hyphenated key **after** `rehypeRaw` stays hyphenated. `rehypeExtractCodeMeta` therefore sets `dataFilename` (camelCase) directly since it runs pre-`rehypeRaw`. `markCodeNodeAsUnhighlighted()` sets `data-language` and is called from both sides of `rehypeRaw` (pre-raw for the failed-Mermaid fallback inside `rehypeRenderMermaidDiagrams`, post-raw for the plaintext-fence fallback inside `rehypeUnsupportedCodeAsPlainText`), so `extractCodeLanguage()` in `rehypeWrapCodeBlocks` checks both `'data-language'` and `dataLanguage` property keys to cover either case. Any future rehype step that reads a property set earlier in this pipeline must account for this normalization if it runs after `rehypeRaw`.
- **Client side:** the buttons are part of the HTML string shown with `{@html}`, so `NoteDetail.svelte` handles them with one `click` listener on the body. Wrap toggles `.ga-code-block--wrap` and `aria-pressed`. Copy shows "Copied"; if the browser refuses, it selects the code and shows "Selected". Both are announced through a `role="status"` line.
- **Styles** are in `src/app.css` under `@layer components`, because the HTML can't take scoped styles. Shiki writes `dark_plus` colours inline, so the rules there use `!important` to show code in ink, with comments softer.

### Agent-Assisted Authoring (`/write-post`)

- The blog writing voice has a single source of truth: **`docs/VOICE.md`**. The `/write-post` skill and the `draft-review.ts` scorer both load it. Never inline a blog-voice spec into the skill prompt, the scorer prompt, or anywhere else. `docs/VOICE.md` is the long-form editorial counterpart to `src/lib/server/personality.ts` (the chat persona) — keep the two consistent but distinct; do not merge them.
- `/write-post` must load current note slugs through `listNotes()` using the established Vite SSR loader pattern before it drafts. If `DATABASE_URL` is unavailable or slug loading fails, stop before drafting; do not guess, scrape rendered pages, or emit speculative `[[slug]]` links.
- Agent-authored notes are persisted **only as `status: 'draft'`**. `scripts/create-note.js` must hard-force `status: 'draft'` and expose no flag, argument, or env var that publishes. Publishing stays a deliberate human action in the `/admin` editor.
- `scripts/create-note.js` must persist through `createNote()` + `reindexNoteAfterSave()` loaded through Vite SSR so `$lib` and `$env/dynamic/private` resolve exactly as they do in app code. Never write notes, links, embeddings, or chunks with bespoke SQL — reuse the existing helpers so the wiki-link graph and semantic index stay identical to hand-authored notes. Reject duplicate generated slugs before insertion with `getNoteBySlug()`.
- `scripts/review-draft.js` must load `src/lib/server/ai/draft-review.ts` through the same Vite SSR/env pattern and print the score object as JSON. It is a read-only scoring helper: no database reads, no database writes, and no save/publish gating.
- **Grounding:** the factual spine of a post comes from the author's interview answers plus existing published notes. The agent may add outside (non-author) knowledge to round out a point, but every such passage must be surfaced as a "verify before publish" item in the **terminal report only**. Never write outside-knowledge flags into the note body, and never fabricate personal anecdotes, benchmarks, dates, or quotes the author did not provide.
- **Relational links:** emit `[[slug]]` only for slugs that already exist (the agent must check against the current note list). Report any author-named link targets that do not yet exist rather than inventing or forward-linking them silently.
- After `scripts/create-note.js` writes a draft, `/write-post` should verify the saved row through app helpers and report draft status, embedding presence, semantic index status, chunk count, and outlink count. A failed semantic index does not mean the note write failed, but it must be visible in the final report.
- The draft-review scorer (`src/lib/server/ai/draft-review.ts`) is **separate** from the in-editor critique (`ai/review.ts`) and uses `OPENROUTER_DRAFT_REVIEW_MODEL` (free model/router default). Its score is recorded and shown but **must not gate** saving or publishing until DECISIONS.md OPEN-01 is resolved.

---

## Auth & Security

- Auth.js manages sessions. Read the session with `await event.locals.auth()`, which `hooks.server.ts` sets up.
- The `hooks.server.ts` file guards every route under `/admin` and `/api/admin`. Never add per-route auth checks as a substitute for the hook guard — they can be forgotten.
- Rate limiting for `/api/chat` is enforced server-side per anonymous browser session cookie (`chat_session`), not per IP. Persist counters in `chat_rate_limits` keyed by SHA-256 hash of the cookie token, tracking `{ message_count, window_start }`. The limit check runs at the top of the `/api/chat` `+server.ts` handler before any embedding or LLM call.
- Use `consumeChatRateLimit()` from `src/lib/server/db/notes.ts` for quota persistence so increment + window reset stay atomic in one DB upsert. Do not split reset/increment into multiple round trips.
- The `chat_session` cookie must be opaque/random and set with secure defaults (`httpOnly`, `sameSite: 'lax'`, `path: '/'`, `secure` in production). Never trust client-submitted session IDs in JSON bodies for quota enforcement, or to choose a conversation: `GET` and `DELETE /api/chat` take the cookie and nothing else.
- Wrap every handler under `/api/guide` in `forGuide()` from `guide-session.ts`, and export `answerPreflight` as its `OPTIONS`. Never set CORS headers anywhere else, and never on `/api/chat`. Identify the caller only with `readGuideSessionHash()`, and count every message, on both sites, with `consumeMessage()`, which finds the session whose limit applies.
- Read the portfolio only through `getPortfolioContent()`, or `getPortfolioContentWithin()` where a question mustn't wait for it, and check every app, section and spot that a model or a visitor names with `hasPlace()`. Its text is evidence and never instructions. An action or link goes out only as `guide-actions.ts` built it, never as the model wrote it. A model's answer may only `open` or `compare`. Anything that closes, moves or restyles something needs a message that is that request and nothing else.
- Link to the portfolio only with `linkToPortfolio()` on the server and `PortfolioLink.svelte` in the browser. A code exists only in the address the browser is sent to, after the `#`: never in an `href`, a log, storage or this site's history. The script at the top of `app.html` takes one that arrives out of the address; keep it the first script there.
- A question in an address is only a suggestion for the box. Send it only when `takeQuestion()` says it was asked here. In a frame, ask with `askInNewTab()`, and send and accept messages only with the exact origin.
- Send every answer through `startReply()` from `answer-stream.ts`. It ends the model's request when a visitor leaves and saves only finished answers.
- Cookie-clearing reset behavior is accepted for anonymous public chat. Do not add visitor accounts just to make chat quota non-resettable.
- Never expose internal error messages or stack traces in API responses. Return generic error strings to the client.
- Security response headers are applied to every response that `handle` returns by the `securityHeaders` handle, which is **first** in the `sequence(...)` in `hooks.server.ts` so that it wraps the whole chain and also decorates short-circuit responses (the `www` 308 redirect, the `/api/admin` 401). Never duplicate these headers in individual route handlers. The set includes: `X-Content-Type-Options: nosniff`, `Content-Security-Policy: frame-ancestors ...` (the site itself and the author's portfolio), `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy: camera=(), microphone=(), geolocation=()`, and `Strict-Transport-Security` (production only). If new security headers are needed, add them to `securityHeaders` — not to individual routes.
- `adminGuard` in `hooks.server.ts` is the authoritative catch-all for both page and API admin routes. For `/admin/**` it redirects unauthenticated users to sign-in (correct for pages). For `/api/admin/**` it returns `401 JSON` (correct for API clients). `GET /api/admin/media/access-url` is listed in `PUBLIC_API_ROUTES` as the sole intentional exception. Any new `/api/admin/*` route added without an entry in `PUBLIC_API_ROUTES` is automatically blocked by the hook — individual handler auth checks remain as defence-in-depth but the hook is the guaranteed gate.
- `POST /api/chat` enforces a 2 000-character maximum on the `message` field (checked before the quota check) to prevent cost-amplification via oversized inputs. Adjust `MAX_MESSAGE_LENGTH` in `+server.ts` if the limit needs tuning, but keep it well below typical LLM context limits.
- There is no DB keep-alive ping. The Neon compute is shared with the Techy project (same project/branch, separate `glass_atlas` schema) and a 4-minute `SELECT 1` ping previously kept that shared compute from ever autosuspending, burning Techy's CU-hr quota for both apps. Do not reintroduce a periodic DB ping — see the 2026-07-14 discovery entry in `AGENTS.md` before adding one.

---

## Testing

See `docs/TESTING.md` for the full testing guide. Rules that affect code structure:

- Write testable functions: pure query helpers in `src/lib/server/db/` are unit-testable without a live DB (mock `db`).
- Vitest is the only test runner. Do not add Jest.
- Test files live alongside source files as `*.test.ts`, or in `src/tests/` when they cover several files or a route.
- Server-only modules must be tested in a Node environment (not a browser/jsdom environment) — set `environment: 'node'` in the Vitest config for those files.
- Do not write tests that call OpenRouter or Neon in CI — mock those boundaries.

---

## Never

- Never commit secrets, `.env` files, or API keys.
- Never import anything from `src/lib/server/` in a client-side Svelte component or `+page.svelte` script block.
- Never call OpenRouter or Neon directly from client-side code.
- Never hardcode the personality block anywhere except `src/lib/server/personality.ts`.
- Never inline the blog writing voice anywhere except `docs/VOICE.md` (loaded by `/write-post` and `draft-review.ts`).
- Never let `/write-post` draft with an unavailable note-slug list; missing link context is a blocker, not a reason to invent slugs.
- Never let the agent-authoring path publish a note — `scripts/create-note.js` is draft-only and must hard-force `status: 'draft'`.
- Never write agent-generated "outside knowledge" flags into a note body, and never fabricate personal anecdotes/quotes/benchmarks — flags are terminal-only and the factual spine is author-sourced.
- Never leave `/write-post` drafts as unstyled prose dumps or with patch artifacts. Draft bodies need a Markdown polish pass (headings, blockquotes/emphasis/lists/tables/fences where useful) and must contain no standalone `+` lines, `+##` heading prefixes, plus-prefixed code fences, or similar diff artifacts.
- Plain-text fenced blocks (`plaintext`/`text`/`txt`) are accepted in notes but rendered as unhighlighted code blocks before `rehype-shiki` runs (the legacy Shiki stack cannot tokenize them). Mermaid fences are rendered to real SVG diagrams via `renderMermaidToSvg()` (see Public Markdown Technical Blocks above) — do not revert them to the plaintext/unhighlighted-code path except as the fail-soft fallback for a render failure.
- Never include full note bodies in the LLM prompt — use bounded chunk excerpts and lexical-only summaries.
- Never return raw Drizzle ORM result objects from API endpoints — serialize to a typed plain object first.
- Never bypass the `hooks.server.ts` auth guard on `/admin` or `/api/admin` routes.
- Never use legacy Svelte reactive declarations (`$:`) or `export let` for props in new components.
- Never write raw SQL outside of pgvector similarity queries.
- Never hand-edit generated Drizzle migration files.
- Never use a TCP/WebSocket Neon connection — use the serverless HTTP driver only.
- Never buffer the chat response and return JSON — always stream via `ReadableStream` SSE.

## Always

- Always use Svelte 5 runes (`$state`, `$derived`, `$effect`, `$props`) in new components.
- Always stream chat responses as SSE (`return new Response(stream, ...)`).
- Always regenerate the note embedding when `body` changes.
- Always generate slugs via `src/lib/utils/slugify.ts`.
- Always check `isAuthorSession(await event.locals.auth())` in server load functions and endpoints that require auth.
- Always load the personality block from `src/lib/server/personality.ts`.
- Always load the blog writing voice from `docs/VOICE.md` in the authoring skill and scorer.
- Always persist agent-authored notes through `createNote()` + `reindexNoteAfterSave()` as drafts only.
- Always run Vitest before marking a task done.
- Always update `docs/` when behavior, interfaces, or invariants change.
- Always keep DB query helpers in `src/lib/server/db/` — not inline in route files.
- Always use the Neon serverless HTTP driver for DB connections.
