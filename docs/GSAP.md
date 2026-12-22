# Motion Guide — Glass Atlas

How movement works on the public site. The filename is kept so existing links work. Replaces the July 2026 GSAP spec (see [DECISIONS.md](DECISIONS.md) RESOLVED-29). Admin has no motion beyond hover and focus.

---

## 1) Rules

- Motion explains something: which notes an answer used, which notes link, where you moved to on the map. If it explains nothing, leave it out.
- Nothing waits for motion. Text is readable and controls work from the first frame.
- Nothing plays between pages. No splash, no wipe, no smooth-scroll takeover.
- Nothing loops, except the thin waiting bar while an answer is on its way.
- Under `prefers-reduced-motion: reduce`, everything appears in its final place. The waiting bar becomes text.

## 2) The Three Moments

| Moment | What moves | When |
|---|---|---|
| Used notes | Side panes slide into the chat pane | An answer that used them arrives; on home, about 400ms after load for the example |
| Linked panes | The small panes in a list row drift together until they overlap | Once, as the row comes into view |
| Map | Panes glide from old place to new; new ones fade in | The visitor chooses another note on the map |

Timing: 450-600ms, `cubic-bezier(.2, .8, .2, 1)`, movement by `transform` or `clip-path` only. A new answer's component opens in the same time.

The light/dark switch keeps its left-to-right wipe through the View Transitions API, with an instant change where that is unsupported or motion is reduced.

## 3) How to Build It

- CSS transitions and keyframes first, `IntersectionObserver` to start the list-row moment, and the Web Animations API for the map glide (measure, change, animate from the old place).
- Only add GSAP if a moment can't be built that way, and record why here. When nothing imports `gsap`, remove the package.
- Check reduced motion through the shared helper in `src/lib/motion/preferences.ts`. Don't write a new media query check in each component.
- Set the final state in CSS and animate *from* the start state, so a failed or skipped script leaves the page correct.
- Never hide or fade in text that the server already rendered. It is on screen before scripts run, so it would vanish and come back.
- Stop observers and animations when a component is removed.
- Don't move a live component to another place in the page to escape a parent's `transform`. `position: fixed` works normally as long as no element around it keeps a `transform`, so don't animate a parent of the chat panel.

**Still using GSAP:** the short slides on home, `/notes` and note pages, and the chat's expand button. They go when each page is rebuilt (`PUBLIC-08A`, `PUBLIC-08B`, `PUBLIC-09A`, `CHAT-10A`), and `POLISH-09A` removes what is left. Until then they only move things a few pixels, and `createPublicGsapContext()` in `src/lib/motion/gsap.ts` loads and cleans them up. Don't add ScrollTrigger back: it resets the scroll position when it refreshes, which broke the Back button.

## 4) Checking It

See [TESTING.md](TESTING.md), "Motion QA". At minimum: each moment runs once and ends in the right place, reduced motion shows the final state at once, and moving between pages quickly leaves nothing behind.
