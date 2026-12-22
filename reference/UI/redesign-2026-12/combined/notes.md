# Combined mock-up

Open `index.html`. The footer links to the components and the chat states.

## Decisions
- **One material.** A note is a pane of tinted glass; its colour is its topic. Panes overlap only when notes link, and the overlap carries the linking words.
- **One exception.** The chat pane is always the opposite of the page: dark on light, light on dark. The notes an answer used run into it, and the overlap names the section.
- **Two voices.** Serif is the author. Sans is the site and the model.
- **Newest answer on top**, under the field. Earlier ones fold up below.
- **The model sends ids, not quotes.** `components.html` shows the message for each component, so quotes can't be misworded.

## Second round
- **Map layout is automatic.** `build/map-layouts.mjs` prepares a layout for all 51 ways that 2 to 5 notes can link, at two widths. The page matches the notes to one. Links with no clear space are listed under the map. More than five notes: the five that link most.
- **Home is automatic.** The latest seven notes, ordered so neighbours link. An older note that an answer uses takes the place of the oldest unused one.
- **Colours:** the twelve categories share four colours, so a new note always has one.
- **Pages:** `/` is home with the chat embedded, `/ask` (`ask.html`) is the full chat. A conversation carries over between them.
- **Dark colour:** graphite (`#1b1c1f`, page `#131417`), chosen by the author over midnight, plum and the first green (`screenshots/dark-colours.png`).

- **Notes map replaces Node view.** Notes has a List and Map switch (`notes.html#map`). The map shows one note and up to four it links with; choosing another moves the map to it.
- **Motion, three moments:** used notes slide into the chat, linked panes meet as a row in the list comes into view, and map panes glide when you move. None delays reading, and all are off under reduced motion.

## Simulated
- Answer text, reading-path reasons and compare labels are placeholders. Delays are timers.
- Typed questions never reach a model. They get real keyword search results, or "not covered".
- Follow-ups: today's chat sends each question alone, without history.

## Hard to build
- Free models may not return a valid component reliably. Drop a bad one and keep the text.
- Passage ids need stable paragraph numbering that survives edits.
- Steps needs a real list in the note.

## Not included
"How it works", admin and sign-in pages.
