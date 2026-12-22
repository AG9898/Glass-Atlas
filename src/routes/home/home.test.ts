import { isRedirect } from '@sveltejs/kit';
import { describe, expect, it } from 'vitest';
import { GET } from './+server';

function redirectFrom(address: string) {
  try {
    GET({ url: new URL(address) } as Parameters<typeof GET>[0]);
  } catch (error) {
    if (isRedirect(error)) return { status: error.status, location: error.location };
    throw error;
  }
  throw new Error('Expected a redirect');
}

describe('GET /home', () => {
  it('redirects permanently to /', () => {
    expect(redirectFrom('https://glassatlas.dev/home')).toEqual({ status: 308, location: '/' });
  });

  it('keeps the query string', () => {
    expect(redirectFrom('https://glassatlas.dev/home?utm_source=cv&q=a%20b').location).toBe(
      '/?utm_source=cv&q=a%20b',
    );
  });

  it('stays on this site when the query holds another address', () => {
    expect(redirectFrom('https://glassatlas.dev/home?//evil.example/').location).toBe(
      '/?//evil.example/',
    );
  });
});
