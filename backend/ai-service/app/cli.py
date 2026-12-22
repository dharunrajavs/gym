"""CLI runner so Node/Express backend can execute Python analytics directly on stored DB records."""
from __future__ import annotations

import json
import sys

from app.services.analysis_service import run_trainee_analysis


def main() -> None:
    raw = sys.stdin.read()
    payload = json.loads(raw)
    result = run_trainee_analysis(payload)
    sys.stdout.write(json.dumps(result))


if __name__ == "__main__":
    main()
