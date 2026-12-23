import { describe, test } from 'vitest';

describe('PATCH /api/accounts/:id/notifications/preferences', () => {
  test.todo('updates notify_on fields when provided');
  test.todo('updates followed_projects entry when project_id and notify_on provided');
  test.todo('updates channels when provided');
  test.todo('does not overwrite fields not included in the request body');
  test.todo('returns 401 without auth token');
  // E-06 Phase 2: preload prefs persist through this route under a preload_prefs key.
  test.todo('updates preload_prefs boolean fields (enabled/contributor/following/active_only) when provided');
  test.todo('clamps preload_prefs.max_projects into 1..50 and floors it to an integer');
  test.todo('returns the updated preload_prefs in the response body');
});
