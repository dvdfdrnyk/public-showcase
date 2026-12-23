import { describe, test } from 'vitest';

describe('PATCH /api/notifications/:notificationId/dismiss', () => {
  test.todo('sets dismissed: true on the notification');
  test.todo('notification still exists in DB after dismiss (soft operation)');
  test.todo('returns 401 without auth token');
  test.todo('returns 404 for notification not belonging to authenticated user');
});
