"""Reporting artifacts (req 8 — the scrub summary sheet).

``summary_pdf`` renders a one-page institutional summary sheet for a scrubbed deal with
reportlab (pure-Python, no system deps): the headline scrub metrics, the detected positions,
and the per-month recon verdicts. weasyprint (design-token CSS fidelity) is deferred per
RESEARCH Open Q3; this is a data PDF, assembled into the full submission package in 10-13.
"""
