import * as cdk from 'aws-cdk-lib';
import * as cloudtrail from 'aws-cdk-lib/aws-cloudtrail';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as kms from 'aws-cdk-lib/aws-kms';
import * as s3 from 'aws-cdk-lib/aws-s3';
import * as sns from 'aws-cdk-lib/aws-sns';
import { Construct } from 'constructs';

export interface LoggingStackProps extends cdk.StackProps {
  mgmtAccountId: string;
  orgId: string;                               // AWS Organizations org ID — required for org-trail bucket policy
  orgTrailBucketName: string;
  orgTrailRetentionDays: number;               // 2555 (7 years)
  orgTrailGlacierTransitionDays: number;       // 91
  orgTrailKmsKeyAlias: string;
  // The IAM stack creates the cross-account audit role, and its ARN is then set in
  // environments.ts. While it is undefined (the first deploy), the matching KMS and bucket
  // policy statements are skipped: KMS rejects key policies with non-existent principals at
  // create time, so a placeholder can't survive a deploy. Once the real ARN is set, a
  // LoggingStack redeploy restores the full 4-statement key policy (which the IAM stack's
  // key-policy check and its unit tests lock in).
  crossAccountAuditRoleArn?: string;
  deployerRoleArn: string;                     // bootstrap deploy role (ongoing key admin)
}

/**
 * Organization-wide CloudTrail audit logging.
 *
 * MVP scope:
 * - Trail type: organization trail
 * - Multi-region: enabled
 * - Management events: read + write
 * - Data events: NOT enabled at MVP (forward trigger: Standard Card launch / PCI-DSS Req 10.2.1.1)
 * - Insights events: NOT enabled at MVP (forward trigger: production scale)
 * - Log file validation: enabled (NIST RS.AN-06)
 * - SNS notification: enabled
 * - CloudWatch Logs integration: NOT enabled at MVP (forward trigger: SOC 2 Type 2)
 *
 * Bucket:
 * - Name scoped by account and region (standard-cloudtrail-orgtrail-<account-id>-<region>)
 * - Object Lock Compliance mode 7-year retention (validated before the first deploy)
 * - Versioning enabled (required for Object Lock)
 * - MFA Delete enabled (applied out-of-band post-deploy; CloudFormation doesn't model it)
 * - Block Public Access at account+bucket level
 * - Lifecycle: Standard → Day 91+ Glacier Deep Archive → 2,555-day expiration
 *
 * KMS CMK key policy decrypt grants (a 4-principal contract, checked by the IAM stack at synth):
 * 1. CloudTrail service principal (write side; required for trail delivery)
 * 2. Cross-account audit role from mgmt, created by the IAM stack and passed in through the
 *    crossAccountAuditRoleArn prop. Skipped on the first deploy (KMS rejects key policies
 *    referencing non-existent principals at create-time).
 * 3. KMS root for home account (mgmt)
 * 4. Deployer role (ongoing administration)
 */
export class LoggingStack extends cdk.Stack {
  public readonly orgTrailBucket: s3.Bucket;
  public readonly orgTrailKmsKey: kms.Key;
  public readonly orgTrailSnsTopic: sns.Topic;

  constructor(scope: Construct, id: string, props: LoggingStackProps) {
    super(scope, id, props);

    const {
      mgmtAccountId,
      orgId,
      orgTrailBucketName,
      orgTrailRetentionDays,
      orgTrailGlacierTransitionDays,
      orgTrailKmsKeyAlias,
      crossAccountAuditRoleArn,
      deployerRoleArn,
    } = props;

    // KMS CMK for org-trail encryption (annual rotation; 4-principal key policy).
    this.orgTrailKmsKey = new kms.Key(this, 'OrgTrailCmk', {
      alias: orgTrailKmsKeyAlias,
      description:
        'KMS CMK for CloudTrail org-trail encryption; annual rotation; 4-principal decrypt policy',
      enableKeyRotation: true,
      removalPolicy: cdk.RemovalPolicy.RETAIN, // never destroy audit-substrate key
      policy: new iam.PolicyDocument({
        statements: [
          // Principal 1: CloudTrail service principal (write side).
          new iam.PolicyStatement({
            sid: 'CloudTrailServicePrincipalEncrypt',
            effect: iam.Effect.ALLOW,
            principals: [new iam.ServicePrincipal('cloudtrail.amazonaws.com')],
            actions: ['kms:GenerateDataKey*', 'kms:Decrypt'],
            resources: ['*'],
            conditions: {
              StringEquals: { 'aws:SourceAccount': mgmtAccountId },
            },
          }),
          // Principal 2: Cross-account audit role, included only when crossAccountAuditRoleArn is
          // set. KMS rejects key policies referencing non-existent principals at create-time, so
          // this statement is added by the LoggingStack redeploy that follows the IAM stack's
          // first deploy. The key-policy unit test checks it is present.
          ...(crossAccountAuditRoleArn
            ? [
                new iam.PolicyStatement({
                  sid: 'CrossAccountAuditRoleDecrypt',
                  effect: iam.Effect.ALLOW,
                  principals: [new iam.ArnPrincipal(crossAccountAuditRoleArn)],
                  actions: ['kms:Decrypt'],
                  resources: ['*'],
                }),
              ]
            : []),
          // Principal 3: KMS root for home account.
          new iam.PolicyStatement({
            sid: 'KmsRootForHomeAccount',
            effect: iam.Effect.ALLOW,
            principals: [new iam.AccountPrincipal(mgmtAccountId)],
            actions: ['kms:*'],
            resources: ['*'],
          }),
          // Principal 4: Deployer role (ongoing administration during cdk deploys).
          new iam.PolicyStatement({
            sid: 'DeployerKeyAdministration',
            effect: iam.Effect.ALLOW,
            principals: [new iam.ArnPrincipal(deployerRoleArn)],
            actions: ['kms:DescribeKey', 'kms:GetKeyPolicy', 'kms:PutKeyPolicy'],
            resources: ['*'],
          }),
        ],
      }),
    });

    // SNS topic for trail notifications.
    this.orgTrailSnsTopic = new sns.Topic(this, 'OrgTrailNotifications', {
      topicName: 'standard-orgtrail-notifications',
      masterKey: this.orgTrailKmsKey,
    });

    // S3 bucket: Object Lock, versioning, KMS encryption, no public access, then Glacier Deep Archive.
    this.orgTrailBucket = new s3.Bucket(this, 'OrgTrailBucket', {
      bucketName: orgTrailBucketName,
      objectLockEnabled: true,
      objectLockDefaultRetention: s3.ObjectLockRetention.compliance(
        cdk.Duration.days(orgTrailRetentionDays),
      ),
      versioned: true,
      encryption: s3.BucketEncryption.KMS,
      encryptionKey: this.orgTrailKmsKey,
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      enforceSSL: true,
      removalPolicy: cdk.RemovalPolicy.RETAIN,
      lifecycleRules: [
        {
          id: 'StandardToGlacierDeepArchive',
          enabled: true,
          transitions: [
            {
              storageClass: s3.StorageClass.DEEP_ARCHIVE,
              transitionAfter: cdk.Duration.days(orgTrailGlacierTransitionDays),
            },
          ],
          expiration: cdk.Duration.days(orgTrailRetentionDays),
        },
      ],
    });

    // CloudTrail org-write bucket policy is auto-attached by the cloudtrail.Trail construct
    // when orgId is passed (see Trail constructor below). Per CDK 2.174+ feature flag
    // @aws-cdk/aws-cloudtrail:missingOrgIdForOrganizationTrail.
    // Cross-account audit role read access: only added once the role exists.
    // Same constraint as KMS key policy: S3 bucket policy validates principals at attach time.
    if (crossAccountAuditRoleArn) {
      this.orgTrailBucket.addToResourcePolicy(
        new iam.PolicyStatement({
          sid: 'AllowCrossAccountAuditRoleRead',
          effect: iam.Effect.ALLOW,
          principals: [new iam.ArnPrincipal(crossAccountAuditRoleArn)],
          actions: ['s3:GetObject', 's3:ListBucket'],
          resources: [this.orgTrailBucket.bucketArn, `${this.orgTrailBucket.bucketArn}/*`],
        }),
      );
    }

    // CloudTrail organization trail.
    // orgId is passed so the construct auto-attaches the AllowCloudTrailOrgWrite bucket policy
    // statement scoped to /AWSLogs/<orgId>/* (CDK 2.174+).
    new cloudtrail.Trail(this, 'OrgTrail', {
      trailName: 'standard-orgtrail',
      isOrganizationTrail: true,
      orgId,
      isMultiRegionTrail: true,
      includeGlobalServiceEvents: true,
      managementEvents: cloudtrail.ReadWriteType.ALL,
      enableFileValidation: true,
      bucket: this.orgTrailBucket,
      encryptionKey: this.orgTrailKmsKey,
      snsTopic: this.orgTrailSnsTopic,
      // Data events / Insights events / CloudWatch Logs integration deferred (MVP scope).
    });

    // MFA Delete is not modelable via CloudFormation; it is applied after the deploy with:
    //   aws s3api put-bucket-versioning --bucket <name> --versioning-configuration Status=Enabled,MFADelete=Enabled \
    //     --mfa "<mfa-serial> <mfa-token>" --profile <root-mgmt-profile>

    new cdk.CfnOutput(this, 'OrgTrailBucketName', { value: this.orgTrailBucket.bucketName });
    new cdk.CfnOutput(this, 'OrgTrailKmsKeyArn', { value: this.orgTrailKmsKey.keyArn });
    new cdk.CfnOutput(this, 'OrgTrailSnsTopicArn', { value: this.orgTrailSnsTopic.topicArn });
  }
}
