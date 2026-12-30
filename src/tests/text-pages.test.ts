/**
 * How it works, sign in and the error page, rendered on the server as a visitor first gets them.
 */
import { render } from 'svelte/server';
import { readable } from 'svelte/store';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_OPENROUTER_MODEL } from '$lib/server/ai/openrouter';
import ErrorPage from '../routes/+error.svelte';
import HowItWorks from '../routes/how-it-works/+page.svelte';
import SignIn from '../routes/signin/+page.svelte';

vi.mock('$env/dynamic/private', () => ({ env: {} }));

const current = vi.hoisted(() => ({ page: {} as unknown }));
vi.mock('$app/stores', () => ({
  page: { subscribe: (run: (value: unknown) => void) => readable(current.page).subscribe(run) },
}));

function setPage(path: string, status = 200, routeId: string | null = null): void {
  const error = status === 200 ? null : { message: 'relation "notes" does not exist' };
  current.page = { url: new URL(path, 'https://glassatlas.dev'), status, error, route: { id: routeId } };
}

const errorPage = () => render(ErrorPage).body;
const signIn = (callbackUrl = '/admin') =>
  render(SignIn, { props: { data: { callbackUrl, session: null } } }).body;

beforeEach(() => setPage('/'));

describe('all three pages', () => {
  it.each([
    ['How it works', () => render(HowItWorks).body],
    ['Sign in', signIn],
    ['Error', errorPage],
  ])('%s has the one main element the skip link goes to', (_name, body) => {
    expect(body().match(/<main id="main" tabindex="-1"/g)).toHaveLength(1);
  });
});

describe('error page', () => {
  it('says an unknown address is not found and links to Notes', () => {
    setPage('/nowhere', 404);
    expect(errorPage()).toContain('Page not found');
    expect(errorPage()).toContain('href="/notes"');
    expect(errorPage()).not.toContain('Try again');
  });

  it('calls a missing note a note', () => {
    setPage('/notes/nowhere', 404, '/notes/[slug]');
    expect(errorPage()).toContain('Note not found');
  });

  it('has a question box, with what is saved, only where the chat may still work', () => {
    setPage('/nowhere', 404);
    expect(errorPage()).toContain('Ask the notes about it');
    expect(errorPage()).toContain('for 24 hours');
    setPage('/notes', 500, '/notes');
    expect(errorPage()).not.toContain('<form');
  });

  it('offers another try at the same address after a failure, and Notes', () => {
    setPage('/notes?topic=tooling', 500, '/notes');
    const body = errorPage();
    expect(body).toContain('Something went wrong');
    expect(body).toMatch(/href="\/notes\?topic=tooling"[^>]*data-sveltekit-reload[^>]*>Try again/);
    expect(body).toMatch(/href="\/notes"[^>]*>See all notes/);
  });

  it.each([404, 500])('never shows the error itself (%i)', (status) => {
    setPage('/x', status);
    expect(errorPage()).not.toContain('relation');
  });
});

describe('sign-in page', () => {
  it('sends GitHub and the page to return to', () => {
    const body = signIn('/admin/notes/my-note/edit?tab=body');
    expect(body).toMatch(/<form method="POST"/);
    expect(body).toMatch(/name="providerId" value="github"/);
    expect(body).toMatch(/name="redirectTo" value="\/admin\/notes\/my-note\/edit\?tab=body"/);
  });

  it('says when signing in failed, and only then', () => {
    setPage('/signin');
    expect(signIn()).not.toContain('role="alert"');
    setPage('/signin?error=OAuthCallbackError');
    expect(signIn()).toMatch(/role="alert">Signing in didn’t work/);
    expect(signIn()).toContain('Sign in with GitHub');
  });
});

describe('How it works', () => {
  const text = render(HowItWorks).body.replace(/<[^>]*>/g, ' ');

  it('names the provider but no model, because models get replaced', () => {
    const [vendor, model] = DEFAULT_OPENROUTER_MODEL.split('/');
    expect(text).toContain('OpenRouter');
    for (const name of [vendor, model.split('-')[0]]) {
      expect(text.toLowerCase()).not.toContain(name);
    }
  });

  it('says what continuing on the portfolio copies, and when that is deleted', () => {
    const words = text.replace(/\s+/g, ' ');
    expect(words).toContain('your conversation is copied to my portfolio');
    expect(words).toContain('when you come here from the chat on my portfolio, that conversation comes along');
    expect(words).toContain('deleted from both places at the same time, a day after it was sent');
    expect(words).toContain('the copy stays until then');
    expect(words).not.toContain('my published notes are all it gets');
  });

  it('leaves out limits, and the details of the chat’s storage notice', () => {
    expect(text).not.toMatch(/\b(50|fifty|24|hours?|limits?|quota|cookies?|anonymous)\b/i);
  });
});
