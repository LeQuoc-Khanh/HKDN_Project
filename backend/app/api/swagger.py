from pathlib import Path
from typing import List, Optional
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.db import crud
from app.db.database import get_db
from app.schemas.contracts import (
    EndpointSpec,
    SrsFileParseRequest,
    SrsFileParseResponse,
    SrsMappingRequest,
    SrsMappingResponse,
    SrsMappingSummary,
    SrsRequirementMappingItem,
    SrsTestCoverageItem,
    SrsTestCoverageResponse,
    SwaggerImportRequest,
    SwaggerImportResponse,
)
from app.services import ai_generator, parser, srs_mapper, srs_parser

router = APIRouter(prefix="/api/swagger", tags=["Swagger"])

_SRS_SAMPLE_PATH = Path(__file__).resolve().parents[3] / "docs" / "minishop_srs_v1_sample.md"


@router.get("/srs-sample")
def get_srs_sample():
    if not _SRS_SAMPLE_PATH.exists():
        raise HTTPException(status_code=404, detail="Không tìm thấy file SRS mẫu")
    return {
        "srs_name": "MiniShop API Lab — SRS v1.0",
        "srs_content": _SRS_SAMPLE_PATH.read_text(encoding="utf-8"),
    }


@router.post("/parse-srs-file", response_model=SrsFileParseResponse)
def parse_srs_file(payload: SrsFileParseRequest):
    """Parse uploaded .docx / .md / .txt SRS document into structured UTF-8 text."""
    try:
        text = srs_parser.parse_uploaded_srs_file(
            payload.filename, payload.content_base64
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    stem = Path(payload.filename).stem or "SRS v1.0"
    return SrsFileParseResponse(
        srs_name=stem,
        srs_content=text,
        char_count=len(text),
    )


@router.post("/import", response_model=SwaggerImportResponse)
def import_swagger(payload: SwaggerImportRequest, db: Session = Depends(get_db)):
    try:
        raw_spec, parsed_endpoints = parser.parse_swagger(payload)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    spec_title = (
        payload.name
        or raw_spec.get("info", {}).get("title")
        or "Swagger V1"
    )
    spec_version = str(raw_spec.get("info", {}).get("version") or "V1")

    spec_row = crud.create_swagger_spec(
        db=db,
        name=spec_title,
        raw_spec_json=raw_spec,
        version=spec_version,
    )
    endpoint_rows = crud.bulk_create_endpoints(
        db=db,
        spec_id=spec_row.id,
        endpoints=parsed_endpoints,
    )
    endpoint_specs = [crud.to_endpoint_spec(r) for r in endpoint_rows]

    return SwaggerImportResponse(
        spec_id=spec_row.id,
        endpoints_count=len(endpoint_specs),
        endpoints=endpoint_specs,
    )


@router.get("/specs")
def list_specs(db: Session = Depends(get_db)):
    specs = crud.list_swagger_specs(db)
    return [
        {
            "spec_id": s.id,
            "name": s.name,
            "version": s.version,
            "created_at": s.created_at,
        }
        for s in specs
    ]


@router.get("/{spec_id}/endpoints", response_model=List[EndpointSpec])
def get_spec_endpoints(spec_id: str, db: Session = Depends(get_db)):
    spec = crud.get_swagger_spec(db, spec_id)
    if not spec:
        raise HTTPException(status_code=404, detail="Swagger spec không tồn tại")
    rows = crud.get_endpoints_by_spec(db, spec_id)
    return [crud.to_endpoint_spec(r) for r in rows]


@router.post("/{spec_id}/srs-mapping", response_model=SrsMappingResponse)
def analyze_srs_mapping(
    spec_id: str,
    payload: SrsMappingRequest,
    db: Session = Depends(get_db),
):
    spec = crud.get_swagger_spec(db, spec_id)
    if not spec:
        raise HTTPException(status_code=404, detail="Swagger spec không tồn tại")

    endpoints = crud.get_endpoints_by_spec(db, spec_id)
    if not endpoints:
        raise HTTPException(status_code=400, detail="Swagger spec chưa có endpoint nào")

    summary, items = srs_mapper.map_srs_to_swagger(payload.srs_content, endpoints)
    mapping_payload = {
        "skill_used": "qa-srs-mapper",
        "summary": summary.model_dump(mode="json"),
        "items": [item.model_dump(mode="json") for item in items],
    }
    saved = crud.save_srs_analysis(
        db=db,
        spec_id=spec_id,
        srs_name=payload.srs_name or "SRS v1.0",
        srs_content=payload.srs_content,
        mapping_json=mapping_payload,
    )

    return SrsMappingResponse(
        analysis_id=saved.id,
        spec_id=spec_id,
        srs_name=saved.srs_name,
        skill_used="qa-srs-mapper",
        summary=summary,
        items=items,
        srs_content=saved.srs_content,
    )


@router.get("/{spec_id}/srs-mapping", response_model=Optional[SrsMappingResponse])
def get_srs_mapping(spec_id: str, db: Session = Depends(get_db)):
    row = crud.get_latest_srs_analysis(db, spec_id)
    if not row:
        return None
    mj = row.mapping_json or {}
    return SrsMappingResponse(
        analysis_id=row.id,
        spec_id=row.spec_id,
        srs_name=row.srs_name,
        skill_used=mj.get("skill_used", "qa-srs-mapper"),
        summary=SrsMappingSummary.model_validate(mj.get("summary", {})),
        items=[
            SrsRequirementMappingItem.model_validate(i) for i in mj.get("items", [])
        ],
        srs_content=row.srs_content,
    )


@router.get("/{spec_id}/srs-coverage", response_model=Optional[SrsTestCoverageResponse])
def get_srs_test_coverage(spec_id: str, db: Session = Depends(get_db)):
    """Compute real-time SRS Requirement <-> Test Case traceability coverage."""
    row = crud.get_latest_srs_analysis(db, spec_id)
    if not row:
        return None
    mj = row.mapping_json or {}
    raw_items = mj.get("items") or []
    test_rows = crud.list_test_cases(db, spec_id=spec_id)
    specs = [crud.to_declarative_test_spec(r) for r in test_rows]

    cov_items: List[SrsTestCoverageItem] = []
    applicable = 0
    missing_in_swagger = 0
    covered = 0
    uncovered_ids: List[str] = []

    for item in raw_items:
        req_id = str(item.get("req_id", "")).strip()
        sw_status = item.get("coverage_status", "PARTIAL")
        matched_ids = [
            tc.test_id
            for tc in specs
            if ai_generator.req_id_matches(req_id, tc.requirement_id)
        ]
        is_covered = len(matched_ids) > 0
        if sw_status == "MISSING_IN_SWAGGER":
            missing_in_swagger += 1
        else:
            applicable += 1
            if is_covered:
                covered += 1
            else:
                uncovered_ids.append(req_id)

        cov_items.append(
            SrsTestCoverageItem(
                req_id=req_id,
                title=str(item.get("title", "")),
                category=str(item.get("category", "FUNCTIONAL")),
                swagger_status=sw_status,
                mapped_endpoints=list(item.get("mapped_endpoints") or []),
                test_count=len(matched_ids),
                test_ids=matched_ids,
                covered_by_tests=is_covered,
            )
        )

    pct = round((covered / applicable * 100.0), 1) if applicable > 0 else 100.0
    return SrsTestCoverageResponse(
        spec_id=spec_id,
        srs_name=row.srs_name,
        total_requirements=len(cov_items),
        applicable_requirements=applicable,
        missing_in_swagger=missing_in_swagger,
        covered_requirements=covered,
        uncovered_req_ids=uncovered_ids,
        srs_test_coverage_pct=pct,
        items=cov_items,
    )
