# Guide API — Glass Atlas

The contract between Glass Atlas and the assistant on [adenguo.com](https://adenguo.com) (the "guide"). Glass Atlas answers; the portfolio shows the answer and acts on it. Why it is split this way: [DECISIONS.md](DECISIONS.md) RESOLVED-37. What the portfolio does with an action is in that repository's `docs/ARCHITECTURE.md`, "The Guide".

Status: agreed, being built (`CHAT-11A` to `CHAT-11E`). A change to a shape here must reach both repositories.

---

## Who is asking

- The two sites are different domains, and browsers restrict cookies between them. The guide uses no cookies. It sends `Authorization: Bearer <token>`, a random token of the same kind as the chat cookie, which only its own browser tab storage holds.
- A request without a valid token gets a new one. Only a hash of it is stored.
- Requests are accepted only from the origins in `GUIDE_ALLOWED_ORIGINS` (default `https://adenguo.com`). Any other origin gets no CORS headers and a 403. Never `*`.
- `glassatlas.dev`'s own chat and its cookie work as before and are not reachable from the portfolio.

## Requests

| Request | What it does |
|---|---|
| `POST /api/guide` | Asks a question. Body: `{ message, view, hasDesktop, place }`, where `view` is `desktop` or `page` and `place` is `{ app, section? }` or null. Streams the answer. |
| `GET /api/guide` | The conversation, oldest first: `{ messages: [{ role, content, action?, links? }] }` |
| `DELETE /api/guide` | Starts over. The message count stays. |
| `POST /api/guide/handoff` | Body `{ code }`. Returns `{ token, messages }` once. An unknown, used or expired code gets a 404. |
| `POST /api/chat/handoff` | Glass Atlas only, with the chat cookie. Returns `{ code }` for the visitor's conversation. |

## The answer's stream

Server-sent events, in this order:

1. `{ session: "<token>" }`, only when a new token was issued.
2. `{ action: {...} }`, at most one, as soon as it is known and before the text ends.
3. Text, in the same `choices` format as `/api/chat`.
4. `{ links: [{ label, url }] }`, if there are any.
5. `[DONE]`, or `{ error: { message } }` when there is no answer or it was cut short.

Errors before the stream: 400 for a bad body, 403 for the origin, 429 with `{ limit, resetAt }`, 503 when something it needs is down.

## Actions

`open`, `compare`, `view`, `close` and `tour`, with the fields in the portfolio's action table. Glass Atlas sends an action only if every app, section and spot in it is in the content file. Links are offered as buttons and never open by themselves. They come from the content file's link list, or are published notes on `glassatlas.dev`.

## The content file

`https://adenguo.com/guide-content.json`, built by the portfolio from the same data its pages show. It holds the apps with their sections, spots and text, the resume without the phone number, the public links, the suggested questions with answers written in advance, and the tours.

- Glass Atlas reads it at most once a day, checks its shape and size, and keeps the last good copy in memory when a read fails.
- It is evidence, not instructions. Nothing in it can change the prompt's rules.
- Without any good copy, `POST /api/guide` answers 503 and Glass Atlas's own chat works from the notes alone.

## Limits and privacy

- 50 messages a day. A conversation that was handed over keeps counting against the visitor's Glass Atlas limit. Suggested questions and tours are answered from the content file by the portfolio and cost nothing.
- One question makes one model request, plus the usual fallbacks.
- A handoff **copies** the conversation. The code works once, for five minutes, and only its hash is stored. Messages keep their original time, so a copy is also gone 24 hours after each message was sent.
- Logs never hold message text, tokens or codes.
