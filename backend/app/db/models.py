import uuid
from datetime import datetime, timezone

from sqlalchemy import Boolean, Column, DateTime, ForeignKey, Integer, JSON, String, Text
from sqlalchemy.orm import relationship

from app.db.database import Base


def generate_uuid() -> str:
    return str(uuid.uuid4())


def utc_now() -> datetime:
    return datetime.now(timezone.utc)


class SwaggerSpecModel(Base):
    __tablename__ = "swagger_specs"

    id = Column(String(36), primary_key=True, default=generate_uuid)
    name = Column(String(255), nullable=False)
    version = Column(String(50), default="V1", nullable=False)
    raw_spec_json = Column(JSON, nullable=False)
    created_at = Column(DateTime(timezone=True), default=utc_now)

    endpoints = relationship(
        "EndpointModel", back_populates="spec", cascade="all, delete-orphan"
    )
    srs_analyses = relationship(
        "SrsAnalysisModel", back_populates="spec", cascade="all, delete-orphan"
    )


class SrsAnalysisModel(Base):
    __tablename__ = "srs_analyses"

    id = Column(String(36), primary_key=True, default=generate_uuid)
    spec_id = Column(String(36), ForeignKey("swagger_specs.id"), nullable=False, index=True)
    srs_name = Column(String(255), default="SRS v1.0", nullable=False)
    srs_content = Column(Text, nullable=False)
    mapping_json = Column(JSON, nullable=False)
    created_at = Column(DateTime(timezone=True), default=utc_now)

    spec = relationship("SwaggerSpecModel", back_populates="srs_analyses")


class EndpointModel(Base):
    __tablename__ = "endpoints"

    id = Column(String(36), primary_key=True, default=generate_uuid)
    spec_id = Column(String(36), ForeignKey("swagger_specs.id"), nullable=False, index=True)
    path = Column(Text, nullable=False)
    method = Column(String(16), nullable=False)
    summary = Column(Text, default="")
    params_schema = Column(JSON, default=dict)
    body_schema = Column(JSON, default=dict)
    rules_json = Column(JSON, default=dict)
    rule_hash = Column(String(128), nullable=False, index=True)

    spec = relationship("SwaggerSpecModel", back_populates="endpoints")
    test_cases = relationship(
        "TestCaseModel", back_populates="endpoint", cascade="all, delete-orphan"
    )


class TestCaseModel(Base):
    __tablename__ = "test_cases"

    id = Column(String(36), primary_key=True, default=generate_uuid)
    endpoint_id = Column(String(36), ForeignKey("endpoints.id"), nullable=False, index=True)
    field_path = Column(String(255), nullable=False)
    rule_hash = Column(String(128), nullable=False, index=True)
    test_type = Column(String(32), nullable=False)  # positive | negative | boundary
    title = Column(Text, nullable=False)
    spec_json = Column(JSON, nullable=False)  # Lưu trọn bộ DeclarativeTestSpec JSON
    validation_status = Column(String(32), default="Warning", nullable=False)  # Valid | Warning | Invalid Schema
    validation_errors = Column(JSON, default=list)
    updated_at = Column(DateTime(timezone=True), default=utc_now, onupdate=utc_now)

    endpoint = relationship("EndpointModel", back_populates="test_cases")
    run_logs = relationship(
        "RunLogModel", back_populates="test_case", cascade="all, delete-orphan"
    )


class RunLogModel(Base):
    __tablename__ = "run_logs"

    id = Column(String(36), primary_key=True, default=generate_uuid)
    run_batch_id = Column(String(36), nullable=False, index=True)
    test_case_id = Column(String(36), ForeignKey("test_cases.id"), nullable=False, index=True)
    status = Column(String(16), nullable=False)  # PASS | FAIL | ERROR
    status_check = Column(Boolean, default=False)
    schema_check = Column(Boolean, default=False)
    business_check = Column(Boolean, default=False)
    latency_ms = Column(Integer, default=0)
    request_sent = Column(JSON, nullable=True)
    response_received = Column(JSON, nullable=True)
    teardown_status = Column(String(32), default="SKIPPED")  # CLEANED | SKIPPED | FAILED
    executed_at = Column(DateTime(timezone=True), default=utc_now)

    test_case = relationship("TestCaseModel", back_populates="run_logs")