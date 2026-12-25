from typing import List
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.db import crud
from app.db.database import get_db
from app.schemas.contracts import (
    EndpointSpec,
    SwaggerImportRequest,
    SwaggerImportResponse,
)
from app.services import parser

router = APIRouter(prefix="/api/swagger", tags=["Swagger"])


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
