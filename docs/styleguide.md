# Style Guide — Glass Atlas

The canonical visual system for Glass Atlas. It replaces the sage/taupe "Soft Editorial Brutalism" system as of 2026-12-22 (see [DECISIONS.md](DECISIONS.md) RESOLVED-29).

**The approved mock-up is the visual authority:** `reference/UI/redesign-2026-12/combined/`. Open `index.html` in a browser; `css/site.css` holds the exact values. When this document and the mock-up disagree about how something looks, the mock-up wins. When they disagree about behaviour or data, this document and [ARCHITECTURE.md](ARCHITECTURE.md) win, because answers in the mock-up are simulated.

**One part of it has been replaced:** the light chat pane in dark mode. Aden chose a graphite one on 2026-12-23. The mock-up's files still show the light one; its layout and type still count.

Related: [MOTION.md](MOTION.md) (motion), [bits-ui.md](bits-ui.md) (interactive primitives), [CONVENTIONS.md](CONVENTIONS.md).

---

## 1) The Idea

- **One material.** A note is a flat, rectangular pane of tinted glass. The tint is its topic. Nothing else on the site is tinted this way, except the logo and the introduction on home, which has the logo's colours.
- **Overlap means a link.** Two panes overlap only when one note links to the other, and the overlap carries the linking words. Notes that don't link never touch. Never overlap panes for decoration. Compare in the chat (section 4.4), the introduction on home (section 5) and the logo, also as the small waiting panes (section 4.3), are the only exceptions.
- **One exception: the chat.** The chat is the only large solid surface: graphite on the light page, and a slightly lighter graphite on the dark page, where only the question boxes and a question's own box on `/ask` are light. This is what marks the chat as the special part of the site.
- **Answers visibly use notes.** The notes an answer used run into the chat pane, and the overlap names the section that was used.
- **Two voices.** Serif is the author's own words (titles, takeaways, note bodies, quotes, linking words). Sans is the site and the model (navigation, controls, chat answers, dates).

### Non-negotiable

- Light and dark both ship for every surface.
- Corners are square. No rounded corners, drop shadows, blur or gradients. The only depth cue is the pane's thin inner edge.
- Colour never carries meaning alone. A topic is always also written out somewhere on the page.
- Text meets WCAG AA (4.5:1) on every tint **and every overlap of two tints**, in both themes.

---

## 2) Tokens

Tokens live in `src/app.css`. Use them by name; never hardcode a colour in a component.

### 2.1 Base colours

Everything neutral is mixed from one dark colour, graphite.

| Token | Value | Use |
|---|---|---|
| `--deep` | `#1b1c1f` | Graphite: text on light, chat pane on light |
| `--night` | `#131417` | Dark page background |
| `--pale` | `color-mix(in oklab, var(--deep) 4%, #fff)` | Text on dark, the question box |

| Token | Light | Dark | Use |
|---|---|---|---|
| `--page` | `#fff` | `--night` | Page background |
| `--ink` | `--deep` | `--pale` | Main text, filled buttons |
| `--soft` | 74% deep in white | 72% pale in night | Secondary text |
| `--line` | 18% deep in white | 20% pale in night | Rules and borders |
| `--well` | 5% deep in white | 7% pale in night | Code, search hits, quiet fills |
| `--chat` | `--deep` | 13% pale in night | Chat pane |
| `--on` | `--pale` | `--pale` | Text on the chat pane, and the question box |
| `--on-soft` | 74% pale in deep | 74% pale in night | Secondary text on the chat pane |
| `--on-line` | 28% pale in deep | 32% pale in night | Rules on the chat pane |

### 2.2 Topic colours

Twelve categories share four colours, so every note has a colour the moment it is saved.

| Token | Categories | Light | Dark |
|---|---|---|---|
| `--topic-blue` | architecture, backend, databases | `rgb(22 150 255 / .5)` | `rgb(30 150 255 / .42)` |
| `--topic-amber` | tooling, engineering, frontend | `rgb(250 164 0 / .53)` | `rgb(255 160 0 / .34)` |
| `--topic-pink` | process, leadership, career | `rgb(255 58 108 / .47)` | `rgb(255 60 110 / .45)` |
| `--topic-green` | devops, security, testing | `rgb(0 200 138 / .5)` | `rgb(0 178 122 / .39)` |

- The mock-up names these `--architecture`, `--tooling`, `--process` and `--devops`.
- Answer components use `--chat-topic-*` instead, because light text has to stay readable where two of them overlap. Amber on amber is the lightest overlap, so a reading path and a map have their own amber.

| Token | On the light page | On the dark page |
|---|---|---|
| `--chat-topic-blue` | `rgb(18 124 222 / .49)` | the same |
| `--chat-topic-amber` | `rgb(204 122 0 / .5)` | `rgb(186 111 0 / .5)` |
| `--chat-topic-amber-path` | `rgb(188 115 0 / .55)` | `rgb(186 111 0 / .5)` |
| `--chat-topic-pink` | `rgb(214 46 96 / .5)` | the same |
| `--chat-topic-green` | `rgb(0 146 104 / .53)` | the same |

- The category-to-colour mapping lives in `src/lib/utils/note-panes.ts` (`topicTint()`). An unknown or missing category uses blue.
- Tints are translucent on purpose: an overlap must look like two sheets of glass.

### 2.3 Status colours (admin and errors only)

| Token | Light | Dark |
|---|---|---|
| `--color-success` | `#2f6b45` | `#8bc9a0` |
| `--color-warning` | `#7a5a12` | `#d9b566` |
| `--color-error` | `#a3322c` | `#f09a92` |

### 2.4 Compatibility names

Admin pages use the `--color-*` names, as aliases. Public components use the names above. `src/tests/styles.test.ts` fails when a token or shared class in `src/app.css` isn't used.

| Old name | Points to |
|---|---|
| `--color-bg` | `--page` |
| `--color-surface-1` | `--well` |
| `--color-line-1`, `--color-line-2` | `--line` |
| `--color-line-3`, `--color-text`, `--color-text-strong` | `--ink` |
| `--color-text-muted` | `--soft` |

There is no accent colour. A filled state is `--ink` with `--page` text; on a `--well` background, mark a state with ink, weight or an underline.

### 2.5 Theme switching

- `light-dark()` with `color-scheme` picks the value, so each token is written once.
- `src/app.html` puts `.light` or `.dark` on `<html>` before first paint, from `localStorage('ga-theme')`, then the system setting. With no script, `prefers-color-scheme` decides.
- `:root.light` and `:root.dark` set `color-scheme`, so a saved choice beats the system setting both ways.
- Never set `color-scheme` on anything below `<html>`. `light-dark()` follows the nearest one, so the element would ignore a saved theme.
- Script that needs a real colour (canvas, WebGL) can't read a token with `getPropertyValue`: it returns the `light-dark(...)` text. Put the token on an element's `color` and read that.

### 2.6 Type

Self-hosted `woff2`, `font-display: swap`. Files and licences are in `static/fonts/`; the `@font-face` rules are at the top of `src/app.css`. Use the tokens below, never a family name.

| Token | Family | Use |
|---|---|---|
| `--his` | Wittgenstein (variable, with italic), Wittgenstein Fallback, Georgia, serif | The author's words |
| `--site` | Radio Canada Big (variable), Radio Canada Big Fallback, system-ui, sans-serif | The site and the model |
| `--code` | Commit Mono, ui-monospace, monospace | Code |

The two Fallback families are Georgia and Arial with their size and line height adjusted to our fonts, so that lines break in the same places while a font loads and nothing jumps. Change them together with the font.

| Role | Desktop | Phone |
|---|---|---|
| Note title on its page | `clamp(40px, 5vw, 74px)`, 700, line height 1.02 | same clamp |
| Notes page title | 76px | 52px |
| Home heading | 38px | 31px |
| Section heading | 40px | 32px |
| Note title in the list | 37px | 30px |
| Note body | 19px / 1.66 | 18px / 1.66 |
| Body heading | 33px | 28px |
| Chat question | 30px, 600, sans | 25px |
| Chat answer | 19px / 1.52, sans | 18px |
| Interface text | 17px / 1.5 | 17px |
| Smallest text | 14.5px | 14.5px (12.5px only for auto-shrunk map labels) |

Sentence case everywhere. No uppercase labels, no letter-spaced labels.

### 2.7 Space and breakpoints

- Side gutter `--gut` (in `src/app.css`): 40px, 16px below 900px. Content width: 1520px at most.
- Breakpoints: 900px (phone layouts end), 1000px (used notes sit beside the answer), 1240px (home side columns, chat beside a note).
- Answer components respond to their **container**, not the window, because the same component appears in panes of different widths.
- Touch targets are 44px at least; buttons inside a run of suggestions may be 36px on desktop.

---

## 3) Shared Pieces

### 3.1 Pane

`background: var(--g)` with an inner edge of `inset -2px -2px 0 rgb(0 0 0 / .16)`. `--g` is set from the note's topic. Overlaps come from real overlapping elements, never from a painted third colour. Use `NotePane.svelte`, which draws exactly this and takes the note's category.

### 3.2 Header

- Brand mark (two overlapping panes, amber and blue) and name, then **Home, Ask, Notes**, then the theme switch at the far end.
- The current page is underlined with a 3px line and has `aria-current="page"`. On a page inside a section, such as a note under Notes, the section link is underlined with `aria-current="true"`.
- The theme switch names the theme it switches to: Dark on the light page, Light on the dark page.
- When the author is signed in, Admin and Sign out appear beside the theme switch and must not cause sideways scrolling at 360px. Where the row is too narrow, they move to a second row together with the theme switch. Signed out, everything stays in one row: at 360px the name takes two lines.
- Skip to content is the first thing the Tab key reaches, shown only while focused. It goes to the page's `<main id="main" tabindex="-1">`.

### 3.3 Footer

A thin rule, then **How it works** and any small links, underlined and 44px tall. How it works is not in the header. Sign in is here too when signed out. On every page except admin.

### 3.4 Buttons and fields

- Filled button: `--ink` background, `--page` text, 600 weight. Hover underlines.
- Outline button: 1px border. Hover inverts inside the chat and thickens elsewhere.
- Delete button: outline in `--color-error`. Hover fills it, with `--page` text. It always opens a dialog that names what goes and offers Keep it first.
- Shared classes: `.ga-btn` with `-primary`, `-ghost`, `-accent` (outline on `--well`) and `-danger`; `.ga-input`; `.ga-select-*`, all in `src/app.css`.
- Focus: 3px solid outline in the current text colour, offset 3px. Never remove it.
- Text fields and selects: borderless with a 3px ink underline. In an open select, the highlighted option is ink with `--page` text and the chosen one is bold with a check mark.

### 3.5 Map

- Shows two to five notes. The way they link picks a layout prepared ahead of time, at two widths; nothing is placed by hand. A new note needs no design work.
- Draw every box 2px in on each side, so panes that don't link stay 4px apart.
- When many notes link to each other, not every overlap fits. Those pairs don't overlap, and their links are listed under the map as "Also linked".
- With more than five notes, keep the five that link to each other most and say which were left out.
- Pressing an overlap shows the full sentence that makes the link, with a link to that place in the note. Notes that link both ways show both sentences. One sentence is always open, starting with a link of the chosen note in the author's own words.
- Long titles and linking words shrink to fit. If the smallest size is still too big, the rows get taller; text is never cut off.

---

## 4) The Chat Pane

### 4.1 Where it appears

| Surface | Behaviour |
|---|---|
| Home (`/`) | In the middle, notes on both sides |
| Ask (`/ask`) | Full page, oldest message first, question box docked at the bottom |
| Note page, 1240px and wider | Beside the note, 392px wide, sticky, scrolls inside itself |
| Note page, narrower | A bar fixed to the bottom that opens a sheet |

It is the same conversation everywhere.

### 4.2 Anatomy

Heading, question box, suggested questions, then the answer: the question as a heading, the text, an optional component, the notes used, and follow-up suggestions. On home and note pages the newest answer is on top and earlier ones fold up below it. On `/ask` messages run in order. Home and note pages link to `/ask` at the bottom of the pane.

- The notes used stick out of the chat pane's edge. The part inside names the section; the part outside names the note.
- **The link to the portfolio** is one quiet row at 16px, right under the text and any component: "Continue on my portfolio: BFR", or "Continue on my portfolio" when it leads to the front page, in the pane's text colour, underlined, at least 43px tall, with the small outside-link arrow. Before it, in the softer colour, "This answer comes from my portfolio." when that is where it comes from; then there are no notes. One link at most. Never a card, a button or a banner. A folded earlier answer only says "From my portfolio."
- Under every question box, a short text says that I keep questions and answers for 24 hours, without a name, and then delete them, and that my portfolio gets a copy for the same time if the visitor continues there. When a conversation from the portfolio couldn't be fetched, a line above it says so. Once there is a conversation it can be deleted there, after a second question.

- In the portfolio's Glass Atlas window, a line at 16px right under every question box says "Your question opens in the full chat, in a new tab." The conversation isn't shown there.
- **An answer the guide on the portfolio gave** shows its links as buttons in a row, then "This answer comes from my portfolio."

### 4.3 States

| State | What the visitor sees |
|---|---|
| Empty | The question box and suggested questions |
| Waiting | Two small panes sliding over each other, as in the logo, beside a few words; matched notes appear before the answer when known. After a few seconds: still working. Ask becomes Stop, in the same place and size, until something is typed |
| Being written | The words flow in evenly. The page follows them until the visitor scrolls up. What belongs under the text comes after its last word |
| Answered | Text, optional component, used notes |
| Answered from the portfolio | Text, that it comes from my portfolio, and the link. No notes and no suggestions |
| Not covered | Says so plainly. No panes overlap. Suggests questions the notes can answer |
| Stopped or cut short | What there is of the answer (after Stop, exactly what was on screen), that it isn't saved, and a way to ask again |
| Unavailable | Says the model didn't answer and shows matching passages if the search worked |
| Limit reached | Says today's 50 messages are used and when more are available |
| Follow-up | Labelled as one, with the earlier answer folded below |

### 4.4 Answer components

At most one per answer, and none for most answers. The model picks it by sending ids; the site supplies every title, date, quote and link. See ARCHITECTURE.md, "Answer components".

| Component | Use when |
|---|---|
| Compare | Two notes speak to the same question. One to three points; choosing one shows a passage from each |
| Reading path | The visitor wants to know what to read, in order. Two to four notes, a short reason each, tick off as read |
| Timeline | The question is about change over time. True dates; an undated note stays off the line and says so |
| Passage | One passage already answers it. Can show what surrounds it |
| Map | The answer is how several notes fit together |
| Steps | A note lists a process. Step through with buttons, numbers or arrow keys |

Reasons in a reading path and point names in Compare are the model's words, so they are set in sans. Quotes are the author's, so they are serif.

- **All:** they appear once the answer is complete, open once, and don't move the text above them or take the focus. If something is missing or broken, the whole component is left out.
- **Compare:** the two notes overlap in the middle, and the points sit in the overlap. This is the one overlap that doesn't mean a link: it stands for the question both notes speak to. There is always room for the longest quote, so choosing a point moves nothing. A single point is plain text, not a button.
- **Reading path:** each note overlaps the next only if they link, with the linking words in the overlap. Otherwise there is a 4px gap. A tick marks a note as read, and the line below says how many minutes are left and what is next.
- **Timeline:** each day has a mark at its true place on the line, and a button under it with a line back to the mark. When days are close, only the buttons move, and on a narrow pane every other button goes in a second row. If the notes span a new year, the years stand at the ends. Earlier and Later step through the dates; the one that can't go further stays in place, dimmed, so pressing the other repeatedly never lands on it. An undated note is a dashed button under the line. There is always room for the longest quote.
- **Passage:** the quote, its note and section, a button to read it in place, and one that shows the paragraphs around it.
- **Map:** the map from section 3.5 on the pane's colours, with every title opening its note. When none of the notes link, it says so under them.
- **Steps:** a row of numbers, which wraps so that each stays 44px wide, over one step in the note's tint. Steps already passed have a bar under their number. The author's line that leads into the list stands above each of its steps. Next goes through them and ends in Start over; Back appears from the second step. If any step is longer than 90 characters, all are set smaller.

---

## 5) Pages

### Home (`/`)

- The heading says who is speaking: "I’m Aden Guo, a developer who would rather show the work." One line under it says that this is a blog and what it is about, in the serif at 20px (18px on a phone), in `--soft`. The chat stays in the first screen at every width.
- Chat in the middle. The latest seven published notes sit in columns on both sides, ordered so neighbours link where possible. If an answer uses an older note, it takes the place of the oldest unused one.
- Used notes slide into the chat from the sides, and the part inside names the section. An answer can use up to seven, so a column can hold only used notes; the chat pane grows to fit them.
- Each column is 212px wide with 22px to the chat, and a used note reaches 122px into it. The newest note is at the top left.
- Before a visitor has asked anything, the pane shows an answer the chat gave earlier, labelled "An example". A visitor with a conversation sees that instead, never the example first.
- Below: the latest note as a large pane with up to three notes it links with hanging off its lower edge.
- Below 1240px the side columns and the large pane are replaced by a stack of overlapping panes under the chat, the takeaway on the first two only. The used notes then stick out of the chat pane as in section 4.2.
- **Who writes this** ends the page (`WhoWritesThis.svelte`, at `/#who-writes-this`): two panes that overlap as in the logo, amber with two short paragraphs in the serif, then blue with the links to the portfolio, email, GitHub and LinkedIn in the sans. They have the same thin edge as a note's pane.
  - The overlap is empty, 72px wide, and the blue pane sits 36px lower. Below 900px they stand one above the other, with a 36px overlap and the blue pane 28px in from the left. The overlap stands for the logo, not for a link, so nothing goes in it.
  - No phone number, and no address the portfolio doesn't publish.
- With no notes, or when they can't be loaded, one line says so and the chat still works.
- Fully automatic. Publishing a note is the only step.

### Notes (`/notes`)

- **List / Map switch.** The list is the default; the map is `/notes#map`.
- **List:** filters on the left (search, topic, sort), rows on the right. Each row has a small picture, the title, takeaway and facts. Search and filters stay in the URL.
  - Picture: the note's pane, taller for a longer note, with up to four of the notes it links with over its edges. A note with no links is one pane. The facts say the same in words: "Meets two others" or "Stands alone".
  - Search looks in titles and tags. The match is marked in the title; when only a tag matched, that tag is added to the facts.
  - Topics are links with a count, and only topics that have notes are listed. The chosen one is ink with `--page` text. On a phone they are one row that scrolls sideways.
  - With no results, say what was looked for and offer all notes.
- **Map:** one note and up to four it links with, its title, takeaway and a Read button. Choosing another note, on the map or in the list, moves the map to it; the chosen note's own title is underlined and opens the note. A note with no links is shown alone and says so. On a phone, the chosen note and map come first and the list of notes comes after.

### Note page (`/notes/[slug]`)

- The note's own pane: title, takeaway, "By Aden Guo", date, reading time and topic, with up to three linked notes hanging off its lower edge. Each overlap holds the author's link words. On a phone they sit inside the pane and stick out on the right.
  - A title over 70 characters is set smaller. A note without a date says "No date recorded". The author's name comes first in that line and links to the introduction on home; the large pane on home leaves it out.
- Contents and a reading-progress strip in the note's tint on the left, body in the middle (640px measure), chat on the right from 1240px.
  - The current section is bold in the contents. Below 900px it is not shown; the contents are in the bar at the bottom. In the draft preview, and without scripts, they fold into one line above the body instead. A note with nothing to choose between has none.
  - A first heading that repeats the title is hidden, and the text before the first section is called "Opening".
- **Chat, from 1240px:** "Ask about this note" over the question box, then two questions about the note itself. The note's own pane reaches 18px into the chat pane, and the used notes stick out 28px on the other side.
- **Chat, below 1240px:** a 66px bar in the chat's colour, fixed to the bottom: a light button "Ask about this note", and Contents when there are any. Each opens a sheet from the bottom with its title and Close at the top. The chat's sheet starts 12% from the top of the window. A sheet is never wider than 900px; on a wider window it stands in the middle. Pressing beside it closes it too.
- After the body: **Where this note meets others**, one pair of panes for every linked note, whichever of the two has the link. The linking sentence is in the overlap, under "This note says" or the other note's name.
- Then a short **Similar notes** list, which says the site found them and the author didn't link them. It leaves out notes already linked.
- A section with nothing in it is not shown.
- Cover media is optional: 16:9, below the note's pane, never a placeholder.

### Ask (`/ask`), How it works, Sign in, Not found

- Ask: the chat pane is the page, from the header to the bottom of the window.
  - Without a conversation: "What do you want to know?" at the size of home's heading, one line on where answers come from, and the suggested questions as buttons.
  - With one: each question is a light box on the right, the answer below it on the left, and its notes stick out of the pane beside it, from the same height. Under 900px they come below the answer.
  - The question box is docked at the bottom across the pane, with the line on what is saved and New conversation under it. New conversation asks before it deletes.
  - The newest question is at the top of the window when the page opens. Text that arrives never moves other text, and the page follows it only while the visitor is at its end.
- How it works, Sign in and the error page share `.ga-text-page` (`src/app.css`): one column as wide as a note's body, a heading of `clamp(40px, 5vw, 64px)`, no panes.
- How it works: serif, because it is the author speaking. Explains notes, chat, stack and architecture. The stack is a list with 1px rules. Says what continuing on the portfolio copies and when it is deleted. No message limit.
- Sign in: one sentence on who it is for, and the GitHub button. A failed sign-in says so in `--color-error` above the button, and a refused account gets its own sentence.
- Error page: what happened in plain words, then buttons. Not found has a question box in the chat's colours, which answers on Ask, and links to Notes. A failure offers Try again and Notes.

### Admin (`/admin/**`)

Layout and behaviour do not change in this redesign. Admin takes the new tokens, fonts and focus style only. No panes, no motion beyond hover and focus. Status is always colour plus text.

- The rules in 2.6 and 2.7 hold here too: sentence case, no letter-spaced labels, 14.5px at least, `--gut` at the sides, 44px targets.
- Fields use `.ga-input` or the shared `Select`; buttons use `.ga-btn`. One filled button per page: New note, Create note or Publish. Delete is outlined in `--color-error`.
- In the Markdown editor, CodeMirror's own colours are for white pages only. Give any part of it that you switch on (search box, completion list) token colours in `MarkdownEditor.svelte`.

---

## 6) Note Body Elements

- **Links to notes:** the linked note's tint behind the words, 600 weight. Other links are underlined.
- **Blockquote:** a pane in the note's own tint, 25px.
- **Lists:** small tinted rectangles as bullets; sans numerals.
- **Code:** never under 14.5px, `--well` background, a bar with the language or filename and Copy and Wrap buttons. No border. Code is ink and comments are `--soft`; no other colours.
- **Diagrams:** rendered Mermaid in greys on `--well`, scrollable sideways inside its own box. Colours the author set stay, with a dark version made from them. A diagram that fails shows its source.
- **Tables:** 3px rule under the header, 1px between rows, scroll inside their own box.
- **Media:** JPEG, PNG, SVG, GIF and MP4 only. Images use `<img>`; MP4 uses `<video controls preload="metadata">` with no autoplay. Uploaded media is served from `/api/admin/media/access-url?key=...`.

---

## 7) Accessibility

- Every control works by keyboard. Rows of related buttons also move with the arrow keys.
- Side sheets and dialogs trap focus, close with Escape and return focus to what opened them.
- New answers are announced politely, once complete, not token by token.
- With reduced motion, everything appears in its final place at once.
- No sideways page scroll from 360px up. Wide content scrolls in its own box.

---

## 8) Do Not Ship

- Overlaps that don't stand for a link, or tinted panes for things that aren't notes, beyond the exceptions in section 1.
- A second large solid surface competing with the chat, or a light pane on the dark page.
- Rounded corners, shadows, blur, gradients or background patterns.
- Splash screens, page-transition overlays, smooth-scroll takeover, or motion that delays reading.
- Force-directed dot graphs.
- Quotes, titles, dates or links written by the model.
