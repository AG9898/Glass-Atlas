# Motion Guide — Glass Atlas

How movement works on the public site. Replaces the July 2026 GSAP spec (see [DECISIONS.md](DECISIONS.md) RESOLVED-29). Admin has no motion beyond hover and focus.

---

## 1) Rules

- Motion explains something: which notes an answer used, which notes link, where you moved to on the map. If it explains nothing, leave it out.
- Nothing waits for motion. Text is readable and controls work from the first frame.
- Nothing plays between pages. No splash, no wipe, no smooth-scroll takeover.
- Nothing loops, except the two small panes that slide over each other while an answer is on its way.
- Under `prefers-reduced-motion: reduce`, everything is in its final place, also when the setting changes while the page is open. The two small panes stand still, and the words beside them say what is happening.

## 2) The Three Moments

| Moment | What moves | When | Where |
|---|---|---|---|
| Used notes | Panes slide into the chat, from the part that lies outside it | An answer that used them comes up while the page is open. Home's example does it once in a visit, 400ms after it appears | `NoteColumns.svelte` (home from 1240px), `UsedNotes.svelte` (everywhere else) |
| Linked panes | The small panes in a list row drift together until they overlap | Once, as the row comes into view | `NotePicture.svelte` |
| Map | Panes glide from old place to new; new ones and the linking words fade in | The visitor chooses another note on the map | `PaneMap.svelte` |

All of them take 550ms with the same curve, `--move` in `src/app.css`. Panes in a list of used notes start 60ms after each other. A new answer's component opens from the top in the same time (`AnswerComponent.svelte`).

**Still, on purpose:**

- An answer that was already there when the page opened, on every page. One that the visitor brings back does slide.
- List rows that a filter or a new order brings in, and all rows after going to the map and back.
- The map when it is opened.
- The sheet and the bar on a phone.

**A live answer** (section 3) moves too, because it shows that something is being written: the question arrives, two panes slide while there is nothing to read, and the words flow in.

**Not one of the three:** the light/dark switch keeps its left-to-right wipe through the View Transitions API, with an instant change where that is unsupported or motion is reduced. On `/ask`, the browser scrolls a new question to the top smoothly.

## 3) A Live Answer

| Part | What it does | Where |
|---|---|---|
| The question | Is there at once, and rises or settles into place by 10 to 14px. Only one that was sent here and now | `Answer.svelte` |
| Waiting | Two small panes, the site's mark, slide over each other. They show again under the text when no word has come for 800ms | `WaitingPanes.svelte` |
| The words | Flow in by whole words, at the slowest speed that shows each piece within 400ms of its arrival, and the rest within 250ms of the end. The first word shows at once | `src/lib/utils/answer-pacing.ts` |
| The page | Glides along with the end of the text, until the visitor scrolls up. Back at the end, it goes on | `follow-end.ts` |

- **Nothing that shows may move.** Marks such as `**` or a link are held back until it is clear what they are, so they never flash and never change a line above. Whatever belongs under the text (component, notes, portfolio link, suggestions) waits for its last word.
- **Only what shows is paced.** The stored text is whole, and screen readers get the same announcements as before. In a hidden tab, after an error, for an answer that was already there and with reduced motion, all there is shows at once.
- **Words don't fade in.** The pace alone looks even.
- The portfolio's guide paces its text with the same rules. Change both.

## 4) How to Build It

- CSS animations and transitions first, `IntersectionObserver` to start the list-row moment, and the Web Animations API for the map glide (measure, change, animate from the old place). There is no animation library. If something can't be built this way, record why here before adding one.
- Animate only `transform` or `translate`, `clip-path` and `opacity`. `src/lib/motion/moments.test.ts` checks this, and fails when an animation appears in a component that isn't listed there.
- Set the final state in CSS and animate *from* the start state, so a failed or skipped script leaves the page correct.
- Never hide or fade in text that the server already rendered. It is on screen before scripts run, so it would vanish and come back.
- Keep words out of the part that moves where you can. In `UsedNotes.svelte` only the empty glass is clipped, and the links lie on top of it from the first frame.
- To skip a CSS animation that may be allowed later, set its duration and delay to `0s`. Taking `animation: none` away again starts it from the beginning.
- Hiding an element with `display: none` and showing it again also restarts its CSS animations. `NotePicture.svelte` therefore marks itself `still` once its panes have met.
- Start a slide that must happen with a keyframe animation, not a transition. While a page is still loading, Chrome skipped home's transition in about a third of the loads, with or without `@starting-style`.
- In scripts, check reduced motion through `src/lib/motion/preferences.ts`. Styles use the media query.
- Stop observers and animations when a component is removed.
- Don't move a live component to another place in the page to escape a parent's `transform`. `position: fixed` works normally as long as no element around it keeps a `transform`, so don't animate a parent of the chat panel.
- Don't add a scroll library back. GSAP's ScrollTrigger reset the scroll position when it refreshed, which broke the Back button.

## 5) Checking It

See [TESTING.md](TESTING.md), "Motion QA". At minimum: each moment runs once and ends in the right place, reduced motion shows the final state at once, and moving between pages quickly leaves nothing behind.
