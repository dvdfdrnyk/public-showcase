import type { ProjectKey } from '../../fixtures';
import type { RepoSnapshot } from '../types';
import { harborMobile } from './mobile';
import { billingService } from './billing';
import { onboardingRedesign } from './onboarding';
import { publicApiDocs } from './apidocs';
import { warehouseMigration } from './warehouse';
import { supportTriage } from './triage';
import { designTokens } from './tokens';
import { SAMPLE_OWNER } from './helpers';

export { SAMPLE_OWNER, DEMO_LOGINS, SAMPLE_CAPTURED_AT } from './helpers';

/** The made-up sample repos, one per seeded sample project (spec R2-1). */
export const SAMPLE_REPOS: RepoSnapshot[] = [
  harborMobile,
  billingService,
  onboardingRedesign,
  publicApiDocs,
  warehouseMigration,
  supportTriage,
  designTokens,
];

/** Which sample repo each seeded project is linked to (the seed's github_repos). */
export const SAMPLE_REPO_FOR: Record<ProjectKey, { owner: string; name: string }> = {
  mobile: { owner: SAMPLE_OWNER, name: harborMobile.name },
  billing: { owner: SAMPLE_OWNER, name: billingService.name },
  onboarding: { owner: SAMPLE_OWNER, name: onboardingRedesign.name },
  apidocs: { owner: SAMPLE_OWNER, name: publicApiDocs.name },
  warehouse: { owner: SAMPLE_OWNER, name: warehouseMigration.name },
  triage: { owner: SAMPLE_OWNER, name: supportTriage.name },
  tokens: { owner: SAMPLE_OWNER, name: designTokens.name },
};
