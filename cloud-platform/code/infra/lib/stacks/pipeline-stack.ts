import * as cdk from 'aws-cdk-lib';
import * as codepipeline from 'aws-cdk-lib/aws-codepipeline';
import * as codepipeline_actions from 'aws-cdk-lib/aws-codepipeline-actions';
import * as codebuild from 'aws-cdk-lib/aws-codebuild';
import * as ecr from 'aws-cdk-lib/aws-ecr';
import * as kms from 'aws-cdk-lib/aws-kms';
import * as sns from 'aws-cdk-lib/aws-sns';
import { Construct } from 'constructs';
import { EnvironmentConfig } from '../config/environments';

export interface PipelineStackProps extends cdk.StackProps {
  config: EnvironmentConfig;
  ecrRepository: ecr.Repository;
}

export class PipelineStack extends cdk.Stack {
  constructor(scope: Construct, id: string, props: PipelineStackProps) {
    super(scope, id, props);

    const { config, ecrRepository } = props;

    // Fail-fast: catch unpopulated config before CloudFormation rejects mid-deploy.
    // Each of these has no safe default — a real value must exist per environment.
    const { githubOwner, githubRepo, connectionId, notifyEmails, autoDeployOnPush } = config.pipeline;
    if (!githubOwner) throw new Error(`[${config.envName}] pipeline.githubOwner is empty — set the GitHub org in environments.ts`);
    if (!githubRepo) throw new Error(`[${config.envName}] pipeline.githubRepo is empty — set the GitHub repo name in environments.ts`);
    if (!connectionId) throw new Error(`[${config.envName}] pipeline.connectionId is empty — create the CodeStar Connections GitHub connection in AWS console, then paste its UUID into environments.ts`);
    if (!autoDeployOnPush && notifyEmails.length === 0) {
      throw new Error(`[${config.envName}] pipeline.notifyEmails is empty but this env requires a manual-approval gate — add at least one email to environments.ts`);
    }

    // Source artifact
    const sourceOutput = new codepipeline.Artifact('SourceOutput');
    const buildOutput = new codepipeline.Artifact('BuildOutput');

    // CodeBuild project for CI (lint, typecheck, test, build, push to ECR)
    // Order: lint -> type-check -> unit tests -> build -> push to ECR
    const buildProject = new codebuild.PipelineProject(this, 'TwentyThreeStreetBuild', {
      projectName: `standard-${config.envName}-build`,
      environment: {
        buildImage: codebuild.LinuxBuildImage.STANDARD_7_0,
        computeType: codebuild.ComputeType.MEDIUM,
        privileged: true, // Required for Docker builds
      },
      environmentVariables: {
        ECR_REPO_URI: { value: ecrRepository.repositoryUri },
        // Use CDK tokens — resolve to real values at deploy time, not synth time
        AWS_ACCOUNT_ID: { value: cdk.Stack.of(this).account },
        AWS_DEFAULT_REGION: { value: cdk.Stack.of(this).region },
        ENV_NAME: { value: config.envName },
      },
      buildSpec: codebuild.BuildSpec.fromObject({
        version: '0.2',
        phases: {
          install: {
            'runtime-versions': { nodejs: '22' },
            commands: [
              'corepack enable',
              'corepack prepare pnpm@latest --activate',
              'pnpm install --frozen-lockfile',
            ],
          },
          pre_build: {
            commands: [
              '# Lint',
              'pnpm turbo lint',
              '# Type-check',
              'pnpm turbo typecheck',
              '# Unit tests',
              'pnpm turbo test',
              '# ECR login',
              'aws ecr get-login-password --region $AWS_DEFAULT_REGION | docker login --username AWS --password-stdin $AWS_ACCOUNT_ID.dkr.ecr.$AWS_DEFAULT_REGION.amazonaws.com',
            ],
          },
          build: {
            commands: [
              '# Build',
              'pnpm turbo build',
              '# Docker build',
              'docker build -f apps/api/Dockerfile -t $ECR_REPO_URI:$CODEBUILD_RESOLVED_SOURCE_VERSION -t $ECR_REPO_URI:latest .',
              '# Push to ECR',
              'docker push $ECR_REPO_URI:$CODEBUILD_RESOLVED_SOURCE_VERSION',
              'docker push $ECR_REPO_URI:latest',
            ],
          },
          post_build: {
            commands: [
              '# Update K8s manifest with new image tag (ArgoCD detects this)',
              'echo "Image pushed: $ECR_REPO_URI:$CODEBUILD_RESOLVED_SOURCE_VERSION"',
              '# TODO: Update k8s/overlays/$ENV_NAME/kustomization.yaml with new image tag',
            ],
          },
        },
      }),
    });

    // Grant CodeBuild permissions to push to ECR
    ecrRepository.grantPullPush(buildProject);

    // Create the pipeline
    const pipeline = new codepipeline.Pipeline(this, 'TwentyThreeStreetPipeline', {
      pipelineName: `standard-${config.envName}-pipeline`,
      pipelineType: codepipeline.PipelineType.V2,
      restartExecutionOnUpdate: true,
    });

    // Source stage — GitHub connection.
    // Connection must be created manually in AWS Console first (CodePipeline → Settings →
    // Connections → Create connection → GitHub); the resulting UUID is fed in via
    // config.pipeline.connectionId.
    pipeline.addStage({
      stageName: 'Source',
      actions: [
        new codepipeline_actions.CodeStarConnectionsSourceAction({
          actionName: 'GitHub_Source',
          owner: githubOwner,
          repo: githubRepo,
          branch: config.pipeline.githubBranch,
          output: sourceOutput,
          connectionArn: `arn:aws:codestar-connections:${cdk.Stack.of(this).region}:${cdk.Stack.of(this).account}:connection/${connectionId}`,
        }),
      ],
    });

    // Build stage
    pipeline.addStage({
      stageName: 'Build',
      actions: [
        new codepipeline_actions.CodeBuildAction({
          actionName: 'Build_And_Push',
          project: buildProject,
          input: sourceOutput,
          outputs: [buildOutput],
        }),
      ],
    });

    // Production gate: manual approval
    if (!autoDeployOnPush) {
      pipeline.addStage({
        stageName: 'Approval',
        actions: [
          new codepipeline_actions.ManualApprovalAction({
            actionName: 'Production_Approval',
            notifyEmails,
            // The approval topic is encrypted at rest with the account's SNS key.
            notificationTopic: new sns.Topic(this, 'ApprovalTopic', {
              masterKey: kms.Alias.fromAliasName(this, 'SnsKey', 'alias/aws/sns'),
            }),
          }),
        ],
      });
    }

    // Outputs
    new cdk.CfnOutput(this, 'PipelineName', { value: pipeline.pipelineName });
  }
}
