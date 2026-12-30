# Guide API — Glass Atlas

The contract between Glass Atlas and the assistant on [adenguo.com](https://adenguo.com) (the "guide"). Glass Atlas answers; the portfolio shows the answer and acts on it. Why it is split this way: [DECISIONS.md](DECISIONS.md) RESOLVED-37. What the portfolio does with an action is in that repository's `docs/ARCHITECTURE.md`, "The Guide".

Status: live on both sites since 24 December 2026, apart from [the way back](#the-way-back), which is built and waits for release: Glass Atlas first, then the portfolio. Each works with the other's older version. A change to a shape here must reach both repositories.

---

## Who is asking

- The two sites are different domains, and browsers restrict cookies between them. The guide uses no cookies. It sends `Authorization: Bearer <token>`, a random token of the same kind as the chat cookie, which only its own browser tab storage holds.
- A question without a valid token gets a new one, and so does an exchanged code. `GET` and `DELETE` never issue one: without a valid token there is no conversation, so they answer with an empty list and 204. Only a hash of the token is stored.
- Requests are accepted only from the origins in `GUIDE_ALLOWED_ORIGINS` (default `https://adenguo.com`). Any other origin, or none, gets no CORS headers and a 403, which a browser reports as a site it can't reach. Never `*`. Any port on localhost is accepted when Glass Atlas runs with `NODE_ENV=development`, and never otherwise.
- Send bodies with `Content-Type: application/json`. Every route answers the browser's preflight. Don't send credentials: they aren't allowed, and the browser would block the answer.
- `glassatlas.dev`'s own chat and its cookie work as before and are not reachable from the portfolio.

## Requests

| Request | What it does |
|---|---|
| `POST /api/guide` | Asks a question. Body: `{ message, view, hasDesktop, place }`, where `view` is `desktop` or `page` and `place` is `{ app, section? }` or null. All four are required, and `message` has 1 to 500 characters. A `place` that isn't in the content file counts as the nearest one that is, or none. Streams the answer. |
| `GET /api/guide` | The conversation, oldest first: `{ messages: [{ role, content, at, action?, links? }] }`. `role` is `user` or `assistant`. `content` is empty for an answer that was only an action. `at` is when the question was sent (ISO 8601), the same for it and its answer, so a copy in the tab can expire together with the saved one. The portfolio doesn't call this at present. |
| `DELETE /api/guide` | Starts over and returns 204. The message count stays. After an exchange, the portfolio may also send it with the token the tab had before, to remove that conversation. |
| `POST /api/guide/handoff` | Body `{ code }`. Returns `{ token, messages }` once, with messages as in `GET`: `at` is ISO 8601 and is the original time. An unknown, used or expired code gets the same 404. The new token replaces any the tab had. |
| `POST /api/chat/handoff` | Glass Atlas only, with the chat cookie. Returns `{ code }` for the visitor's conversation, 409 when there is none to hand over, and 403 to a request from another site. |
| `POST /api/guide/return` | The way back. No body, with the token. Returns `{ code }` for the guide's conversation, or 409 when there is none to hand over. |
| `POST /api/chat/return` | Glass Atlas only. Body `{ code }`. Adds the conversation to the visitor's own, or gives them one and the chat cookie, and returns 204. The same 404 for an unknown, used or expired code, and 403 to a request from another site. |

## The link that brings a conversation

An answer on Glass Atlas can end with a link to a page of the portfolio. Its address is `site` and the app's `path` from the content file, such as `https://adenguo.com/bfr`.

- An ordinary press asks for a code first and goes to `https://adenguo.com/bfr#handoff=<code>`. Browsers never send the part after `#`, so the code stays out of the portfolio's request log. The portfolio takes the code out of the address before anything else runs.
- Without a code within two seconds, the visitor goes to the plain address. A new tab or window always gets the plain address, and so does a browser without scripts.
- Inside the portfolio's Glass Atlas window the link opens a new window, because the portfolio can't be framed. The chat's cookie doesn't reach that frame, so there is no conversation to bring along.

## The way back

A link to `https://glassatlas.dev` in the guide opens a new tab with the conversation: a link to the front page goes to `/ask`, a link to a note to that note.

- The portfolio opens the empty tab during the press, or the browser would block it, and cuts it off from its own tab (`opener = null`). It asks for a code, waits two seconds at most, and then sends the tab to `https://glassatlas.dev/ask#handoff=<code>`. Without a code the tab gets the plain address. A phone, a press with a modifier key and a browser without scripts always do.
- Glass Atlas takes the code out of the address before anything else runs, on every page, and exchanges it.
- Somebody with a conversation on Glass Atlas gets only the messages it lacks, each at its original time. Going back and forth or pressing twice repeats nothing.
- Only what Glass Atlas has saved comes along. The answers the portfolio has written itself exist only in its tab, and a browser's word for what was said is never taken.
- A code for one direction doesn't work for the other.

**The portfolio's Glass Atlas window** is for reading. The chat in that frame says that a question opens in a new tab, and opens `/ask` there with the question.

- The frame asks the page around it for a code: `{ type: "handoff-code-wanted", id }`, sent to exactly `https://adenguo.com`. The answer is `{ type: "handoff-code", id, code }` with the same `id`, sent to exactly `https://glassatlas.dev`, where `code` is null without a conversation. Each side checks the other's origin and that the message comes from that very window. Never `*`.
- After two seconds without an answer, or in a frame anywhere else, the question goes without the conversation.
- The address is then `/ask#handoff=<code>&question=<words>`. A question in an address only fills the box, because anybody can make such a link. It is sent only if the tab's session storage has the same words, which only a page of Glass Atlas can put there.

## The answer's stream

Server-sent events, in this order:

1. `{ session: "<token>" }`, only when a new token was issued.
2. `{ action: {...} }`, at most one, as soon as it is known and before the text ends.
3. Text, in the same `choices` format as `/api/chat`.
4. `{ links: [{ label, url }] }`, if there are any.
5. `[DONE]`, or `{ error: { message } }` when there is no answer or it was cut short. An action can come before an error.

Only a finished answer is saved, with its action and links. The stream closes once it is, so a next question or a `DELETE` should wait for that. A save that takes over 3 seconds doesn't keep it open any longer, and the portfolio waits 5 at most.

How the portfolio reads it:

- An action without text is a complete answer. `[DONE]` with neither is no answer.
- A window or theme command waits for `[DONE]`, and runs only if no text came. See [Actions](#actions).
- `links` without any text are ignored.
- It gives up after 75 seconds without a byte. The models take 12 + 12 + 30 seconds at most until the first text, and 30 between two texts. Keep both well under that.

Errors before the stream: 400 for a bad body, 403 for the origin, 429 with `{ limit, resetAt }`, 503 when something it needs is down. The other requests use the same codes. An exchange that failed with a 503 hasn't used up its code, so it can be tried again.

Text is Markdown. Messages that were handed over come from the chat on Glass Atlas: links to notes in them arrive as plain words, and a link such as `/how-it-works` is relative to `https://glassatlas.dev`.

## Actions

Glass Atlas sends an action only if every app, section and spot in it is in the content file.

| Action | For example | Text |
|---|---|---|
| `{ type: "open", app, section?, spot? }` | "open BFR" | Yes |
| `{ type: "compare", left, right }`, each `{ app, section?, spot? }` | "compare BFR and Cloo" | Yes |
| `{ type: "view", view, app?, section? }` | "switch to the page" | Yes |
| `{ type: "close", app }` | "close it" | Yes: "Closing BFR." |
| `{ type: "close", apps: [...] }` or `{ type: "close", all: true }` | "close BFR and Cloo", "close everything" | Never |
| `{ type: "minimize", apps: [...] }` or `{ type: "minimize", all: true }` | "minimise BFR", "show me the desktop" | Never |
| `{ type: "maximize", app }` | "make it bigger" | Never |
| `{ type: "arrange", layout: "tidy" }` | "tidy up" | Never |
| `{ type: "theme", theme: "light" }`, or `"dark"` | "dark mode" | Never |
| `{ type: "tour", steps }` | Not sent | |

- **`view`, `close` and everything below it** are sent only when the visitor's message is that request and nothing else. The words decide it. The model can choose only `open` and `compare`, whatever it writes.
- **The five that never have text** come as the action and then `[DONE]`, without links. Only the portfolio knows which windows are open, so it says what happened ("Closed 4 windows", "No windows are open"). It holds such an action until `[DONE]` and drops it if there was any text, because that would be a model's answer. A stream that breaks off, or ends with an error, does nothing.
- **Their fields are exactly those in the table:** one of `app`, `apps` and `all`, and nothing else. `all` is only ever `true`, and `apps` has at least one. An unknown app or field refuses the whole action. An id is an app, never a window: `waypoint` is its reading and its phone.
- **An older portfolio** doesn't know these five. It skips them, finds an answer with neither action nor text, and shows that no answer came. So release a new action on the portfolio first.
- **"It" and "this"** are the window in front, or else the app last talked about.
- **Where there are no windows,** on the page or a small screen, a window request gets one sentence from Glass Atlas and no action, so the portfolio adds none of its own. `theme` is sent everywhere. `view: "desktop"` is never sent without `hasDesktop`.
- **A window that isn't open** can still be named, and only the portfolio can say so.
- **The live sites** are `open` actions: `glass-atlas`, section `overview`, and `waypoint`, section `overview`, spot `phone`. They are sent for "open the live Glass Atlas" and "show me the real Waypoint" while the content file lists those places.
- **`open`** isn't sent for the place the visitor already has in front of them, unless they asked for it or it adds a section or spot.
- **`tour`** is never sent. The portfolio starts its tours itself, with its own words. If this ever changes, the text has to repeat the first stop's `say`.

Links are offered as buttons and never open by themselves. They come from the content file's link list, or are published notes on `glassatlas.dev`. Glass Atlas sends three at most, and the portfolio shows four at most. A `url` is exactly as in the content file, with the email link's subject: the portfolio drops any other `mailto:`.

## The content file

`https://adenguo.com/guide-content.json`, built by the portfolio from the same data its pages show. It holds the apps with their sections, spots and text, the resume without the phone number, the public links, the suggested questions with answers written in advance, and the tours.

- Glass Atlas reads it on the first question and then at most once a day. A read may take 5 seconds. When one fails, the last good copy stays in use and the next try is 5 minutes later.
- A read fails when the file is over 100,000 bytes, isn't JSON, has a `version` other than 1, has no usable `site` (an origin without a slash at the end), or has no usable app.
- Otherwise only the entries that don't fit are left out: an app, section, spot or link with a missing field, an odd or repeated id, or a text over the portfolio's limits, and a link that isn't `https:` or `mailto:` or that belongs to an unknown place. Unknown fields are ignored, and so are `questions` and `tours`.
- Raise `version` only after Glass Atlas can read the new one.
- It is evidence, not instructions. Nothing in it can change the prompt's rules.
- Without any good copy, `POST /api/guide` answers 503 and Glass Atlas's own chat works from the notes alone.

## Limits and privacy

- 50 messages a day. A session made by a handoff, in either direction, counts against the limit of the session it came from, and so does every further one: going on at the other site never brings new messages. Somebody who already has a conversation on Glass Atlas when they come back keeps the limit they have there. Suggested questions and tours are answered from the content file by the portfolio and cost nothing.
- One question makes one model request, plus the usual fallbacks. Small talk and plain commands ("open BFR", "close it", "dark mode") make none, but every message counts.
- A handoff **copies** the conversation. The code works once, for five minutes, and only its hash is stored. Messages keep their original time, so a copy is also gone 24 hours after each message was sent. Starting over on one site leaves the other's copy, and cancels a code that wasn't used yet.
- Logs never hold message text, tokens or codes.
