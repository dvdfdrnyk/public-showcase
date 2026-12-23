import { describe, test } from 'vitest';

describe('GET /api/accounts/:id/notifications', () => {
  test.todo('returns notifications for recipient sorted by created_at desc');
  test.todo('filters to unread only when ?read=false query param provided');
  test.todo('filters by type when ?type=thread_reply query param provided');
  test.todo('excludes dismissed notifications by default');
  test.todo('returns 401 without auth token');
});
