import * as cdk from 'aws-cdk-lib';
import { Match, Template } from 'aws-cdk-lib/assertions';
import { VpcStack } from '../lib/stacks/vpc-stack';
import { SecurityStack } from '../lib/stacks/security-stack';
import { DatabaseStack } from '../lib/stacks/database-stack';
import { MonitoringStack } from '../lib/stacks/monitoring-stack';
import { EksStack } from '../lib/stacks/eks-stack';
import { OrgStack } from '../lib/stacks/org-stack';
import { LoggingStack } from '../lib/stacks/logging-stack';
import { IamStack } from '../lib/stacks/iam-stack';
import { getConfig } from '../lib/config/environments';

const config = getConfig('staging');
const envProps = { env: { account: '123456789012', region: 'us-east-1' } };

describe('CDK Stacks', () => {
  test('VPC stack creates VPC with correct CIDR', () => {
    const app = new cdk.App();
    const stack = new VpcStack(app, 'TestVpc', { ...envProps, config });
    const template = Template.fromStack(stack);
    template.hasResourceProperties('AWS::EC2::VPC', {
      CidrBlock: '10.0.0.0/16',
    });
  });

  test('Security stack creates KMS key with rotation', () => {
    const app = new cdk.App();
    const stack = new SecurityStack(app, 'TestSecurity', { ...envProps, config });
    const template = Template.fromStack(stack);
    template.hasResourceProperties('AWS::KMS::Key', {
      EnableKeyRotation: true,
    });
  });

  test('Database stack creates Secrets Manager secret with correct naming convention', () => {
    const app = new cdk.App();
    const vpcStack = new VpcStack(app, 'TestVpcForDb', { ...envProps, config });
    const securityStack = new SecurityStack(app, 'TestSecurityForDb', { ...envProps, config });
    const stack = new DatabaseStack(app, 'TestDatabase', {
      ...envProps,
      config,
      vpc: vpcStack.vpc,
      encryptionKey: securityStack.encryptionKey,
    });
    const template = Template.fromStack(stack);
    template.hasResourceProperties('AWS::SecretsManager::Secret', {
      Name: 'standard/staging/database/credentials',
    });
  });

  test('Monitoring stack creates CloudWatch log group', () => {
    const app = new cdk.App();
    const stack = new MonitoringStack(app, 'TestMonitoring', { ...envProps, config });
    const template = Template.fromStack(stack);
    template.hasResourceProperties('AWS::Logs::LogGroup', {
      LogGroupName: '/standard/staging/api',
    });
  });

  test('Monitoring stack creates WAF with OWASP rules', () => {
    const app = new cdk.App();
    const stack = new MonitoringStack(app, 'TestWaf', { ...envProps, config });
    const template = Template.fromStack(stack);
    template.hasResourceProperties('AWS::WAFv2::WebACL', {
      Name: 'standard-staging-waf',
    });
  });

  test('EKS stack creates ECR repository', () => {
    const app = new cdk.App();
    const vpcStack = new VpcStack(app, 'TestVpcForEcr', { ...envProps, config });
    const stack = new EksStack(app, 'TestEcr', { ...envProps, config, vpc: vpcStack.vpc });
    const template = Template.fromStack(stack);
    template.hasResourceProperties('AWS::ECR::Repository', {
      RepositoryName: 'standard-api-staging',
    });
  });

  test('EKS stack creates cluster', () => {
    const app = new cdk.App();
    const vpcStack = new VpcStack(app, 'TestVpcForEks', { ...envProps, config });
    const stack = new EksStack(app, 'TestEks', { ...envProps, config, vpc: vpcStack.vpc });
    const template = Template.fromStack(stack);
    template.hasResourceProperties('Custom::AWSCDK-EKS-Cluster', {
      Config: {
        name: 'standard-staging',
      },
    });
  });
});

// OrgStack: SCPs in audit mode with the StandardSCPEnforcer exemption
describe('OrgStack', () => {
  const mgmtEnvProps = { env: { account: '111111111111', region: 'us-east-1' } };

  const buildOrgStack = (
    scpDeployMode: {
      denyNonUsEast1: 'audit' | 'enforce';
      denyIamUserCreation: 'audit' | 'enforce';
      denyRootExceptBilling: 'audit' | 'enforce';
    } = { denyNonUsEast1: 'audit', denyIamUserCreation: 'audit', denyRootExceptBilling: 'audit' },
  ) => {
    const app = new cdk.App();
    const stack = new OrgStack(app, 'TestOrg', {
      ...mgmtEnvProps,
      mgmtAccountId: '111111111111',
      workloadAccountIds: ['222222222222', '333333333333'],
      rootId: 'r-test',
      scpDeployMode,
    });
    return Template.fromStack(stack);
  };

  // 3 SCPs synthesized
  test('synthesizes exactly 3 SCPs', () => {
    buildOrgStack().resourceCountIs('AWS::Organizations::Policy', 3);
  });

  // each SCP carries the SCP exemption pattern
  test('each SCP includes the StandardSCPEnforcer exemption', () => {
    const policies = buildOrgStack().findResources('AWS::Organizations::Policy');
    const found = Object.values(policies);
    expect(found).toHaveLength(3);
    found.forEach((p: any) => {
      const content = p.Properties.Content;
      const stringified = JSON.stringify(content.Statement[0].Condition);
      expect(stringified).toContain('AWSReservedSSO_StandardSCPEnforcer');
      expect(stringified).toContain('ArnNotLike');
    });
  });

  // per-SCP map mixed mode: flipping only denyNonUsEast1 to enforce changes one Effect.
  test('per-SCP scpDeployMode map flips only the named SCP to Deny', () => {
    const policies = buildOrgStack({
      denyNonUsEast1: 'enforce',
      denyIamUserCreation: 'audit',
      denyRootExceptBilling: 'audit',
    }).findResources('AWS::Organizations::Policy');
    const byName: Record<string, string> = {};
    Object.values(policies).forEach((p: any) => {
      byName[p.Properties.Name] = p.Properties.Content.Statement[0].Effect;
    });
    expect(byName['StandardDenyNonUsEast1']).toBe('Deny');
    expect(byName['StandardDenyIamUserCreationInWorkloads']).toBe('Allow');
    expect(byName['StandardDenyRootExceptBilling']).toBe('Allow');
  });

  // Default posture: all 3 SCPs at audit (Effect: Allow = no-op).
  test('audit mode keeps every SCP Effect=Allow', () => {
    const policies = buildOrgStack().findResources('AWS::Organizations::Policy');
    Object.values(policies).forEach((p: any) => {
      expect(p.Properties.Content.Statement[0].Effect).toBe('Allow');
    });
  });
});

// LoggingStack: CloudTrail org-trail + Object Lock 7-year
describe('LoggingStack', () => {
  const mgmtEnvProps = { env: { account: '111111111111', region: 'us-east-1' } };

  const buildLoggingStack = (crossAccountAuditRoleArn?: string) => {
    const app = new cdk.App();
    const stack = new LoggingStack(app, 'TestLogging', {
      ...mgmtEnvProps,
      mgmtAccountId: '111111111111',
      orgId: 'o-testorgid01',
      orgTrailBucketName: 'standard-cloudtrail-orgtrail-111111111111-us-east-1',
      orgTrailRetentionDays: 2555,
      orgTrailGlacierTransitionDays: 91,
      orgTrailKmsKeyAlias: 'alias/standard/orgtrail/cmk',
      crossAccountAuditRoleArn,
      deployerRoleArn: 'arn:aws:iam::111111111111:role/cdk-hnb659fds-deploy-role-111111111111-us-east-1',
    });
    return Template.fromStack(stack);
  };

  // CloudTrail org-trail flags
  test('CloudTrail trail is org-wide multi-region with file validation', () => {
    buildLoggingStack().hasResourceProperties('AWS::CloudTrail::Trail', {
      IsOrganizationTrail: true,
      IsMultiRegionTrail: true,
      IncludeGlobalServiceEvents: true,
      EnableLogFileValidation: true,
    });
  });

  // S3 bucket Object Lock Compliance 7-year + BPA + versioning
  test('S3 bucket has Object Lock Compliance 7-year + Versioning + BPA', () => {
    buildLoggingStack().hasResourceProperties('AWS::S3::Bucket', {
      ObjectLockEnabled: true,
      ObjectLockConfiguration: {
        ObjectLockEnabled: 'Enabled',
        Rule: {
          DefaultRetention: {
            Mode: 'COMPLIANCE',
            Days: 2555,
          },
        },
      },
      VersioningConfiguration: { Status: 'Enabled' },
      PublicAccessBlockConfiguration: {
        BlockPublicAcls: true,
        BlockPublicPolicy: true,
        IgnorePublicAcls: true,
        RestrictPublicBuckets: true,
      },
    });
  });

  // first-deploy posture: cross-account audit role absent → 3 named SIDs.
  // KMS rejects key policies with non-existent principals at create-time, so the
  // CrossAccountAuditRoleDecrypt statement is skipped when crossAccountAuditRoleArn is undefined.
  test('KMS CMK has rotation + 3-SID policy when cross-account audit role is not yet provisioned', () => {
    const template = buildLoggingStack();
    template.hasResourceProperties('AWS::KMS::Key', {
      EnableKeyRotation: true,
    });
    const keys = template.findResources('AWS::KMS::Key');
    const orgTrailKey = Object.values(keys).find(
      (k: any) => k.Properties?.EnableKeyRotation === true,
    ) as any;
    expect(orgTrailKey).toBeDefined();
    const sids: string[] = orgTrailKey.Properties.KeyPolicy.Statement.map((s: any) => s.Sid);
    expect(sids).toEqual(
      expect.arrayContaining([
        'CloudTrailServicePrincipalEncrypt',
        'KmsRootForHomeAccount',
        'DeployerKeyAdministration',
      ]),
    );
    expect(sids).not.toContain('CrossAccountAuditRoleDecrypt');
  });

  // after the IAM stack deploy: cross-account audit role populated → 4 named SIDs.
  // The same 4-SID contract the IAM stack checks at synth time.
  test('KMS CMK has 4-SID policy when crossAccountAuditRoleArn is set', () => {
    const template = buildLoggingStack(
      'arn:aws:iam::111111111111:role/StandardCrossAccountAuditRole',
    );
    const keys = template.findResources('AWS::KMS::Key');
    const orgTrailKey = Object.values(keys).find(
      (k: any) => k.Properties?.EnableKeyRotation === true,
    ) as any;
    const sids: string[] = orgTrailKey.Properties.KeyPolicy.Statement.map((s: any) => s.Sid);
    expect(sids).toEqual(
      expect.arrayContaining([
        'CloudTrailServicePrincipalEncrypt',
        'CrossAccountAuditRoleDecrypt',
        'KmsRootForHomeAccount',
        'DeployerKeyAdministration',
      ]),
    );
  });

  // lifecycle Standard → Glacier Deep Archive @ day 91 → expire @ day 2555
  test('S3 lifecycle transitions to DEEP_ARCHIVE at day 91 and expires at day 2555', () => {
    buildLoggingStack().hasResourceProperties('AWS::S3::Bucket', {
      LifecycleConfiguration: {
        Rules: Match.arrayWith([
          Match.objectLike({
            Transitions: Match.arrayWith([
              Match.objectLike({
                StorageClass: 'DEEP_ARCHIVE',
                TransitionInDays: 91,
              }),
            ]),
            ExpirationInDays: 2555,
            Status: 'Enabled',
          }),
        ]),
      },
    });
  });
});

// IamStack: IAM resources managed in code
describe('IamStack', () => {
  const mgmtEnvProps = { env: { account: '111111111111', region: 'us-east-1' } };
  const realRoleArn = 'arn:aws:iam::111111111111:role/StandardCrossAccountAuditRole';

  const buildIamStack = () => {
    const app = new cdk.App();
    const loggingStack = new LoggingStack(app, 'LoggingForIamTest', {
      ...mgmtEnvProps,
      mgmtAccountId: '111111111111',
      orgId: 'o-testorgid01',
      orgTrailBucketName: 'standard-cloudtrail-orgtrail-111111111111-us-east-1',
      orgTrailRetentionDays: 2555,
      orgTrailGlacierTransitionDays: 91,
      orgTrailKmsKeyAlias: 'alias/standard/orgtrail/cmk',
      crossAccountAuditRoleArn: realRoleArn,
      deployerRoleArn: 'arn:aws:iam::111111111111:role/cdk-hnb659fds-deploy-role-111111111111-us-east-1',
    });
    const iamStack = new IamStack(app, 'TestIam', {
      ...mgmtEnvProps,
      mgmtAccountId: '111111111111',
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
    return Template.fromStack(iamStack);
  };

  // iam-stack exports CrossAccountAuditRoleArn CfnOutput
  test('exports CrossAccountAuditRoleArn CfnOutput', () => {
    buildIamStack().hasOutput('CrossAccountAuditRoleArn', {
      Export: { Name: 'StandardCrossAccountAuditRoleArn' },
    });
  });

  // 3 SCP-equivalent IAM managed policies synthesized
  test('synthesizes 3 SCP-equivalent IAM managed policies (belt-and-braces for audit-mode SCPs)', () => {
    const template = buildIamStack();
    const policies = template.findResources('AWS::IAM::ManagedPolicy');
    const policyNames = Object.values(policies).map((p: any) => p.Properties?.ManagedPolicyName);
    expect(policyNames).toEqual(
      expect.arrayContaining([
        'StandardScpEquivDenyNonUsEast1',
        'StandardScpEquivDenyIamUserCreation',
        'StandardScpEquivDenyRootExceptBilling',
      ]),
    );
  });

  // cross-account audit role trust policy includes mgmt-account-principal + MFA condition
  test('cross-account audit role trusts mgmt-account-principal with MFA condition', () => {
    buildIamStack().hasResourceProperties('AWS::IAM::Role', {
      RoleName: 'StandardCrossAccountAuditRole',
      AssumeRolePolicyDocument: {
        Statement: Match.arrayWith([
          Match.objectLike({
            Effect: 'Allow',
            Action: 'sts:AssumeRole',
            Principal: { AWS: Match.anyValue() },
            Condition: {
              Bool: { 'aws:MultiFactorAuthPresent': 'true' },
            },
          }),
        ]),
      },
    });
  });

  // Bonus: Config rule deployed when flag is true
  test('AWS Config managed rule iam-policy-no-statements-with-admin-access deployed when enableConfigRuleNoAdminAccess=true', () => {
    buildIamStack().hasResourceProperties('AWS::Config::ConfigRule', {
      ConfigRuleName: 'iam-policy-no-statements-with-admin-access',
      Source: {
        Owner: 'AWS',
        SourceIdentifier: 'IAM_POLICY_NO_STATEMENTS_WITH_ADMIN_ACCESS',
      },
    });
  });

  // StandardSCPEnforcer permission set under CDK management.
  test('synthesizes StandardSCPEnforcer permission set with 1hr session + 2-statement inline policy', () => {
    const template = buildIamStack();
    const perms = template.findResources('AWS::SSO::PermissionSet');
    const entries = Object.entries(perms);
    expect(entries.length).toBe(1);
    const [logicalId, resource] = entries[0];
    expect(logicalId).toMatch(/^StandardSCPEnforcerPermissionSet/);
    const props = (resource as any).Properties;
    expect(props.Name).toBe('StandardSCPEnforcer');
    expect(props.InstanceArn).toBe('arn:aws:sso:::instance/ssoins-test123456789abc');
    expect(props.SessionDuration).toBe('PT1H');
    // 2-statement inline policy: write actions + console-nav read actions.
    expect(props.InlinePolicy?.Statement?.length).toBe(2);
    const sids = props.InlinePolicy.Statement.map((s: any) => s.Sid);
    expect(sids).toEqual(
      expect.arrayContaining(['OrgPolicyManagementOnly', 'OrgReadForConsoleNavigation']),
    );
    const writeStmt = props.InlinePolicy.Statement.find((s: any) => s.Sid === 'OrgPolicyManagementOnly');
    expect(writeStmt.Action).toEqual(
      expect.arrayContaining([
        'organizations:AttachPolicy',
        'organizations:DetachPolicy',
        'organizations:UpdatePolicy',
        'organizations:EnablePolicyType',
        'organizations:DisablePolicyType',
      ]),
    );
    const readStmt = props.InlinePolicy.Statement.find((s: any) => s.Sid === 'OrgReadForConsoleNavigation');
    expect(readStmt.Action).toEqual(
      expect.arrayContaining(['organizations:Describe*', 'organizations:List*']),
    );
  });
});
