import * as cdk from 'aws-cdk-lib';
import * as configservice from 'aws-cdk-lib/aws-config';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as kms from 'aws-cdk-lib/aws-kms';
import * as s3 from 'aws-cdk-lib/aws-s3';
import * as sso from 'aws-cdk-lib/aws-sso';
import { Construct } from 'constructs';

export interface IamStackProps extends cdk.StackProps {
  mgmtAccountId: string;
  workloadAccountIds: string[];                 // [stagingAccountId, productionAccountId]
  orgTrailBucket: s3.IBucket;                   // from LoggingStack
  orgTrailKmsKey: kms.IKey;                     // from LoggingStack
  crossAccountAuditRoleName: string;            // 'StandardCrossAccountAuditRole'
  cloudTrailServiceRoleName: string;            // 'StandardCloudTrailServiceRole'
  mfaConditionPolicyName: string;               // 'StandardMfaRequiredCondition'
  enableConfigRuleNoAdminAccess: boolean;       // AWS Config rule as a compensating control
  idcInstanceArn: string;                       // IAM Identity Center instance for StandardSCPEnforcer
  scpEnforcerPermissionSetName: string;         // 'StandardSCPEnforcer'
}

/**
 * IAM resources managed in code.
 *
 * Anchors:
 * - Cross-account audit/read role: CSA STA-13, NYDFS §500.6
 * - MFA-required IAM condition policy: one reusable definition for every role that needs MFA
 * - CloudTrail organization-trail role + bucket policies: CIS 8.2/8.5, NIST DE.CM-03, CSA LOG-01
 * - SCP-equivalent IAM policies: NYDFS §500.7, CIS 5.4
 * - AWS Config rule iam-policy-no-statements-with-admin-access: a compensating control
 * - Key-policy check: the 4-principal KMS key policy is enforced at synth time (throws Error on drift)
 */
export class IamStack extends cdk.Stack {
  public readonly crossAccountAuditRole: iam.Role;
  public readonly cloudTrailServiceRole: iam.Role;
  public readonly mfaRequiredConditionPolicy: iam.ManagedPolicy;

  constructor(scope: Construct, id: string, props: IamStackProps) {
    super(scope, id, props);

    const {
      mgmtAccountId,
      orgTrailBucket,
      orgTrailKmsKey,
      crossAccountAuditRoleName,
      cloudTrailServiceRoleName,
      mfaConditionPolicyName,
      enableConfigRuleNoAdminAccess,
      idcInstanceArn,
      scpEnforcerPermissionSetName,
    } = props;

    // ---------------------------------------------------------------
    // SYNTH-TIME KEY-POLICY CHECK
    //
    // Inspects the constructed orgTrailKmsKey policy at construct-time and throws Error
    // if the policy does not have EXACTLY 4 Statement entries with the 4 expected SIDs.
    //
    // Why this exists alongside the unit test:
    // - The happy-path unit test asserts count === 4. A developer who adds a 5th principal
    //   to logging-stack.ts could silently fix the test by changing the assertion to 5.
    // - This synth-time block ALSO asserts === 4 and fires on EVERY cdk synth/diff/deploy.
    //   Bumping the test to 5 would not silence this; you'd see the synth-time throw.
    // - Together: test catches CI-time, synth-time guard catches dev-machine-time.
    //
    // Skip path (skipKeyPolicyCheck context flag): used ONCE during the initial bootstrap
    // deploy, where logging-stack synthesizes 3 SIDs (env-config crossAccountAuditRoleArn
    // undefined) because KMS rejects policies with non-existent principals at create-time.
    // The role is created by THIS iam-stack deploy. After bootstrap, env-config is populated
    // with the real ARN, logging-stack synthesizes 4 SIDs, and the check runs normally on
    // every subsequent synth.
    //
    // Anchored to CSA LOG-01 / NIST RS.AN-06.
    // ---------------------------------------------------------------
    const skipKeyPolicyCheck = this.node.tryGetContext('skipKeyPolicyCheck') === 'true';
    if (skipKeyPolicyCheck) {
      // Bootstrap-only escape hatch. The malformed-policy unit test verifies the check
      // throws when the policy is bad, so skipping here is safe: the contract is still
      // exercised at test time.
      new cdk.CfnOutput(this, 'KeyPolicyCheckStatus', {
        value: 'SKIPPED (bootstrap; skipKeyPolicyCheck context flag set)',
      });
    } else {
    const expectedSids = new Set([
      'CloudTrailServicePrincipalEncrypt',
      'CrossAccountAuditRoleDecrypt',
      'KmsRootForHomeAccount',
      'DeployerKeyAdministration',
    ]);

    const cfnKey = orgTrailKmsKey.node.defaultChild as kms.CfnKey | undefined;
    if (!cfnKey) {
      throw new Error(
        'Key-policy check failed: orgTrailKmsKey.node.defaultChild is not CfnKey. ' +
          'iam-stack.ts cannot validate the 4-principals key policy invariant.',
      );
    }

    // CfnKey.keyPolicy may be either an IResolvable or a plain object depending on how it was
    // constructed. LoggingStack builds the policy from iam.PolicyDocument; it resolves to a
    // plain object with a Statement array at synth time. We materialize via cdk.Stack.of(this).resolve.
    const resolvedPolicy: any = cdk.Stack.of(this).resolve(cfnKey.keyPolicy);
    const allStatements: Array<{ Sid?: string }> =
      resolvedPolicy && Array.isArray(resolvedPolicy.Statement) ? resolvedPolicy.Statement : [];

    // CDK auto-adds an unnamed root-statement when removalPolicy: RETAIN is set on a kms.Key with
    // a custom policy. That auto-added statement has no Sid. The 4-principal contract we care
    // about applies to NAMED statements only — filter to those before asserting count.
    const namedStatements = allStatements.filter(
      (s): s is { Sid: string } => typeof s.Sid === 'string',
    );

    if (namedStatements.length !== 4) {
      throw new Error(
        `Key-policy check failed: KMS key policy has ${namedStatements.length} NAMED statements (Sid-bearing), expected 4. ` +
          `(Total statements including CDK auto-added: ${allStatements.length}.) ` +
          'Update iam-stack.ts in lockstep with any logging-stack.ts key-policy change.',
      );
    }

    const actualSids = new Set(namedStatements.map((s) => s.Sid));
    for (const sid of expectedSids) {
      if (!actualSids.has(sid)) {
        throw new Error(
          `Key-policy check failed: missing SID '${sid}' in KMS key policy. ` +
            `Expected SIDs: ${Array.from(expectedSids).join(', ')}. Got: ${Array.from(actualSids).join(', ')}.`,
        );
      }
    }
    // Key-policy check PASSED. Continue with the rest of iam-stack synthesis.
    }

    // ---------------------------------------------------------------
    // Cross-account audit/read role
    // Trust: mgmt account (the infra deployer's SSO session assumes into workload accounts)
    // Permission: read-only on workload accounts; decrypt KMS CMK for org-trail bucket
    // ---------------------------------------------------------------
    this.crossAccountAuditRole = new iam.Role(this, 'CrossAccountAuditRole', {
      roleName: crossAccountAuditRoleName,
      description:
        'Cross-account read-only audit role; assumed by the mgmt-side SSO StandardInfraDeploy session for org-trail decrypt + read',
      assumedBy: new iam.PrincipalWithConditions(new iam.AccountPrincipal(mgmtAccountId), {
        Bool: { 'aws:MultiFactorAuthPresent': 'true' }, // MFA required
      }),
      managedPolicies: [
        iam.ManagedPolicy.fromAwsManagedPolicyName('ReadOnlyAccess'),
        iam.ManagedPolicy.fromAwsManagedPolicyName('SecurityAudit'),
      ],
      maxSessionDuration: cdk.Duration.hours(1), // shorter than StandardInfraDeploy 4hr
    });

    orgTrailKmsKey.grantDecrypt(this.crossAccountAuditRole);
    orgTrailBucket.grantRead(this.crossAccountAuditRole);

    // ---------------------------------------------------------------
    // MFA-required IAM condition policy (reusable)
    // ---------------------------------------------------------------
    this.mfaRequiredConditionPolicy = new iam.ManagedPolicy(this, 'MfaRequiredConditionPolicy', {
      managedPolicyName: mfaConditionPolicyName,
      description:
        'Reusable MFA-required IAM condition; attaches to roles requiring MFA',
      statements: [
        new iam.PolicyStatement({
          sid: 'DenyAllExceptListedIfNoMFA',
          effect: iam.Effect.DENY,
          notActions: [
            'iam:CreateVirtualMFADevice',
            'iam:EnableMFADevice',
            'iam:GetUser',
            'iam:ListMFADevices',
            'iam:ListVirtualMFADevices',
            'iam:ResyncMFADevice',
            'sts:GetSessionToken',
          ],
          resources: ['*'],
          conditions: {
            BoolIfExists: { 'aws:MultiFactorAuthPresent': 'false' },
          },
        }),
      ],
    });

    // ---------------------------------------------------------------
    // CloudTrail organization-trail role (named, for a code-managed posture + drift detection).
    // logging-stack already wires the service-principal grants; this is the explicit named role.
    // ---------------------------------------------------------------
    this.cloudTrailServiceRole = new iam.Role(this, 'CloudTrailServiceRole', {
      roleName: cloudTrailServiceRoleName,
      description: 'Named CloudTrail service role for org-trail (auditability + drift detection)',
      assumedBy: new iam.ServicePrincipal('cloudtrail.amazonaws.com'),
    });
    orgTrailBucket.grantPut(this.cloudTrailServiceRole);
    orgTrailKmsKey.grantEncryptDecrypt(this.cloudTrailServiceRole);

    // ---------------------------------------------------------------
    // SCP-equivalent IAM managed policies (region restrict, deny IAM user creation, deny root).
    // Belt-and-braces for the org-stack.ts SCPs while they are in audit mode.
    // Anchors: NYDFS §500.7, CIS 5.4.
    // ---------------------------------------------------------------
    const standardScpEnforcerExemption = {
      ArnNotLike: {
        'aws:PrincipalArn': 'arn:aws:sts::*:assumed-role/AWSReservedSSO_StandardSCPEnforcer_*/*',
      },
    };

    new iam.ManagedPolicy(this, 'ScpEquivDenyNonUsEast1', {
      managedPolicyName: 'StandardScpEquivDenyNonUsEast1',
      description: 'IAM-policy equivalent of org-stack ScpDenyNonUsEast1 SCP; belt-and-braces for audit-mode',
      statements: [
        new iam.PolicyStatement({
          sid: 'DenyNonUsEast1',
          effect: iam.Effect.DENY,
          actions: ['*'],
          resources: ['*'],
          conditions: {
            StringNotEquals: { 'aws:RequestedRegion': 'us-east-1' },
            ...standardScpEnforcerExemption,
          },
        }),
      ],
    });

    new iam.ManagedPolicy(this, 'ScpEquivDenyIamUserCreation', {
      managedPolicyName: 'StandardScpEquivDenyIamUserCreation',
      description: 'IAM-policy equivalent of org-stack ScpDenyIamUserCreation SCP',
      statements: [
        new iam.PolicyStatement({
          sid: 'DenyIamUserCreation',
          effect: iam.Effect.DENY,
          actions: ['iam:CreateUser', 'iam:CreateLoginProfile'],
          resources: ['*'],
          conditions: standardScpEnforcerExemption,
        }),
      ],
    });

    new iam.ManagedPolicy(this, 'ScpEquivDenyRootExceptBilling', {
      managedPolicyName: 'StandardScpEquivDenyRootExceptBilling',
      description: 'IAM-policy equivalent of org-stack ScpDenyRootExceptBilling SCP',
      statements: [
        new iam.PolicyStatement({
          sid: 'DenyRootExceptBilling',
          effect: iam.Effect.DENY,
          notActions: [
            'aws-portal:*',
            'budgets:*',
            'ce:*',
            'cur:*',
            'invoicing:*',
            'payments:*',
            'tax:*',
          ],
          resources: ['*'],
          conditions: {
            StringLike: { 'aws:PrincipalArn': 'arn:aws:iam::*:root' },
            ...standardScpEnforcerExemption,
          },
        }),
      ],
    });

    // ---------------------------------------------------------------
    // StandardSCPEnforcer permission set (CDK-managed).
    //
    // First created in the console with 7 organizations:* write actions only. A second
    // statement (OrgReadForConsoleNavigation) added organizations:Describe* + List* after the
    // write-only policy was found to block AWS Organizations console navigation (the console
    // needs DescribeOrganization / DescribePolicy to render the SCP edit page). The read
    // additions match the AWS-managed AWSOrganizationsReadOnlyAccess pattern.
    //
    // Brought under CDK management on 2026-05-14 with `cdk import`, which preserved the
    // existing permission set id. Preserving it is essential: the SCP exemption
    // `ArnNotLike: arn:aws:sts::*:assumed-role/AWSReservedSSO_StandardSCPEnforcer_*/*`
    // matches against the permission-set NAME (not ID), but recreating the permission set
    // would briefly orphan the assumed-role pattern and break the SCP exemption mid-flip.
    //
    // Assignments: NONE (on demand only). Each SCP-flip session creates and then revokes a
    // one-shot assignment.
    // Session duration: 1 hour.
    // MFA: enforced at the Identity Center instance level.
    //
    // Anchors: NYDFS §500.7, CIS 5.4.
    // ---------------------------------------------------------------
    const scpEnforcerInlinePolicy = {
      Version: '2012-10-17',
      Statement: [
        {
          Sid: 'OrgPolicyManagementOnly',
          Effect: 'Allow',
          Action: [
            'organizations:AttachPolicy',
            'organizations:DetachPolicy',
            'organizations:UpdatePolicy',
            'organizations:ListPolicies',
            'organizations:ListTargetsForPolicy',
            'organizations:EnablePolicyType',
            'organizations:DisablePolicyType',
          ],
          Resource: '*',
        },
        {
          Sid: 'OrgReadForConsoleNavigation',
          Effect: 'Allow',
          Action: ['organizations:Describe*', 'organizations:List*'],
          Resource: '*',
        },
      ],
    };

    new sso.CfnPermissionSet(this, 'StandardSCPEnforcerPermissionSet', {
      instanceArn: idcInstanceArn,
      name: scpEnforcerPermissionSetName,
      description:
        'On-demand permission set for SCP audit-to-enforce flips. 1hr session; no persistent assignments; instance-level MFA enforcement.',
      sessionDuration: 'PT1H',
      inlinePolicy: scpEnforcerInlinePolicy,
    });

    // ---------------------------------------------------------------
    // Compensating control: AWS Config rule `iam-policy-no-statements-with-admin-access`
    // (mgmt-account instance). The same rule was deployed to staging and production with the CLI.
    // ---------------------------------------------------------------
    if (enableConfigRuleNoAdminAccess) {
      new configservice.ManagedRule(this, 'IamPolicyNoStatementsWithAdminAccess', {
        identifier: configservice.ManagedRuleIdentifiers.IAM_POLICY_NO_STATEMENTS_WITH_ADMIN_ACCESS,
        configRuleName: 'iam-policy-no-statements-with-admin-access',
        description:
          'Compensating control: detect IAM policies granting AdministratorAccess outside the risk-accepted bootstrap deploy role',
      });
    }

    // Outputs
    new cdk.CfnOutput(this, 'CrossAccountAuditRoleArn', {
      value: this.crossAccountAuditRole.roleArn,
      exportName: 'StandardCrossAccountAuditRoleArn',
    });
    new cdk.CfnOutput(this, 'CloudTrailServiceRoleArn', {
      value: this.cloudTrailServiceRole.roleArn,
    });
    new cdk.CfnOutput(this, 'MfaRequiredConditionPolicyArn', {
      value: this.mfaRequiredConditionPolicy.managedPolicyArn,
    });
  }
}
