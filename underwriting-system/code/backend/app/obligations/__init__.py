"""§8 non-MCA obligation classification (REQ-2).

Descriptor-based classification of recurring non-MCA obligations (payroll / lease / EFTPS tax /
insurance / SaaS / term-loan) plus a DSCR proxy. Advisory only -- no category detection blocks
processing. The classifier keys on the DESCRIPTOR TOKEN, never the dollar amount (D-15).

This package defines NO §12 capacity multiples -- the house advance configuration lives ONLY in
``app.scrub.capacity_config`` (D-10 single-source). Do not add it here.
"""
