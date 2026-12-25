from typing import List, Optional
from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session

from app.db import crud
from app.db.database import get_db
from app.schemas.contracts import (
    DeclarativeTestSpec,
    TestGenerateRequest,
    TestValidateRequest,
)

router = APIRouter(prefix="/api/tests", tags=["Tests"])


@router.post("/generate", response_model=List[DeclarativeTestSpec])
def generate_tests(payload: TestGenerateRequest, db: Session = Depends(get_db)):
    # TODO (TV 3 - AI Engineer): Gọi app.services.ai_generator + auto-heal
    # và lưu bằng crud.bulk_create_test_cases(...)
    raise HTTPException(
        status_code=501,
        detail="AI Test Generator chưa được triển khai (TV 3 phụ trách).",
    )


@router.post("/validate", response_model=List[DeclarativeTestSpec])
def validate_tests(payload: TestValidateRequest, db: Session = Depends(get_db)):
    # TODO (TV 2 - Backend Core): Gọi app.services.validator.validate_test_cases(...)
    # và cập nhật trạng thái bằng crud.update_test_validation(...)
    raise HTTPException(
        status_code=501,
        detail="Static Validation Gate chưa được triển khai (TV 2 phụ trách).",
    )


@router.get("", response_model=List[DeclarativeTestSpec])
def list_tests(
    spec_id: Optional[str] = Query(default=None),
    endpoint_id: Optional[str] = Query(default=None),
    test_type: Optional[str] = Query(default=None),
    validation_status: Optional[str] = Query(default=None),
    db: Session = Depends(get_db),
):
    rows = crud.list_test_cases(
        db,
        spec_id=spec_id,
        endpoint_id=endpoint_id,
        test_type=test_type,
        validation_status=validation_status,
    )
    return [crud.to_declarative_test_spec(r) for r in rows]


@router.put("/{test_id}", response_model=DeclarativeTestSpec)
def edit_test(
    test_id: str,
    payload: DeclarativeTestSpec,
    db: Session = Depends(get_db),
):
    row = crud.update_test_case(db, test_id, payload)
    if not row:
        raise HTTPException(status_code=404, detail="Test case không tồn tại")
    return crud.to_declarative_test_spec(row)
