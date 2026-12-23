"""Derived-metrics scrub (req 8/13).

``metrics`` holds the Decimal scrub formulas (true_revenue, ADB, negative_days, nsf_count,
deposit_count/consistency, month_over_month_trend), each returning ``(value, inputs)`` where
inputs is the explanation layer. ``explanation`` wraps each metric into a uniform
``{name, value, inputs}`` MetricRecord and persists it as a ScrubMetric row (the explanation
invariant, req 13). All metrics compute from canonical transactions only.
"""
