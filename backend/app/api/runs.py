import os
from typing import Literal

from pydantic import BaseModel, HttpUrl, TypeAdapter, ValidationError
from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy.orm import Session

from app.core.config import settings
from app.db import crud
from app.db.database import get_db
from app.schemas.contracts import (
    RunExecuteRequest,
    RunExecuteResponse,
    RunSummary,
)
from app.services import runner

try:
    from app.services import coverage
except ImportError:
    coverage = None  # type: ignore[assignment]

router = APIRouter(prefix="/api/runs", tags=["Runs"])


@router.get("")
def list_runs(db: Session = Depends(get_db)):
    return crud.list_run_batches(db)


@router.post("/execute", response_model=RunExecuteResponse)
async def execute_run(payload: RunExecuteRequest, request: Request, db: Session = Depends(get_db)):
    spec = crud.get_swagger_spec(db, payload.spec_id)
    if not spec:
        raise HTTPException(status_code=404, detail="Swagger spec không tồn tại")

    if payload.test_case_ids:
        test_rows = crud.get_test_cases_by_ids(db, payload.test_case_ids)
    else:
        test_rows = crud.list_test_cases(db, spec_id=payload.spec_id)

    if not test_rows:
        raise HTTPException(status_code=400, detail="Không có test case nào để thực thi")

    return await runner.execute_batch(
        db=db,
        spec_id=payload.spec_id,
        test_rows=test_rows,
        target_base_url=payload.target_base_url,
        clients=getattr(request.app.state, "batch_clients", None),
    )


class RegressionComparison(BaseModel):
    test_id: str
    stable_key: str | None
    v1: str
    v2: str
    outcome: Literal["REGRESSION", "RECOVERED", "UNCHANGED", "INCONCLUSIVE"]


class RegressionResponse(RunExecuteResponse):
    baseline_batch_id: str
    comparisons: list[RegressionComparison]


def _outcome(before: str, after: str) -> str:
    if "ERROR" in (before, after):
        return "INCONCLUSIVE"
    if before == after:
        return "UNCHANGED"
    return "REGRESSION" if before == "PASS" else "RECOVERED"


@router.post("/regression/{baseline_batch_id}", response_model=RegressionResponse)
async def run_regression(baseline_batch_id: str, db: Session = Depends(get_db)):
    """Replay a recorded V1 batch on TARGET_BACKEND_V2_URL using the V1 assertions."""
    if baseline_batch_id.startswith("batch_v2_"):
        raise HTTPException(409, "Select a V1 baseline, not a V2 regression run")
    logs = crud.get_run_logs_by_batch(db, baseline_batch_id)
    if not logs:
        raise HTTPException(404, "V1 batch not found")

    urls = TypeAdapter(HttpUrl)
    try:
        target = urls.validate_python(os.getenv("TARGET_BACKEND_V2_URL", "").strip())
        source = urls.validate_python(settings.TARGET_BACKEND_V1_URL)
    except ValidationError:
        raise HTTPException(503, "Configure valid V1 and V2 backend URLs") from None
    v1 = str(source).rstrip("/")
    v2 = str(target).rstrip("/")
    if (v1 == v2 or target.username or target.password
            or target.query is not None or target.fragment is not None):
        raise HTTPException(503, "Configure a distinct V2 base URL without credentials or query")

    baseline = {}
    rows = []
    for log in logs:
        row = log.test_case
        if not row or not row.endpoint or row.id in baseline:
            raise HTTPException(409, "Missing or duplicate baseline test")
        if rows and row.endpoint.spec_id != rows[0].endpoint.spec_id:
            raise HTTPException(409, "Baseline contains multiple specifications")
        url = (log.request_sent or {}).get("url")
        if (url and not url.startswith(v1 + "/")) or (not url and log.status != "ERROR"):
            raise HTTPException(409, "Batch does not match the configured V1 backend")
        if row.updated_at and row.updated_at > log.executed_at:
            raise HTTPException(409, "Test changed since V1 run. Run a new baseline first")
        baseline[row.id] = (log.status, row.spec_json.get("stable_key"))
        rows.append(row)

    batch = await runner.execute_batch(
        db=db, spec_id=rows[0].endpoint.spec_id, test_rows=rows, target_base_url=v2,
        baseline_batch_id=baseline_batch_id,
    )
    comparisons = []
    for result in batch.results:
        before, key = baseline[result.test_id]
        comparisons.append(RegressionComparison(
            test_id=result.test_id, stable_key=key, v1=before, v2=result.overall_status,
            outcome=_outcome(before, result.overall_status),
        ))
    return RegressionResponse(
        **batch.model_dump(), baseline_batch_id=baseline_batch_id, comparisons=comparisons
    )


@router.get("/{run_batch_id}", response_model=RunExecuteResponse)
def get_run_batch(run_batch_id: str, db: Session = Depends(get_db)):
    logs = crud.get_run_logs_by_batch(db, run_batch_id)
    if not logs:
        raise HTTPException(status_code=404, detail="Run batch không tồn tại")

    results = [crud.to_execution_result(log) for log in logs]
    total = len(results)
    passed = sum(1 for r in results if r.overall_status == "PASS")
    failed = sum(1 for r in results if r.overall_status == "FAIL")
    errors = sum(1 for r in results if r.overall_status == "ERROR")
    setup_errors = sum(1 for r in results if r.failure_category == "SETUP_ERROR")
    executable_rate = round(((total - setup_errors) / total) * 100.0, 1) if total else 0.0

    spec_id = None
    tested_ep_ids = []
    for log in logs:
        if log.test_case and log.test_case.endpoint:
            spec_id = log.test_case.endpoint.spec_id
            tested_ep_ids.append(log.test_case.endpoint_id)

    ep_cov, method_cov = (0.0, 0.0)
    if spec_id and coverage is not None:
        all_eps = crud.get_endpoints_by_spec(db, spec_id)
        ep_cov, method_cov = coverage.calculate_coverage(all_eps, tested_ep_ids)

    return RunExecuteResponse(
        run_batch_id=run_batch_id,
        summary=RunSummary(
            total=total,
            passed=passed,
            failed=failed,
            errors=errors,
            setup_errors=setup_errors,
            executable_test_rate_pct=executable_rate,
            endpoint_coverage_pct=ep_cov,
            method_coverage_pct=method_cov,
        ),
        results=results,
    )
