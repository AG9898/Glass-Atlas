import { env } from '$env/dynamic/public';

/** Whose site this is, and where to find them. The same addresses are on their portfolio. */
export const AUTHOR = {
  name: 'Aden Guo',
  email: 'aden.guowe@gmail.com',
  portfolio: 'https://adenguo.com',
  github: 'https://github.com/AG9898',
  linkedin: 'https://linkedin.com/in/aden-guo-b39743362',
};

/** The part of the home page that introduces them. */
export const ABOUT_AUTHOR_ID = 'who-writes-this';

/** This site's address, without a slash at the end. */
export function siteUrl(): string {
  return (env.PUBLIC_SITE_URL?.trim() || 'http://localhost:5173').replace(/\/$/, '');
}

/** The author, in the words of schema.org. */
export const AUTHOR_DATA = {
  '@type': 'Person',
  name: AUTHOR.name,
  url: AUTHOR.portfolio,
  sameAs: [AUTHOR.github, AUTHOR.linkedin],
};
