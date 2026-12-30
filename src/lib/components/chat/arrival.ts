// What a visitor brings to this site from the portfolio: a code for their conversation, and a question
// they asked in this site's frame there. The script in app.html takes both out of the address before
// anything else can read it. The contract is docs/GUIDE_API.md. Only for the browser.
import { PORTFOLIO_ORIGIN } from '$lib/utils/portfolio-link';

/**
 * Inside the portfolio's Glass Atlas window. The chat's cookie doesn't reach a frame on another site, so
 * a chat there would forget every question.
 */
export const isFramed = typeof window !== 'undefined' && window.top !== window;

/** The longest anybody who goes on to another tab waits for a code. */
const CODE_WAIT_MS = 2000;
/** In the new tab's own session storage, which only this site can write to. */
const ASKED_KEY = 'chat-asked-in-frame';
/** As in the question box. */
const MAX_QUESTION_LENGTH = 2000;

/** The code from the address, once. */
export function takeHandoffCode(): string | null {
  const { arrival } = globalThis;
  if (!arrival?.code) return null;
  const { code } = arrival;
  arrival.code = null;
  document.documentElement.classList.remove('arriving');
  return code;
}

export type BroughtQuestion = {
  question: string;
  /** The note it was asked on. */
  noteSlug: string | null;
  /** The visitor pressed Ask in this site's own frame. Anybody can make a link with a question in it. */
  isAsked: boolean;
};

/** The question from the address, once. */
export function takeQuestion(): BroughtQuestion | null {
  const { arrival } = globalThis;
  const question = arrival?.question?.trim().slice(0, MAX_QUESTION_LENGTH);
  if (arrival) arrival.question = null;
  let asked: { question?: unknown; noteSlug?: unknown } = {};
  try {
    asked = Object(JSON.parse(sessionStorage.getItem(ASKED_KEY) ?? 'null'));
    sessionStorage.removeItem(ASKED_KEY);
  } catch {
    // Storage is blocked. Then the question waits in the box.
  }
  if (!question) return null;
  const isAsked = asked.question === question;
  return { question, noteSlug: isAsked && typeof asked.noteSlug === 'string' ? asked.noteSlug : null, isAsked };
}

/**
 * Asks in the full chat, in a new tab, with the visitor's conversation from the portfolio if it gives a
 * code. Call it during the press, or the browser blocks the tab. False when it did.
 */
export function askInNewTab(question: string, noteSlug: string | null = null): boolean {
  const tab = window.open('', '_blank');
  if (!tab) return false;
  // Nothing that opens there may reach the portfolio's tab.
  tab.opener = null;
  const asked = question.trim();
  try {
    tab.sessionStorage.setItem(ASKED_KEY, JSON.stringify({ question: asked, noteSlug }));
  } catch {
    // As above.
  }
  void requestCode().then((code) => {
    const brought = new URLSearchParams({ ...(code && { handoff: code }), question: asked });
    if (!tab.closed) tab.location.replace(`${location.origin}/ask#${brought}`);
  });
  return true;
}

/** Asks the portfolio around this frame for a code. Null without an answer in time. */
function requestCode(): Promise<string | null> {
  return new Promise((resolve) => {
    const id = crypto.randomUUID();
    const finish = (code: string | null) => {
      clearTimeout(timer);
      removeEventListener('message', listen);
      resolve(code);
    };
    const listen = ({ source, origin, data }: MessageEvent<unknown>) => {
      if (source !== window.parent || origin !== PORTFOLIO_ORIGIN) return;
      const reply = Object(data) as { type?: unknown; id?: unknown; code?: unknown };
      if (reply.type !== 'handoff-code' || reply.id !== id) return;
      finish(typeof reply.code === 'string' && reply.code !== '' ? reply.code : null);
    };
    const timer = setTimeout(() => finish(null), CODE_WAIT_MS);
    addEventListener('message', listen);
    // Any other site around this frame never gets to see it.
    window.parent.postMessage({ type: 'handoff-code-wanted', id }, PORTFOLIO_ORIGIN);
  });
}
