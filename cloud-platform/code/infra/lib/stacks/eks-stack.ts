import * as cdk from 'aws-cdk-lib';
import * as eks from 'aws-cdk-lib/aws-eks';
import * as ec2 from 'aws-cdk-lib/aws-ec2';
import * as ecr from 'aws-cdk-lib/aws-ecr';
import * as kms from 'aws-cdk-lib/aws-kms';
import { KubectlV31Layer } from '@aws-cdk/lambda-layer-kubectl-v31';
import { Construct } from 'constructs';
import { EnvironmentConfig } from '../config/environments';

export interface EksStackProps extends cdk.StackProps {
  config: EnvironmentConfig;
  vpc: ec2.Vpc;
  /** The environment's KMS key (Security stack): envelope-encrypts Kubernetes secrets. */
  secretsEncryptionKey?: kms.IKey;
}

export class EksStack extends cdk.Stack {
  public readonly cluster: eks.Cluster;
  public readonly repository: ecr.Repository;

  constructor(scope: Construct, id: string, props: EksStackProps) {
    super(scope, id, props);

    const { config, vpc, secretsEncryptionKey } = props;

    // ECR repository for standard-api container images
    this.repository = new ecr.Repository(this, 'ApiRepository', {
      repositoryName: `standard-api-${config.envName}`,
      removalPolicy:
        config.envName === 'production' ? cdk.RemovalPolicy.RETAIN : cdk.RemovalPolicy.DESTROY,
      imageScanOnPush: true,
      lifecycleRules: [
        {
          maxImageCount: 10,
          description: 'Keep last 10 images',
        },
      ],
    });

    // EKS cluster with one managed node group (sized per environment in environments.ts)
    // TODO: Evaluate EKS Auto Mode when mature enough for production fintech workloads
    this.cluster = new eks.Cluster(this, 'TwentyThreeStreetCluster', {
      clusterName: `standard-${config.envName}`,
      vpc,
      vpcSubnets: [{ subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS }],
      defaultCapacity: 0, // We manage node groups explicitly
      version: eks.KubernetesVersion.V1_31,
      kubectlLayer: new KubectlV31Layer(this, 'KubectlLayer'),
      endpointAccess: eks.EndpointAccess.PRIVATE,
      // The audit log records every call to the Kubernetes API: who did what, and when.
      clusterLogging: [
        eks.ClusterLoggingTypes.API,
        eks.ClusterLoggingTypes.AUDIT,
        eks.ClusterLoggingTypes.AUTHENTICATOR,
        eks.ClusterLoggingTypes.SCHEDULER,
      ],
      secretsEncryptionKey,
    });

    // Managed node group
    this.cluster.addNodegroupCapacity('TwentyThreeStreetNodes', {
      instanceTypes: [new ec2.InstanceType(config.eks.nodeInstanceType)],
      desiredSize: config.eks.nodeCount,
      minSize: config.eks.nodeMinCount,
      maxSize: config.eks.nodeMaxCount,
      diskSize: 50,
      subnets: { subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS },
      labels: { app: '23-street', environment: config.envName },
    });

    // The VPC CNI as a managed add-on, with its network policy agent on, so the Kubernetes
    // NetworkPolicies in k8s/base/networkpolicy.yaml are enforced.
    new eks.CfnAddon(this, 'VpcCniAddon', {
      clusterName: this.cluster.clusterName,
      addonName: 'vpc-cni',
      resolveConflicts: 'OVERWRITE',
      configurationValues: JSON.stringify({ enableNetworkPolicy: 'true' }),
    });

    // Create the 23-street namespace BEFORE the service account. addServiceAccount does not
    // create the namespace, and EKS clusters start with only default/kube-* namespaces.
    // Without this, the ApiServiceAccount manifest applies before the namespace exists and
    // kubectl returns NotFound. Discovered 2026-05-17 during the first staging EKS deploy
    // (the stack rolled back with ROLLBACK_COMPLETE on the service account's manifest,
    // citing "namespaces ... not found").
    const twentyThreeStreetNamespace = this.cluster.addManifest('TwentyThreeStreetNamespace', {
      apiVersion: 'v1',
      kind: 'Namespace',
      metadata: { name: '23-street', labels: { name: '23-street' } },
    });

    // IRSA (IAM Roles for Service Accounts): pods get AWS permissions without node-wide credentials
    const apiServiceAccount = this.cluster.addServiceAccount('ApiServiceAccount', {
      name: '23-street-api',
      namespace: '23-street',
    });
    // Explicit dependency: namespace must be created before the service account manifest applies.
    apiServiceAccount.node.addDependency(twentyThreeStreetNamespace);

    // Grant ECR pull access to the service account
    this.repository.grantPull(apiServiceAccount);

    // Add developer access to the cluster
    // The CDK execution role is already admin; add any additional roles here:
    // cluster.awsAuth.addMastersRole(developerRole);

    // Outputs
    new cdk.CfnOutput(this, 'ClusterName', { value: this.cluster.clusterName });
    new cdk.CfnOutput(this, 'EcrRepositoryUri', { value: this.repository.repositoryUri });
    new cdk.CfnOutput(this, 'ClusterEndpoint', { value: this.cluster.clusterEndpoint });
  }
}
