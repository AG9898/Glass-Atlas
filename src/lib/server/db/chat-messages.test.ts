import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { drizzle } from 'drizzle-orm/pg-proxy';
import type { ChatMessageExtras } from './schema';

/**
 * A stand-in for the table. The helpers build real SQL, which is matched word
 * for word here, so a query that lost its session or age condition fails.
 */
type Row = { id: number; hash: string; role: string; content: string; note: string | null; extras: string | null; at: string };
type Handoff = { visitor: string; code: string | null; guide: string | null; at: string };

const table = vi.hoisted(() => ({
  rows: [] as Row[],
  handoffs: [] as Handoff[],
  queries: [] as string[],
  /** Runs before a query is answered. */
  before: (async () => {}) as (sql: string) => Promise<void>,
}));

const T = '"glass_atlas"."chat_messages"';
const H = '"glass_atlas"."chat_handoffs"';
/** Copies what is missing from the session of the used code. `n` is the number of the first parameter. */
const copy = (n: number) =>
  `"copied" as (insert into ${T} ("id", "session_hash", "role", "content", "note_slug", "extras", "created_at") ` +
  `select nextval(pg_get_serial_sequence('glass_atlas.chat_messages', 'id')) as "id", $${n} as "session_hash", ` +
  `${T}."role", ${T}."content", ${T}."note_slug", ${T}."extras", ${T}."created_at" from ${T} ` +
  `inner join "used" on ${T}."session_hash" = "used"."session_hash" where (${T}."created_at" > $${n + 1} ` +
  `and not exists (select "id" from ${T} "own" where ("own"."session_hash" = $${n + 2} and ` +
  `"own"."created_at" = ${T}."created_at" and "own"."role" = ${T}."role" and "own"."content" = ${T}."content"))) ` +
  `order by ${T}."created_at" asc, ${T}."id" asc returning "id", "role", "content", "extras", "created_at") ` +
  `select "copied"."role", "copied"."content", "copied"."extras", "copied"."created_at" from "used" ` +
  `left join "copied" on true order by "copied"."created_at" asc, "copied"."id" asc`;
/** Uses a code for a new session, or for one that exists. The database itself settles a race. */
const EXCHANGE =
  `with "used" as (update ${H} set "session_hash" = coalesce("origin"."session_hash", "code"."session_hash"), ` +
  `"code_hash" = $1, "guide_session_hash" = $2 from ${H} "code" ` +
  `left join ${H} "origin" on "origin"."guide_session_hash" = "code"."session_hash" ` +
  `where (${H}."id" = "code"."id" and (${H}."code_hash" = $3 and ${H}."created_at" > $4)) ` +
  `returning "code"."session_hash"), ${copy(5)}`;
const MERGE =
  `with "used" as (delete from ${H} where (${H}."code_hash" = $1 and ${H}."created_at" > $2) ` +
  `returning "session_hash"), ${copy(3)}`;

vi.mock('./index', () => ({
  db: drizzle(async (sql, params) => {
    table.queries.push(sql);
    const p = params as string[];
    const selectsOldest = sql === `select min("created_at") from ${T}`;
    // Answered from the rows as they were when the query was sent.
    const rowsBefore = [...table.rows];
    const oldest = table.rows.map((row) => row.at).sort()[0] ?? null;
    await table.before(sql);

    if (selectsOldest) return { rows: [[oldest]] };
    if (sql === `delete from ${T} where ${T}."created_at" <= $1`) {
      table.rows = table.rows.filter((row) => row.at > p[0]);
      return { rows: [] };
    }
    if (
      sql === `delete from ${T} where (${T}."session_hash" = $1 and ${T}."created_at" <= $2)`
    ) {
      table.rows = table.rows.filter((row) => row.hash !== p[0] || row.at > p[1]);
      return { rows: [] };
    }
    if (sql === `delete from ${T} where ${T}."session_hash" = $1`) {
      table.rows = table.rows.filter((row) => row.hash !== p[0]);
      return { rows: [] };
    }
    if (
      sql ===
      `select "role", "content", "note_slug", "extras", "created_at" from ${T} ` +
        `where (${T}."session_hash" = $1 and ${T}."created_at" > $2) ` +
        `order by ${T}."created_at" asc, ${T}."id" asc`
    ) {
      const found = table.rows
        .filter((row) => row.hash === p[0] && row.at > p[1])
        .sort((a, b) => a.at.localeCompare(b.at) || a.id - b.id);
      return { rows: found.map((r) => [r.role, r.content, r.note, r.extras && JSON.parse(r.extras), r.at]) };
    }
    if (sql.startsWith(`insert into ${T}`)) {
      const [columns, ...rows] = [...sql.matchAll(/\(("id".*?|default.*?)\)/g)].map((m) => m[1].split(', '));
      for (const values of rows) {
        const value = (column: string) => {
          const written = values[columns.indexOf(`"${column}"`)];
          return written.startsWith('$') ? p[Number(written.slice(1)) - 1] : null;
        };
        table.rows.push({
          id: table.rows.length + 1,
          hash: value('session_hash')!,
          role: value('role')!,
          content: value('content')!,
          note: value('note_slug'),
          extras: value('extras'),
          at: value('created_at')!,
        });
      }
      return { rows: [] };
    }
    if (sql === `insert into ${H} ("id", "session_hash", "code_hash", "guide_session_hash", "created_at") values (default, $1, $2, default, $3)`) {
      table.handoffs.push({ visitor: p[0], code: p[1], guide: null, at: p[2] });
      return { rows: [] };
    }
    if (sql === `delete from ${H} where (${H}."code_hash" is not null and ${H}."created_at" <= $1)`) {
      table.handoffs = table.handoffs.filter((row) => row.code === null || row.at > p[0]);
      return { rows: [] };
    }
    if (sql === `delete from ${H} where (${H}."session_hash" = $1 and ${H}."code_hash" is not null)`) {
      table.handoffs = table.handoffs.filter((row) => row.visitor !== p[0] || row.code === null);
      return { rows: [] };
    }
    if (sql === `select "session_hash" from ${H} where ${H}."guide_session_hash" = $1`) {
      return { rows: table.handoffs.filter((row) => row.guide === p[0]).map((row) => [row.visitor]) };
    }
    if (sql === EXCHANGE || sql === MERGE) {
      const [codeHash, cutoff, hash, oldestKept] = sql === MERGE ? p : p.slice(2);
      const used = table.handoffs.find((row) => row.code === codeHash && row.at > cutoff);
      if (!used) return { rows: [] };
      const from = used.visitor;
      if (sql === MERGE) table.handoffs = table.handoffs.filter((row) => row !== used);
      else {
        const origin = table.handoffs.find((row) => row.guide === from);
        Object.assign(used, { code: p[0], guide: p[1], visitor: origin?.visitor ?? from });
      }
      const key = (row: Row) => [row.at, row.role, row.content].join();
      const own = new Set(rowsBefore.filter((row) => row.hash === hash).map(key));
      const copies = table.rows
        .filter((row) => row.hash === from && row.at > oldestKept && !own.has(key(row)))
        .map((row, i) => ({ ...row, id: table.rows.length + 1 + i, hash }));
      table.rows.push(...copies);
      return {
        rows:
          copies.length > 0
            ? copies.map((r) => [r.role, r.content, r.extras && JSON.parse(r.extras), r.at])
            : [[null, null, null, null]],
      };
    }
    throw new Error(`Unexpected query: ${sql}`);
  }),
}));

const HOUR = 60 * 60 * 1000;
const START = new Date('2026-12-22T10:00:00.000Z');
const NOTE = { slug: 'note-a', title: 'Note A', category: null, publishedAt: null, minutes: 1 };
const EXTRAS: ChatMessageExtras = {
  sources: [{ ...NOTE, quote: { text: 'An excerpt.', section: null } }],
  used: [{ ...NOTE, section: null }],
  component: {
    use: 'passage',
    note: NOTE,
    quote: { text: 'An excerpt.', section: null },
    before: [],
    after: [],
  },
  suggestions: ['What next?'],
};

/** A fresh module each time, because the timer lives in it. */
let chat: typeof import('./chat-messages');
let errors: ReturnType<typeof vi.spyOn>;

function save(
  sessionHash: string,
  question = 'A question',
  extras: ChatMessageExtras | null = EXTRAS,
  noteSlug: string | null = null,
  askedAt = new Date(),
) {
  return chat.saveChatExchange({
    sessionHash,
    question,
    answer: `Answer to: ${question}`,
    extras,
    noteSlug,
    askedAt,
  });
}

beforeEach(async () => {
  vi.useFakeTimers();
  vi.setSystemTime(START);
  table.rows = [];
  table.handoffs = [];
  table.queries = [];
  table.before = async () => {};
  errors = vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.resetModules();
  chat = await import('./chat-messages');
});

afterEach(() => {
  vi.useRealTimers();
  errors.mockRestore();
});

describe('reading and deleting a conversation', () => {
  it('returns the question then the answer, with what the answer showed', async () => {
    await save('visitor-1');

    expect(await chat.listChatMessages('visitor-1')).toEqual([
      { role: 'user', content: 'A question', noteSlug: null, extras: null, createdAt: START },
      {
        role: 'assistant',
        content: 'Answer to: A question',
        noteSlug: null,
        extras: EXTRAS,
        createdAt: START,
      },
    ]);
  });

  it('stores no extras for an answer that had none', async () => {
    await save('visitor-1', 'Hello', null);

    expect((await chat.listChatMessages('visitor-1'))[1].extras).toBeNull();
  });

  it('stores the note that was open with both the question and the answer', async () => {
    await save('visitor-1', 'What is this note about?', EXTRAS, 'note-a');
    await save('visitor-1', 'Hello', null);

    expect((await chat.listChatMessages('visitor-1')).map((m) => m.noteSlug)).toEqual([
      'note-a',
      'note-a',
      null,
      null,
    ]);
  });

  it('keeps visitors apart', async () => {
    await save('visitor-1', 'First visitor');
    await save('visitor-2', 'Second visitor');

    expect((await chat.listChatMessages('visitor-1')).map((m) => m.content)).toEqual([
      'First visitor',
      'Answer to: First visitor',
    ]);
    await chat.deleteChatMessages('visitor-1');
    expect(await chat.listChatMessages('visitor-1')).toEqual([]);
    expect(await chat.listChatMessages('visitor-2')).toHaveLength(2);
  });

  it('never returns a message that is 24 hours old, even if it is still stored', async () => {
    await save('visitor-1');
    table.before = async (sql) => {
      if (sql.startsWith('delete')) throw new Error('database is down');
    };

    await vi.advanceTimersByTimeAsync(24 * HOUR - 1);
    expect(await chat.listChatMessages('visitor-1')).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(table.rows).toHaveLength(2);
    expect(await chat.listChatMessages('visitor-1')).toEqual([]);
  });
});

describe('starting over while another tab waits for an answer', () => {
  const contents = async () => (await chat.listChatMessages('visitor-1')).map((m) => m.content);

  it('does not save that answer, and does save the next one', async () => {
    const askedAt = new Date();
    await vi.advanceTimersByTimeAsync(2000);
    await chat.deleteChatMessages('visitor-1');
    await vi.advanceTimersByTimeAsync(2000);

    await save('visitor-1', 'From before', null, null, askedAt);
    await save('visitor-2', 'Someone else', null, null, askedAt);
    await save('visitor-1', 'From after', null);

    expect(await contents()).toEqual(['From after', 'Answer to: From after']);
    expect(await chat.listChatMessages('visitor-2')).toHaveLength(2);
  });

  it.each(['insert', 'delete'])('removes an answer whose save overlaps with the %s', async (query) => {
    const askedAt = new Date();
    await vi.advanceTimersByTimeAsync(2000);
    // Whichever query comes first is still on its way when the other one starts.
    let other: Promise<void> | undefined;
    table.before = async (sql) => {
      if (other || !sql.startsWith(query)) return;
      other =
        query === 'insert'
          ? chat.deleteChatMessages('visitor-1')
          : save('visitor-1', 'From before', null, null, askedAt);
      await other;
    };

    if (query === 'insert') await save('visitor-1', 'From before', null, null, askedAt);
    else await chat.deleteChatMessages('visitor-1');

    expect(other).toBeDefined();
    expect(await contents()).toEqual([]);
  });

  it('still counts after an hour of other visitors starting over', async () => {
    await chat.deleteChatMessages('visitor-1');
    const askedAt = new Date();
    await vi.advanceTimersByTimeAsync(59 * 60 * 1000);
    await chat.deleteChatMessages('visitor-2');

    await save('visitor-1', 'From before', null, null, askedAt);

    expect(await contents()).toEqual([]);
  });
});

describe('handing a conversation over', () => {
  const MINUTE = 60 * 1000;
  const contents = async (hash: string) =>
    (await chat.listChatMessages(hash)).map((message) => message.content);

  it('copies the conversation once, with everything it had', async () => {
    const first = new Date();
    await save('visitor-1', 'First');
    await vi.advanceTimersByTimeAsync(MINUTE);
    const second = new Date();
    await save('visitor-1', 'Second', null, 'note-a');
    await save('visitor-2', 'Someone else');
    await vi.advanceTimersByTimeAsync(MINUTE);
    await chat.saveHandoffCode('visitor-1', 'code-1');

    expect(await chat.exchangeHandoffCode('code-1', 'guide-1')).toEqual([
      { role: 'user', content: 'First', extras: null, createdAt: first },
      { role: 'assistant', content: 'Answer to: First', extras: EXTRAS, createdAt: first },
      { role: 'user', content: 'Second', extras: null, createdAt: second },
      { role: 'assistant', content: 'Answer to: Second', extras: null, createdAt: second },
    ]);
    expect(await chat.listChatMessages('guide-1')).toEqual(await chat.listChatMessages('visitor-1'));
    expect(await chat.exchangeHandoffCode('code-1', 'guide-2')).toBeNull();
    expect(await chat.exchangeHandoffCode('code-2', 'guide-2')).toBeNull();
    expect(await contents('guide-2')).toEqual([]);
  });

  it('takes a code for five minutes', async () => {
    await save('visitor-1');
    await chat.saveHandoffCode('visitor-1', 'code-1');
    await chat.saveHandoffCode('visitor-1', 'code-2');

    await vi.advanceTimersByTimeAsync(5 * MINUTE - 1);
    expect(await chat.exchangeHandoffCode('code-1', 'guide-1')).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(await chat.exchangeHandoffCode('code-2', 'guide-2')).toBeNull();
  });

  it('deletes a copy when the original would have been, even if the original is gone', async () => {
    await save('visitor-1');
    await vi.advanceTimersByTimeAsync(23 * HOUR);
    await chat.saveHandoffCode('visitor-1', 'code-1');
    await chat.exchangeHandoffCode('code-1', 'guide-1');
    await chat.deleteChatMessages('visitor-1');
    expect(await contents('guide-1')).toHaveLength(2);

    await vi.advanceTimersByTimeAsync(HOUR - 1);
    expect(table.rows).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(table.rows).toEqual([]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('sets the timer for a copy when nothing else has', async () => {
    await save('visitor-1');
    await chat.saveHandoffCode('visitor-1', 'code-1');
    vi.clearAllTimers();
    vi.setSystemTime(START); // clearing the timers also resets the clock to the real time
    vi.resetModules();
    const restarted = await import('./chat-messages');

    await restarted.exchangeHandoffCode('code-1', 'guide-1');

    expect(vi.getTimerCount()).toBe(1);
  });

  it('keeps the original when the guide starts over', async () => {
    await save('visitor-1');
    await chat.saveHandoffCode('visitor-1', 'code-1');
    await chat.exchangeHandoffCode('code-1', 'guide-1');

    await chat.deleteChatMessages('guide-1');

    expect(await contents('guide-1')).toEqual([]);
    expect(await contents('visitor-1')).toHaveLength(2);
  });

  it('works without messages when they expired after the code was made', async () => {
    await save('visitor-1');
    await vi.advanceTimersByTimeAsync(24 * HOUR - MINUTE);
    await chat.saveHandoffCode('visitor-1', 'code-1');
    await vi.advanceTimersByTimeAsync(MINUTE);

    expect(await chat.exchangeHandoffCode('code-1', 'guide-1')).toEqual([]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("uses the visitor's message limit from then on, also after starting over", async () => {
    await save('visitor-1');
    await chat.saveHandoffCode('visitor-1', 'code-1');
    await chat.exchangeHandoffCode('code-1', 'guide-1');
    await chat.deleteChatMessages('guide-1');
    await chat.deleteChatMessages('visitor-1');
    await vi.advanceTimersByTimeAsync(48 * HOUR);
    await chat.deleteExpiredChatMessages();

    expect(await chat.findLimitSessionHash('guide-1')).toBe('visitor-1');
    expect(await chat.findLimitSessionHash('guide-2')).toBe('guide-2');
  });

  it('deletes used and expired codes, and sets no timer for them', async () => {
    await save('visitor-1');
    const timers = vi.getTimerCount();
    await chat.saveHandoffCode('visitor-1', 'used');
    await chat.saveHandoffCode('visitor-1', 'expired');
    await chat.exchangeHandoffCode('used', 'guide-1');
    expect(vi.getTimerCount()).toBe(timers);
    const codes = () => table.handoffs.map((row) => row.code);
    expect(codes()).toEqual([null, 'expired']);

    await vi.advanceTimersByTimeAsync(5 * MINUTE);
    await chat.saveHandoffCode('visitor-1', 'next');
    expect(codes()).toEqual([null, 'next']);
    await vi.advanceTimersByTimeAsync(24 * HOUR);
    expect(codes()).toEqual([null]);
  });

  it('forgets an unused code when the visitor starts over', async () => {
    await save('visitor-1');
    await chat.saveHandoffCode('visitor-1', 'code-1');
    await chat.saveHandoffCode('visitor-2', 'code-2');

    await chat.deleteChatMessages('visitor-1');

    expect(table.handoffs.map((row) => row.code)).toEqual(['code-2']);
  });

  it('gives a whole chain of sessions the limit of the first', async () => {
    await save('visitor-1');
    const chain = ['visitor-1', 'guide-1', 'visitor-2', 'guide-2'];
    for (const [i, next] of chain.slice(1).entries()) {
      await chat.saveHandoffCode(chain[i], `code-${i}`);
      expect(await chat.exchangeHandoffCode(`code-${i}`, next)).toHaveLength(2);
    }

    for (const hash of chain) expect(await chat.findLimitSessionHash(hash)).toBe('visitor-1');
  });

  describe('to somebody who has one', () => {
    /** The guide's conversation goes on after the handoff, and so does the visitor's own. */
    async function goOnInBoth() {
      await save('visitor-1', 'First');
      await chat.saveHandoffCode('visitor-1', 'code-1');
      await chat.exchangeHandoffCode('code-1', 'guide-1');
      for (const [hash, question] of [['guide-1', 'Second'], ['visitor-1', 'Third'], ['guide-1', 'Fourth']]) {
        await vi.advanceTimersByTimeAsync(MINUTE);
        await save(hash, question);
      }
    }
    const questions = async (hash: string) =>
      (await chat.listChatMessages(hash)).filter(({ role }) => role === 'user').map(({ content }) => content);

    it('adds what is missing, once, in the order it was sent', async () => {
      await goOnInBoth();
      const inOrder = ['First', 'Second', 'Third', 'Fourth'];
      await chat.saveHandoffCode('guide-1', 'code-2');
      expect((await chat.mergeHandoffCode('code-2', 'visitor-1'))?.map(({ content }) => content)).toEqual([
        'Second',
        'Answer to: Second',
        'Fourth',
        'Answer to: Fourth',
      ]);
      expect(await questions('visitor-1')).toEqual(inOrder);

      await chat.saveHandoffCode('guide-1', 'code-3');
      expect(await chat.mergeHandoffCode('code-3', 'visitor-1')).toEqual([]);
      expect(await chat.listChatMessages('visitor-1')).toHaveLength(8);
      expect(await chat.mergeHandoffCode('code-3', 'visitor-1')).toBeNull();
    });

    it('adds nothing twice when two codes are used at the same moment', async () => {
      await goOnInBoth();
      await chat.saveHandoffCode('guide-1', 'code-2');
      await chat.saveHandoffCode('guide-1', 'code-3');
      table.before = async (sql) => {
        if (sql === MERGE) await new Promise((resolve) => setTimeout(resolve, 100));
      };

      const merged = Promise.all(['code-2', 'code-3'].map((code) => chat.mergeHandoffCode(code, 'visitor-1')));
      await vi.advanceTimersByTimeAsync(200);

      expect((await merged).map((messages) => messages?.length)).toEqual([4, 0]);
      expect(await chat.listChatMessages('visitor-1')).toHaveLength(8);
    });

    it('goes on after an exchange that failed', async () => {
      await goOnInBoth();
      await chat.saveHandoffCode('guide-1', 'code-2');
      table.before = async () => {
        table.before = async () => {};
        throw new Error('database is down');
      };

      const [first, second] = await Promise.allSettled([
        chat.mergeHandoffCode('code-2', 'visitor-1'),
        chat.mergeHandoffCode('code-2', 'visitor-1'),
      ]);

      expect(first.status).toBe('rejected');
      expect(second).toMatchObject({ status: 'fulfilled', value: { length: 4 } });
    });

    it('leaves them their own message limit, and no trace of the code', async () => {
      await save('visitor-1');
      await save('guide-1');
      await chat.saveHandoffCode('guide-1', 'code-1');

      await chat.mergeHandoffCode('code-1', 'visitor-1');

      expect(table.handoffs).toEqual([]);
      expect(await chat.findLimitSessionHash('visitor-1')).toBe('visitor-1');
    });
  });
});

describe('expiry', () => {
  it('sets no timer at server start when nothing is stored', async () => {
    await chat.deleteExpiredChatMessages();

    expect(vi.getTimerCount()).toBe(0);
  });

  it('deletes what expired while the server was off, then waits for the rest', async () => {
    await save('old');
    vi.setSystemTime(START.getTime() + 20 * HOUR);
    await save('recent');
    vi.clearAllTimers(); // also puts the clock back
    vi.setSystemTime(START.getTime() + 25 * HOUR);
    vi.resetModules();
    const restarted = await import('./chat-messages');

    await restarted.deleteExpiredChatMessages();

    expect(table.rows.map((row) => row.hash)).toEqual(['recent', 'recent']);
    expect(vi.getTimerCount()).toBe(1);
    await vi.advanceTimersByTimeAsync(19 * HOUR);
    expect(table.rows).toEqual([]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('deletes each exchange at 24 hours, with no queries in between or afterwards', async () => {
    await save('visitor-1');
    await vi.advanceTimersByTimeAsync(5 * HOUR);
    await save('visitor-2');
    expect(vi.getTimerCount()).toBe(1);
    table.queries = [];

    await vi.advanceTimersByTimeAsync(19 * HOUR - 1);
    expect(table.queries).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    expect(table.rows.map((row) => row.hash)).toEqual(['visitor-2', 'visitor-2']);
    expect(vi.getTimerCount()).toBe(1);

    await vi.advanceTimersByTimeAsync(5 * HOUR);
    expect(table.rows).toEqual([]);
    expect(vi.getTimerCount()).toBe(0);
    expect(table.queries).toHaveLength(6);
    await vi.advanceTimersByTimeAsync(1000 * HOUR);
    expect(table.queries).toHaveLength(6);
  });

  it('clears the timer when the last conversation is deleted', async () => {
    await save('visitor-1');
    await chat.deleteChatMessages('visitor-1');

    expect(vi.getTimerCount()).toBe(0);
  });

  it('moves the timer when the oldest conversation is deleted', async () => {
    await save('visitor-1');
    await vi.advanceTimersByTimeAsync(5 * HOUR);
    await save('visitor-2');
    await chat.deleteChatMessages('visitor-1');
    table.queries = [];

    await vi.advanceTimersByTimeAsync(24 * HOUR - 1);
    expect(table.queries).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    expect(table.rows).toEqual([]);
  });

  it('keeps the timer of a message saved while the timer is being re-set', async () => {
    await save('visitor-1');
    table.before = async (sql) => {
      if (!sql.startsWith('select min')) return;
      table.before = async () => {};
      await save('visitor-2');
    };

    await chat.deleteChatMessages('visitor-1');

    expect(vi.getTimerCount()).toBe(1);
    await vi.advanceTimersByTimeAsync(24 * HOUR);
    expect(table.rows).toEqual([]);
  });

  it('picks up messages another instance saved, once they are read', async () => {
    await save('visitor-1');
    vi.clearAllTimers();
    vi.setSystemTime(START); // clearing the timers also resets the clock to the real time
    vi.resetModules();
    const other = await import('./chat-messages');

    await other.listChatMessages('visitor-1');

    expect(vi.getTimerCount()).toBe(1);
  });

  it('waits longer after each failure instead of retrying at a fixed interval', async () => {
    table.before = async () => {
      throw new Error('database is down');
    };
    await chat.deleteExpiredChatMessages();
    expect(table.queries).toHaveLength(1);

    const tries: number[] = [];
    for (let minute = 1; minute <= 15; minute += 1) {
      const before = table.queries.length;
      await vi.advanceTimersByTimeAsync(60_000);
      if (table.queries.length > before) tries.push(minute);
    }
    expect(tries).toEqual([1, 3, 7, 15]);

    table.before = async () => {};
    await vi.advanceTimersByTimeAsync(16 * 60_000);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('still counts as deleted when only re-setting the timer fails', async () => {
    await save('visitor-1');
    table.before = async (sql) => {
      if (sql.startsWith('select min')) throw new Error('database is down');
    };

    await chat.deleteChatMessages('visitor-1');

    expect(table.rows).toEqual([]);
    expect(vi.getTimerCount()).toBe(1);
  });

  it('does not keep the process alive', async () => {
    const setTimeoutSpy = vi.spyOn(globalThis, 'setTimeout');
    await save('visitor-1');

    const timer = setTimeoutSpy.mock.results[0].value as NodeJS.Timeout;
    expect(timer.hasRef()).toBe(false);
  });
});

describe('describeError', () => {
  it("leaves out a failed query's parameters, which are the visitor's words", async () => {
    const { describeError } = await import('./describe-error');
    table.before = async () => {
      throw Object.assign(new Error('null value in column'), { code: '23502' });
    };

    const error = await save('visitor-1', 'my secret').catch((reason: unknown) => reason);

    expect(String(error)).toContain('my secret');
    expect(describeError(error)).toBe('Database query failed: 23502');
    expect(describeError(new Error('fetch failed'))).toBe('fetch failed');
  });
});
