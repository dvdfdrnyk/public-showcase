"""Wave 0 green smoke test.

Imports none of the heavy parsing libs (opendataloader/docling/EasyOCR), so it
runs without the full dependency install — it only proves the pytest runner is
wired and discovers tests under ``tests/`` per pyproject's testpaths.
"""


def test_smoke():
    assert 1 + 1 == 2
