import { readFileSync } from 'fs';
import { join } from 'path';

/**
 * Local-stack wiring guard (no DB, no Docker — reads docker-compose.yml and the API Dockerfile as
 * text, like schema.spec.ts reads schema.prisma).
 *
 * Faults full-stack demo runs found, pinned here so they cannot come back:
 *   - Settings > Populate demo data answered 500: DemoService copies the bundled statements from
 *     <app>/demo-assets (dist/demo/../../demo-assets), and the API image never carried that folder.
 *   - Settings showed the worker "Down, no heartbeat yet" while it was parsing: the worker writes
 *     heartbeat.json to SUS_WORKER_STATE_DIR (else its own tmp dir) and the API reads it, but in
 *     compose the two run in separate containers, so they need one directory on a shared volume.
 *   - Settings > Restart worker did nothing: no supervisor ran in compose to act on the request.
 *   - An uploaded signed application could not be parsed: the parser is Python, and the API image
 *     had none.
 */
// Line endings normalized: a Windows checkout has CRLF, CI has LF.
const read = (...parts: string[]) => readFileSync(join(__dirname, ...parts), 'utf8').replace(/\r\n/g, '\n');
const COMPOSE = read('..', '..', 'docker-compose.yml');
const API_DOCKERFILE = read('..', 'Dockerfile');

/** One service's block under `services:` (two-space indent), up to the next service or top key. */
function serviceBlock(name: string): string {
  const match = COMPOSE.match(new RegExp(`^  ${name}:\\n([\\s\\S]*?)(?=^ {0,2}\\S)`, 'm'));
  if (!match) throw new Error(`service ${name} not found in docker-compose.yml`);
  return match[1];
}

function stateDir(block: string): string | undefined {
  return block.match(/^\s+SUS_WORKER_STATE_DIR:\s*"?([^"\s]+)"?\s*$/m)?.[1];
}

function volumeMountedAt(block: string, path: string): string | undefined {
  return block.match(new RegExp(`^\\s+-\\s*"?([\\w-]+):${path}"?\\s*$`, 'm'))?.[1];
}

describe('local stack wiring', () => {
  it('copies demo-assets into the API runtime image, next to dist/', () => {
    const runtime = API_DOCKERFILE.split(/^FROM \S+ AS runtime$/m)[1];
    expect(runtime).toBeDefined();
    expect(runtime).toMatch(/^COPY demo-assets \.\/demo-assets$/m);
    expect(runtime).toMatch(/^WORKDIR \/app$/m);
  });

  it('gives the api and the worker one worker-state directory on a shared volume', () => {
    const api = serviceBlock('api');
    const worker = serviceBlock('worker');

    const dir = stateDir(api);
    expect(dir).toBeDefined();
    expect(stateDir(worker)).toBe(dir);

    const volume = volumeMountedAt(api, dir!);
    expect(volume).toBeDefined();
    expect(volumeMountedAt(worker, dir!)).toBe(volume);
    // A named volume, declared at the top level (not a host path).
    expect(COMPOSE).toMatch(new RegExp(`^volumes:[\\s\\S]*^  ${volume}:`, 'm'));
  });

  it('lets the unprivileged API user write the worker-state directory', () => {
    const dir = stateDir(serviceBlock('api'))!;
    // One logical line per instruction (join the `\` continuations).
    const instructions = API_DOCKERFILE.replace(/\\\n\s*/g, ' ');
    expect(instructions).toMatch(
      new RegExp(`^RUN mkdir -p [^\\n]*${dir}[^\\n]*chown node:node [^\\n]*${dir}`, 'm'),
    );
  });

  it('runs the worker under its supervisor, so Restart worker and auto-restart act in the stack', () => {
    // Settings > Restart worker writes restart.flag and the auto-restart toggle writes autorestart
    // (WorkerService); only the supervisor (backend/app/supervisor.py) reads them. With the bare
    // claim loop as the container's process, both controls did nothing in compose.
    const worker = serviceBlock('worker');
    expect(worker).toMatch(/^\s+command: \["python", "-m", "app\.supervisor"\]\s*$/m);
    expect(worker).toMatch(/^\s+init: true\s*$/m);
  });

  it('gives the API image the application parser: Python, its locked packages and its source', () => {
    // A signed application is parsed inside the API at upload (ApplicationParseService runs
    // `python -m app.parsing.application <pdf>`). The image had no Python, so in compose every
    // upload came back "The application parser is unavailable."
    const instructions = (text: string) => text.replace(/\\\n\s*/g, ' ');
    const afterParser = API_DOCKERFILE.split(/^FROM node:20-alpine AS parser$/m)[1];
    expect(afterParser).toBeDefined();
    const parser = instructions(afterParser.split(/^FROM /m)[0]);
    // Exactly the versions the worker's lock pins, hash-checked.
    expect(parser).toMatch(/^COPY --from=backend pyproject\.toml uv\.lock \.\/$/m);
    expect(parser).toMatch(/uv export --frozen --no-dev /);
    expect(parser).toMatch(/uv pip install [^\n]*--require-hashes/);

    const runtime = instructions(API_DOCKERFILE.split(/^FROM \S+ AS runtime$/m)[1]);
    expect(runtime).toMatch(/^RUN apk add --no-cache python3$/m);
    expect(runtime).toMatch(/^COPY --from=parser \/opt\/sus-parser \/opt\/sus-parser$/m);
    expect(runtime).toMatch(/^COPY --from=backend app \/opt\/sus-backend\/app$/m);
    // ApplicationParseService reads these two; without them it looks for ../backend/.venv.
    expect(runtime).toMatch(/^ENV [^\n]*SUS_BACKEND_DIR=\/opt\/sus-backend(\s|$)/m);
    expect(runtime).toMatch(/^ENV [^\n]*SUS_PYTHON_BIN=\/opt\/sus-parser\/bin\/python(\s|$)/m);

    // compose hands the API build the worker's folder as the `backend` context.
    expect(serviceBlock('api')).toMatch(/^\s+additional_contexts:\n\s+backend: \.\/backend\s*$/m);
  });

  it('never hands a container the Docker socket', () => {
    // The restart goes through the shared state files; the API gets no control of Docker.
    expect(COMPOSE).not.toMatch(/docker\.sock/);
  });
});
