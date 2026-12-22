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

describe('GET /node-view', () => {
  it('redirects permanently to the notes map', () => {
    expect(redirectFrom('https://glassatlas.dev/node-view')).toEqual({
      status: 308,
      location: '/notes#map',
    });
  });

  it('keeps the query string, before the hash', () => {
    expect(redirectFrom('https://glassatlas.dev/node-view?utm_source=cv').location).toBe(
      '/notes?utm_source=cv#map',
    );
  });
});
