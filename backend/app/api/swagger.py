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

router = APIRouter(prefix="/api/swagger", tags=["Swagger"])


@router.post("/import", response_model=SwaggerImportResponse)
def import_swagger(payload: SwaggerImportRequest, db: Session = Depends(get_db)):
    # TODO (TV 2 - Backend Core): Gọi app.services.parser.parse_swagger(payload)
    # Sau đó gọi crud.create_swagger_spec(...) và crud.bulk_create_endpoints(...)
    raise HTTPException(
        status_code=501,
        detail="Swagger parser chưa được triển khai (TV 2 phụ trách).",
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
