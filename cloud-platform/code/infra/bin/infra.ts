#!/usr/bin/env node
import 'source-map-support/register';
import * as path from 'path';
import * as cdk from 'aws-cdk-lib';
import { getConfig } from '../lib/config/environments';
import { VpcStack } from '../lib/stacks/vpc-stack';
import { SecurityStack } from '../lib/stacks/security-stack';
import { DatabaseStack } from '../lib/stacks/database-stack';
import { MonitoringStack } from '../lib/stacks/monitoring-stack';
import { EksStack } from '../lib/stacks/eks-stack';
import { PipelineStack } from '../lib/stacks/pipeline-stack';
import { OrgStack } from '../lib/stacks/org-stack';
import { LoggingStack } from '../lib/stacks/logging-stack';
import { IamStack } from '../lib/stacks/iam-stack';
import { WebsiteStack } from '../lib/stacks/website-stack';

const app = new cdk.App();
const envName = app.node.tryGetContext('env') || 'staging';
const config = getConfig(envName);

const envProps = {
  env: {
    account: config.account || undefined,
    region: config.region || undefined,
  },
};

// The mgmt environment composes ONLY the Org, Logging and IAM stacks. The application stacks
// (Vpc/Security/Database/Monitoring/Eks/Pipeline) deploy to staging and production.
if (config.envName === 'mgmt') {
  if (!config.org || !config.logging || !config.iam) {
    throw new Error(
      'mgmt env-config missing org, logging, or iam block; populate environments.ts before deploying Standard-mgmt-{Org,Logging,Iam}',
    );
  }

  new OrgStack(app, 'Standard-mgmt-Org', {
    ...envProps,
    mgmtAccountId: config.org.mgmtAccountId,
    workloadAccountIds: config.org.workloadAccountIds,
    rootId: config.org.rootId,
    scpDeployMode: config.org.scpDeployMode,
  });

  const loggingStack = new LoggingStack(app, 'Standard-mgmt-Logging', {
    ...envProps,
    mgmtAccountId: config.org.mgmtAccountId,
    orgId: config.org.orgId,
    orgTrailBucketName: config.logging.orgTrailBucketName,
    orgTrailRetentionDays: config.logging.orgTrailRetentionDays,
    orgTrailGlacierTransitionDays: config.logging.orgTrailGlacierTransitionDays,
    orgTrailKmsKeyAlias: config.logging.orgTrailKmsKeyAlias,
    crossAccountAuditRoleArn: config.logging.crossAccountAuditRoleArn,
    deployerRoleArn: `arn:aws:iam::${config.org.mgmtAccountId}:role/cdk-hnb659fds-deploy-role-${config.org.mgmtAccountId}-us-east-1`,
  });

  const iamStack = new IamStack(app, 'Standard-mgmt-Iam', {
    ...envProps,
    mgmtAccountId: config.org.mgmtAccountId,
    workloadAccountIds: config.org.workloadAccountIds,
    orgTrailBucket: loggingStack.orgTrailBucket,
    orgTrailKmsKey: loggingStack.orgTrailKmsKey,
    crossAccountAuditRoleName: config.iam.crossAccountAuditRoleName,
    cloudTrailServiceRoleName: config.iam.cloudTrailServiceRoleName,
    mfaConditionPolicyName: config.iam.mfaConditionPolicyName,
    enableConfigRuleNoAdminAccess: config.iam.enableConfigRuleNoAdminAccess,
    idcInstanceArn: config.iam.idcInstanceArn,
    scpEnforcerPermissionSetName: config.iam.scpEnforcerPermissionSetName,
  });
  iamStack.addStackDependency(loggingStack); // the key-policy check inspects loggingStack.orgTrailKmsKey
} else {
  const vpcStack = new VpcStack(app, `Standard-${config.envName}-Vpc`, {
    ...envProps,
    config,
  });

  const securityStack = new SecurityStack(app, `Standard-${config.envName}-Security`, {
    ...envProps,
    config,
  });

  const databaseStack = new DatabaseStack(app, `Standard-${config.envName}-Database`, {
    ...envProps,
    config,
    vpc: vpcStack.vpc,
    encryptionKey: securityStack.encryptionKey,
  });
  databaseStack.addStackDependency(vpcStack);
  databaseStack.addStackDependency(securityStack);

  new MonitoringStack(app, `Standard-${config.envName}-Monitoring`, {
    ...envProps,
    config,
  });

  const eksStack = new EksStack(app, `Standard-${config.envName}-Eks`, {
    ...envProps,
    config,
    vpc: vpcStack.vpc,
    secretsEncryptionKey: securityStack.encryptionKey,
  });
  eksStack.addStackDependency(vpcStack);
  eksStack.addStackDependency(securityStack);

  const pipelineStack = new PipelineStack(app, `Standard-${config.envName}-Pipeline`, {
    ...envProps,
    config,
    ecrRepository: eksStack.repository,
  });
  pipelineStack.addStackDependency(eksStack);

  // Standard Card marketing website (production only).
  // No dependency on application stacks; standalone CloudFront + S3 +
  // Route 53 + ACM. Deploys with: cdk deploy Standard-Website-Production
  // --context env=production. The websiteDistPath is resolved from the
  // config-relative path so the CDK app can be invoked from any CWD.
  if (config.envName === 'production' && config.website) {
    new WebsiteStack(app, 'Standard-Website-Production', {
      ...envProps,
      domainName: config.website.domainName,
      websiteDistPath: path.resolve(__dirname, '..', '..', config.website.websiteDistPathRelative),
      emailRecords: config.website.emailRecords,
    });
  }
}

// Tags applied to all resources.
// Suppressed during `cdk import` runs (set context: -c skipTags=true) because CloudFormation
// rejects Tags + RoleArn modifications inside import change sets. After import succeeds,
// a follow-up `cdk deploy` re-applies the tags to the imported resources.
if (app.node.tryGetContext('skipTags') !== 'true') {
  cdk.Tags.of(app).add('Project', 'Standard');
  cdk.Tags.of(app).add('Environment', config.envName);
  cdk.Tags.of(app).add('ManagedBy', 'CDK');
}
