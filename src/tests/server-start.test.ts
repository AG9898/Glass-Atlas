import { beforeEach, expect, it, vi } from 'vitest';

const env = vi.hoisted((): Record<string, string | undefined> => ({}));
const deleteExpiredChatMessages = vi.hoisted(() => vi.fn());

vi.mock('$env/dynamic/private', () => ({ env }));
vi.mock('../auth', () => ({ handle: vi.fn() }));
vi.mock('$lib/server/db/chat-messages', () => ({ deleteExpiredChatMessages }));

import { init } from '../hooks.server';

beforeEach(() => {
  deleteExpiredChatMessages.mockReset();
  env.DATABASE_URL = 'set';
});

it('deletes expired chat messages once at server start, without waiting for the database', async () => {
  deleteExpiredChatMessages.mockReturnValue(new Promise(() => {}));
  await init();
  expect(deleteExpiredChatMessages).toHaveBeenCalledTimes(1);
});

it('does nothing at server start without a database', async () => {
  env.DATABASE_URL = undefined;
  await init();
  expect(deleteExpiredChatMessages).not.toHaveBeenCalled();
});
