import uuid
from datetime import datetime, timezone
from sqlalchemy import Column, DateTime, ForeignKey, String, Text
from app.db.database import Base

def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()

class SwaggerSpec(Base):
    __tablename__ = "swagger_specs"
    id = Column(String, primary_key=True, default=lambda: str(uuid.uuid4()))
    name = Column(String, nullable=False)
    version = Column(String, default="1.0.0")
    source_url = Column(String, nullable=True)
    raw_spec_json = Column(Text, nullable=False)
    created_at = Column(String, default=now_iso)

class EndpointRecord(Base):
    __tablename__ = "endpoints"
    id = Column(String, primary_key=True, default=lambda: str(uuid.uuid4()))
    spec_id = Column(String, ForeignKey("swagger_specs.id"), index=True)
    endpoint_key = Column(String, nullable=False)  # ep_01, ep_02...
    path = Column(String, nullable=False)
    method = Column(String, nullable=False)
    summary = Column(String, default="")
    operation_id = Column(String, nullable=True)
    rules_json = Column(Text, nullable=False)
    rule_hash = Column(String, nullable=False, index=True)

class TestCaseRecord(Base):
    __tablename__ = "test_cases"
    id = Column(String, primary_key=True, default=lambda: str(uuid.uuid4()))
    endpoint_id = Column(String, ForeignKey("endpoints.id"), index=True)
    field_path = Column(String, default="$")
    rule_hash = Column(String, nullable=False)
    test_type = Column(String, default="positive")
    title = Column(String, nullable=False)
    spec_json = Column(Text, nullable=False)
    validation_status = Column(String, default="Warning")
    validation_errors_json = Column(Text, default="[]")
    updated_at = Column(String, default=now_iso)

class RunLogRecord(Base):
    __tablename__ = "run_logs"
    id = Column(String, primary_key=True, default=lambda: str(uuid.uuid4()))
    run_batch_id = Column(String, index=True)
    test_case_id = Column(String, ForeignKey("test_cases.id"), index=True)
    endpoint_id = Column(String, index=True)
    overall_status = Column(String, nullable=False)
    result_json = Column(Text, nullable=False)
    executed_at = Column(String, default=now_iso)
