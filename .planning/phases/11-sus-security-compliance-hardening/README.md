[Showcase](../../../README.md) › [Underwriting system](../../../underwriting-system/README.md) › [Planning](../../../underwriting-system/PLANNING.md) › **Phase 11: Security and compliance hardening**

# Phase 11: Security and compliance hardening

**Goal:** A security review of the architecture with 23 Street's virtual CISO, a teammate's security agent: 20 security requirements, guardrails and blocking gates for the hardening phase. Scoped, not built.

**Back to planning for:** [Underwriting system](../../../underwriting-system/PLANNING.md)

## A second agent's review

I designed the underwriting system's architecture and planned to harden it for its MVP stage. The
design then went through a security review with 23 Street's virtual CISO, a teammate's security
agent grounded in 12 security and privacy frameworks (NIST CSF 2.0, CIS Controls, MITRE ATT&CK and
others) that cites a source for every control it names. It ran a security discussion on the
statement-parsing design and turned it into a build handoff; that security analysis was shared work
with the teammate.

The advisory in this folder anchors that handoff as this phase's input:
- **20 security requirements, each with a way to verify it:** for example a sandboxed parser with
  no outbound network access, malware screening before any file is parsed, and verified deletion
  of temporary files.
- **A check against the decisions already locked** in the earlier phases.
- **The line between the functional work** in phase 10.5 and the hardening here.

The phase was scoped but not built. The discussion thread, the vendor assessments and the parser
proof-of-concept the advisory cites are not part of this copy.

**In this folder:** no plans. See [how to read a phase](../../README.md#how-to-read-a-phase) for what each file type records.

## Phase documents

| File | What it is |
|---|---|
| [11-CISO-SECURITY-ADVISORY.md](11-CISO-SECURITY-ADVISORY.md) | Phase 11: SUS Security & Compliance Hardening: CISO Security Advisory (anchor) |

---

[Showcase](../../../README.md) › [Underwriting system](../../../underwriting-system/README.md) › [Planning](../../../underwriting-system/PLANNING.md) › **Phase 11: Security and compliance hardening**
