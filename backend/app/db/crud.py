from typing import Any, Dict, List, Optional
from sqlalchemy.orm import Session

from app.db.models import (
    EndpointModel,
    RunLogModel,
    SrsAnalysisModel,
    SwaggerSpecModel,
    TestCaseModel,
)
from app.schemas.contracts import (
    BusinessStateTier,
    DeclarativeTestSpec,
    EndpointSpec,
    ExecutionResult,
    ExecutionTiers,
    HttpStatusTier,
    ResponseSchemaTier,
)


# ==========================================
# CONVERTERS (ORM Model -> Pydantic Contract)
# ==========================================
def to_endpoint_spec(model: EndpointModel) -> EndpointSpec:
    body_required = list((model.body_schema or {}).get("required", []))
    param_required = [
        name
        for name, schema in (model.params_schema or {}).items()
        if isinstance(schema, dict) and schema.get("required")
    ]
    required_fields = list(dict.fromkeys(param_required + body_required))

    return EndpointSpec(
        endpoint_id=model.id,
        path=model.path,
        method=model.method,
        summary=model.summary or "",
        required_fields=required_fields,
        params_schema=model.params_schema or {},
        body_schema=model.body_schema or {},
        rules=model.rules_json or {},
        rule_hash=model.rule_hash,
    )


def to_declarative_test_spec(model: TestCaseModel) -> DeclarativeTestSpec:
    data = dict(model.spec_json or {})
    data["test_id"] = model.id
    data["endpoint_id"] = model.endpoint_id
    data["field_path"] = model.field_path
    data["rule_hash"] = model.rule_hash
    data["test_type"] = model.test_type
    data["title"] = model.title
    data["validation_status"] = model.validation_status
    data["validation_errors"] = model.validation_errors or []
    return DeclarativeTestSpec.model_validate(data)


def to_execution_result(model: RunLogModel) -> ExecutionResult:
    expected_status = 200
    if model.test_case and isinstance(model.test_case.spec_json, dict):
        expected_status = (
            model.test_case.spec_json.get("assertions", {}).get("expected_status", 200)
        )

    actual_status = None
    tier_meta: Dict[str, Any] = {}
    if isinstance(model.response_received, dict):
        actual_status = model.response_received.get("status_code")
        tier_meta = model.response_received.get("_tier_meta", {})

    default_failure_cat = (
        "NONE"
        if model.status == "PASS"
        else ("SETUP_ERROR" if model.status == "ERROR" else "UNEXPECTED_FAILURE")
    )

    return ExecutionResult(
        run_batch_id=model.run_batch_id,
        test_id=model.test_case_id,
        overall_status=model.status,
        failure_category=tier_meta.get("failure_category", default_failure_cat),
        tiers=ExecutionTiers(
            http_status=HttpStatusTier(
                passed=bool(model.status_check),
                expected=expected_status,
                actual=actual_status,
            ),
            response_schema=ResponseSchemaTier(
                passed=bool(model.schema_check),
                errors=tier_meta.get("schema_errors", []),
            ),
            business_state=BusinessStateTier(
                passed=bool(model.business_check),
                detail=tier_meta.get("business_detail", ""),
            ),
        ),
        teardown_status=model.teardown_status or "SKIPPED",
        latency_ms=model.latency_ms or 0,
        request_sent=model.request_sent,
        response_received=model.response_received,
    )


# ==========================================
# 1. SWAGGER SPECS CRUD
# ==========================================
def create_swagger_spec(
    db: Session,
    name: str,
    raw_spec_json: Dict[str, Any],
    version: str = "V1",
) -> SwaggerSpecModel:
    spec = SwaggerSpecModel(
        name=name,
        version=version,
        raw_spec_json=raw_spec_json,
    )
    db.add(spec)
    db.commit()
    db.refresh(spec)
    return spec


def get_swagger_spec(db: Session, spec_id: str) -> Optional[SwaggerSpecModel]:
    return db.query(SwaggerSpecModel).filter(SwaggerSpecModel.id == spec_id).first()


def list_swagger_specs(db: Session) -> List[SwaggerSpecModel]:
    return (
        db.query(SwaggerSpecModel)
        .order_by(SwaggerSpecModel.created_at.desc())
        .all()
    )


def save_srs_analysis(
    db: Session,
    spec_id: str,
    srs_name: str,
    srs_content: str,
    mapping_json: Dict[str, Any],
) -> SrsAnalysisModel:
    row = SrsAnalysisModel(
        spec_id=spec_id,
        srs_name=srs_name,
        srs_content=srs_content,
        mapping_json=mapping_json,
    )
    db.add(row)
    db.commit()
    db.refresh(row)
    return row


def get_latest_srs_analysis(db: Session, spec_id: str) -> Optional[SrsAnalysisModel]:
    return (
        db.query(SrsAnalysisModel)
        .filter(SrsAnalysisModel.spec_id == spec_id)
        .order_by(SrsAnalysisModel.created_at.desc())
        .first()
    )


# ==========================================
# 2. ENDPOINTS CRUD
# ==========================================
def bulk_create_endpoints(
    db: Session,
    spec_id: str,
    endpoints: List[EndpointSpec],
) -> List[EndpointModel]:
    rows: List[EndpointModel] = []
    for ep in endpoints:
        row = EndpointModel(
            spec_id=spec_id,
            path=ep.path,
            method=ep.method,
            summary=ep.summary or "",
            params_schema=ep.params_schema,
            body_schema=ep.body_schema,
            rules_json=ep.rules,
            rule_hash=ep.rule_hash,
        )
        rows.append(row)
    db.add_all(rows)
    db.commit()
    for row in rows:
        db.refresh(row)
    return rows


def get_endpoints_by_spec(db: Session, spec_id: str) -> List[EndpointModel]:
    return (
        db.query(EndpointModel)
        .filter(EndpointModel.spec_id == spec_id)
        .order_by(EndpointModel.path.asc(), EndpointModel.method.asc())
        .all()
    )


def get_endpoints_by_ids(
    db: Session, spec_id: str, endpoint_ids: List[str]
) -> List[EndpointModel]:
    query = db.query(EndpointModel).filter(EndpointModel.spec_id == spec_id)
    if endpoint_ids:
        query = query.filter(EndpointModel.id.in_(endpoint_ids))
    return query.all()


# ==========================================
# 3. TEST CASES CRUD
# ==========================================
def bulk_create_test_cases(
    db: Session,
    specs: List[DeclarativeTestSpec],
) -> List[TestCaseModel]:
    rows: List[TestCaseModel] = []
    for tc in specs:
        row = TestCaseModel(
            endpoint_id=tc.endpoint_id,
            field_path=tc.field_path,
            rule_hash=tc.rule_hash,
            test_type=tc.test_type,
            title=tc.title,
            spec_json=tc.model_dump(mode="json"),
            validation_status=tc.validation_status,
            validation_errors=tc.validation_errors,
        )
        rows.append(row)
    db.add_all(rows)
    db.commit()
    for row in rows:
        db.refresh(row)
    return rows


def list_test_cases(
    db: Session,
    spec_id: Optional[str] = None,
    endpoint_id: Optional[str] = None,
    test_type: Optional[str] = None,
    validation_status: Optional[str] = None,
) -> List[TestCaseModel]:
    query = db.query(TestCaseModel)
    if spec_id:
        query = query.join(EndpointModel).filter(EndpointModel.spec_id == spec_id)
    if endpoint_id:
        query = query.filter(TestCaseModel.endpoint_id == endpoint_id)
    if test_type:
        query = query.filter(TestCaseModel.test_type == test_type)
    if validation_status:
        query = query.filter(TestCaseModel.validation_status == validation_status)
    return query.order_by(TestCaseModel.updated_at.desc()).all()


def get_test_case(db: Session, test_id: str) -> Optional[TestCaseModel]:
    return db.query(TestCaseModel).filter(TestCaseModel.id == test_id).first()


def get_test_cases_by_ids(db: Session, test_case_ids: List[str]) -> List[TestCaseModel]:
    if not test_case_ids:
        return []
    return db.query(TestCaseModel).filter(TestCaseModel.id.in_(test_case_ids)).all()


def delete_test_cases_by_endpoint_ids(db: Session, endpoint_ids: List[str]) -> int:
    if not endpoint_ids:
        return 0
    rows = (
        db.query(TestCaseModel)
        .filter(TestCaseModel.endpoint_id.in_(endpoint_ids))
        .all()
    )
    for row in rows:
        db.delete(row)
    db.commit()
    return len(rows)


def delete_test_cases_by_ids(db: Session, test_case_ids: List[str]) -> int:
    if not test_case_ids:
        return 0
    rows = (
        db.query(TestCaseModel)
        .filter(TestCaseModel.id.in_(test_case_ids))
        .all()
    )
    for row in rows:
        db.delete(row)
    db.commit()
    return len(rows)


def update_test_case(
    db: Session,
    test_id: str,
    updated_spec: DeclarativeTestSpec,
) -> Optional[TestCaseModel]:
    row = get_test_case(db, test_id)
    if not row:
        return None
    row.endpoint_id = updated_spec.endpoint_id
    row.field_path = updated_spec.field_path
    row.rule_hash = updated_spec.rule_hash
    row.test_type = updated_spec.test_type
    row.title = updated_spec.title
    row.spec_json = updated_spec.model_dump(mode="json")
    row.validation_status = updated_spec.validation_status
    row.validation_errors = updated_spec.validation_errors
    db.commit()
    db.refresh(row)
    return row


def update_test_validation(
    db: Session,
    test_id: str,
    validation_status: str,
    validation_errors: List[str],
) -> Optional[TestCaseModel]:
    row = get_test_case(db, test_id)
    if not row:
        return None
    row.validation_status = validation_status
    row.validation_errors = validation_errors
    spec_data = dict(row.spec_json or {})
    spec_data["validation_status"] = validation_status
    spec_data["validation_errors"] = validation_errors
    row.spec_json = spec_data
    db.commit()
    db.refresh(row)
    return row


# ==========================================
# 4. RUN LOGS CRUD
# ==========================================
def bulk_create_run_logs(
    db: Session,
    results: List[ExecutionResult],
) -> List[RunLogModel]:
    rows: List[RunLogModel] = []
    for res in results:
        response_payload = dict(res.response_received or {})
        response_payload["_tier_meta"] = {
            "schema_errors": res.tiers.response_schema.errors,
            "business_detail": res.tiers.business_state.detail,
            "failure_category": res.failure_category,
        }
        row = RunLogModel(
            run_batch_id=res.run_batch_id,
            test_case_id=res.test_id,
            status=res.overall_status,
            status_check=res.tiers.http_status.passed,
            schema_check=res.tiers.response_schema.passed,
            business_check=res.tiers.business_state.passed,
            latency_ms=res.latency_ms,
            request_sent=res.request_sent,
            response_received=response_payload,
            teardown_status=res.teardown_status,
        )
        rows.append(row)
    db.add_all(rows)
    db.commit()
    for row in rows:
        db.refresh(row)
    return rows


def get_run_logs_by_batch(db: Session, run_batch_id: str) -> List[RunLogModel]:
    return (
        db.query(RunLogModel)
        .filter(RunLogModel.run_batch_id == run_batch_id)
        .order_by(RunLogModel.executed_at.asc())
        .all()
    )


def list_run_batches(db: Session, limit: int = 20) -> List[Dict[str, Any]]:
    logs = (
        db.query(RunLogModel)
        .order_by(RunLogModel.executed_at.desc())
        .all()
    )
    batches: Dict[str, Dict[str, Any]] = {}
    for log in logs:
        bid = log.run_batch_id
        if bid not in batches:
            spec_id = (
                log.test_case.endpoint.spec_id
                if log.test_case and log.test_case.endpoint
                else None
            )
            batches[bid] = {
                "run_batch_id": bid,
                "spec_id": spec_id,
                "total": 0,
                "passed": 0,
                "failed": 0,
                "errors": 0,
                "executed_at": log.executed_at,
            }
        entry = batches[bid]
        entry["total"] += 1
        if log.status == "PASS":
            entry["passed"] += 1
        elif log.status == "FAIL":
            entry["failed"] += 1
        else:
            entry["errors"] += 1
    return list(batches.values())[:limit]
