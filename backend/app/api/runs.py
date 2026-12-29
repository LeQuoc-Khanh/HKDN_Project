from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy.orm import Session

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
        clients=request.app.state.batch_clients,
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
