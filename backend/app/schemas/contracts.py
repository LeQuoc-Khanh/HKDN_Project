from typing import Any, Dict, List, Literal, Optional
from pydantic import BaseModel, ConfigDict, Field

# ==========================================
# 1. ENDPOINT SPEC (Output của Swagger Parser)
# ==========================================
class EndpointSpec(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    endpoint_id: str = Field(..., description="ID duy nhất của endpoint (UUID hoặc mã ep_xx)")
    path: str = Field(..., examples=["/api/products"])
    method: Literal["GET", "POST", "PUT", "PATCH", "DELETE"]
    summary: Optional[str] = ""
    required_fields: List[str] = Field(default_factory=list)
    params_schema: Dict[str, Any] = Field(default_factory=dict)
    body_schema: Dict[str, Any] = Field(default_factory=dict)
    rules: Dict[str, Any] = Field(
        default_factory=dict,
        description="Quy tắc validation trích xuất từ Swagger (type, min, max, enum, format...)",
    )
    rule_hash: str = Field(..., description="SHA-256 hash của schema/rules phục vụ Maintain")


# ==========================================
# 2. DECLARATIVE TEST SPEC (Output của AI + Input của Validator & Runner)
# ==========================================
class PrerequisiteStep(BaseModel):
    action: str = Field(..., description="Ví dụ: 'POST /auth/login'")
    headers: Dict[str, str] = Field(default_factory=dict)
    body: Optional[Dict[str, Any]] = None
    extract: Dict[str, str] = Field(
        default_factory=dict,
        description="Map tên biến -> JSONPath, ví dụ {'token': '$.access_token'}",
    )


class RequestSpec(BaseModel):
    method: Literal["GET", "POST", "PUT", "PATCH", "DELETE"]
    path: str
    headers: Dict[str, str] = Field(default_factory=dict)
    query: Dict[str, Any] = Field(default_factory=dict)
    body: Optional[Any] = None


class BusinessCheckSpec(BaseModel):
    method: Literal["GET", "POST", "PUT", "PATCH", "DELETE"] = "GET"
    path: str
    expected_status: int = 200
    expected_fields: Dict[str, Any] = Field(default_factory=dict)


class AssertionsSpec(BaseModel):
    expected_status: int
    schema_check: bool = True
    expected_headers: Dict[str, str] = Field(
        default_factory=dict,
        description="Kiểm tra header của response chính, vd {'Location': '__not_null__'} cho HTTP 201",
    )
    expected_body_fields: Dict[str, Any] = Field(
        default_factory=dict,
        description="Kiểm tra field trên body response chính, vd {'error.code': 'CART_EMPTY'}",
    )
    business_check: Optional[BusinessCheckSpec] = None


class TeardownSpec(BaseModel):
    method: Literal["DELETE", "PUT", "PATCH", "POST"] = "DELETE"
    path: str
    headers: Dict[str, str] = Field(default_factory=dict)


ValidationStatus = Literal["Valid", "Warning", "Invalid Schema"]
TestType = Literal["positive", "negative", "boundary"]


class DeclarativeTestSpec(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    test_id: str
    endpoint_id: str
    stable_key: Optional[str] = Field(
        default=None,
        description="Mã định danh ổn định xuyên suốt V1 -> V2, vd 'createOrder::positive::body.cartId'",
    )
    operation_id: Optional[str] = Field(
        default=None,
        description="operationId từ OpenAPI để map V1 -> V2",
    )
    requirement_id: Optional[str] = Field(
        default=None,
        description="Mã yêu cầu SRS, vd 'FR-08', 'D06', 'API-01'",
    )
    field_path: str = Field(..., description="Đường dẫn field đang test, ví dụ: 'body.price'")
    rule_hash: str = Field(..., description="Hash khớp với EndpointSpec.rule_hash")
    test_type: TestType
    title: str
    prerequisites: List[PrerequisiteStep] = Field(default_factory=list)
    request: RequestSpec
    extract_vars: Dict[str, str] = Field(
        default_factory=dict,
        description="Trích xuất biến động từ response chính, ví dụ {'created_id': '$.id'}",
    )
    assertions: AssertionsSpec
    teardown: Optional[TeardownSpec] = None
    validation_status: ValidationStatus = "Warning"
    validation_errors: List[str] = Field(default_factory=list)


# ==========================================
# 3. EXECUTION RESULT (Output của Test Runner 3 tầng)
# ==========================================
class HttpStatusTier(BaseModel):
    passed: bool
    expected: int
    actual: Optional[int] = None


class ResponseSchemaTier(BaseModel):
    passed: bool
    errors: List[str] = Field(default_factory=list)


class BusinessStateTier(BaseModel):
    passed: bool
    detail: str = ""


class ExecutionTiers(BaseModel):
    http_status: HttpStatusTier
    response_schema: ResponseSchemaTier
    business_state: BusinessStateTier


FailureCategory = Literal[
    "NONE",
    "SETUP_ERROR",
    "UNEXPECTED_FAILURE",
    "INTENTIONAL_INCOMPATIBILITY",
]


class ExecutionResult(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    run_batch_id: str
    test_id: str
    overall_status: Literal["PASS", "FAIL", "ERROR"]
    failure_category: FailureCategory = "NONE"
    tiers: ExecutionTiers
    teardown_status: Literal["CLEANED", "SKIPPED", "FAILED"] = "SKIPPED"
    latency_ms: int = 0
    request_sent: Optional[Dict[str, Any]] = None
    response_received: Optional[Dict[str, Any]] = None


# ==========================================
# 4. REST API REQUEST / RESPONSE CONTRACTS (FE <-> BE)
# ==========================================
class SwaggerImportRequest(BaseModel):
    source_type: Literal["url", "file"]
    name: Optional[str] = "Swagger V1"
    content: str = Field(..., description="URL tới openapi.json hoặc chuỗi JSON/YAML thô")


class SwaggerImportResponse(BaseModel):
    spec_id: str
    endpoints_count: int
    endpoints: List[EndpointSpec]


class TestGenerateRequest(BaseModel):
    spec_id: str
    endpoint_ids: List[str] = Field(default_factory=list)
    replace_existing: bool = True
    srs_content: Optional[str] = Field(
        default=None,
        description="Nội dung SRS truyền trực tiếp (nếu có sẽ tự động map SRS ↔ Swagger trước khi sinh test)",
    )
    srs_name: Optional[str] = Field(default=None)
    enforce_srs_coverage: bool = Field(
        default=True,
        description="Ép AI sinh đủ test case cover 100% các yêu cầu SRS khớp Swagger (kèm vòng audit & bù gap)",
    )


class TestBulkDeleteRequest(BaseModel):
    test_case_ids: List[str]


class TestValidateRequest(BaseModel):
    test_case_ids: List[str]


class RunExecuteRequest(BaseModel):
    spec_id: str
    test_case_ids: List[str] = Field(default_factory=list)
    target_base_url: Optional[str] = None


class RunSummary(BaseModel):
    total: int
    passed: int
    failed: int
    errors: int
    setup_errors: int = 0
    executable_test_rate_pct: float = 0.0
    endpoint_coverage_pct: float
    method_coverage_pct: float


class RunExecuteResponse(BaseModel):
    run_batch_id: str
    summary: RunSummary
    results: List[ExecutionResult]


# ==========================================
# 5. SRS MAPPING, QA SENIOR REVIEW & PLAYWRIGHT EXPORT
# ==========================================
SrsCoverageStatus = Literal["COVERED", "PARTIAL", "MISSING_IN_SWAGGER"]


class SrsMappingRequest(BaseModel):
    srs_name: Optional[str] = "SRS v1.0"
    srs_content: str = Field(..., min_length=10, description="Nội dung SRS / Requirements dạng text hoặc Markdown")


class SrsFileParseRequest(BaseModel):
    filename: str
    content_base64: str


class SrsFileParseResponse(BaseModel):
    srs_name: str
    srs_content: str
    char_count: int


class SrsRequirementMappingItem(BaseModel):
    req_id: str
    title: str
    category: str = "FUNCTIONAL"
    coverage_status: SrsCoverageStatus
    mapped_endpoints: List[str] = Field(default_factory=list)
    gap_detail: str = ""
    recommended_tests: List[str] = Field(default_factory=list)


class SrsMappingSummary(BaseModel):
    total_requirements: int
    covered: int
    partial: int
    missing_in_swagger: int
    srs_coverage_pct: float


class SrsMappingResponse(BaseModel):
    analysis_id: str
    spec_id: str
    srs_name: str
    skill_used: str = "qa-srs-mapper"
    summary: SrsMappingSummary
    items: List[SrsRequirementMappingItem]
    srs_content: str = ""


ReviewVerdict = Literal["APPROVED", "NEEDS_REVISION", "REJECTED"]


class TestReviewRequest(BaseModel):
    spec_id: str
    test_case_ids: List[str] = Field(default_factory=list)


class TestCaseReviewItem(BaseModel):
    test_id: str
    verdict: ReviewVerdict
    quality_score: int = Field(ge=0, le=100)
    issues: List[str] = Field(default_factory=list)
    suggestions: List[str] = Field(default_factory=list)


class TestReviewResponse(BaseModel):
    skill_used: str = "qa-senior-reviewer"
    average_score: float
    approved: int
    needs_revision: int
    rejected: int
    suite_gaps: List[str] = Field(default_factory=list)
    items: List[TestCaseReviewItem]


class PlaywrightExportRequest(BaseModel):
    spec_id: str
    test_case_ids: List[str] = Field(default_factory=list)
    target_base_url: Optional[str] = None


class SrsTestCoverageItem(BaseModel):
    req_id: str
    title: str
    category: str = "FUNCTIONAL"
    swagger_status: SrsCoverageStatus
    mapped_endpoints: List[str] = Field(default_factory=list)
    test_count: int = 0
    test_ids: List[str] = Field(default_factory=list)
    covered_by_tests: bool = False


class SrsTestCoverageResponse(BaseModel):
    spec_id: str
    srs_name: str
    total_requirements: int
    applicable_requirements: int
    missing_in_swagger: int
    covered_requirements: int
    uncovered_req_ids: List[str] = Field(default_factory=list)
    srs_test_coverage_pct: float
    items: List[SrsTestCoverageItem] = Field(default_factory=list)