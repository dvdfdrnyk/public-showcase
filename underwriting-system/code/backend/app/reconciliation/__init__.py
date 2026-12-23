"""Per-month reconciliation gate (req 6) — the SPEC correctness backstop (D-09).

``reconcile.reconcile_month`` is the $0.01 monthly identity (opening + credits − debits vs
stated closing) with an explanation-layer ``inputs`` block; ``running_balance.recompute_running``
recomputes the printed daily running balance and localizes the first mid-month break. The
runner persists the verdict as a ReconResult row (see ``app.jobs.runner.reconcile_and_store``).
"""

from app.reconciliation.reconcile import TOLERANCE, reconcile_month
from app.reconciliation.running_balance import recompute_running

__all__ = ["TOLERANCE", "reconcile_month", "recompute_running"]
