// SessionStore DI provider.
//
// The SessionStore is a factory (`createInMemorySessionStore`) rather than a
// class, so it is provided under an injection token via `useFactory`. The
// SimModule registers this provider; the DriverLoopService + the control
// surface (plan 08-05) consume the store via `@Inject(SESSION_STORE)`.
//
// One in-memory store instance is shared process-wide (the Express tree's
// single-process / single-active-session scope, Phase B Decision 3). The
// idle-TTL eviction sweep runs on the default 60s cadence.

import type { Provider } from '@nestjs/common';
import {
  createInMemorySessionStore,
  type InMemorySessionStore,
} from '../sessionstore/memory';

/** Injection token for the process-wide SessionStore. */
export const SESSION_STORE = Symbol('SESSION_STORE');

export const sessionStoreProvider: Provider = {
  provide: SESSION_STORE,
  useFactory: (): InMemorySessionStore => createInMemorySessionStore(),
};
