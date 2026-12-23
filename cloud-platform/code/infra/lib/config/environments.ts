// Showcase copy: every account id, org id, connection id, domain and email address in this
// file is a placeholder. The originals were 23 Street's real values.

export interface EnvironmentConfig {
  envName: string;
  account: string;
  region: string;
  aurora: {
    serverless: boolean;
    instanceClass?: string;
    multiAz: boolean;
    minCapacity?: number;
    maxCapacity?: number;
  };
  redis: {
    nodeType: string;
    numCacheNodes: number;
  };
  vpc: {
    cidr: string;
    availabilityZones: string[];
    natGateways: number;
  };
  eks: {
    nodeInstanceType: string;
    nodeCount: number;
    nodeMinCount: number;
    nodeMaxCount: number;
  };
  pipeline: {
    autoDeployOnPush: boolean; // staging deploys on every push; production waits for a manual approval
    githubOwner: string;
    githubRepo: string;
    githubBranch: string;
    connectionId: string;  // UUID of the CodeStar Connections GitHub connection (empty = not yet provisioned)
    notifyEmails: string[]; // production approval notifications (ignored when autoDeployOnPush=true)
  };

  // Org and logging blocks (management account only).
  // `scpDeployMode` is a per-SCP map on purpose: each SCP is flipped from audit to enforce on its
  // own, one at a time, through the StandardSCPEnforcer permission set. A single global flag would
  // force all three to move together, and a later `cdk deploy Standard-mgmt-Org` after a one-SCP
  // flip would revert the other two back to audit.
  org?: {
    mgmtAccountId: string;
    workloadAccountIds: string[]; // [stagingAccountId, productionAccountId]
    orgId: string;                // AWS Organizations org id (o-xxxxxxxxxx); needed for the org-trail bucket policy
    rootId: string;               // AWS Organizations root id (r-xxxx); the parent of OUs created under the root
    scpDeployMode: {
      denyNonUsEast1: 'audit' | 'enforce';
      denyIamUserCreation: 'audit' | 'enforce';
      denyRootExceptBilling: 'audit' | 'enforce';
    };
  };

  // CloudTrail organization trail with 7-year Object Lock retention.
  logging?: {
    orgTrailBucketName: string;                  // pattern: standard-cloudtrail-orgtrail-<account-id>-<region>
    orgTrailRetentionDays: number;               // 2555 (7 years)
    orgTrailGlacierTransitionDays: number;       // 91
    orgTrailKmsKeyAlias: string;                 // alias/standard/orgtrail/cmk
    // Cross-account audit role ARN. The first logging deploy ran with this undefined, because
    // KMS rejects a key policy that names a principal that doesn't exist yet. Before the IAM
    // stack deploy, it is set to the role's predictable ARN, so the logging stack synthesizes
    // the full 4-statement key policy and the IAM stack's key-policy check passes at synth time.
    // The live key policy catches up when the logging stack is redeployed after the IAM stack
    // has created the role.
    crossAccountAuditRoleArn?: string;
  };

  // IAM resources managed in code (management account only).
  iam?: {
    crossAccountAuditRoleName: string;     // 'StandardCrossAccountAuditRole'
    cloudTrailServiceRoleName: string;     // 'StandardCloudTrailServiceRole'
    mfaConditionPolicyName: string;        // 'StandardMfaRequiredCondition'
    enableConfigRuleNoAdminAccess: boolean; // AWS Config rule that flags admin-access IAM policies
    // IAM Identity Center instance ARN and the StandardSCPEnforcer permission set name. The
    // permission set was first created in the console, then brought under CDK management with
    // `cdk import`, which kept its physical id so the SCP exemption pattern stayed intact.
    idcInstanceArn: string;
    scpEnforcerPermissionSetName: string;  // 'StandardSCPEnforcer'
  };

  // The Standard Card marketing website on AWS (production only). The email DNS records copy
  // the previous DNS host's configuration one for one, except for an SPF fix (it pointed at the
  // old host's mail servers although MX routed to Microsoft 365) and new DKIM CNAMEs (DKIM
  // signing had never been turned on).
  website?: {
    domainName: string;
    /** Path to the Vite build output, relative to the folder above infra/. Resolved to absolute in bin/infra.ts. */
    websiteDistPathRelative: string;
    emailRecords: {
      mxTarget: string;
      mxPriority: number;
      m365VerificationTxt: string;
      m365TenantTxt: string;
      spfTxt: string;
      dmarcTxt: string;
      dkimSelector1Target: string;
      dkimSelector2Target: string;
      autodiscoverTarget?: string;
      /**
       * Microsoft Teams / Skype federation discovery SRV record at
       * `_sip._tls.<domain>`. Required for any tenant using Teams external
       * federation. Auto-provisioned by Microsoft for most M365 tenants.
       */
      teamsSipFederation?: {
        priority: number;
        weight: number;
        port: number;
        target: string;
      };
    };
  };
}

// AWS account ids. Placeholders in this copy: 111111111111 (management), 222222222222 (staging)
// and 333333333333 (production). They are defaults so `cdk synth` works with no AWS credentials
// and no `.env`; a real deploy overrides them with CDK_MGMT_ACCOUNT, CDK_STAGING_ACCOUNT and
// CDK_PROD_ACCOUNT.
const MGMT_ACCOUNT_ID = process.env.CDK_MGMT_ACCOUNT || '111111111111';
const STAGING_ACCOUNT_ID = process.env.CDK_STAGING_ACCOUNT || '222222222222';
const PROD_ACCOUNT_ID = process.env.CDK_PROD_ACCOUNT || '333333333333';

export function getConfig(env: string): EnvironmentConfig {
  const configs: Record<string, EnvironmentConfig> = {
    staging: {
      envName: 'staging',
      account: STAGING_ACCOUNT_ID,
      region: 'us-east-1',
      // Tier 1a: the low-cost MVP sizing adopted on 2026-05-19, when the workload stacks were
      // torn down to cut spend. The upgrade ladder (Tier 2 for beta, Tier 3 for launch) is noted
      // next to each value.
      aurora: {
        serverless: true,
        multiAz: false,
        minCapacity: 0.5,
        maxCapacity: 2,   // was 4; Tier 2 upgrade: 4
      },
      redis: {
        nodeType: 'cache.t3.micro',
        numCacheNodes: 1,
      },
      vpc: {
        cidr: '10.0.0.0/16',
        availabilityZones: ['us-east-1a', 'us-east-1b', 'us-east-1c'],
        natGateways: 1,
      },
      eks: {
        // Tier 1a: 1× t3.medium. The earlier baseline was 3× m5.large
        // (~$210/mo), sized for a production launch rather than MVP development.
        // Tier 2 upgrade (Beta): 2× t3.medium, max=4.
        // Tier 3 upgrade (Launch): 3× m5.large, max=6.
        nodeInstanceType: 't3.medium',
        nodeCount: 1,
        nodeMinCount: 1,
        nodeMaxCount: 2,
      },
      pipeline: {
        autoDeployOnPush: true,
        githubOwner: 'your-github-org',
        githubRepo: 'your-repo',
        githubBranch: 'main',
        connectionId: '00000000-0000-0000-0000-000000000001',
        notifyEmails: [],     // unused in staging (autoDeployOnPush=true)
      },
    },
    production: {
      envName: 'production',
      account: PROD_ACCOUNT_ID,
      region: 'us-east-1',
      // Tier 1a (see staging). The earlier production config was Tier 3 (provisioned r5.large
      // multi-AZ, cache.r5.large, 3× m5.large EKS nodes, 2 NAT Gateways): about $919 a month
      // with zero traffic. The Tier 1a target is about $180-235 a month while running.
      aurora: {
        serverless: true,        // was: false (provisioned r5.large)
        multiAz: false,          // was: true (writer + reader multi-AZ)
        minCapacity: 0.5,
        maxCapacity: 2,
        // Tier 2 upgrade (Beta, ~$300-500/mo): max=4 ACU
        // Tier 3 upgrade (Launch, ~$800-1000/mo): switch to provisioned r5.large multi-AZ
      },
      redis: {
        // Tier 1a: cache.t3.micro. Earlier baseline: cache.r5.large (~$140/mo).
        // Tier 2 upgrade: cache.t3.small + replication group (HA)
        // Tier 3 upgrade: cache.r5.large with replication
        nodeType: 'cache.t3.micro',
        numCacheNodes: 1,
      },
      vpc: {
        cidr: '10.0.0.0/16',
        availabilityZones: ['us-east-1a', 'us-east-1b', 'us-east-1c'],
        // Tier 1a: 1 NAT. Earlier baseline: 2 NAT Gateways (multi-AZ HA, ~$65/mo).
        // Tier 3 upgrade (Launch): 2 NAT Gateways for multi-AZ outbound HA.
        natGateways: 1,
      },
      eks: {
        // Tier 1a: 1× t3.medium. Earlier baseline: 3× m5.large (~$210/mo).
        // Tier 2 upgrade: 2× t3.medium, max=4
        // Tier 3 upgrade: 3× m5.large, max=6
        nodeInstanceType: 't3.medium',
        nodeCount: 1,
        nodeMinCount: 1,
        nodeMaxCount: 2,
      },
      pipeline: {
        autoDeployOnPush: false,
        githubOwner: 'your-github-org',
        githubRepo: 'your-repo',
        githubBranch: 'main',
        connectionId: '00000000-0000-0000-0000-000000000002',
        notifyEmails: ['approvals@example.com'],
      },
      // Marketing website. Placeholder domain and email-record values in this copy; the
      // vendor hostnames (Microsoft 365, Teams) are the standard ones every tenant uses.
      // MX priority 0 is the M365 default.
      website: {
        domainName: 'example.com',
        websiteDistPathRelative: '../../marketing-website/code/dist',
        emailRecords: {
          mxTarget: 'example-com.mail.protection.outlook.com',
          mxPriority: 0,
          m365VerificationTxt: 'MS=ms00000000',
          m365TenantTxt: 'EXAMPLETENANT.onmicrosoft.com',
          // SPF fixed from the previous host's default (`include:` its own mail servers),
          // which was wrong for an M365 setup and only masked by DMARC's DKIM-alignment
          // fallback once DKIM was in place.
          spfTxt: 'v=spf1 include:spf.protection.outlook.com -all',
          // DMARC copied as it was. Moving the aggregate-report (rua) address to a mailbox
          // the company controls was left as a post-migration task.
          dmarcTxt: 'v=DMARC1; p=reject; rua=mailto:dmarc-reports@example.com; adkim=r; aspf=r;',
          // DKIM CNAMEs in Microsoft's rotation-v1 format. Note the `.microsoft` TLD
          // (Microsoft owns it; there is no `.com` suffix).
          dkimSelector1Target: 'selector1-example-com._domainkey.EXAMPLETENANT.r-v1.dkim.mail.microsoft',
          dkimSelector2Target: 'selector2-example-com._domainkey.EXAMPLETENANT.r-v1.dkim.mail.microsoft',
          // Autodiscover: Outlook desktop and mobile clients query this CNAME to
          // configure themselves when a user adds a company mailbox.
          autodiscoverTarget: 'autodiscover.outlook.com',
          // Microsoft Teams SIP federation discovery. The company used Teams, so this
          // record carries external federation (calls and chats with other tenants).
          teamsSipFederation: {
            priority: 100,
            weight: 1,
            port: 443,
            target: 'sipdir.online.lync.com',
          },
        },
      },
    },
    mgmt: {
      envName: 'mgmt',
      account: MGMT_ACCOUNT_ID,
      region: 'us-east-1',
      // mgmt does NOT deploy the application stacks; the aurora/redis/vpc/eks/pipeline
      // blocks are here only to satisfy the EnvironmentConfig interface and are not read by
      // OrgStack, LoggingStack or IamStack. bin/infra.ts skips the application stacks when
      // envName === 'mgmt'.
      aurora: { serverless: true, multiAz: false, minCapacity: 0.5, maxCapacity: 1 },
      redis: { nodeType: 'cache.t3.micro', numCacheNodes: 1 },
      vpc: {
        cidr: '10.255.0.0/16', // distinct from workload CIDRs; reserved but unused at MVP
        availabilityZones: ['us-east-1a', 'us-east-1b', 'us-east-1c'],
        natGateways: 0,
      },
      eks: { nodeInstanceType: 'm5.large', nodeCount: 0, nodeMinCount: 0, nodeMaxCount: 0 },
      pipeline: {
        autoDeployOnPush: false,
        githubOwner: 'your-github-org',
        githubRepo: 'your-repo',
        githubBranch: 'main',
        connectionId: '',
        notifyEmails: [],
      },
      // All three SCPs started in 'audit' and were flipped to 'enforce' one at a time.
      org: {
        mgmtAccountId: MGMT_ACCOUNT_ID,
        workloadAccountIds: [STAGING_ACCOUNT_ID, PROD_ACCOUNT_ID].filter(Boolean),
        orgId: 'o-exampleorg',  // AWS Organizations org id (placeholder)
        rootId: 'r-exmp',       // AWS Organizations root id (placeholder); parent of the Tools OU
        scpDeployMode: {
          denyNonUsEast1: 'enforce',
          denyIamUserCreation: 'enforce',
          denyRootExceptBilling: 'enforce',
        },
      },
      logging: {
        orgTrailBucketName: `standard-cloudtrail-orgtrail-${MGMT_ACCOUNT_ID}-us-east-1`,
        orgTrailRetentionDays: 2555,          // 7 years
        orgTrailGlacierTransitionDays: 91,
        orgTrailKmsKeyAlias: 'alias/standard/orgtrail/cmk',
        // Set once the IAM stack had created StandardCrossAccountAuditRole. From then on the
        // logging stack synthesizes the 4-statement key policy and the IAM stack's key-policy
        // check runs on every synth (no skipKeyPolicyCheck flag needed).
        crossAccountAuditRoleArn: `arn:aws:iam::${MGMT_ACCOUNT_ID}:role/StandardCrossAccountAuditRole`,
      },
      iam: {
        crossAccountAuditRoleName: 'StandardCrossAccountAuditRole',
        cloudTrailServiceRoleName: 'StandardCloudTrailServiceRole',
        mfaConditionPolicyName: 'StandardMfaRequiredCondition',
        enableConfigRuleNoAdminAccess: true,
        idcInstanceArn: 'arn:aws:sso:::instance/ssoins-0000000000000000',
        scpEnforcerPermissionSetName: 'StandardSCPEnforcer',
      },
    },
  };

  const config = configs[env];
  if (!config) throw new Error(`Unknown environment: ${env}. Use 'staging', 'production', or 'mgmt'.`);
  return config;
}

// Convenience accessor. OrgStack and LoggingStack deploy only to the management account for now.
// The plan was to move logging to a dedicated Log Archive account once there were more than three
// accounts or the Standard Card launched.
export function getMgmtConfig(): EnvironmentConfig {
  return getConfig('mgmt');
}
