from typing import List, Optional
from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session

from app.db import crud
from app.db.database import get_db
from app.schemas.contracts import (
    DeclarativeTestSpec,
    TestBulkDeleteRequest,
    TestGenerateRequest,
    TestValidateRequest,
)
from app.services import ai_generator, validator

router = APIRouter(prefix="/api/tests", tags=["Tests"])


@router.post("/generate", response_model=List[DeclarativeTestSpec])
def generate_tests(payload: TestGenerateRequest, db: Session = Depends(get_db)):
    spec = crud.get_swagger_spec(db, payload.spec_id)
    if not spec:
        raise HTTPException(status_code=404, detail="Swagger spec không tồn tại")

    all_endpoints = crud.get_endpoints_by_spec(db, payload.spec_id)
    if not all_endpoints:
        raise HTTPException(status_code=400, detail="Swagger spec chưa có endpoint nào")

    target_endpoints = crud.get_endpoints_by_ids(db, payload.spec_id, payload.endpoint_ids)
    if not target_endpoints:
        raise HTTPException(status_code=404, detail="Không tìm thấy endpoint nào để sinh test")

    generated = ai_generator.generate_tests_for_endpoints(
        target_endpoints=target_endpoints,
        all_spec_endpoints=all_endpoints,
    )
    if payload.replace_existing:
        crud.delete_test_cases_by_endpoint_ids(
            db, [ep.id for ep in target_endpoints]
        )
    saved_rows = crud.bulk_create_test_cases(db, generated)
    return [crud.to_declarative_test_spec(r) for r in saved_rows]


@router.post("/validate", response_model=List[DeclarativeTestSpec])
def validate_tests(payload: TestValidateRequest, db: Session = Depends(get_db)):
    rows = crud.get_test_cases_by_ids(db, payload.test_case_ids)
    if not rows:
        raise HTTPException(status_code=404, detail="Không tìm thấy test case nào")

    updated_specs: List[DeclarativeTestSpec] = []
    for row in rows:
        endpoint = row.endpoint
        if not endpoint:
            continue
        test_spec = crud.to_declarative_test_spec(row)
        status, errors = validator.validate_single_test_spec(test_spec, endpoint)
        updated_row = crud.update_test_validation(db, row.id, status, errors)
        if updated_row:
            updated_specs.append(crud.to_declarative_test_spec(updated_row))

    return updated_specs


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

    # Automatically re-run Static Validation Gate whenever a test is edited
    if row.endpoint:
        updated_spec = crud.to_declarative_test_spec(row)
        status, errors = validator.validate_single_test_spec(updated_spec, row.endpoint)
        row = crud.update_test_validation(db, row.id, status, errors) or row

    return crud.to_declarative_test_spec(row)


@router.post("/bulk-delete")
def bulk_delete_tests(payload: TestBulkDeleteRequest, db: Session = Depends(get_db)):
    deleted_count = crud.delete_test_cases_by_ids(db, payload.test_case_ids)
    return {"deleted_count": deleted_count}


@router.delete("/{test_id}")
def delete_test(test_id: str, db: Session = Depends(get_db)):
    row = crud.get_test_case(db, test_id)
    if not row:
        raise HTTPException(status_code=404, detail="Test case không tồn tại")
    db.delete(row)
    db.commit()
    return {"deleted": True, "test_id": test_id}
