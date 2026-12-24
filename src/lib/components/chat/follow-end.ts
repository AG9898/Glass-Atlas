// Keeps the end of an answer in view while it grows, for as long as the visitor is there. Scrolling up
// stops that, and coming back to the end resumes it.
import { prefersReducedMotion } from '$lib/motion';

/** Coming back to within this much of the end, about a line of text, counts as being there. */
const END_SLACK = 80;
/** How gently it catches up. A new line slides in, in about this long. */
const GLIDE_MS = 60;
/** While something else scrolls, such as a finger or a jump to the question, it waits this long. */
const OTHERS_MS = 120;

function findScroller(element: HTMLElement): HTMLElement {
  for (let parent = element.parentElement; parent; parent = parent.parentElement) {
    if (parent !== document.body && /auto|scroll/.test(getComputedStyle(parent).overflowY)) return parent;
  }
  return document.documentElement;
}

/**
 * `answer` is the element that grows. Its `scroll-margin-bottom` is the room to keep under it. With
 * `fromStart` the visitor has only just asked, so it follows wherever the answer begins. It lets go once
 * `isCurrent` says no, because the page then goes to a newer question. Returns how to stop, which still
 * brings the last words into view.
 */
export function followEnd(
  answer: HTMLElement,
  { fromStart, isCurrent }: { fromStart: boolean; isCurrent: () => boolean },
): () => void {
  const scroller = findScroller(answer);
  const isPage = scroller === document.documentElement;
  const source: EventTarget = isPage ? window : scroller;
  /** How far the end is below what can be seen. */
  const getHidden = () => {
    const bottom = isPage ? window.innerHeight : scroller.getBoundingClientRect().bottom;
    return answer.getBoundingClientRect().bottom + parseFloat(getComputedStyle(answer).scrollMarginBottom) - bottom;
  };

  const startedAt = performance.now();
  let isFollowing = fromStart || getHidden() <= END_SLACK;
  let lastTop = scroller.scrollTop;
  let lastHeight = scroller.scrollHeight;
  let othersAt = startedAt;
  let glidedAt = 0;
  let frame = 0;

  function glide(now: number) {
    frame = 0;
    if (!isFollowing || !isCurrent()) return;
    const elapsed = Math.max(0, now - glidedAt);
    glidedAt = now;
    if (now - othersAt < OTHERS_MS) return start();
    const hidden = getHidden();
    // Not a number once the answer is off the page.
    if (!(hidden > 0.5)) return;
    const step = prefersReducedMotion() ? hidden : Math.max(1, hidden * (1 - Math.exp(-elapsed / GLIDE_MS)));
    const before = scroller.scrollTop;
    scroller.scrollTo({ top: before + Math.min(step, hidden), behavior: 'instant' });
    // Read back, because the browser may round it, or have no more room.
    lastTop = scroller.scrollTop;
    if (lastTop > before) start();
  }

  function start() {
    if (!frame) frame = requestAnimationFrame(glide);
  }

  function handleScroll() {
    const top = scroller.scrollTop;
    const moved = top - lastTop;
    const hasShrunk = scroller.scrollHeight < lastHeight;
    lastTop = top;
    lastHeight = scroller.scrollHeight;
    if (Math.abs(moved) < 1) return;
    othersAt = performance.now();
    const hidden = getHidden();
    if (hidden <= (moved < 0 ? 0.5 : END_SLACK)) isFollowing = true;
    // Not when the page became shorter, or went to the question that was just asked.
    else if (moved < 0 && !hasShrunk && othersAt - startedAt > OTHERS_MS) isFollowing = false;
  }

  const observer = new ResizeObserver(() => {
    if (!isFollowing || frame) return;
    glidedAt = performance.now();
    start();
  });
  observer.observe(answer);
  source.addEventListener('scroll', handleScroll, { passive: true });
  return () => {
    observer.disconnect();
    source.removeEventListener('scroll', handleScroll);
    if (!isFollowing || frame) return;
    glidedAt = performance.now();
    start();
  };
}
