// The notes a visitor has ticked off in a reading path. They stay in this browser: only the notes'
// slugs, and when to forget them. They go with the conversation, which conversation.svelte.ts sees to.

export const READ_KEY = 'chat-read';
/** As long as the server keeps a message. A reading path can't outlive that, so neither can its marks. */
const KEEP_MS = 24 * 60 * 60 * 1000;

export class ReadMarks {
  #slugs = $state<string[]>([]);

  has(slug: string): boolean {
    return this.#slugs.includes(slug);
  }

  set(slug: string, isRead: boolean): void {
    this.#slugs = this.#slugs.filter((other) => other !== slug);
    if (isRead) this.#slugs.push(slug);
    this.#save();
  }

  /** Forgets every note that isn't one of these. */
  keepOnly(slugs: readonly string[]): void {
    const kept = this.#slugs.filter((slug) => slugs.includes(slug));
    if (kept.length === this.#slugs.length) return;
    this.#slugs = kept;
    this.#save();
  }

  /** Takes over what is stored: from an earlier visit, or from another tab. */
  load(): void {
    try {
      this.#slugs = readStored(localStorage.getItem(READ_KEY));
      if (this.#slugs.length === 0) localStorage.removeItem(READ_KEY); // too old, or broken
    } catch {
      // Without storage the marks last until the page is closed.
    }
  }

  #save(): void {
    try {
      if (this.#slugs.length === 0) return localStorage.removeItem(READ_KEY);
      localStorage.setItem(READ_KEY, JSON.stringify({ until: Date.now() + KEEP_MS, slugs: this.#slugs }));
    } catch {
      // As above.
    }
  }
}

function readStored(stored: string | null): string[] {
  let value: unknown;
  try {
    value = JSON.parse(stored ?? 'null');
  } catch {
    return [];
  }
  const { until, slugs } = Object(value) as { until?: unknown; slugs?: unknown };
  if (typeof until !== 'number' || until <= Date.now() || !Array.isArray(slugs)) return [];
  return slugs.filter((slug): slug is string => typeof slug === 'string');
}
