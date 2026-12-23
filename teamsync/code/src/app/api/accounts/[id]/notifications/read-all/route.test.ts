import { describe, test } from 'vitest';

describe('POST /api/accounts/:id/notifications/read-all', () => {
  test.todo('marks all unread notifications as read');
  test.todo('resets account unread_count to 0');
  test.todo('returns 401 without auth token');
});
