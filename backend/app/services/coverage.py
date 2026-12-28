from datetime import datetime, timezone
from typing import Any, Dict, List

ALL_METHODS = {"GET", "POST", "PUT", "PATCH", "DELETE"}

def build_coverage_report(run_batch_id: str, endpoints: List[Dict[str, Any]], logs: List[Dict[str, Any]]) -> Dict[str, Any]:
    total_ep = len(endpoints)
    ep_by_id = {e["id"]: e for e in endpoints}

    covered_ids = sorted({l["endpoint_id"] for l in logs if l.get("endpoint_id") in ep_by_id})
    uncovered_ids = sorted([e["id"] for e in endpoints if e["id"] not in set(covered_ids)])

    covered_methods = {ep_by_id[eid]["method"].upper() for eid in covered_ids}
    spec_methods = {e["method"].upper() for e in endpoints} or {"GET", "POST", "PUT"}

    total = len(logs)
    passed = sum(1 for l in logs if l.get("overall_status") == "PASS")
    failed = sum(1 for l in logs if l.get("overall_status") == "FAIL")
    errored = sum(1 for l in logs if l.get("overall_status") == "ERROR")

    ep_pct = round((len(covered_ids) / total_ep) * 100, 1) if total_ep else 0.0
    method_pct = round((len(covered_methods) / len(spec_methods)) * 100, 1) if spec_methods else 0.0
    pass_rate = round((passed / total) * 100, 1) if total else 0.0

    dist = {
        "positive": {"total": 0, "passed": 0, "failed": 0},
        "negative": {"total": 0, "passed": 0, "failed": 0},
        "boundary": {"total": 0, "passed": 0, "failed": 0},
    }
    for l in logs:
        t = l.get("test_type", "positive")
        if t not in dist:
            dist[t] = {"total": 0, "passed": 0, "failed": 0}
        dist[t]["total"] += 1
        if l.get("overall_status") == "PASS":
            dist[t]["passed"] += 1
        else:
            dist[t]["failed"] += 1

    return {
        "run_batch_id": run_batch_id,
        "endpoint_coverage_pct": ep_pct,
        "method_coverage_pct": method_pct,
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "summary": {
            "total": total,
            "pass": passed,
            "fail": failed,
            "error": errored,
            "pass_rate_pct": pass_rate,
            "coverage_pct": ep_pct,
        },
        "covered_endpoints": covered_ids,
        "uncovered_endpoints": uncovered_ids,
        "distribution": dist,
    }
