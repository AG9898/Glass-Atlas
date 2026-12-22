# Glass Atlas — Conventions

This document is the authoritative style and architecture guide for the Glass Atlas codebase. All contributors and AI agents must follow these rules. Update this file whenever behavior, interfaces, or invariants change.

---

## Universal Rules

- TypeScript strict mode is on everywhere. No `any`, no `// @ts-ignore`.
- All secrets live in environment variables. Never commit `.env` files or API keys.
- Run `vitest` before marking any task done.
- Update `docs/` when you change behavior, a public interface, or an invariant.
- Use `bits-ui` as the default source of interactive UI primitives. Build custom interaction widgets only when no suitable Bits primitive exists.
- Use CSS transitions and the Web Animations API for motion. Add an animation library only for something they can't do (see [GSAP.md](GSAP.md)).
- Prefer explicit over clever. Readable code beats compact code.
- One concern per file. Keep files short and focused.

---

## SvelteKit + Svelte 5

See also:

- [bits-ui.md](bits-ui.md)
- [GSAP.md](GSAP.md)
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
      personality.ts   — personality block (source of truth)
    components/
      ui/
        Button.svelte
        Dialog.svelte
        Input.svelte
        Select.svelte
        index.ts
      NoteCard.svelte
      Chat.svelte
    utils/
      slugify.ts
      note-taxonomy.ts    — canonical category list
      wiki-links.ts       — parseWikiLinks, renderWikiLinks, remarkWikiLinks, stripWikiLinks (client-safe, server-safe)
      markdown-preview.ts — renderPreview / renderPreviewSync (client-safe preview transform)
  routes/
    +page.svelte                      — landing
    notes/
      +page.svelte                    — browse/filter
      [slug]/+page.svelte             — note detail
    admin/
      +page.svelte                    — dashboard
      notes/
        new/+page.svelte
        [slug]/edit/+page.svelte
    api/
      chat/+server.ts                 — public, rate-limited, streaming SSE
  hooks.server.ts                     — Auth.js middleware + admin route guard
```

### Naming

| Thing | Convention | Example |
|---|---|---|
| Svelte components | PascalCase | `NoteCard.svelte`, `Chat.svelte` |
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
  if (!locals.session) throw redirect(302, '/');
  return { notes: await getNotes() };
};
```

**Form actions** — use SvelteKit `actions` in `+page.server.ts` for mutations. Never call the DB from a `+page.svelte` script block.

**API endpoints** — typed request/response, serialize explicitly:

```ts
// Generic admin API endpoint pattern — auth check first, serialize explicitly, never raw ORM
import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ request, locals }) => {
  if (!locals.session) return json({ error: 'Unauthorized' }, { status: 401 });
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
1) quota check, 2) curated showcase lane (exact case-insensitive match on `SUGGESTED_CHAT_PROMPT` from `src/lib/utils/chat-format.ts` — the one sanctioned author-written factual template; never fuzzy-matched, never LLM-generated), 3) allowlisted social-intent handling (templated/non-factual only), 4) allowlisted catalog lane (metadata questions about the collection itself), 5) retrieval + confidence gate, 6) LLM stream. Do not route factual questions through the social-intent path.

**Chat retrieval confidence** — `assembleContext()` must expose confidence metadata with a high/borderline/low tier. Base the tier primarily on the best semantic chunk cosine distance using centralized named thresholds in `src/lib/server/chat.ts`; lexical/topic matches are supporting evidence and must not make a clearly distant semantic match high confidence. Before embedding, semantic search may expand local aliases such as "creator", "Aden", "RAG", and "LLM" through `buildSemanticSearchQuery()`; keep that expansion narrow and site-specific so unrelated questions still fall through the low-confidence gate. Low-confidence and empty retrieval must return the deterministic fallback SSE stream without calling the LLM. Borderline retrieval must call the LLM with an explicit limited-coverage instruction, remain distinguishable from high confidence in route logic and tests, and never present adjacent evidence as a direct answer.

**Chat source transparency** — source UI must be driven by retrieval metadata returned by the server, not by model-written citations. Assistant messages may show a subtle source button when sources exist. The popup content is limited to note title, slug link, and brief retrieved snippets from the chunks/takeaways already used for prompt assembly. Do not fetch or expose full note bodies just to populate chat source popups. Coverage/confidence labels, if displayed, should be subtle and mapped from server confidence metadata rather than inferred on the client.

**Chat index-steer contract (low-confidence path, server side)** — When retrieval fails the confidence gate, the low-confidence path streams an LLM-composed *steer* grounded in a metadata index of the published notes rather than a fixed string. Build that index from `listPublishedNoteCatalog()` in `src/lib/server/db/notes.ts` — the same helper the catalog lane uses; do not add a second corpus-listing query. The index carries title, slug, category, tags, takeaway, and publication date, never note bodies or chunk prose. The steer instruction belongs in a route-level constant alongside `LIMITED_COVERAGE_INSTRUCTION` in `src/routes/api/chat/+server.ts`, **not** in `SYSTEM_PROMPT`, because it governs one path rather than the assistant's persona. Three rules the instruction must enforce: the model may name notes and say what ground they cover but may never answer the asked question from a takeaway; it must say so plainly and stop when nothing in the index is plausibly adjacent, rather than reciting the corpus at an off-topic question; and it links notes with inline `[[slug|Title]]` wiki-links, which `chat-format.ts` already renders. This path emits **no** `sources` SSE event — that contract continues to mean "notes this answer was grounded in", and an index entry is not evidence. A deterministic index-derived response covers LLM failure, empty output, or an in-band provider error, since the path must not become less reliable than the fixed string it replaced. Scaling ceiling: the index costs roughly 63 tokens per note, so a whole-corpus block stops being appropriate somewhere around 150–200 notes and would need a title-only or pre-filtered variant.

**Chat catalog lane contract (server side)** — Questions about the *collection* of notes rather than their contents (most recent note, how many notes, what topics are covered) are answered by `detectCatalogIntent()` + `buildCatalogContext()` in `src/lib/server/chat.ts`, reading `listPublishedNoteCatalog()` from `src/lib/server/db/notes.ts`. Keep the intent patterns a conservative allowlist: every pattern requires an explicit corpus noun (note/post/article/writing) or an anchored bare phrasing, so a topical question that merely contains a word like "recent" stays on the retrieval path. A false negative is cheap (the query falls through to normal RAG); a false positive answers a content question with a table of contents. The prompt block carries metadata only — title, slug, category, takeaway, publication date — never note bodies or chunk prose, and it is not filtered by semantic-index freshness (see ARCHITECTURE.md). The lane answers through the LLM so the reply explains the notes conversationally rather than dumping titles; `buildCatalogFallbackResponse()` is a deterministic safety net used only when the LLM call fails, because the point of the lane is that this question class becomes reliably answerable. The lane emits source metadata but records no citations — enumerating an index is not the same as citing evidence.

**Chat source metadata contract (server side, shipped CHAT-06A)** — `buildChatSources(citedNotes)` in `src/lib/server/chat.ts` is the only place that decides which `citedNotes` entries become client-facing source metadata; it filters to safe slugs (`isSafeNoteSlug`) with a non-empty `snippet`. `POST /api/chat` calls it only after the confidence gate passes (high/borderline tier) and only attaches a result when the route also intends to stream from the LLM — never on the low-confidence fallback or social-intent lanes. When sources exist, the route wraps the LLM `ReadableStream` so a single trailing SSE `data:` event shaped `{ "sources": [{ slug, title, snippet }, ...] }` is appended after the upstream stream completes; this payload deliberately omits the OpenAI `choices` shape so it round-trips through the existing `extractToken`-style client parsing as a harmless no-op token until a client implements source-popup rendering. Each `CitedNote`/`ChatSource` `snippet` is built via `buildSourceSnippet()` in `src/lib/utils/chat-format.ts`, which collapses whitespace, truncates, and HTML-escapes the chunk excerpt or takeaway — never the full note body and never LLM output.

**Chat source popup UI (client side, shipped CHAT-06B)** — `Chat.svelte` defines a local `ChatMessage.sources?: ChatSource[]` field (`ChatSource` type lives in `src/lib/utils/chat-format.ts`, not imported from `$lib/server/**`). While reading the SSE stream, every parsed `data:` line is checked with `parseChatSourcesEvent()` before falling back to `extractToken()`; a non-null result calls `setLastAssistantSources()` to attach the array to the in-flight assistant message without touching its streamed text. The template renders a compact `Dialog` (`src/lib/components/ui/Dialog.svelte`) trigger only when `message.sources` is non-empty — no control renders for messages without sources, and the popup lists each source's title (linking to `/notes/[slug]`) plus its snippet. `source.title` is raw and rendered via normal Svelte text interpolation (auto-escaped); `source.snippet` already arrives HTML-escaped from `buildSourceSnippet()` on the server, so it is rendered via `{@html source.snippet}` — do not re-wrap it in `escapeHtml()` or it will double-escape. `parseChatSourcesEvent()` re-validates every entry against `isSafeNoteSlug` plus non-empty title/snippet, even though the server already filters with the same rules, because the wire payload is untrusted from the client's perspective.

**Client-side streaming** — consume SSE in a Svelte component using `fetch` + `ReadableStream`, not `EventSource` (POST body required):

```svelte
<script lang="ts">
  let reply = $state('');

  async function send(message: string) {
    const res = await fetch('/api/chat', { method: 'POST', body: JSON.stringify({ message }) });
    const reader = res.body!.getReader();
    const decoder = new TextDecoder();
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      reply += decoder.decode(value);
    }
  }
</script>
```

**Chat pane sizing** — inside the chat, answer components respond to their container (`container-type: inline-size`), never the window, because the same component appears on home, `/ask` and beside a note. The new pane has no fixed frame size; see [styleguide.md](styleguide.md) section 4.

**Shared conversation state** — home, `/ask` and note pages use one client-side conversation store. It loads from `GET /api/chat` in the browser after the page has rendered, never in a server `load`, so a cold database can't delay a page. Don't keep a second copy of messages in component state or in browser storage.

**Phase 8 contracts** — request order, history limits, event order, component fields and deletion rules are defined once, in [ARCHITECTURE.md](ARCHITECTURE.md) "Phase 8 Target". Follow them exactly and don't restate the numbers elsewhere. Rules that are easy to break:

- Client code never sends history, a conversation ID, quotes or titles to the server.
- Model output is untrusted input. Only `src/lib/server/chat-components.ts` turns it into something the client renders, and nothing from the model is rendered as HTML.
- Never log message text, at any level. Log the reason and the counts.
- Never add a second model request to a visitor's message.
- Never run a database query on a fixed timer. Deletion is scheduled only while there is something to delete.
- Topic colour, pane layout and note order come from `src/lib/utils/note-panes.ts`. Don't write a second mapping or place a pane by hand.

**Auth session** — read from `event.locals.session` (set by `hooks.server.ts`). Never read cookies manually in load functions or endpoints.

**Post-sign-in redirect** — the admin guard in `hooks.server.ts` redirects unauthenticated `/admin` visits to `/signin?callbackUrl=<encoded-path>`. The custom sign-in page at `src/routes/signin/` reads `callbackUrl` from the query string (defaulting to `/admin`) and passes it as `redirectTo` to the Auth.js `signIn` action. This ensures the user lands back on the intended admin page after OAuth completes. When calling `signIn()` programmatically, pass `{ redirectTo: '/admin' }` as the options to get the same default behavior.

**Canonical host redirect** — `canonicalHostRedirect` must remain the first request-handling handle in `hooks.server.ts` (only `securityHeaders`, which just decorates the outgoing response, wraps it). It builds the target URL by assigning `pathname`/`search` onto the canonical origin — never by resolving the request path as a relative URL, which lets a protocol-relative path such as `//evil.com/x` escape to another origin. It redirects only `www.glassatlas.dev` to `https://glassatlas.dev` with status `308`, preserving the path and query. Do not redirect localhost or the Railway-provided domain; the latter is the production rollback/diagnostic path.

**Slugs** — always generate via `src/lib/utils/slugify.ts`. Never construct slugs by hand.

**D3 in Svelte components** *(retired by RESOLVED-29 and RESOLVED-33; applies only until the code is removed, then delete this paragraph)* — never import D3 at the module level (`import * as d3 from 'd3'`). Always use a dynamic `import('d3')` call inside a `$effect` body. D3 reads `window`/`document` and will crash SSR if imported statically. The D3 simulation should be stopped in the `$effect` cleanup function returned before the async import resolves; guard the `.then(...)` callback with a `cancelled` flag set by that same cleanup function so a resolution that lands after unmount does not touch a stale/removed SVG element.

**Three.js in Svelte components (branded motion assets)** *(retired by RESOLVED-29 and RESOLVED-33; applies only until the code is removed, then delete this paragraph)* — same "never import at module scope" rule as D3: use a dynamic `import('three')` call inside `onMount`, never a static top-level import, since it touches `WebGLRenderer`/canvas APIs that do not exist during SSR. Gate the import behind the shared reduced-motion helper (`shouldUseWaveGridMotion()` / `canUseSpatialMotion()` from `src/lib/motion/`) — reduced-motion users must never trigger the `three` import at all, not just receive a paused/hidden canvas. Render an SSR-safe static fallback (inline SVG or CSS, tokenized to the same palette) unconditionally first, and only mount the `<canvas>` overlay on top once the dynamic import resolves; fail-soft on any init error by staying on the static fallback. Read brand colors from the live CSS custom properties via `getComputedStyle(document.documentElement)` (with hardcoded light-mode hex as a last-resort non-browser fallback) so light/dark parity holds automatically instead of hardcoding theme-specific hex into the scene. Tear down fully on unmount: cancel the `requestAnimationFrame` loop, disconnect any `ResizeObserver`, and dispose every `BufferGeometry`/`Material`/`WebGLRenderer` instance — guard the async setup with a `cancelled` flag exactly like the D3 pattern below so a dynamic import that resolves after unmount never touches a stale canvas. See `src/lib/components/WaveGridLoader.svelte`, `src/lib/motion/wave-grid.ts`, and `src/lib/motion/wave-grid-engine.ts` (`POLISH-07F`, reworked into a reusable loader in `POLISH-07H`) for the reference implementation. The scene/layer construction and geometry math are factored into the engine module (framework-agnostic) so the Svelte component can mount multiple independent instances at once (route-transition overlay, initial-load splash, inline chat spinner), each with its own lifecycle.

**Reader paths** — note detail pages should present semantic related notes plus explicit backlinks/outlinks as separate reader-path concepts. Semantic related notes come from `getRelatedNotes(slug, limit)` in `src/lib/server/db/notes.ts`, which orders published notes by pgvector cosine distance to the source note's own embedding and excludes the source note; public pages must only link to published notes. Backlinks/outlinks must come from the `note_links` table through query helpers, not from scanning full note bodies in route components. Keep the D3 graph small, supporting, and chrome-free: direct manipulation is limited to dragging nodes and panning the fixed-zoom viewport, with no workspace frame, toolbar, minimap, or graph-editor controls. A node drag must suppress click navigation; an ordinary click or keyboard activation on a non-current node still opens `/notes/[slug]`. `NoteGraph.svelte`'s hover interaction dims non-neighboring nodes/links and highlights the hovered node's direct connections via `classed('is-dimmed'/'is-focused'/'is-active', ...)`, with the actual visual transitions (`r`, `opacity`, `stroke-opacity`, `stroke-width`) defined in CSS (`transition: r 0.18s ease, opacity 0.18s ease`) rather than driven from JS, so they compose with the dynamic-import/cleanup lifecycle above. For `prefers-reduced-motion: reduce`, skip the animated force-simulation ticking entirely: call `simulation.stop()`, synchronously advance `simulation.tick()` enough times to converge (`Math.log(alphaMin) / Math.log(1 - alphaDecay)`), and paint the final node/link positions once — never attach the `.on('tick', ...)` listener in that branch. Direct dragging and panning remain usable in reduced-motion mode, but must update positions synchronously without restarting the simulation; CSS hover transitions remain disabled there.

**Global note graph** *(retired by RESOLVED-29 and RESOLVED-33; applies only until the code is removed, then delete this paragraph)* — `/node-view` and the expanded note-detail pane must consume the same compact `PublishedNoteGraph` contract and render through the same full-graph component. The server graph helper is published-only: include isolated published notes, drop unresolved/draft-authored link endpoints, compute semantic edges only from current note-level embeddings, deduplicate unordered pairs, cap semantic neighbors per note, and apply a named maximum-distance threshold. Never serialize note bodies, raw vectors, semantic-index errors, or draft metadata into the graph payload. Preserve edge provenance as `type: 'wiki' | 'semantic'`; the client must render and toggle those layers separately. The full graph may add wheel/pinch zoom to the mini graph's drag/pan behavior, but it must retain drag-click suppression, keyboard note activation, dynamic D3 import/cleanup, and synchronous reduced-motion convergence. The note-detail dialog fetches `/api/note-graph` lazily and focuses its originating slug; the standalone route loads the same helper server-side.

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

- Base format: `{{media src="/api/admin/media/access-url?key=..." type="image|video" align="left|center|wide" caption="Optional caption" alt="Optional alt"}}`
- `src` is required. `type` defaults from extension (`.mp4` => `video`, otherwise `image`).
- `align` defaults to `center`; `wide` is preferred for MP4 demos in long-form notes.
- Use this token for inline media placement in note bodies; do not rely on raw HTML `<img>`/`<video>` blocks in author-written markdown.
- `/admin/notes/new` may use temporary `blob:` sources in these tokens before create-submit; preview must render these staged tokens as normal media.
- Keep token parsing tolerant of markdown AST linkification (`remark-gfm` can autolink `http://` segments inside `blob:` URLs). Do not assume token paragraphs are always a single plain text node.

### UI Primitives and Motion

- Prefer Bits wrappers in local component files (for example under `src/lib/components/ui/`) rather than ad-hoc route-level usage.
- Bits components must conform to the visual system in [styleguide.md](styleguide.md) (sharp geometry, line hierarchy, tokenized color/type).
- If a Bits primitive exists for the interaction pattern (dialog, select, menu, tabs, tooltip, etc.), use it by default.
- Only use custom interaction implementations when a concrete limitation is documented.
- For animation:
  - Follow [GSAP.md](GSAP.md), the motion guide: three named moments, CSS and the Web Animations API first.
  - Set the final state in CSS and animate from the start state, so the page is right if a script fails.
  - Check reduced motion through `src/lib/motion/preferences.ts`; don't write a new media query check per component.
  - Stop observers and animations when a component is removed. Admin has no motion beyond hover and focus.

**Dropdown/Select design system**

- The shared `ga-select-*` CSS class system lives in `src/app.css` under `@layer components`. Never duplicate these classes in route-local `<style>` blocks.
- `Select.svelte` (`src/lib/components/ui/Select.svelte`) wraps Bits `Select` and applies `ga-select-trigger`, `ga-select-content`, and `ga-select-item` classes. Use this wrapper for all interactive selects in the codebase.
- `Select.svelte` props: `items` (required), `value` (bindable string, default `''`), `name` (form field name), `placeholder`, `disabled`, `onValueChange` (optional `(value: string) => void` callback for imperative reactions such as client-side navigation), `class`, `triggerClass`, `contentClass`.
- For context-specific trigger geometry (for example the notes filter bar's underline style), pass a modifier class name via `triggerClass` and define the override using `:global()` in the route's `<style>` block. Do not add route-specific trigger overrides to `app.css`.
- State styling uses Bits-emitted data attributes: `[data-state="open"]` on trigger, `[data-highlighted]` on items (keyboard/hover focus), `[data-selected]` on items (currently chosen), and `[data-disabled]` on items and trigger.
- Bare native `<select>` elements (e.g., progressive-enhancement filter bars) get their colours from `app.css` and inherit `color-scheme` from `<html>`, so the browser popup follows a saved theme. Never set `color-scheme` on a `<select>` or any other element: it would make every token on it follow the system setting instead.

**Colour, font and theme tokens**

- Tokens are written once in `src/app.css` with `light-dark()`; the list is in [styleguide.md](styleguide.md) section 2. Don't add `.dark` or `prefers-color-scheme` rules for colours.
- Set fonts with `var(--his)`, `var(--site)` or `var(--code)`, never a family name. Fonts are served from `static/fonts/`; never load one from another site.
- `src/app.html` sets `.light` or `.dark` on `<html>` before first paint. Components read that class; only the theme switch in `Nav.svelte` writes it and `localStorage('ga-theme')`.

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

export async function findSimilarNotes(embedding: number[], limit = 5) {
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
- Chat responses end with an italicized related-notes footer using wiki-link syntax (for example: `*Related notes: [[slug|Title]]*`) when relevant notes were used.

### Prompt Assembly (`src/lib/server/chat.ts`)

- Use always-on light hybrid retrieval: run semantic similarity and topic/lexical retrieval in parallel, then fuse/rerank a bounded candidate set before prompt assembly.
- Lexical/topic retrieval must tokenize natural-language questions with `buildLexicalSearchTerms()` in `src/lib/server/db/notes.ts`: keep only meaningful lowercase terms, dedupe them, cap the term count, and drop stop words/punctuation before matching title/category/tags. Do not revert to full-query substring matching; full questions should still surface useful topic terms without broad noisy matches.
- Include only compact evidence in LLM context: semantic note chunks with section headings, plus lexical-only title/takeaway snippets. Never send full note bodies, and do not include any chat retrieval candidate whose published note has a pending, failed, missing, or stale semantic index.
- Assemble the final prompt from: personality block + condensed evidence context + user message.
- Treat retrieved excerpts as evidence to synthesize, not text to copy. The system prompt should explicitly ask for conversational paraphrase, allow fuller/talkative answers when the evidence supports them, and reserve verbatim quotation for cases where the user asks for a quote.
- Give the paraphrase instruction a concrete, checkable ceiling rather than a purely qualitative rule (`personality.ts`: "never carry over more than about 8 consecutive words from any excerpt"), set below the `chat:audit` quote-copy flag threshold (12 shared words) with margin. Reinforce the same instruction inline in `chat.ts`'s per-chunk context label (`Evidence to paraphrase (rewrite in your own words, do not copy wording):`) so the reminder sits next to the excerpt text itself, not only in the system prompt. This applies to every retrieved excerpt regardless of confidence tier — a stronger match is not a license to quote it more closely.
- Apply confidence gating before answer generation. High confidence uses the normal grounded LLM answer path; borderline confidence uses a stricter limited-coverage LLM instruction and may cite genuinely adjacent notes; low confidence skips the LLM and returns the deterministic no-coverage fallback without nearest-neighbor source or related-note links.
- Keep related-note links deterministic from retrieved note slugs; do not rely on model-invented slugs or URLs.
- Keep chat source-popup metadata deterministic from retrieved note slugs and excerpts; do not rely on model-invented snippets, slugs, URLs, or confidence labels.
- Low-confidence fallback responses should not expose irrelevant nearest-neighbor notes as sources or related links. Related-note footers belong to citable high/borderline answers where the retrieved notes are genuinely usable and safe-slug validated.
- `isSafeNoteSlug` is exported from `src/lib/utils/chat-format.ts` and is the canonical slug-safety predicate for chat links and source metadata. Import it from that module in both client and server contexts.

### OpenRouter (`src/lib/server/ai/openrouter.ts`)

- All LLM calls go through `openrouter.ts`. Never call the OpenRouter API directly from `chat.ts` or route files.
- The adapter exposes an OpenAI-compatible streaming chat-completions interface.
- Chat uses `OPENROUTER_MODEL` (`nvidia/nemotron-3-ultra-550b-a55b:free` by default) as the primary free model and `OPENROUTER_FALLBACK_MODEL` (`openrouter/free` by default) as a last-resort free-router fallback for rate limits, temporary provider failures, and timeouts. The fallback may emit `reasoning` fields; clients and stream parsers must keep ignoring anything except visible `delta.content` tokens and must not surface reasoning text.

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

- Editor-page quality checks are advisory only. Never block Save Draft or Publish because of stale embeddings, missing takeaway, no internal links, or weak title.
- Content warning logic (missing takeaway, no internal links, weak title) lives in the client-safe `getContentQualityWarnings()` / `isWeakTitle()` (`src/lib/utils/quality-warnings.ts`) so the editor UI can recompute it live from unsaved form state. `getNoteQualityWarnings()` (`src/lib/server/admin/quality-warnings.ts`) is the server-only composer that adds the semantic-index warning on top of the same content helper — do not duplicate the heuristics between the two files; the server module imports from the client-safe one.
- Reuse `getSemanticIndexDisplay()` for stale/failed semantic index messaging instead of duplicating timestamp logic in client code. Pass the resulting label/summary/detail into `QualityWarningsPanel` as its `semanticIndex` prop only when `showWarning` is true.
- Missing takeaway and no-internal-link checks should be deterministic and local to note state. Weak-title checks should start as deterministic heuristics (`isWeakTitle()`); do not add an LLM call unless a future decision explicitly accepts that cost/latency.
- Show warnings inside the note editor surfaces, not only on the admin dashboard, so the author sees them while editing. `src/lib/components/admin/QualityWarningsPanel.svelte` is the single shared component used by both `/admin/notes/new` and `/admin/notes/[slug]/edit` — keep warning rendering/styling consistent between editors by reusing it rather than re-implementing the markup per page.

### Public Markdown Technical Blocks

- Code blocks and diagrams use the blueprint technical panel visual recipe. Code blocks should support copy, language labels, optional filename labels when metadata exists, and wrapping controls for long lines.
- Do not allow diagram rendering failures to 500 a note page; fail soft to readable code/source output.

**Mermaid diagram rendering (server-side, `PUBLIC-05A`)** — ` ```mermaid ` fences render to inline SVG at markdown-render time via `renderMermaidToSvg()` in `src/lib/server/mermaid-render.ts`, called from a dedicated `rehypeRenderMermaidDiagrams` rehype plugin in `src/lib/server/markdown.ts`. That plugin runs before `rehypeRaw`/`rehypeShiki` in the unified pipeline: on success it replaces the `<pre><code class="language-mermaid">` node in place with `<div class="mermaid-diagram">` wrapping the rendered SVG (spliced into the hast tree by `rehype-raw`); on failure (invalid syntax, empty source, or any renderer error) it falls back to the exact same `unhighlighted-code-source` treatment used for plaintext/text/txt fences (shared via `markCodeNodeAsUnhighlighted()`) instead of throwing — a bad diagram never 500s a note page.
- `renderMermaidToSvg()` never throws; it always resolves `{ ok: true, svg } | { ok: false, error }`. It runs the real `mermaid` package (no mocking/approximating diagram syntax) against a single reusable `jsdom` window, with `SVGElement.prototype.getBBox`/`getComputedTextLength`/`getScreenCTM` patched (jsdom implements none of these) so mermaid's D3-based layout can complete. Layout is therefore approximate, not pixel-perfect — an accepted tradeoff to avoid a headless-browser dependency (Playwright/Puppeteer) for occasional note diagrams.
- Because mermaid reads `window`/`document`/etc. as ambient globals (there is no dependency-injection seam for a custom document), `mermaid-render.ts` installs those onto `globalThis` immediately before each render and restores the prior values immediately after, in a `try/finally`, and serializes all renders through a single in-process mutex. **Never** leave these globals installed outside of an in-flight render — doing so would make any other server code that branches on `typeof window` (e.g. GSAP) incorrectly think it is running in a browser for the rest of the process lifetime. Do not change this module to cache/leave the jsdom globals installed as a process-wide singleton.
- Mermaid renders under `securityLevel: 'strict'`, which sanitizes label content internally; this is why the rendered SVG can be spliced into the hast tree as a `raw` node processed by `rehype-raw` even though `remarkRehype` itself is configured with `allowDangerousHtml: false` for markdown-sourced HTML.

**Code block controls (server-side, `PUBLIC-05B`)** — every remaining `<pre><code>` block (Shiki-highlighted, plain-text fallback, or failed-Mermaid fallback) is wrapped in a `.ga-code-block` blueprint panel by `rehypeWrapCodeBlocks` in `src/lib/server/markdown.ts`, which runs last in the rehype chain (after `rehypeShiki`/`rehypeFixDarkThemeForeground`, before `rehypeStringify`) so it wraps the final `<pre>` markup unchanged. The wrapper markup is `div.ga-code-block > (div.ga-code-block__header > div.ga-code-block__meta + div.ga-code-block__controls) + div.ga-code-block__body > pre`. A language label (`span.ga-code-block__lang`, uppercased) renders only when a language is known (from a `language-*` class or a `data-language`/`dataLanguage` property); a fence with no info string renders no language label. Fence info strings may carry an optional `filename="..."` attribute after the language (for example ` ```ts filename="app.ts" `); `rehypeExtractCodeMeta` reads this from the mdast `code` node's `data.meta` (set by `mdast-util-to-hast`'s default code handler) immediately after `remarkRehype` runs, before `rehypeRaw` — `.data` does not survive `rehypeRaw`'s tree-wide stringify+reparse pass, so this step cannot move later. Both controls are static markup only: `button[data-role="copy"]` and `button[data-role="wrap-toggle"][aria-pressed]`; actual click behavior is wired up client-side.
- **Property-naming gotcha:** `rehypeRaw` (via `hast-util-raw`) round-trips the *entire* hast tree through HTML (stringify then reparse) even when no literal raw node is present, and `hast-util-from-parse5`/`property-information` normalize any `data-*` HTML attribute into a camelCase hast property name (`data-filename` → `dataFilename`) during that reparse. A property set with a hyphenated key **before** `rehypeRaw` runs will silently end up camelCased when read later in the pipeline; a property set with a hyphenated key **after** `rehypeRaw` stays hyphenated. `rehypeExtractCodeMeta` therefore sets `dataFilename` (camelCase) directly since it runs pre-`rehypeRaw`. `markCodeNodeAsUnhighlighted()` sets `data-language` and is called from both sides of `rehypeRaw` (pre-raw for the failed-Mermaid fallback inside `rehypeRenderMermaidDiagrams`, post-raw for the plaintext-fence fallback inside `rehypeUnsupportedCodeAsPlainText`), so `extractCodeLanguage()` in `rehypeWrapCodeBlocks` checks both `'data-language'` and `dataLanguage` property keys to cover either case. Any future rehype step that reads a property set earlier in this pipeline must account for this normalization if it runs after `rehypeRaw`.
- Client-side wiring (`src/lib/components/NoteDetail.svelte`) is a single delegated `click` listener bound to the `.note-body` container ref (`bind:this={bodyEl}`) inside a `$effect`, since the `.ga-code-block` controls live inside a static HTML string injected via `{@html bodyHtml}` and are not individually bound Svelte elements. Wrap-toggle flips the `.ga-code-block--wrap` modifier class on the closest `.ga-code-block` and mirrors state via `aria-pressed`; copy reads `.ga-code-block__body code`'s `textContent` (stripping the mdast code handler's trailing `\n`) and calls `navigator.clipboard.writeText()`, flashing a `.ga-code-block__control--copied` class for 1.5s on success and failing silently (no user-facing error) if the Clipboard API is unavailable or rejects. The shared `.ga-code-block*` classes live in `src/app.css` under `@layer components` (never duplicated in route-scoped `<style>` blocks) since the injected HTML needs them to resolve globally, following the same pattern as `ga-select-*`. Both control states (wrap-active, copy-feedback) change only `border-color`/`color`/`background`, never element size, so toggling never shifts surrounding layout.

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

- Auth.js manages sessions. Session data is attached to `event.locals.session` in `hooks.server.ts`.
- The `hooks.server.ts` file guards every route under `/admin` and `/api/admin`. Never add per-route auth checks as a substitute for the hook guard — they can be forgotten.
- Rate limiting for `/api/chat` is enforced server-side per anonymous browser session cookie (`chat_session`), not per IP. Persist counters in `chat_rate_limits` keyed by SHA-256 hash of the cookie token, tracking `{ message_count, window_start }`. The limit check runs at the top of the `/api/chat` `+server.ts` handler before any embedding or LLM call.
- Use `consumeChatRateLimit()` from `src/lib/server/db/notes.ts` for quota persistence so increment + window reset stay atomic in one DB upsert. Do not split reset/increment into multiple round trips.
- The `chat_session` cookie must be opaque/random and set with secure defaults (`httpOnly`, `sameSite: 'lax'`, `path: '/'`, `secure` in production). Never trust client-submitted session IDs in JSON bodies for quota enforcement.
- Cookie-clearing reset behavior is accepted for anonymous public chat. Do not add visitor accounts just to make chat quota non-resettable.
- Never expose internal error messages or stack traces in API responses. Return generic error strings to the client.
- Security response headers are applied to every response by the `securityHeaders` handle, which is **first** in the `sequence(...)` in `hooks.server.ts` so that it wraps the whole chain and also decorates short-circuit responses (the `www` 308 redirect, the `/api/admin` 401). Never duplicate these headers in individual route handlers. The set includes: `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy: camera=(), microphone=(), geolocation=()`, and `Strict-Transport-Security` (production only). If new security headers are needed, add them to `securityHeaders` — not to individual routes.
- `adminGuard` in `hooks.server.ts` is the authoritative catch-all for both page and API admin routes. For `/admin/**` it redirects unauthenticated users to sign-in (correct for pages). For `/api/admin/**` it returns `401 JSON` (correct for API clients). `GET /api/admin/media/access-url` is listed in `PUBLIC_API_PATHS` as the sole intentional exception. Any new `/api/admin/*` route added without an entry in `PUBLIC_API_PATHS` is automatically blocked by the hook — individual handler auth checks remain as defence-in-depth but the hook is the guaranteed gate.
- `POST /api/chat` enforces a 2 000-character maximum on the `message` field (checked before the quota check) to prevent cost-amplification via oversized inputs. Adjust `MAX_MESSAGE_LENGTH` in `+server.ts` if the limit needs tuning, but keep it well below typical LLM context limits.
- There is no DB keep-alive ping. The Neon compute is shared with the Techy project (same project/branch, separate `glass_atlas` schema) and a 4-minute `SELECT 1` ping previously kept that shared compute from ever autosuspending, burning Techy's CU-hr quota for both apps. Do not reintroduce a periodic DB ping — see the 2026-07-14 discovery entry in `AGENTS.md` before adding one.

---

## Testing

See `docs/TESTING.md` for the full testing guide. Rules that affect code structure:

- Write testable functions: pure query helpers in `src/lib/server/db/` are unit-testable without a live DB (mock `db`).
- Vitest is the only test runner. Do not add Jest.
- Test files live alongside source files as `*.test.ts`, or in `src/__tests__/` for integration tests.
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
- Always check `event.locals.session` in server load functions and endpoints that require auth.
- Always load the personality block from `src/lib/server/personality.ts`.
- Always load the blog writing voice from `docs/VOICE.md` in the authoring skill and scorer.
- Always persist agent-authored notes through `createNote()` + `reindexNoteAfterSave()` as drafts only.
- Always run Vitest before marking a task done.
- Always update `docs/` when behavior, interfaces, or invariants change.
- Always keep DB query helpers in `src/lib/server/db/` — not inline in route files.
- Always use the Neon serverless HTTP driver for DB connections.
