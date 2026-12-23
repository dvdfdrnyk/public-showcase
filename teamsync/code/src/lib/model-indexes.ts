/**
 * Builds models' indexes once their connection is open.
 *
 * Mongoose starts a model's index build when the model is compiled
 * (Model.init). With bufferCommands off, a model compiled before its
 * connection has opened (every model a module imports at load time) fails that
 * build at once, and mongoose only records the error. On a fresh database the
 * collections then get no indexes at all: no unique `lease_key` on
 * scheduler_lease (so two holders of the cron lease), no TTL on auditlogs, no
 * index on the rate windows. So the connection code builds them itself, once
 * the connection is open, for every model compiled on it, and for any model
 * compiled later on the next connect.
 *
 * The builds on one connection run one at a time, in order, even across
 * callers: twenty builds at once crashed the Windows test worker every time.
 * A model may define `prepareIndexes()`, which runs just before its build; the
 * cron lease uses it to delete duplicate rows a unique index would refuse.
 *
 * A build is remembered per connection and model; a failed one is logged and
 * tried again on a later connect, at most every 10 minutes.
 */

const RETRY_AFTER_MS = 10 * 60_000;
const BUILDS = Symbol.for('teamsync.model-index-builds');

/** What a build needs of a mongoose model. */
interface IndexedModel {
  modelName: string;
  createIndexes(): Promise<unknown>;
  /** Runs before the build, e.g. to remove rows a new unique index would refuse. */
  prepareIndexes?(): Promise<unknown>;
}
interface Builds {
  byModel: Map<string, Promise<void>>;
  /** The last build started on this connection; the next one waits for it. */
  tail: Promise<void>;
}

function buildsOf(owner: object): Builds {
  const host = owner as { [BUILDS]?: Builds };
  return (host[BUILDS] ??= { byModel: new Map(), tail: Promise.resolve() });
}

/** Forgets the builds recorded on `owner` (its connection now reaches another database). */
export function forgetIndexBuilds(owner: object): void {
  buildsOf(owner).byModel.clear();
}

/**
 * Builds the indexes of each of `models` that has not been built on `owner`'s
 * connection yet, one after another, and waits for every build of theirs to
 * finish. Never throws: a failed build is logged.
 */
export async function buildIndexesOnce(
  owner: object,
  models: readonly IndexedModel[],
  log: (message: string) => void = console.error,
): Promise<void> {
  const builds = buildsOf(owner);
  const pending: Promise<void>[] = [];
  for (const model of models) {
    const name = model.modelName;
    let build = builds.byModel.get(name);
    if (!build) {
      const started: Promise<void> = builds.tail.then(async () => {
        try {
          if (typeof model.prepareIndexes === 'function') await model.prepareIndexes();
          await model.createIndexes();
        } catch (err) {
          log(`[db] could not build the indexes of ${name}: ${err instanceof Error ? err.message : String(err)}`);
          const retry = setTimeout(() => {
            if (builds.byModel.get(name) === started) builds.byModel.delete(name);
          }, RETRY_AFTER_MS);
          retry.unref?.();
        }
      });
      builds.tail = started;
      build = started;
      builds.byModel.set(name, build);
    }
    pending.push(build);
  }
  await Promise.all(pending);
}
