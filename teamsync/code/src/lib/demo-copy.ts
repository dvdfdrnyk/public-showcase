import { connectDB } from '@/lib/db';
import { runAsCode } from '@/lib/demo-db';
import { seedDemoData } from '@/demo/seed';
import DemoCode, { type DemoCodeDocument } from '@/models/DemoCode';

/**
 * An access code's own copy of the demo (spec step 2): built from the seed at
 * the code's first sign-in, with every date computed from that moment. Its
 * dates move forward when the visitor comes back after a while (R2-2,
 * lib/demo-dates.ts).
 */


/** A seed older than this is taken to have died, and the next sign-in seeds again. */
const SEED_STALE_MS = 2 * 60_000;
/** How long a sign-in waits for another request's seed of the same code. */
const SEED_WAIT_MS = 30_000;

/** Another request is building this code's copy and didn't finish in time. */
export class DemoCopyBusyError extends Error {
  constructor() {
    super('The demo copy is still being built');
    this.name = 'DemoCopyBusyError';
  }
}

/**
 * Makes sure code `codeId` has its copy, seeding it on the first sign-in (the
 * visitor starts as "Demo Visitor", demo/seed.ts). Exactly one request seeds:
 * it takes the code's `seeding` lock in demo_control, and any other (a double
 * submit, a second tab) waits until the copy is ready.
 */
export async function ensureCodeCopy(codeId: string, now: Date = new Date()): Promise<'seeded' | 'ready'> {
  await connectDB();
  const claimed = await DemoCode.findOneAndUpdate(
    {
      code_id: codeId,
      status: 'active',
      $or: [
        { copy_state: 'none' },
        { copy_state: 'seeding', seeding_started_at: { $lt: new Date(now.getTime() - SEED_STALE_MS) } },
      ],
    },
    { $set: { copy_state: 'seeding', seeding_started_at: now } },
    { returnDocument: 'after' },
  ).lean<DemoCodeDocument>();

  if (claimed) {
    try {
      await runAsCode(codeId, () => seedDemoData(now));
      await DemoCode.updateOne(
        { code_id: codeId },
        { $set: { copy_state: 'ready', seeded_at: now, dates_shifted_at: now, dates_offset_ms: 0, dates_offset_days: 0, seeding_started_at: null } },
      );
      return 'seeded';
    } catch (err) {
      await DemoCode.updateOne(
        { code_id: codeId, copy_state: 'seeding' },
        { $set: { copy_state: 'none', seeding_started_at: null } },
      ).catch(() => undefined);
      throw err;
    }
  }

  const deadline = Date.now() + SEED_WAIT_MS;
  for (;;) {
    const record = await DemoCode.findOne({ code_id: codeId }, { copy_state: 1 }).lean<Pick<DemoCodeDocument, 'copy_state'>>();
    if (record?.copy_state === 'ready') return 'ready';
    if (!record || Date.now() > deadline) throw new DemoCopyBusyError();
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
}
