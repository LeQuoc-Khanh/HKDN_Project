from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.db import crud
from app.db.database import get_db
from app.schemas.contracts import (
    RunExecuteRequest,
    RunExecuteResponse,
    RunSummary,
)

router = APIRouter(prefix="/api/runs", tags=["Runs"])


@router.post("/execute", response_model=RunExecuteResponse)
async def execute_run(payload: RunExecuteRequest, db: Session = Depends(get_db)):
    # TODO (TV 4 - Test Runner): Gọi app.services.runner.execute_batch(...)
    # + app.services.coverage.calculate_coverage(...) và lưu crud.bulk_create_run_logs(...)
    raise HTTPException(
        status_code=501,
        detail="Test Runner Engine chưa được triển khai (TV 4 phụ trách).",
    )


@router.get("/{run_batch_id}", response_model=RunExecuteResponse)
def get_run_batch(run_batch_id: str, db: Session = Depends(get_db)):
    logs = crud.get_run_logs_by_batch(db, run_batch_id)
    if not logs:
        raise HTTPException(status_code=404, detail="Run batch không tồn tại")

    results = [crud.to_execution_result(log) for log in logs]
    passed = sum(1 for r in results if r.overall_status == "PASS")
    failed = sum(1 for r in results if r.overall_status == "FAIL")
    errors = sum(1 for r in results if r.overall_status == "ERROR")

    return RunExecuteResponse(
        run_batch_id=run_batch_id,
        summary=RunSummary(
            total=len(results),
            passed=passed,
            failed=failed,
            errors=errors,
            endpoint_coverage_pct=0.0,
            method_coverage_pct=0.0,
        ),
        results=results,
    )
