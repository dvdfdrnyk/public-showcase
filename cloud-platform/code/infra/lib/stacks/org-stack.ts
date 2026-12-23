import * as cdk from 'aws-cdk-lib';
import * as organizations from 'aws-cdk-lib/aws-organizations';
import { Construct } from 'constructs';

export interface OrgStackProps extends cdk.StackProps {
  mgmtAccountId: string;
  workloadAccountIds: string[];
  // AWS Organizations root ID (r-xxxx); parentId for OUs created directly under root.
  // The Tools OU sits under the root; the existing workload accounts stay at the root
  // (they were not migrated into OUs).
  rootId: string;
  // Per-SCP map. All 3 were first deployed in 'audit', then flipped to 'enforce' one at a time
  // through the StandardSCPEnforcer permission set. A single global flag would revert two SCPs
  // back to audit each time `cdk deploy Standard-mgmt-Org` runs after a single-SCP flip, so the
  // per-SCP shape is structurally required.
  scpDeployMode: {
    denyNonUsEast1: 'audit' | 'enforce';
    denyIamUserCreation: 'audit' | 'enforce';
    denyRootExceptBilling: 'audit' | 'enforce';
  };
}

/**
 * Service control policies for the workload accounts. Each SCP starts in AUDIT mode and is
 * flipped to ENFORCE on its own through the StandardSCPEnforcer permission set (assume, modify,
 * revoke).
 *
 * Each SCP includes the StandardSCPEnforcer exemption clause to prevent self-lockout when SCPs
 * are flipped to enforce.
 *
 * Anchors: NYDFS §500.7, CIS 5.4 (separation of duties).
 */
export class OrgStack extends cdk.Stack {
  constructor(scope: Construct, id: string, props: OrgStackProps) {
    super(scope, id, props);

    const { workloadAccountIds, rootId, scpDeployMode } = props;

    // Tools OU under the org root, for internal tools.
    // The first OU in the org; existing accounts (mgmt/staging/production) stay parented
    // to the root. The account for the team-sync internal tool moves into this OU after
    // creation. Existing SCPs continue to target workload accounts directly (SCPs were not
    // moved to OUs).
    const toolsOU = new organizations.CfnOrganizationalUnit(this, 'ToolsOU', {
      name: 'Tools',
      parentId: rootId,
    });

    // SCP exemption pattern, shared across all 3 SCPs.
    // ArnNotLike matches the StandardSCPEnforcer permission-set assumed-role ARN, exempting
    // the bearer from the deny effect even when the SCP is flipped to enforce. This is what
    // makes the per-SCP flip procedure (assume → modify → revoke) safe.
    const standardScpEnforcerExemption = {
      ArnNotLike: {
        'aws:PrincipalArn': 'arn:aws:sts::*:assumed-role/AWSReservedSSO_StandardSCPEnforcer_*/*',
      },
    };

    // SCP 1: Deny use of regions outside us-east-1.
    // Audit mode (Effect: Allow) is a no-op; enforce mode (Effect: Deny) blocks non-us-east-1 actions.
    new organizations.CfnPolicy(this, 'ScpDenyNonUsEast1', {
      name: 'StandardDenyNonUsEast1',
      description:
        'SCP: deny use of regions outside us-east-1; audit mode first, then flipped to enforce',
      type: 'SERVICE_CONTROL_POLICY',
      content: {
        Version: '2012-10-17',
        Statement: [
          {
            Sid: 'DenyNonUsEast1',
            Effect: scpDeployMode.denyNonUsEast1 === 'enforce' ? 'Deny' : 'Allow',
            Action: '*',
            Resource: '*',
            Condition: {
              StringNotEquals: { 'aws:RequestedRegion': 'us-east-1' },
              ...standardScpEnforcerExemption,
            },
          },
        ],
      },
      targetIds: workloadAccountIds,
    });

    // SCP 2: Deny IAM user creation in workload accounts (forces IdC-only access).
    // Anchors: CIS 5.1, NIST ID.AM-01.
    new organizations.CfnPolicy(this, 'ScpDenyIamUserCreation', {
      name: 'StandardDenyIamUserCreationInWorkloads',
      description: 'SCP: deny IAM user creation in workload accounts; audit mode first, then flipped to enforce',
      type: 'SERVICE_CONTROL_POLICY',
      content: {
        Version: '2012-10-17',
        Statement: [
          {
            Sid: 'DenyIamUserCreation',
            Effect: scpDeployMode.denyIamUserCreation === 'enforce' ? 'Deny' : 'Allow',
            Action: ['iam:CreateUser', 'iam:CreateLoginProfile'],
            Resource: '*',
            Condition: standardScpEnforcerExemption,
          },
        ],
      },
      targetIds: workloadAccountIds,
    });

    // SCP 3: Deny root user actions except billing.
    // Anchors: NYDFS §500.7, CIS 5.4.
    new organizations.CfnPolicy(this, 'ScpDenyRootExceptBilling', {
      name: 'StandardDenyRootExceptBilling',
      description:
        'SCP: deny root user actions except billing in workload accounts; audit mode first, then flipped to enforce',
      type: 'SERVICE_CONTROL_POLICY',
      content: {
        Version: '2012-10-17',
        Statement: [
          {
            Sid: 'DenyRootExceptBilling',
            Effect: scpDeployMode.denyRootExceptBilling === 'enforce' ? 'Deny' : 'Allow',
            NotAction: [
              'aws-portal:*',
              'budgets:*',
              'ce:*',
              'cur:*',
              'invoicing:*',
              'payments:*',
              'tax:*',
            ],
            Resource: '*',
            Condition: {
              StringLike: { 'aws:PrincipalArn': 'arn:aws:iam::*:root' },
              ...standardScpEnforcerExemption,
            },
          },
        ],
      },
      targetIds: workloadAccountIds,
    });

    new cdk.CfnOutput(this, 'ScpCount', { value: '3' });
    new cdk.CfnOutput(this, 'ScpDeployModeDenyNonUsEast1', { value: scpDeployMode.denyNonUsEast1 });
    new cdk.CfnOutput(this, 'ScpDeployModeDenyIamUserCreation', {
      value: scpDeployMode.denyIamUserCreation,
    });
    new cdk.CfnOutput(this, 'ScpDeployModeDenyRootExceptBilling', {
      value: scpDeployMode.denyRootExceptBilling,
    });

    // Expose the Tools OU ID for downstream stacks and the team-sync infrastructure (which
    // moves the team-sync account into this OU); a later SCP-to-OU migration would also
    // use this ID.
    new cdk.CfnOutput(this, 'ToolsOUId', { value: toolsOU.attrId });
  }
}
