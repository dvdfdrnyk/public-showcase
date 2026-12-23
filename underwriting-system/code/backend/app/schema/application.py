"""Canonical merchant-application schema (pydantic 2.x) — the validated target of the
application parser (the parallel, additive parser for ``DealFile.fileType = 'application'``).

This is a SEPARATE shape from :class:`app.schema.canonical.CanonicalStatement` (the bank-statement
target) — an application is a one-page form (owner + business + request fields), not a ledger.
The application parser normalizes a signed merchant application PDF to a ``CanonicalApplication``,
then the worker persists ONLY the non-sensitive fields into ``deal.record_details`` (the editable
merchant-record JSON the api already owns; see api/src/deals/deals.service.ts ``RecordDetails`` /
``toRecordView``). No new DB table is introduced.

PII HARD CONSTRAINT (Phase 11 gate, see APPLICATION-PARSER-SPEC.md §4): owner **SSN / date of
birth / home address** are the three sensitive fields. They are extracted onto the canonical
object IN MEMORY (the parser sees them), but they are NEVER persisted at rest — the persistence
split (:meth:`CanonicalApplication.to_record_details`) drops them, and they are re-derived
transiently at retrieval (``GET /deals/:id/record`` re-parses the stored application). ``sensitive``
flags on the owner model mark exactly which fields must never reach the database.

All money is ``Decimal`` (never float). Every value field is OPTIONAL: a form field the applicant
left blank — or that this variant's field map does not define — yields ``None`` (NEVER fabricated),
mirroring the §1 statement-identity convention (null = the source did not print it).
"""

from __future__ import annotations

from datetime import date
from decimal import Decimal

from pydantic import BaseModel, ConfigDict, Field


class ApplicationOwner(BaseModel):
    """One business owner from the application's owner block.

    The first five fields are the NON-SENSITIVE contact + ownership fields persisted into
    ``record_details.owners`` (they mirror the api ``OwnerRecordView`` non-sensitive keys). The
    last three (``ssn`` / ``date_of_birth`` / ``home_address``) are SENSITIVE: extracted in-memory
    so retrieval can surface them transiently, but stripped by :meth:`to_record_details` and never
    written to the DB (Phase 11 PII gate).
    """

    model_config = ConfigDict(extra="forbid")

    first_name: str | None = None
    last_name: str | None = None
    email: str | None = None
    phone: str | None = None
    # 0..100; a percent the form prints (e.g. "100%" or "50") parsed to a Decimal.
    ownership_pct: Decimal | None = None

    # --- SENSITIVE (never persisted at rest; re-parsed at retrieval, Phase 11 gate) -------------
    ssn: str | None = None
    date_of_birth: date | None = None
    home_address: str | None = None

    def non_sensitive(self) -> dict:
        """The five non-sensitive owner fields, camelCased for ``record_details.owners`` (the api shape)."""
        return {
            "firstName": self.first_name or "",
            "lastName": self.last_name or "",
            "email": self.email or "",
            "phone": self.phone or "",
            "ownershipPct": (
                float(self.ownership_pct) if self.ownership_pct is not None else None
            ),
        }

    def sensitive(self) -> dict:
        """The three sensitive owner fields, camelCased for the retrieval-time merge (NEVER stored)."""
        return {
            "ssn": self.ssn or "",
            "dateOfBirth": self.date_of_birth.isoformat() if self.date_of_birth else "",
            "homeAddress": self.home_address or "",
        }


class ApplicationBusiness(BaseModel):
    """The business-identity block. None for any field the form does not print (never fabricated)."""

    model_config = ConfigDict(extra="forbid")

    legal_name: str | None = None
    dba: str | None = None
    ein: str | None = None
    naics: str | None = None
    industry_name: str | None = None
    entity_type: str | None = None
    state: str | None = None
    business_start_date: date | None = None
    business_address: str | None = None
    secondary_address: str | None = None
    city: str | None = None
    zip: str | None = None
    phone: str | None = None
    email: str | None = None

    def record_extras(self) -> dict:
        """The business ``extras`` persisted into ``record_details.business`` (the api ``BusinessRecordView``
        keys that live in the JSON column, NOT the scalar Deal columns). camelCased; blanks dropped so a
        partial parse never overwrites an existing key with ``""`` (mirrors the api ``definedOnly`` merge)."""
        extras = {
            "industryName": self.industry_name,
            "businessStartDate": (
                self.business_start_date.isoformat() if self.business_start_date else None
            ),
            "businessAddress": self.business_address,
            "secondaryAddress": self.secondary_address,
            "city": self.city,
            "zip": self.zip,
        }
        return {k: v for k, v in extras.items() if v}


class ApplicationRequest(BaseModel):
    """The funding-request block."""

    model_config = ConfigDict(extra="forbid")

    requested_amount: Decimal | None = None
    use_of_funds: str | None = None

    def record_extras(self) -> dict:
        """The request fields persisted into ``record_details.business`` (requestedAmount + useOfFunds
        live alongside the business extras in the api shape). camelCased; blanks dropped."""
        extras = {
            "requestedAmount": (
                f"{self.requested_amount:.2f}" if self.requested_amount is not None else None
            ),
            "useOfFunds": self.use_of_funds,
        }
        return {k: v for k, v in extras.items() if v}


class ApplicationParseMetadata(BaseModel):
    """Per-parse metering for an application parse (the application analogue of ``ParseMetadata``).

    ``variant_id`` is the field map that matched (or ``"unknown"`` when no variant's label signature
    matched — the needs-attention route). ``parse_path`` is always ``"application-text-layer"`` (the
    pdfplumber word-geometry path; applications never reach OCR — Phase 11)."""

    model_config = ConfigDict(extra="allow")

    path: str
    parser_version: str
    variant_id: str
    parse_path: str = "application-text-layer"
    latency_ms: int = Field(ge=0)
    warnings: list[str] = Field(default_factory=list)


class CanonicalApplication(BaseModel):
    """A parsed merchant application: owners + business + request + parse metadata.

    Produced by ``app.parsing.application.normalize_application``; consumed by the worker's
    ``persist_application`` (non-sensitive -> ``record_details``) and by the retrieval re-parse
    (sensitive owner fields, transient). The sensitive owner fields live on this object in memory
    but are dropped by :meth:`to_record_details`.
    """

    model_config = ConfigDict(extra="forbid")

    owners: list[ApplicationOwner] = Field(default_factory=list)
    business: ApplicationBusiness = Field(default_factory=ApplicationBusiness)
    request: ApplicationRequest = Field(default_factory=ApplicationRequest)
    metadata: ApplicationParseMetadata

    def to_scalars(self) -> dict:
        """The non-sensitive SCALAR Deal columns the application provides (camelCase), for OVERRIDE
        persistence on upload — these are the identity columns the api stores directly on the deal row
        (not in record_details). Only NON-empty keys are returned, so a field the form lacks (e.g. DBA
        or NAICS) never clobbers an existing column with null. No sensitive field is ever a scalar."""
        b = self.business
        scalars = {
            "legalName": b.legal_name,
            "dba": b.dba,
            "ein": b.ein,
            "naics": b.naics,
            "entityType": b.entity_type,
            "state": b.state,
        }
        return {k: v for k, v in scalars.items() if v}

    def to_record_details(self) -> dict:
        """The NON-SENSITIVE ``record_details`` JSON to persist on the deal (owners[] + business{}).

        Matches the api ``RecordDetails`` shape exactly (owners with the five non-sensitive keys;
        business extras + requestedAmount/useOfFunds). The three sensitive owner fields are NOT
        included — this is the at-rest persistence boundary (Phase 11 PII gate). ``owners`` is
        always present (possibly empty) so a re-parse fully replaces the prior owners set rather
        than leaving a stale back-filled card (see api ``toRecordView`` owners precedence)."""
        business = {**self.business.record_extras(), **self.request.record_extras()}
        record: dict = {"owners": [o.non_sensitive() for o in self.owners]}
        if business:
            record["business"] = business
        return record

    def sensitive_owners(self) -> list[dict]:
        """The per-owner SENSITIVE fields (ssn/dob/home), positionally aligned with ``owners`` — the
        transient retrieval merge. NEVER persisted; computed on the fly when ``GET /record`` re-parses."""
        return [o.sensitive() for o in self.owners]

    def to_autofill(self) -> dict:
        """The FULL FE-shaped record (camelCase) for in-session form auto-fill on upload — the business
        identity AND owners INCLUDING the sensitive three. This is the upload session's transient view:
        the FE fills the Merchant Profile form from it; the sensitive fields are never persisted (the
        PATCH whitelist + the read-only fields enforce that). Mirrors the api BusinessRecord/OwnerRecord
        shapes. Business keys are emitted only when non-empty so the FE MERGES over existing values
        (the application fills the blanks/overrides what it knows, leaving fields it lacks untouched)."""
        b = self.business
        business = {
            "legalName": b.legal_name,
            "dba": b.dba,
            "ein": b.ein,
            "naics": b.naics,
            "entityType": b.entity_type,
            "industryName": b.industry_name,
            "state": b.state,
            "businessStartDate": b.business_start_date.isoformat() if b.business_start_date else None,
            "businessAddress": b.business_address,
            "secondaryAddress": b.secondary_address,
            "city": b.city,
            "zip": b.zip,
            "requestedAmount": (
                f"{self.request.requested_amount:.2f}" if self.request.requested_amount is not None else None
            ),
            "useOfFunds": self.request.use_of_funds,
        }
        owners = [
            {
                "firstName": o.first_name or "",
                "lastName": o.last_name or "",
                "email": o.email or "",
                "phone": o.phone or "",
                "ownershipPct": float(o.ownership_pct) if o.ownership_pct is not None else None,
                "ssn": o.ssn or "",
                "dateOfBirth": o.date_of_birth.isoformat() if o.date_of_birth else "",
                "homeAddress": o.home_address or "",
            }
            for o in self.owners
        ]
        return {"business": {k: v for k, v in business.items() if v}, "owners": owners}
