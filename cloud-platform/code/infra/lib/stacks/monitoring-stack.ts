import * as cdk from 'aws-cdk-lib';
import * as logs from 'aws-cdk-lib/aws-logs';
import * as wafv2 from 'aws-cdk-lib/aws-wafv2';
import { Construct } from 'constructs';
import { EnvironmentConfig } from '../config/environments';

export interface MonitoringStackProps extends cdk.StackProps {
  config: EnvironmentConfig;
}

export class MonitoringStack extends cdk.Stack {
  public readonly apiLogGroup: logs.LogGroup;

  constructor(scope: Construct, id: string, props: MonitoringStackProps) {
    super(scope, id, props);

    const { config } = props;

    // CloudWatch log group: /standard/{env}/api
    this.apiLogGroup = new logs.LogGroup(this, 'ApiLogGroup', {
      logGroupName: `/standard/${config.envName}/api`,
      retention:
        config.envName === 'production'
          ? logs.RetentionDays.ONE_YEAR
          : logs.RetentionDays.ONE_WEEK,
      removalPolicy:
        config.envName === 'production' ? cdk.RemovalPolicy.RETAIN : cdk.RemovalPolicy.DESTROY,
    });

    // WAF Web ACL with OWASP managed rules
    new wafv2.CfnWebACL(this, 'ApiWaf', {
      defaultAction: { allow: {} },
      scope: 'REGIONAL',
      visibilityConfig: {
        cloudWatchMetricsEnabled: true,
        metricName: `standard-${config.envName}-waf`,
        sampledRequestsEnabled: true,
      },
      name: `standard-${config.envName}-waf`,
      rules: [
        {
          name: 'AWSManagedRulesCommonRuleSet',
          priority: 1,
          overrideAction: { none: {} },
          statement: {
            managedRuleGroupStatement: {
              vendorName: 'AWS',
              name: 'AWSManagedRulesCommonRuleSet',
            },
          },
          visibilityConfig: {
            cloudWatchMetricsEnabled: true,
            metricName: `standard-${config.envName}-common-rules`,
            sampledRequestsEnabled: true,
          },
        },
        {
          name: 'AWSManagedRulesKnownBadInputsRuleSet',
          priority: 2,
          overrideAction: { none: {} },
          statement: {
            managedRuleGroupStatement: {
              vendorName: 'AWS',
              name: 'AWSManagedRulesKnownBadInputsRuleSet',
            },
          },
          visibilityConfig: {
            cloudWatchMetricsEnabled: true,
            metricName: `standard-${config.envName}-bad-inputs`,
            sampledRequestsEnabled: true,
          },
        },
        {
          name: 'AWSManagedRulesSQLiRuleSet',
          priority: 3,
          overrideAction: { none: {} },
          statement: {
            managedRuleGroupStatement: {
              vendorName: 'AWS',
              name: 'AWSManagedRulesSQLiRuleSet',
            },
          },
          visibilityConfig: {
            cloudWatchMetricsEnabled: true,
            metricName: `standard-${config.envName}-sqli`,
            sampledRequestsEnabled: true,
          },
        },
        {
          // Rate-based rule: defense-in-depth against waitlist spam/abuse.
          // Works alongside the application-level rate limiting.
          // 100 requests per 5 minutes per IP: blocks bots before they reach the API or database.
          name: 'RateLimitPerIP',
          priority: 4,
          action: { block: {} },
          statement: {
            rateBasedStatement: {
              limit: 100,
              aggregateKeyType: 'IP',
            },
          },
          visibilityConfig: {
            cloudWatchMetricsEnabled: true,
            metricName: `standard-${config.envName}-rate-limit`,
            sampledRequestsEnabled: true,
          },
        },
      ],
    });

    // Outputs
    new cdk.CfnOutput(this, 'ApiLogGroupName', { value: this.apiLogGroup.logGroupName });
  }
}
