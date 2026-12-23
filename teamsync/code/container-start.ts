import { spawn } from 'child_process';
import { launchCopies } from './src/lib/container/launcher';
import { runIsolationCheck } from './src/lib/container/isolation-check';

/**
 * The container's entry (spec step 5), bundled to container-start.js:
 *
 *   node container-start.js [server.js]     starts both copies (src/lib/container/)
 *   node container-start.js --check-isolation
 *                                           checks, inside the running container,
 *                                           that the demo copy can't read the real
 *                                           copy's secrets
 *
 * It reads no env file: App Runner's variables and secrets are all it has.
 */
if (process.argv.includes('--check-isolation')) {
  process.exit(runIsolationCheck());
}

const entry = process.argv[2] ?? 'server.js';
const launched = launchCopies({
  env: process.env,
  spawn,
  entry,
  cwd: process.cwd(),
  onExit: (code) => process.exit(code),
});
for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.on(signal, () => launched.stop(signal));
}
