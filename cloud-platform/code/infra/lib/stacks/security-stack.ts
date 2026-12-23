import * as cdk from 'aws-cdk-lib';
import * as kms from 'aws-cdk-lib/aws-kms';
import { Construct } from 'constructs';
import { EnvironmentConfig } from '../config/environments';

export interface SecurityStackProps extends cdk.StackProps {
  config: EnvironmentConfig;
}

export class SecurityStack extends cdk.Stack {
  public readonly encryptionKey: kms.Key;

  constructor(scope: Construct, id: string, props: SecurityStackProps) {
    super(scope, id, props);

    const { config } = props;

    // KMS CMK for encryption at rest (PCI-DSS Req 3)
    this.encryptionKey = new kms.Key(this, 'TwentyThreeStreetEncryptionKey', {
      alias: `standard/${config.envName}/master-key`,
      description: `Standard ${config.envName} encryption key for data at rest`,
      enableKeyRotation: true,
      removalPolicy:
        config.envName === 'production' ? cdk.RemovalPolicy.RETAIN : cdk.RemovalPolicy.DESTROY,
    });

    // TODO: expand to the full multi-account Organization strategy

    // Outputs
    new cdk.CfnOutput(this, 'KmsKeyArn', { value: this.encryptionKey.keyArn });
  }
}
