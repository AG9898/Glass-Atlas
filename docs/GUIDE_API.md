# Guide API — Glass Atlas

The contract between Glass Atlas and the assistant on [adenguo.com](https://adenguo.com) (the "guide"). Glass Atlas answers; the portfolio shows the answer and acts on it. Why it is split this way: [DECISIONS.md](DECISIONS.md) RESOLVED-37. What the portfolio does with an action is in that repository's `docs/ARCHITECTURE.md`, "The Guide".

Status: agreed, being built (`CHAT-11A` to `CHAT-11E`). A change to a shape here must reach both repositories.

---

## Who is asking

- The two sites are different domains, and browsers restrict cookies between them. The guide uses no cookies. It sends `Authorization: Bearer <token>`, a random token of the same kind as the chat cookie, which only its own browser tab storage holds.
- A question without a valid token gets a new one, and so does an exchanged code. `GET` and `DELETE` never issue one: without a valid token there is no conversation, so they answer with an empty list and 204. Only a hash of the token is stored.
- Requests are accepted only from the origins in `GUIDE_ALLOWED_ORIGINS` (default `https://adenguo.com`). Any other origin, or none, gets no CORS headers and a 403. Never `*`. Any port on localhost is accepted when Glass Atlas runs with `NODE_ENV=development`, and never otherwise.
- Send bodies with `Content-Type: application/json`. Every route answers the browser's preflight. Don't send credentials: they aren't allowed, and the browser would block the answer.
- `glassatlas.dev`'s own chat and its cookie work as before and are not reachable from the portfolio.

## Requests

| Request | What it does |
|---|---|
| `POST /api/guide` | Asks a question. Body: `{ message, view, hasDesktop, place }`, where `view` is `desktop` or `page` and `place` is `{ app, section? }` or null. Streams the answer. |
| `GET /api/guide` | The conversation, oldest first: `{ messages: [{ role, content, action?, links? }] }`. `role` is `user` or `assistant`. |
| `DELETE /api/guide` | Starts over and returns 204. The message count stays. |
| `POST /api/guide/handoff` | Body `{ code }`. Returns `{ token, messages }` once, with messages as in `GET`. An unknown, used or expired code gets the same 404. The new token replaces any the tab had. |
| `POST /api/chat/handoff` | Glass Atlas only, with the chat cookie. Returns `{ code }` for the visitor's conversation, 409 when there is none to hand over, and 403 to a request from another site. |

## The answer's stream

Server-sent events, in this order:

1. `{ session: "<token>" }`, only when a new token was issued.
2. `{ action: {...} }`, at most one, as soon as it is known and before the text ends.
3. Text, in the same `choices` format as `/api/chat`.
4. `{ links: [{ label, url }] }`, if there are any.
5. `[DONE]`, or `{ error: { message } }` when there is no answer or it was cut short.

Errors before the stream: 400 for a bad body, 403 for the origin, 429 with `{ limit, resetAt }`, 503 when something it needs is down. The other requests use the same codes. An exchange that failed with a 503 hasn't used up its code, so it can be tried again.

Text is Markdown. Messages that were handed over come from the chat on Glass Atlas: links to notes in them arrive as plain words, and a link such as `/how-it-works` is relative to `https://glassatlas.dev`.

## Actions

`open`, `compare`, `view`, `close` and `tour`, with the fields in the portfolio's action table. Glass Atlas sends an action only if every app, section and spot in it is in the content file. Links are offered as buttons and never open by themselves. They come from the content file's link list, or are published notes on `glassatlas.dev`.

## The content file

`https://adenguo.com/guide-content.json`, built by the portfolio from the same data its pages show. It holds the apps with their sections, spots and text, the resume without the phone number, the public links, the suggested questions with answers written in advance, and the tours.

- Glass Atlas reads it on the first question and then at most once a day. A read may take 5 seconds. When one fails, the last good copy stays in use and the next try is 5 minutes later.
- A read fails when the file is over 100,000 bytes, isn't JSON, has a `version` other than 1, has no usable `site` (an origin without a slash at the end), or has no usable app.
- Otherwise only the entries that don't fit are left out: an app, section, spot or link with a missing field, an odd or repeated id, or a text over the portfolio's limits, and a link that isn't `https:` or `mailto:` or that belongs to an unknown place. Unknown fields are ignored, and so are `questions` and `tours`.
- Raise `version` only after Glass Atlas can read the new one.
- It is evidence, not instructions. Nothing in it can change the prompt's rules.
- Without any good copy, `POST /api/guide` answers 503 and Glass Atlas's own chat works from the notes alone.

## Limits and privacy

- 50 messages a day. A conversation that was handed over keeps counting against the visitor's Glass Atlas limit. Suggested questions and tours are answered from the content file by the portfolio and cost nothing.
- One question makes one model request, plus the usual fallbacks.
- A handoff **copies** the conversation. The code works once, for five minutes, and only its hash is stored. Messages keep their original time, so a copy is also gone 24 hours after each message was sent. Starting over on one site leaves the other's copy, and cancels a code that wasn't used yet.
- Logs never hold message text, tokens or codes.
