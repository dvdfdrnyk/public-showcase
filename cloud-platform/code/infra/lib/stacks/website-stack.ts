import * as cdk from 'aws-cdk-lib';
import { Construct } from 'constructs';
import * as s3 from 'aws-cdk-lib/aws-s3';
import * as cloudfront from 'aws-cdk-lib/aws-cloudfront';
import * as origins from 'aws-cdk-lib/aws-cloudfront-origins';
import * as route53 from 'aws-cdk-lib/aws-route53';
import * as targets from 'aws-cdk-lib/aws-route53-targets';
import * as acm from 'aws-cdk-lib/aws-certificatemanager';
import * as s3deploy from 'aws-cdk-lib/aws-s3-deployment';

/**
 * Marketing website on AWS
 *
 * Moves the marketing site off its previous web host onto an
 * S3 + CloudFront + Route 53 stack deployed to the production account.
 *
 * Architecture:
 *   browser → CloudFront (edge, OAC) → S3 (private bucket)
 *   Route 53 (full DNS authority, including the email records carried over from the old host)
 *   ACM cert (us-east-1, DNS-validated via the same hosted zone)
 *
 * Coupled deploy: `cdk deploy Standard-Website-Production` builds the
 * infrastructure AND uploads the contents of websiteDistPath. CloudFront
 * cache is automatically invalidated for /index.html on each deploy so
 * visitors immediately see fresh asset-hash references.
 *
 * Email DNS records are replicated from the previous DNS host,
 * 1:1 verbatim with two intentional changes:
 *   1. SPF corrected from the old host's default `include:` (its own mail
 *      servers, wrong for M365) to `include:spf.protection.outlook.com` (M365 standard)
 *   2. DKIM CNAMEs added (they never existed before: Microsoft 365 DKIM
 *      signing was never enabled; the key pair was generated for this migration)
 *
 * DKIM signing toggle is flipped ON in M365 admin AFTER nameserver
 * propagation completes (so M365's enable-time DNS verification succeeds).
 */

export interface EmailDnsRecords {
  /** Inbound MX target — typically `<dashed-domain>.mail.protection.outlook.com` for M365 */
  mxTarget: string;
  /** MX priority. M365 default is 0 (no fallback MX). */
  mxPriority: number;

  /** Microsoft 365 domain ownership TXT, e.g. `MS=ms00000000`. Preserve verbatim. */
  m365VerificationTxt: string;
  /** M365 tenant identification TXT, e.g. `EXAMPLETENANT.onmicrosoft.com`. Preserve verbatim. */
  m365TenantTxt: string;

  /** SPF policy. For M365: `v=spf1 include:spf.protection.outlook.com -all` */
  spfTxt: string;

  /** DMARC policy at `_dmarc.<domain>`. Preserve from prior config; rua cleanup is post-migration polish. */
  dmarcTxt: string;

  /**
   * DKIM CNAME target for selector1. For M365 with rotation-v1 format:
   * `selector1-<dashed-domain>._domainkey.<tenant-prefix>.r-v1.dkim.mail.microsoft`
   * (note the `.microsoft` TLD — Microsoft owns it; no `.com` suffix)
   */
  dkimSelector1Target: string;
  dkimSelector2Target: string;

  /**
   * Autodiscover CNAME (M365 standard: `autodiscover.outlook.com`).
   * Optional: only set if the pre-migration DNS audit found the record at the old host.
   */
  autodiscoverTarget?: string;

  /**
   * Microsoft Teams / Skype federation discovery SRV at `_sip._tls.<domain>`.
   * Optional — required only if the tenant uses Teams external federation.
   * Standard M365 values: priority=100, weight=1, port=443, target=sipdir.online.lync.com.
   */
  teamsSipFederation?: {
    priority: number;
    weight: number;
    port: number;
    target: string;
  };
}

export interface WebsiteStackProps extends cdk.StackProps {
  /** Apex domain, e.g. 'example.com'. www variant is auto-derived and 301-redirected to apex. */
  domainName: string;

  /** Absolute path to the Vite build output (the marketing website's `dist/`). */
  websiteDistPath: string;

  /** Email DNS records to replicate. See EmailDnsRecords. */
  emailRecords: EmailDnsRecords;
}

export class WebsiteStack extends cdk.Stack {
  public readonly distribution: cloudfront.Distribution;
  public readonly hostedZone: route53.HostedZone;
  public readonly bucket: s3.Bucket;

  constructor(scope: Construct, id: string, props: WebsiteStackProps) {
    super(scope, id, props);

    const { domainName, websiteDistPath, emailRecords } = props;
    const wwwDomain = `www.${domainName}`;

    // ─── 1. Route 53 hosted zone ─────────────────────────────────────────
    // RETAIN removal policy so `cdk destroy` can never accidentally delete
    // the zone and orphan email (NS records would still resolve nowhere).
    this.hostedZone = new route53.HostedZone(this, 'HostedZone', {
      zoneName: domainName,
      comment: 'Managed by Standard-Website-Production. Web records point at CloudFront; email records replicate the prior DNS to keep M365 mailbox routing intact.',
    });
    this.hostedZone.applyRemovalPolicy(cdk.RemovalPolicy.RETAIN);

    // ─── 2. S3 bucket (private; CloudFront origin via OAC) ───────────────
    // Bucket name embeds account ID for global uniqueness without coordination.
    // versioned + 90-day non-current expiration gives cheap rollback safety.
    this.bucket = new s3.Bucket(this, 'WebsiteBucket', {
      bucketName: `standard-website-${this.account}`,
      encryption: s3.BucketEncryption.S3_MANAGED,
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      versioned: true,
      enforceSSL: true,
      removalPolicy: cdk.RemovalPolicy.RETAIN,
      lifecycleRules: [
        {
          id: 'expire-noncurrent-versions',
          enabled: true,
          noncurrentVersionExpiration: cdk.Duration.days(90),
        },
      ],
    });

    // ─── 3. ACM certificate (us-east-1, required for CloudFront) ─────────
    // DNS-validated through the same hosted zone — CDK auto-creates the
    // _acm-validations CNAMEs and waits for AWS to issue the cert.
    // Stack region must be us-east-1 (which production envName already is)
    // for the cert to attach to CloudFront without crossRegionReferences.
    const certificate = new acm.Certificate(this, 'WebsiteCert', {
      domainName: domainName,
      subjectAlternativeNames: [wwwDomain],
      validation: acm.CertificateValidation.fromDns(this.hostedZone),
    });

    // ─── 4. Custom cache policy ──────────────────────────────────────────
    // CloudFront managed CACHING_OPTIMIZED has min-TTL = 1 day, which would
    // OVERRIDE our `Cache-Control: max-age=0, must-revalidate` on HTML and
    // cache HTML at the edge for 1 day — wrong, defeats the immutable-asset
    // strategy. Custom policy with min/default = 0 honors origin headers
    // exactly (HTML revalidates every request; assets cache 1 year).
    const cachePolicy = new cloudfront.CachePolicy(this, 'CachePolicy', {
      cachePolicyName: 'StandardWebsiteCachePolicy',
      comment: 'Honors origin Cache-Control verbatim. HTML revalidates every visit; hashed assets cache up to 1 year.',
      defaultTtl: cdk.Duration.seconds(0),
      minTtl: cdk.Duration.seconds(0),
      maxTtl: cdk.Duration.days(365),
      enableAcceptEncodingBrotli: true,
      enableAcceptEncodingGzip: true,
      cookieBehavior: cloudfront.CacheCookieBehavior.none(),
      headerBehavior: cloudfront.CacheHeaderBehavior.none(),
      queryStringBehavior: cloudfront.CacheQueryStringBehavior.none(),
    });

    // ─── 5. Response headers policy ──────────────────────────────────────
    // Security headers only — Cache-Control happens via the viewer-response
    // CloudFront Function below (ResponseHeadersPolicy can't pattern-match
    // on filename extension, but a function can).
    const responseHeadersPolicy = new cloudfront.ResponseHeadersPolicy(this, 'ResponseHeadersPolicy', {
      responseHeadersPolicyName: 'StandardWebsiteResponseHeaders',
      comment: 'Security headers for the marketing site. Cache-Control is set per-extension by the viewer-response CloudFront Function.',
      securityHeadersBehavior: {
        contentTypeOptions: { override: true },
        frameOptions: {
          frameOption: cloudfront.HeadersFrameOption.SAMEORIGIN,
          override: true,
        },
        referrerPolicy: {
          referrerPolicy: cloudfront.HeadersReferrerPolicy.STRICT_ORIGIN_WHEN_CROSS_ORIGIN,
          override: true,
        },
        strictTransportSecurity: {
          accessControlMaxAge: cdk.Duration.days(730),
          includeSubdomains: true,
          preload: true,
          override: true,
        },
        xssProtection: {
          protection: true,
          modeBlock: true,
          override: true,
        },
      },
    });

    // ─── 6a. CloudFront Function: www → apex 301 redirect ────────────────
    // Runs at viewer-request edge. Preserves URI path and query string.
    // Uses indexOf-style host check so future subdomains (e.g. www2) don't
    // accidentally trigger the redirect.
    const wwwRedirectFn = new cloudfront.Function(this, 'WwwRedirectFunction', {
      functionName: 'StandardWebsiteWwwRedirect',
      runtime: cloudfront.FunctionRuntime.JS_2_0,
      comment: 'Redirect www.<domain> → <domain> (301). Preserves path + query string.',
      code: cloudfront.FunctionCode.fromInline(`
function handler(event) {
  var request = event.request;
  var hostHeader = request.headers.host;
  if (!hostHeader || !hostHeader.value) return request;
  var host = hostHeader.value.toLowerCase();
  if (host.indexOf('www.') !== 0) return request;
  var apex = host.substring(4);

  var qs = '';
  var qsKeys = Object.keys(request.querystring || {});
  if (qsKeys.length > 0) {
    var parts = [];
    for (var i = 0; i < qsKeys.length; i++) {
      var k = qsKeys[i];
      var v = request.querystring[k];
      if (v.multiValue) {
        for (var j = 0; j < v.multiValue.length; j++) {
          parts.push(k + '=' + v.multiValue[j].value);
        }
      } else {
        parts.push(k + '=' + v.value);
      }
    }
    qs = '?' + parts.join('&');
  }

  return {
    statusCode: 301,
    statusDescription: 'Moved Permanently',
    headers: {
      location: { value: 'https://' + apex + request.uri + qs },
    },
  };
}
      `),
    });

    // ─── 6b. CloudFront Function: per-extension Cache-Control ────────────
    // Runs at viewer-response. Mirrors the site's public/.htaccess
    // Cache-Control rules so behavior matches the previous host's
    // configuration exactly.
    const cacheControlFn = new cloudfront.Function(this, 'CacheControlFunction', {
      functionName: 'StandardWebsiteCacheControl',
      runtime: cloudfront.FunctionRuntime.JS_2_0,
      comment: 'Per-extension Cache-Control. Hashed JS/CSS/woff2 are immutable; images cache 30d; HTML must revalidate.',
      code: cloudfront.FunctionCode.fromInline(`
function handler(event) {
  var response = event.response;
  var uri = (event.request.uri || '').toLowerCase();

  if (/\\.(js|css|woff2)$/.test(uri)) {
    response.headers['cache-control'] = { value: 'public, max-age=31536000, immutable' };
  } else if (/\\.(webp|png|jpe?g|svg|ico)$/.test(uri)) {
    response.headers['cache-control'] = { value: 'public, max-age=2592000' };
  } else if (/\\.html?$/.test(uri) || uri === '/' || /\\/$/.test(uri)) {
    response.headers['cache-control'] = { value: 'public, max-age=0, must-revalidate' };
  }

  return response;
}
      `),
    });

    // ─── 7. CloudFront distribution ──────────────────────────────────────
    // S3BucketOrigin.withOriginAccessControl creates the OAC, attaches it
    // to this distribution, and auto-writes the bucket policy granting
    // CloudFront read access. The bucket itself stays private.
    this.distribution = new cloudfront.Distribution(this, 'WebsiteDistribution', {
      comment: 'Standard Card marketing website, migrated from its previous web host.',
      domainNames: [domainName, wwwDomain],
      certificate: certificate,
      defaultRootObject: 'index.html',
      priceClass: cloudfront.PriceClass.PRICE_CLASS_100, // US + EU edges
      httpVersion: cloudfront.HttpVersion.HTTP2_AND_3,
      minimumProtocolVersion: cloudfront.SecurityPolicyProtocol.TLS_V1_2_2021,
      enableLogging: false, // can enable later for Athena queries
      defaultBehavior: {
        origin: origins.S3BucketOrigin.withOriginAccessControl(this.bucket),
        viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
        allowedMethods: cloudfront.AllowedMethods.ALLOW_GET_HEAD_OPTIONS,
        cachePolicy: cachePolicy,
        responseHeadersPolicy: responseHeadersPolicy,
        compress: true,
        functionAssociations: [
          { eventType: cloudfront.FunctionEventType.VIEWER_REQUEST, function: wwwRedirectFn },
          { eventType: cloudfront.FunctionEventType.VIEWER_RESPONSE, function: cacheControlFn },
        ],
      },
      // SPA routing: 403/404 from S3 → /index.html with HTTP 200 so React
      // Router handles paths like /disclosures, /disclosures/:tab, /research.
      // S3 with OAC + BLOCK_ALL returns 403 for missing keys (not 404);
      // covering both is the standard SPA pattern.
      errorResponses: [
        {
          httpStatus: 404,
          responseHttpStatus: 200,
          responsePagePath: '/index.html',
          ttl: cdk.Duration.minutes(5),
        },
        {
          httpStatus: 403,
          responseHttpStatus: 200,
          responsePagePath: '/index.html',
          ttl: cdk.Duration.minutes(5),
        },
      ],
    });

    // ─── 8. BucketDeployment — coupled deploy of dist/ ───────────────────
    // Auto-invalidates /index.html and / on every cdk deploy so fresh
    // asset-hash references reach visitors immediately. prune:true removes
    // stale orphaned hashed assets from prior builds (HTML doesn't
    // reference them anyway since each build emits new hashes).
    //
    // `skipWebsiteAssets=true` context flag skips this construct entirely.
    // Used by CI synth steps (where the website's `dist/` doesn't exist
    // because CI doesn't build the website before validating CDK synth).
    // Local cdk deploy/synth ALWAYS has dist/ present (operator runs
    // `npm run build` from the website dir first), so the default behavior
    // requires dist/. CI workflows pass the flag.
    const skipWebsiteAssets = this.node.tryGetContext('skipWebsiteAssets') === 'true';
    if (!skipWebsiteAssets) {
      new s3deploy.BucketDeployment(this, 'DeployWebsite', {
        sources: [s3deploy.Source.asset(websiteDistPath)],
        destinationBucket: this.bucket,
        distribution: this.distribution,
        distributionPaths: ['/index.html', '/'],
        prune: true,
        retainOnDelete: false,
        memoryLimit: 512, // 256 MB default; bump for the ~5 MB dist + Lambda overhead
      });
    }

    // ─── 9. Route 53 web records ─────────────────────────────────────────
    // Apex + www both alias to the same CloudFront distribution. The
    // viewer-request function (wwwRedirectFn) returns the 301 before the
    // origin request happens — no extra S3 fetch on www visits.
    new route53.ARecord(this, 'ApexARecord', {
      zone: this.hostedZone,
      recordName: domainName,
      target: route53.RecordTarget.fromAlias(new targets.CloudFrontTarget(this.distribution)),
    });
    new route53.AaaaRecord(this, 'ApexAaaaRecord', {
      zone: this.hostedZone,
      recordName: domainName,
      target: route53.RecordTarget.fromAlias(new targets.CloudFrontTarget(this.distribution)),
    });
    new route53.ARecord(this, 'WwwARecord', {
      zone: this.hostedZone,
      recordName: wwwDomain,
      target: route53.RecordTarget.fromAlias(new targets.CloudFrontTarget(this.distribution)),
    });
    new route53.AaaaRecord(this, 'WwwAaaaRecord', {
      zone: this.hostedZone,
      recordName: wwwDomain,
      target: route53.RecordTarget.fromAlias(new targets.CloudFrontTarget(this.distribution)),
    });

    // ─── 10. Route 53 email records (replicate the prior DNS) ────────────
    // Email infrastructure stays at Microsoft 365 (Exchange Online).
    // These records just point the world at M365, identify the domain
    // for verification, and enable DKIM signing once M365's toggle is
    // flipped post-cutover.

    // Inbound MX
    new route53.MxRecord(this, 'EmailMxRecord', {
      zone: this.hostedZone,
      recordName: domainName,
      values: [{ priority: emailRecords.mxPriority, hostName: emailRecords.mxTarget }],
    });

    // Apex TXT records — all 3 must coexist (TXT supports multiple values
    // per name). The 3 are:
    //   1. SPF (corrected to spf.protection.outlook.com — fixes pre-existing bug)
    //   2. M365 domain verification (MS=ms...)
    //   3. M365 tenant identification (<tenant>.onmicrosoft.com)
    new route53.TxtRecord(this, 'ApexTxtRecords', {
      zone: this.hostedZone,
      recordName: domainName,
      values: [
        emailRecords.spfTxt,
        emailRecords.m365VerificationTxt,
        emailRecords.m365TenantTxt,
      ],
    });

    // DMARC at _dmarc.<domain>
    new route53.TxtRecord(this, 'DmarcRecord', {
      zone: this.hostedZone,
      recordName: `_dmarc.${domainName}`,
      values: [emailRecords.dmarcTxt],
    });

    // DKIM CNAMEs — selector1 + selector2 point at Microsoft's rotation-v1
    // FQDNs. M365 admin must flip the "Sign messages..." toggle AFTER
    // nameserver propagation completes (so M365's enable-time DNS check
    // succeeds via the new Route 53 nameservers).
    new route53.CnameRecord(this, 'DkimSelector1Cname', {
      zone: this.hostedZone,
      recordName: `selector1._domainkey.${domainName}`,
      domainName: emailRecords.dkimSelector1Target,
    });
    new route53.CnameRecord(this, 'DkimSelector2Cname', {
      zone: this.hostedZone,
      recordName: `selector2._domainkey.${domainName}`,
      domainName: emailRecords.dkimSelector2Target,
    });

    // Autodiscover — optional; populated only if the pre-migration DNS
    // audit found it in the prior DNS. Standard M365 setup uses
    // `autodiscover.outlook.com`.
    if (emailRecords.autodiscoverTarget) {
      new route53.CnameRecord(this, 'AutodiscoverCname', {
        zone: this.hostedZone,
        recordName: `autodiscover.${domainName}`,
        domainName: emailRecords.autodiscoverTarget,
      });
    }

    // Microsoft Teams SIP federation — optional; required for tenants that
    // use Teams external federation (calls/chats across organizational
    // boundaries). The company used Teams, so this record is load-bearing.
    if (emailRecords.teamsSipFederation) {
      new route53.SrvRecord(this, 'TeamsSipFederationSrv', {
        zone: this.hostedZone,
        recordName: `_sip._tls.${domainName}`,
        values: [
          {
            priority: emailRecords.teamsSipFederation.priority,
            weight: emailRecords.teamsSipFederation.weight,
            port: emailRecords.teamsSipFederation.port,
            hostName: emailRecords.teamsSipFederation.target,
          },
        ],
      });
    }

    // ─── 11. CfnOutputs — surface key values for the cutover playbook ────
    new cdk.CfnOutput(this, 'CloudFrontDistributionDomainName', {
      value: this.distribution.distributionDomainName,
      description: 'Temporary *.cloudfront.net hostname. Smoke-test the site here BEFORE flipping nameservers at the registrar.',
    });
    new cdk.CfnOutput(this, 'CloudFrontDistributionId', {
      value: this.distribution.distributionId,
      description: 'CloudFront distribution ID — for manual invalidations if ever needed.',
    });
    new cdk.CfnOutput(this, 'HostedZoneId', {
      value: this.hostedZone.hostedZoneId,
      description: 'Route 53 hosted zone ID for the site domain.',
    });
    new cdk.CfnOutput(this, 'HostedZoneNameServers', {
      value: cdk.Fn.join(',', this.hostedZone.hostedZoneNameServers ?? []),
      description: 'Paste these 4 NS records into the registrar\'s nameserver settings when ready to cut over. Comma-separated for copy.',
    });
    new cdk.CfnOutput(this, 'WebsiteBucketName', {
      value: this.bucket.bucketName,
      description: 'S3 bucket holding the built dist/ contents.',
    });
  }
}
