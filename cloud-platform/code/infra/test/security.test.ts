/**
 * Security hardening: each test locks in one control from the Security model in
 * PROJECT-DETAILS.md, so a later change that weakens it fails here.
 */
import * as cdk from 'aws-cdk-lib';
import { Match, Template } from 'aws-cdk-lib/assertions';
import * as ecr from 'aws-cdk-lib/aws-ecr';
import { VpcStack } from '../lib/stacks/vpc-stack';
import { SecurityStack } from '../lib/stacks/security-stack';
import { DatabaseStack } from '../lib/stacks/database-stack';
import { EksStack } from '../lib/stacks/eks-stack';
import { PipelineStack } from '../lib/stacks/pipeline-stack';
import { getConfig } from '../lib/config/environments';

const ENV = { env: { account: '123456789012', region: 'us-east-1' } };

function buildDatabase(envName: 'staging' | 'production') {
  const config = getConfig(envName);
  const app = new cdk.App();
  const vpcStack = new VpcStack(app, 'Vpc', { ...ENV, config });
  const securityStack = new SecurityStack(app, 'Security', { ...ENV, config });
  const db = new DatabaseStack(app, 'Database', {
    ...ENV,
    config,
    vpc: vpcStack.vpc,
    encryptionKey: securityStack.encryptionKey,
  });
  const appCidrs = vpcStack.vpc.privateSubnets.map((s) => s.ipv4CidrBlock);
  return { template: Template.fromStack(db), appCidrs, vpcCidr: config.vpc.cidr };
}

describe('Security hardening', () => {
  test('VPC strips the default security group of its rules', () => {
    const app = new cdk.App();
    const stack = new VpcStack(app, 'Vpc', { ...ENV, config: getConfig('staging') });
    Template.fromStack(stack).resourceCountIs('Custom::VpcRestrictDefaultSG', 1);
  });

  test('database and Redis accept traffic only from the private-app subnets', () => {
    const { template, appCidrs, vpcCidr } = buildDatabase('staging');
    const groups = template.findResources('AWS::EC2::SecurityGroup');
    const sources = Object.values(groups).flatMap((g: any) =>
      (g.Properties.SecurityGroupIngress ?? []).map((i: any) => `${i.CidrIp}:${i.FromPort}`),
    );
    expect(appCidrs).toHaveLength(3);
    expect(sources.sort()).toEqual(
      [...appCidrs.map((c) => `${c}:5432`), ...appCidrs.map((c) => `${c}:6379`)].sort(),
    );
    expect(sources.some((s) => s.startsWith(`${vpcCidr}:`) || s.startsWith('0.0.0.0/0'))).toBe(false);
  });

  test('Aurora forces TLS and ships its PostgreSQL log to CloudWatch', () => {
    const { template } = buildDatabase('staging');
    template.hasResourceProperties('AWS::RDS::DBClusterParameterGroup', {
      Parameters: { 'rds.force_ssl': '1' },
    });
    template.hasResourceProperties('AWS::RDS::DBCluster', {
      StorageEncrypted: true,
      EnableCloudwatchLogsExports: ['postgresql'],
    });
  });

  test('production Aurora has deletion protection and is retained; staging is disposable', () => {
    buildDatabase('production').template.hasResource('AWS::RDS::DBCluster', {
      DeletionPolicy: 'Retain',
      Properties: Match.objectLike({ DeletionProtection: true }),
    });
    buildDatabase('staging').template.hasResource('AWS::RDS::DBCluster', {
      DeletionPolicy: 'Delete',
      Properties: Match.objectLike({ DeletionProtection: false }),
    });
  });

  test('Redis is encrypted at rest and in transit, with an AUTH token from Secrets Manager', () => {
    const { template } = buildDatabase('staging');
    template.resourceCountIs('AWS::ElastiCache::CacheCluster', 0);
    template.hasResourceProperties('AWS::ElastiCache::ReplicationGroup', {
      AtRestEncryptionEnabled: true,
      TransitEncryptionEnabled: true,
      KmsKeyId: Match.anyValue(),
    });
    const groups = template.findResources('AWS::ElastiCache::ReplicationGroup');
    const token = JSON.stringify(Object.values(groups)[0].Properties.AuthToken);
    expect(token).toContain('resolve:secretsmanager');
    template.hasResourceProperties('AWS::SecretsManager::Secret', {
      Name: 'standard/staging/redis/auth-token',
      KmsKeyId: Match.anyValue(),
    });
  });

  test('EKS logs the Kubernetes audit trail, encrypts secrets with KMS and enforces network policies', () => {
    const config = getConfig('staging');
    const app = new cdk.App();
    const vpcStack = new VpcStack(app, 'Vpc', { ...ENV, config });
    const securityStack = new SecurityStack(app, 'Security', { ...ENV, config });
    const stack = new EksStack(app, 'Eks', {
      ...ENV,
      config,
      vpc: vpcStack.vpc,
      secretsEncryptionKey: securityStack.encryptionKey,
    });
    const template = Template.fromStack(stack);
    template.hasResourceProperties('Custom::AWSCDK-EKS-Cluster', {
      Config: Match.objectLike({
        logging: {
          clusterLogging: [
            { enabled: true, types: Match.arrayWith(['api', 'audit', 'authenticator']) },
          ],
        },
        encryptionConfig: [Match.objectLike({ resources: ['secrets'] })],
        resourcesVpcConfig: Match.objectLike({ endpointPublicAccess: false }),
      }),
    });
    template.hasResourceProperties('AWS::EKS::Addon', {
      AddonName: 'vpc-cni',
      ConfigurationValues: JSON.stringify({ enableNetworkPolicy: 'true' }),
    });
  });

  test('the production approval topic is encrypted with KMS', () => {
    const config = getConfig('production');
    const app = new cdk.App();
    const repoStack = new cdk.Stack(app, 'Repo', ENV);
    const repository = new ecr.Repository(repoStack, 'Repo');
    const stack = new PipelineStack(app, 'Pipeline', { ...ENV, config, ecrRepository: repository });
    const template = Template.fromStack(stack);
    template.resourceCountIs('AWS::SNS::Topic', 1);
    template.hasResourceProperties('AWS::SNS::Topic', { KmsMasterKeyId: Match.anyValue() });
  });
});
