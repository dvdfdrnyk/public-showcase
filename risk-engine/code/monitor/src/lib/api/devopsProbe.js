// Devops credential probe for the RoleGate.
//
// It must hit a route the API restricts to the devops role. `GET /api/portfolios`
// (the saved-portfolio list) is one: the whole /api/* monitor surface carries
// @Roles('devops') on the server, so a cardholder token gets 403 and no token
// gets 401. The probe used to call `GET /dev/roster`, which is one of the
// local-only dev routes and needs no token at all, so any token (or none)
// passed the gate. The server-side role check was always the real boundary;
// this keeps the client gate honest about it.

import { apiGet } from './client.js';

/**
 * @returns {Promise<'devops'|'denied'|'unreachable'>}
 */
export async function probeDevops() {
  try {
    const list = await apiGet('/portfolios');
    return Array.isArray(list) ? 'devops' : 'denied';
  } catch (err) {
    if (err?.status === 401 || err?.status === 403) return 'denied';
    // Network / server down / CORS: distinguish from an auth denial so the
    // operator can tell "wrong token" from "API not running".
    return 'unreachable';
  }
}
