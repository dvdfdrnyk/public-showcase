import * as cdk from 'aws-cdk-lib';
import * as rds from 'aws-cdk-lib/aws-rds';
import * as ec2 from 'aws-cdk-lib/aws-ec2';
import * as kms from 'aws-cdk-lib/aws-kms';
import * as logs from 'aws-cdk-lib/aws-logs';
import * as secretsmanager from 'aws-cdk-lib/aws-secretsmanager';
import * as elasticache from 'aws-cdk-lib/aws-elasticache';
import { Construct } from 'constructs';
import { EnvironmentConfig } from '../config/environments';

export interface DatabaseStackProps extends cdk.StackProps {
  config: EnvironmentConfig;
  vpc: ec2.Vpc;
  encryptionKey: kms.Key;
}

export class DatabaseStack extends cdk.Stack {
  public readonly cluster: rds.DatabaseCluster;
  public readonly dbCredentials: secretsmanager.Secret;
  public readonly redisAuthToken: secretsmanager.Secret;

  constructor(scope: Construct, id: string, props: DatabaseStackProps) {
    super(scope, id, props);

    const { config, vpc, encryptionKey } = props;
    const isProduction = config.envName === 'production';

    // Aurora database and master user names must start with a letter (and the user name is at
    // most 16 characters), so the platform's name is spelled out here instead of 23_street.
    const databaseName = 'twentythreestreet';

    // Only the private-app subnets (where the EKS nodes and pods run) may reach the data tier.
    // The public subnets (load balancers, NAT) get no route to the database or Redis ports.
    const appSubnetCidrs = vpc
      .selectSubnets({ subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS })
      .subnets.map((s) => s.ipv4CidrBlock);

    // Database credentials, named by the secrets convention: standard/{env}/database/credentials
    this.dbCredentials = new secretsmanager.Secret(this, 'DbCredentials', {
      secretName: `standard/${config.envName}/database/credentials`,
      description: `Standard ${config.envName} Aurora PostgreSQL credentials`,
      encryptionKey,
      generateSecretString: {
        secretStringTemplate: JSON.stringify({ username: 'street_admin' }),
        generateStringKey: 'password',
        excludeCharacters: '/@"\\\'"',
        passwordLength: 32,
      },
    });

    // Security group for Aurora
    const dbSecurityGroup = new ec2.SecurityGroup(this, 'DbSecurityGroup', {
      vpc,
      description: 'Security group for Aurora PostgreSQL',
      allowAllOutbound: false,
    });
    for (const cidr of appSubnetCidrs) {
      dbSecurityGroup.addIngressRule(
        ec2.Peer.ipv4(cidr),
        ec2.Port.tcp(5432),
        'Allow PostgreSQL from the private-app subnets',
      );
    }

    // Settings both cluster shapes share. Production keeps its data: deletion protection on,
    // and the cluster is retained if the stack is deleted. Connections must use TLS
    // (rds.force_ssl), and the PostgreSQL log goes to CloudWatch Logs.
    const common = {
      engine: rds.DatabaseClusterEngine.auroraPostgres({
        version: rds.AuroraPostgresEngineVersion.VER_16_4,
      }),
      credentials: rds.Credentials.fromSecret(this.dbCredentials),
      vpc,
      vpcSubnets: { subnetType: ec2.SubnetType.PRIVATE_ISOLATED },
      securityGroups: [dbSecurityGroup],
      storageEncryptionKey: encryptionKey,
      defaultDatabaseName: databaseName,
      parameters: { 'rds.force_ssl': '1' },
      cloudwatchLogsExports: ['postgresql'],
      cloudwatchLogsRetention: isProduction ? logs.RetentionDays.ONE_YEAR : logs.RetentionDays.ONE_WEEK,
      removalPolicy: isProduction ? cdk.RemovalPolicy.RETAIN : cdk.RemovalPolicy.DESTROY,
      deletionProtection: isProduction,
    };

    // Aurora PostgreSQL cluster
    if (config.aurora.serverless) {
      // Aurora Serverless v2 (both environments at Tier 1a)
      this.cluster = new rds.DatabaseCluster(this, 'AuroraCluster', {
        ...common,
        serverlessV2MinCapacity: config.aurora.minCapacity || 0.5,
        serverlessV2MaxCapacity: config.aurora.maxCapacity || 4,
        writer: rds.ClusterInstance.serverlessV2('writer'),
      });
    } else {
      // Provisioned Aurora (db.r5.large, Multi-AZ): the production launch sizing
      this.cluster = new rds.DatabaseCluster(this, 'AuroraCluster', {
        ...common,
        writer: rds.ClusterInstance.provisioned('writer', {
          instanceType: ec2.InstanceType.of(ec2.InstanceClass.R5, ec2.InstanceSize.LARGE),
        }),
        readers: config.aurora.multiAz
          ? [
              rds.ClusterInstance.provisioned('reader', {
                instanceType: ec2.InstanceType.of(ec2.InstanceClass.R5, ec2.InstanceSize.LARGE),
              }),
            ]
          : [],
      });
    }

    // ElastiCache Redis
    const redisSubnetGroup = new elasticache.CfnSubnetGroup(this, 'RedisSubnetGroup', {
      description: 'Subnet group for Standard Redis',
      subnetIds: vpc.selectSubnets({ subnetType: ec2.SubnetType.PRIVATE_ISOLATED }).subnetIds,
      cacheSubnetGroupName: `standard-${config.envName}-redis`,
    });

    const redisSecurityGroup = new ec2.SecurityGroup(this, 'RedisSecurityGroup', {
      vpc,
      description: 'Security group for ElastiCache Redis',
      allowAllOutbound: false,
    });
    for (const cidr of appSubnetCidrs) {
      redisSecurityGroup.addIngressRule(
        ec2.Peer.ipv4(cidr),
        ec2.Port.tcp(6379),
        'Allow Redis from the private-app subnets',
      );
    }

    // Redis AUTH token, generated by Secrets Manager and encrypted with the environment's key.
    // CloudFormation resolves it at deploy time, so it never appears in the template.
    this.redisAuthToken = new secretsmanager.Secret(this, 'RedisAuthToken', {
      secretName: `standard/${config.envName}/redis/auth-token`,
      description: `Standard ${config.envName} Redis AUTH token`,
      encryptionKey,
      generateSecretString: { passwordLength: 64, excludePunctuation: true },
    });

    // A replication group rather than a single cache cluster: only replication groups support
    // encryption at rest. One node at Tier 1a; more nodes turn on automatic failover.
    const redis = new elasticache.CfnReplicationGroup(this, 'RedisReplicationGroup', {
      replicationGroupId: `standard-${config.envName}-redis`,
      replicationGroupDescription: `Standard ${config.envName} Redis`,
      engine: 'redis',
      cacheNodeType: config.redis.nodeType,
      numCacheClusters: config.redis.numCacheNodes,
      automaticFailoverEnabled: config.redis.numCacheNodes > 1,
      cacheSubnetGroupName: redisSubnetGroup.cacheSubnetGroupName,
      securityGroupIds: [redisSecurityGroup.securityGroupId],
      atRestEncryptionEnabled: true,
      kmsKeyId: encryptionKey.keyArn,
      transitEncryptionEnabled: true,
      authToken: this.redisAuthToken.secretValue.unsafeUnwrap(),
    });
    redis.addResourceDependency(redisSubnetGroup);

    // Outputs
    new cdk.CfnOutput(this, 'AuroraClusterEndpoint', {
      value: this.cluster.clusterEndpoint.hostname,
    });
    new cdk.CfnOutput(this, 'DbCredentialsArn', {
      value: this.dbCredentials.secretArn,
    });
    new cdk.CfnOutput(this, 'RedisAuthTokenArn', {
      value: this.redisAuthToken.secretArn,
    });
  }
}
