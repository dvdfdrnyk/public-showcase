# Plan 02-08 V5A Pre-Flight Gate Verification

**Date:** 2026-05-11 17:57 UTC
**Decision anchors:** D-22, D-22-Lifecycle (Object Lock Compliance mode 7-year retention), `<execution-checklist-iam>` step 8 (V5A pre-flight gate), `<gaps-flagged>` #17 (Object Lock + Versioning + delete-marker behavior)

## V5A pre-flight gate

| Item | Result |
|---|---|
| Throwaway bucket `standard-objectlock-test-2026-05-08-delete-me` (created 2026-05-08 in `standard-deployment` mgmt) reached 24-hour Object Lock retention expiry | ✓ |
| Object Lock configuration verified: `Mode=COMPLIANCE`, `Days=1` | ✓ |
| Versioning verified: `Status=Enabled` | ✓ |
| Test object's `Retain until date` (`2026-05-09T07:41:36Z`) < now (`2026-05-11T17:57Z`) — retention elapsed by ~2d 10h | ✓ |
| Delete object version succeeded post-expiry (proves Compliance mode releases lock at retention end) | ✓ |
| All object versions + delete markers cleaned up | ✓ |
| Throwaway bucket deleted | ✓ |
| `aws s3api head-bucket` returns 404 / NoSuchBucket | ✓ |

**V5A gate PASS:** Object Lock Compliance mode + retention-end-release behavior validated against AWS production. Same configuration is now safe to apply to the production CloudTrail org-trail bucket in Task 3.

**Plan 02-08 step 12 cleared to deploy `logging-stack.ts`.**

---

## Evidence (verbatim CLI output)

### Step 1 — `head-bucket` (pre-test, confirm bucket exists)

```
$ aws s3api head-bucket --bucket standard-objectlock-test-2026-05-08-delete-me \
    --profile standard-deployment-StandardInfraDeploy
{
    "BucketArn": "arn:aws:s3:::standard-objectlock-test-2026-05-08-delete-me",
    "BucketRegion": "us-east-1",
    "AccessPointAlias": false
}
```

### Step 2 — `get-object-lock-configuration`

```
{
    "ObjectLockConfiguration": {
        "ObjectLockEnabled": "Enabled",
        "Rule": {
            "DefaultRetention": {
                "Mode": "COMPLIANCE",
                "Days": 1
            }
        }
    }
}
```

### Step 3 — `list-object-versions` (pre-test inventory)

1 locked version + 1 delete marker:

- Version: `test-file.txt` VersionId=`aEuYWRym5.NfF1zcYnB4xUC_pFYYYFJO` LastModified=`2026-05-08T07:41:37Z`
- DeleteMarker: `test-file.txt` VersionId=`Lvctztlw9G50gX7vF7QljoYKIlC6YMyK` LastModified=`2026-05-08T07:43:23Z`

### Step 4 — `get-object-retention` (confirm RetainUntilDate < now)

```
{
    "Retention": {
        "Mode": "COMPLIANCE",
        "RetainUntilDate": "2026-05-09T07:41:36.152000+00:00"
    }
}
```

### Step 5 — **V5A test:** `delete-object` on formerly-locked version (must succeed)

```
$ aws s3api delete-object --bucket standard-objectlock-test-2026-05-08-delete-me \
    --key test-file.txt \
    --version-id "aEuYWRym5.NfF1zcYnB4xUC_pFYYYFJO" \
    --profile standard-deployment-StandardInfraDeploy
{
    "VersionId": "aEuYWRym5.NfF1zcYnB4xUC_pFYYYFJO"
}
# exit 0
```

**Interpretation:** A version that was locked under `COMPLIANCE` mode with `Days=1` retention is permanently deletable once `RetainUntilDate` has passed. No `AccessDenied`, no `ObjectLockRetentionNotMet`. **This is the V5A gate's load-bearing claim.**

### Step 6 — Cleanup: delete the delete-marker

```
$ aws s3api delete-object ... --version-id "Lvctztlw9G50gX7vF7QljoYKIlC6YMyK"
{
    "DeleteMarker": true,
    "VersionId": "Lvctztlw9G50gX7vF7QljoYKIlC6YMyK"
}
# exit 0
```

### Step 7 — Bucket empty confirmation

```
$ aws s3api list-object-versions --bucket standard-objectlock-test-2026-05-08-delete-me ...
{
    "RequestCharged": null,
    "Prefix": ""
}
# No Versions[] or DeleteMarkers[] keys returned → bucket is empty
```

### Step 8 — `delete-bucket`

```
$ aws s3api delete-bucket --bucket standard-objectlock-test-2026-05-08-delete-me ...
# exit 0 (no output on success)
```

### Step 9 — Post-delete `head-bucket` (expect 404)

```
$ aws s3api head-bucket --bucket standard-objectlock-test-2026-05-08-delete-me ...
An error occurred (404) when calling the HeadBucket operation: Not Found
# exit 254
```

---

## Implications for production org-trail bucket

The production org-trail bucket `standard-cloudtrail-orgtrail-<mgmt-account-id>-us-east-1` (Plan 02-08 Task 2 `logging-stack.ts`; renamed from `23-street-*` per the AWS-visible-identifier naming feedback 2026-05-11) applies:

- `ObjectLockEnabled=true`
- `ObjectLockConfiguration.Mode=COMPLIANCE`
- `ObjectLockConfiguration.Days=2555` (7 years)
- `VersioningConfiguration.Status=Enabled`
- `MFADelete=Enabled` (per D-22-Lifecycle; note throwaway bucket had `MFADelete=Disabled` — not a load-bearing difference for the lock-release test, which validated `Mode=COMPLIANCE` semantics only)

The lock-release semantics validated here generalize: an object locked under Compliance mode with N-day retention is **deletable on day N+1 by any principal with `s3:DeleteObjectVersion`** (subject to bucket policy + MFA Delete + IAM). The retention window cannot be shortened mid-lock, but expiry is clean. This matches AWS documentation and was the load-bearing claim Plan 02-08 needed to validate before applying the same config with a 7-year window.

**Production-bucket deletion remains gated** by the standard guardrails:
- bucket policy denies all access except CloudTrail service-principal write + cross-account audit role read
- MFA Delete enabled (requires root MFA token to remove versioning or delete versioned objects)
- account+bucket-level Block Public Access
- KMS CMK separate-key gate (versions are encrypted with a CMK whose key policy is also locked down)

V5A only proves the **time-based lock-release** primitive. The other guardrails are layered on top.

---

**Gate status:** ✓ PASS → Plan 02-08 Task 2 (author stacks) and Task 3 (`cdk deploy logging-stack`) are unblocked.
