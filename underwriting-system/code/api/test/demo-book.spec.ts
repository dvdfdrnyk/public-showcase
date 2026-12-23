import { existsSync, readFileSync } from 'fs';
import { join } from 'path';
import { DEALS } from '../src/demo/demo.service';
import { DuplicateDetectionService } from '../src/deals/duplicate-detection.service';

/**
 * Demo-book guard (no DB — the deal specs DemoService.populate writes, read as data).
 *
 * The full-stack demo is Settings > Populate demo data, then New deal with the synthetic statements
 * and applications in backend/tools/demo-statements/. The populated book must not already hold one
 * of those merchants: the duplicate guard rightly flags a second deal for the same merchant, which
 * blocked the send of every deal built from the sample files.
 */
const SAMPLE_APPLICATIONS = JSON.parse(
  readFileSync(
    join(__dirname, '..', '..', 'backend', 'tools', 'demo-statements', 'applications-manifest.json'),
    'utf8',
  ),
) as Array<{ legal_name: string; tax_id: string }>;

describe('demo book', () => {
  it('attaches only statements bundled in demo-assets/', () => {
    for (const deal of DEALS) {
      for (const asset of deal.statements) {
        expect(existsSync(join(__dirname, '..', 'demo-assets', asset))).toBe(true);
      }
    }
  });

  it.each(SAMPLE_APPLICATIONS)(
    'holds no deal the duplicate guard matches to the sample merchant $legal_name',
    async (sample) => {
      // The guard's own EIN and fuzzy-name rules, run against the populated book as the org's deals.
      const prisma = {
        deal: {
          findMany: async () =>
            DEALS.map((d, i) => ({
              id: `demo-${i}`,
              legalName: d.legalName,
              dba: d.dba,
              ein: d.ein,
              createdAt: new Date(0),
            })),
        },
      };
      const guard = new DuplicateDetectionService(prisma as never);
      const hits = await guard.findDuplicates({
        orgId: 'org-a',
        ein: sample.tax_id,
        legalName: sample.legal_name,
      });
      expect(hits).toEqual([]);
    },
  );
});
