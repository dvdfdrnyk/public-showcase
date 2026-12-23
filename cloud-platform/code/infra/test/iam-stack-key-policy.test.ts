/**
 * Key-policy unit tests: lock the 4-principal KMS key policy contract for the org-trail CMK.
 *
 * Two complementary tests:
 *   Test 1 (happy-path): assert the synthesized iam-stack has EXACTLY 4 named statements with
 *     the 4 expected SIDs. Closes the "did the policy stay at 4?" gap.
 *   Test 2 (malformed-throws): construct iam-stack against a deliberately stripped KMS key
 *     and assert `new IamStack(...)` throws `Key-policy check failed`. Closes the "a developer
 *     silently bumped the test count to 5" gap.
 *
 * Paired with the synth-time check in lib/stacks/iam-stack.ts.
 */

import * as cdk from 'aws-cdk-lib';
import { Template } from 'aws-cdk-lib/assertions';
import * as kms from 'aws-cdk-lib/aws-kms';
import { IamStack } from '../lib/stacks/iam-stack';
import { LoggingStack } from '../lib/stacks/logging-stack';

const MGMT_PROPS = { env: { account: '111111111111', region: 'us-east-1' } };
const MGMT_ACCOUNT_ID = '111111111111';

function buildLoggingStackForIam(crossAccountAuditRoleArn?: string) {
  const app = new cdk.App();
  const loggingStack = new LoggingStack(app, 'TestLoggingForIam', {
    ...MGMT_PROPS,
    mgmtAccountId: MGMT_ACCOUNT_ID,
    orgId: 'o-testorgid01',
    orgTrailBucketName: `standard-cloudtrail-orgtrail-${MGMT_ACCOUNT_ID}-us-east-1`,
    orgTrailRetentionDays: 2555,
    orgTrailGlacierTransitionDays: 91,
    orgTrailKmsKeyAlias: 'alias/standard/orgtrail/cmk',
    crossAccountAuditRoleArn,
    deployerRoleArn: `arn:aws:iam::${MGMT_ACCOUNT_ID}:role/cdk-hnb659fds-deploy-role-${MGMT_ACCOUNT_ID}-us-east-1`,
  });
  return { app, loggingStack };
}

describe('iam-stack KMS key policy check', () => {
  // -------------------------------------------------------------
  // Test 1: happy-path. 4-SID logging-stack → iam-stack synthesizes cleanly →
  // template has exactly 4 NAMED Statement entries on the org-trail CMK.
  // -------------------------------------------------------------
  test('happy path — synth produces exactly 4 named KMS key policy statements with the 4 expected SIDs', () => {
    const realRoleArn = `arn:aws:iam::${MGMT_ACCOUNT_ID}:role/StandardCrossAccountAuditRole`;
    const { app, loggingStack } = buildLoggingStackForIam(realRoleArn);

    const iamStack = new IamStack(app, 'TestIam', {
      ...MGMT_PROPS,
      mgmtAccountId: MGMT_ACCOUNT_ID,
      workloadAccountIds: ['222222222222', '333333333333'],
      orgTrailBucket: loggingStack.orgTrailBucket,
      orgTrailKmsKey: loggingStack.orgTrailKmsKey,
      crossAccountAuditRoleName: 'StandardCrossAccountAuditRole',
      cloudTrailServiceRoleName: 'StandardCloudTrailServiceRole',
      mfaConditionPolicyName: 'StandardMfaRequiredCondition',
      enableConfigRuleNoAdminAccess: true,
      idcInstanceArn: 'arn:aws:sso:::instance/ssoins-test123456789abc',
      scpEnforcerPermissionSetName: 'StandardSCPEnforcer',
    });
    iamStack.addStackDependency(loggingStack);

    // Synth the LoggingStack template (the KMS key + policy live there) and inspect the policy.
    const loggingTemplate = Template.fromStack(loggingStack);
    const keys = loggingTemplate.findResources('AWS::KMS::Key');
    const orgTrailKey = Object.values(keys).find(
      (k: any) => k.Properties?.EnableKeyRotation === true,
    ) as any;
    expect(orgTrailKey).toBeDefined();

    const namedSids: string[] = orgTrailKey.Properties.KeyPolicy.Statement
      .map((s: any) => s.Sid)
      .filter((sid: any): sid is string => typeof sid === 'string');

    // EXACTLY 4 named statements (closes "silently bumped to 5" gap at unit-test layer).
    expect(namedSids).toHaveLength(4);

    // All 4 expected SIDs present.
    expect(namedSids).toEqual(
      expect.arrayContaining([
        'CloudTrailServicePrincipalEncrypt',
        'CrossAccountAuditRoleDecrypt',
        'KmsRootForHomeAccount',
        'DeployerKeyAdministration',
      ]),
    );
  });

  // -------------------------------------------------------------
  // Test 2: malformed-throws. Build iam-stack against a KMS key whose policy was
  // deliberately stripped: the key-policy check throws at construct time.
  //
  // Strategy: build a brand-new KMS Key with an under-populated policy (1 statement)
  // and pass it to IamStack via duck-typed props. The invariant inspects
  // props.orgTrailKmsKey.node.defaultChild — works on any kms.Key.
  // -------------------------------------------------------------
  test('malformed-throws: construct iam-stack with stripped KMS policy and the key-policy check throws', () => {
    const app = new cdk.App();
    const stack = new cdk.Stack(app, 'TestMalformedShim', MGMT_PROPS);

    // Bare-minimum KMS key with only 1 policy statement (no Sid → wouldn't even count).
    const malformedKey = new kms.Key(stack, 'StrippedOrgTrailCmk', {
      alias: 'alias/standard/orgtrail/cmk-stripped',
      enableKeyRotation: true,
      removalPolicy: cdk.RemovalPolicy.DESTROY,
      // Default policy added by CDK = single unnamed root statement; no expected SIDs.
    });

    // Bare-minimum bucket to satisfy IamStack props.
    const stubBucket = new cdk.aws_s3.Bucket(stack, 'StubBucket');

    expect(() => {
      new IamStack(app, 'TestIamAgainstStripped', {
        ...MGMT_PROPS,
        mgmtAccountId: MGMT_ACCOUNT_ID,
        workloadAccountIds: ['222222222222'],
        orgTrailBucket: stubBucket,
        orgTrailKmsKey: malformedKey,
        crossAccountAuditRoleName: 'StandardCrossAccountAuditRole',
        cloudTrailServiceRoleName: 'StandardCloudTrailServiceRole',
        mfaConditionPolicyName: 'StandardMfaRequiredCondition',
        enableConfigRuleNoAdminAccess: false,
        idcInstanceArn: 'arn:aws:sso:::instance/ssoins-test123456789abc',
        scpEnforcerPermissionSetName: 'StandardSCPEnforcer',
      });
    }).toThrow(/Key-policy check failed/);
  });
});
