-- Data migration (#2): back-fill the primary owner into record_details.owners for deals that predate
-- the editable merchant record — record_details has no owners yet, but a merchant name was captured at
-- intake (merchant_info.merchantName). Mirrors the read-time back-fill (ownerFromMerchantInfo) so the
-- intake owner persists into the single source of truth instead of being synthesized on every read.
--
-- Only the five non-sensitive owner fields are written; ssn / dob / home address are NEVER stored
-- (Phase 11 PII) and are added empty at read time. Idempotent + additive: it only touches deals with
-- NO owners key, so re-running is a no-op, and it is a no-op on a fresh database (no prior deals).
UPDATE "deal"
SET "record_details" = jsonb_set(
  COALESCE("record_details", '{}'::jsonb),
  '{owners}',
  jsonb_build_array(
    jsonb_build_object(
      'firstName', split_part(btrim("merchant_info"->>'merchantName'), ' ', 1),
      'lastName',
        CASE
          WHEN position(' ' in btrim("merchant_info"->>'merchantName')) > 0
          THEN btrim(substring(btrim("merchant_info"->>'merchantName') from position(' ' in btrim("merchant_info"->>'merchantName')) + 1))
          ELSE ''
        END,
      'email', '',
      'phone', '',
      'ownershipPct',
        CASE
          WHEN jsonb_typeof("merchant_info"->'ownershipPct') = 'number'
          THEN "merchant_info"->'ownershipPct'
          ELSE 'null'::jsonb
        END
    )
  ),
  true
)
WHERE ("record_details" IS NULL OR ("record_details"->'owners') IS NULL)
  AND "merchant_info" IS NOT NULL
  AND jsonb_typeof("merchant_info") = 'object'
  AND COALESCE(btrim("merchant_info"->>'merchantName'), '') <> '';
