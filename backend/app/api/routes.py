import json
import uuid
from typing import Any, Dict
from fastapi import APIRouter, Depends, HTTPException
import httpx
from sqlalchemy.orm import Session

from app.db.database import get_db
from app.db.models import EndpointRecord, RunLogRecord, SwaggerSpec, TestCaseRecord
from app.schemas.contracts import (
    ExecuteRunRequest,
    SwaggerImportRequest,
    SwaggerImportResponse,
    ValidateTestsRequest,
    ValidateTestsResponse,
)
from app.services.coverage import build_coverage_report
from app.services.parser import load_openapi_content, parse_endpoints
from app.services.runner import execute_test_cases
from app.services.validator import validate_test_spec

router = APIRouter(prefix="/api", tags=["api"])


@router.post("/swagger/import", response_model=SwaggerImportResponse)
async def import_swagger(payload: SwaggerImportRequest, db: Session = Depends(get_db)):
    raw = payload.content
    if not raw and payload.url:
        async with httpx.AsyncClient(timeout=15.0) as client:
            resp = await client.get(payload.url)
            resp.raise_for_status()
            raw = resp.text
    if not raw:
        raise HTTPException(status_code=400, detail="Missing content or url")

    doc = load_openapi_content(raw)
    spec_id = str(uuid.uuid4())
    db.add(SwaggerSpec(id=spec_id, name=payload.name, source_url=payload.url, raw_spec_json=json.dumps(doc)))

    endpoints_out = []
    for ep in parse_endpoints(doc):
        rec = EndpointRecord(
            id=f"{spec_id}_{ep['endpoint_key']}",
            spec_id=spec_id,
            endpoint_key=ep["endpoint_key"],
            path=ep["path"],
            method=ep["method"],
            summary=ep["summary"],
            operation_id=ep["operation_id"],
            rules_json=json.dumps(ep["rules"]),
            rule_hash=ep["rule_hash"],
        )
        db.add(rec)
        endpoints_out.append({"endpoint_id": rec.id, **ep})

    db.commit()
    return {"spec_id": spec_id, "endpoints_count": len(endpoints_out), "endpoints": endpoints_out}


@router.get("/endpoints")
def list_endpoints(spec_id: str, db: Session = Depends(get_db)):
    rows = db.query(EndpointRecord).filter(EndpointRecord.spec_id == spec_id).all()
    return [
        {
            "endpoint_id": r.id,
            "path": r.path,
            "method": r.method,
            "summary": r.summary,
            "operation_id": r.operation_id,
            "rules": json.loads(r.rules_json),
            "rule_hash": r.rule_hash,
        }
        for r in rows
    ]


@router.post("/tests/validate", response_model=ValidateTestsResponse)
def validate_tests(payload: ValidateTestsRequest, db: Session = Depends(get_db)):
    results = []
    for tc in payload.test_cases:
        ep = db.query(EndpointRecord).filter(EndpointRecord.id == tc.get("endpoint_id")).first()
        expected_hash = ep.rule_hash if ep else None
        body_schema = json.loads(ep.rules_json).get("request_body_schema") if ep else None
        status, errors = validate_test_spec(tc, expected_rule_hash=expected_hash, body_schema=body_schema)
        results.append({"test_id": tc.get("test_id"), "validation_status": status, "validation_errors": errors})
    return {"results": results}


@router.put("/tests/{test_id}")
def update_test(test_id: str, spec: Dict[str, Any], db: Session = Depends(get_db)):
    rec = db.query(TestCaseRecord).filter(TestCaseRecord.id == test_id).first()
    if not rec:
        raise HTTPException(status_code=404, detail="Test case not found")
    ep = db.query(EndpointRecord).filter(EndpointRecord.id == rec.endpoint_id).first()
    expected_hash = ep.rule_hash if ep else None
    body_schema = json.loads(ep.rules_json).get("request_body_schema") if ep else None
    status, errors = validate_test_spec(spec, expected_rule_hash=expected_hash, body_schema=body_schema)
    rec.spec_json = json.dumps(spec)
    rec.validation_status = status
    rec.validation_errors_json = json.dumps(errors)
    db.commit()
    return {"test_id": test_id, "validation_status": status, "validation_errors": errors}


@router.post("/runs/execute")
async def run_execute(payload: ExecuteRunRequest, db: Session = Depends(get_db)):
    out = await execute_test_cases(payload.run_batch_id, payload.test_cases, payload.base_url)
    for r in out["results"]:
        db.add(
            RunLogRecord(
                run_batch_id=out["run_batch_id"],
                test_case_id=r["test_id"],
                endpoint_id=r.get("endpoint_id") or "",
                overall_status=r["overall_status"],
                result_json=json.dumps(r),
            )
        )
    db.commit()
    return out


@router.get("/runs/{batch_id}/coverage")
def get_coverage(batch_id: str, spec_id: str, db: Session = Depends(get_db)):
    ep_rows = db.query(EndpointRecord).filter(EndpointRecord.spec_id == spec_id).all()
    log_rows = db.query(RunLogRecord).filter(RunLogRecord.run_batch_id == batch_id).all()
    endpoints = [{"id": e.id, "method": e.method, "path": e.path} for e in ep_rows]
    logs = [json.loads(l.result_json) for l in log_rows]
    return build_coverage_report(batch_id, endpoints, logs)
