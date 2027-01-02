export type HttpMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
export type ValidationStatus = "Valid" | "Warning" | "Invalid Schema";
export type TestType = "positive" | "negative" | "boundary";
export type OverallStatus = "PASS" | "FAIL" | "ERROR";
export type FailureCategory =
  | "NONE"
  | "SETUP_ERROR"
  | "UNEXPECTED_FAILURE"
  | "INTENTIONAL_INCOMPATIBILITY";
export type TeardownStatus = "CLEANED" | "SKIPPED" | "FAILED";

export interface SwaggerSpecSummary {
  spec_id: string;
  name: string;
  version: string;
  created_at: string;
}

export interface EndpointSpec {
  endpoint_id: string;
  path: string;
  method: HttpMethod;
  summary: string;
  required_fields: string[];
  params_schema: Record<string, any>;
  body_schema: Record<string, any>;
  rules: Record<string, any>;
  rule_hash: string;
}

export interface SwaggerImportResponse {
  spec_id: string;
  endpoints_count: number;
  endpoints: EndpointSpec[];
}

export interface PrerequisiteStep {
  action: string;
  headers: Record<string, string>;
  body: Record<string, any> | null;
  extract: Record<string, string>;
}

export interface RequestSpec {
  method: HttpMethod;
  path: string;
  headers: Record<string, string>;
  query: Record<string, any>;
  body: any;
}

export interface BusinessCheckSpec {
  method: HttpMethod;
  path: string;
  expected_status: number;
  expected_fields: Record<string, any>;
}

export interface AssertionsSpec {
  expected_status: number;
  schema_check: boolean;
  expected_headers?: Record<string, string>;
  expected_body_fields?: Record<string, any>;
  business_check: BusinessCheckSpec | null;
}

export interface TeardownSpec {
  method: "DELETE" | "PUT" | "PATCH" | "POST";
  path: string;
  headers: Record<string, string>;
}

export interface DeclarativeTestSpec {
  test_id: string;
  endpoint_id: string;
  stable_key?: string | null;
  operation_id?: string | null;
  requirement_id?: string | null;
  field_path: string;
  rule_hash: string;
  test_type: TestType;
  title: string;
  prerequisites: PrerequisiteStep[];
  request: RequestSpec;
  extract_vars: Record<string, string>;
  assertions: AssertionsSpec;
  teardown: TeardownSpec | null;
  validation_status: ValidationStatus;
  validation_errors: string[];
}

export interface HttpStatusTier {
  passed: boolean;
  expected: number;
  actual: number | null;
}

export interface ResponseSchemaTier {
  passed: boolean;
  errors: string[];
}

export interface BusinessStateTier {
  passed: boolean;
  detail: string;
}

export interface ExecutionTiers {
  http_status: HttpStatusTier;
  response_schema: ResponseSchemaTier;
  business_state: BusinessStateTier;
}

export interface ExecutionResult {
  run_batch_id: string;
  test_id: string;
  overall_status: OverallStatus;
  failure_category?: FailureCategory;
  tiers: ExecutionTiers;
  teardown_status: TeardownStatus;
  latency_ms: number;
  request_sent: Record<string, any> | null;
  response_received: Record<string, any> | null;
}

export interface RunSummary {
  total: number;
  passed: number;
  failed: number;
  errors: number;
  setup_errors?: number;
  executable_test_rate_pct?: number;
  endpoint_coverage_pct: number;
  method_coverage_pct: number;
}

export interface RunExecuteResponse {
  run_batch_id: string;
  summary: RunSummary;
  results: ExecutionResult[];
}

export interface RunBatchSummary {
  run_batch_id: string;
  spec_id: string | null;
  total: number;
  passed: number;
  failed: number;
  errors: number;
  executed_at: string;
}

export type SrsCoverageStatus = "COVERED" | "PARTIAL" | "MISSING_IN_SWAGGER";

export interface SrsRequirementMappingItem {
  req_id: string;
  title: string;
  category: string;
  coverage_status: SrsCoverageStatus;
  mapped_endpoints: string[];
  gap_detail: string;
  recommended_tests: string[];
}

export interface SrsMappingSummary {
  total_requirements: number;
  covered: number;
  partial: number;
  missing_in_swagger: number;
  srs_coverage_pct: number;
}

export interface SrsMappingResponse {
  analysis_id: string;
  spec_id: string;
  srs_name: string;
  skill_used: string;
  summary: SrsMappingSummary;
  items: SrsRequirementMappingItem[];
  srs_content: string;
}

export type ReviewVerdict = "APPROVED" | "NEEDS_REVISION" | "REJECTED";

export interface TestCaseReviewItem {
  test_id: string;
  verdict: ReviewVerdict;
  quality_score: number;
  issues: string[];
  suggestions: string[];
}

export interface TestReviewResponse {
  skill_used: string;
  average_score: number;
  approved: number;
  needs_revision: number;
  rejected: number;
  suite_gaps: string[];
  items: TestCaseReviewItem[];
}

export interface AiSkillInfo {
  name: string;
  role: string;
  description: string;
  file: string;
}

export interface SrsTestCoverageItem {
  req_id: string;
  title: string;
  category: string;
  swagger_status: SrsCoverageStatus;
  mapped_endpoints: string[];
  test_count: number;
  test_ids: string[];
  covered_by_tests: boolean;
}

export interface SrsTestCoverageResponse {
  spec_id: string;
  srs_name: string;
  total_requirements: number;
  applicable_requirements: number;
  missing_in_swagger: number;
  covered_requirements: number;
  uncovered_req_ids: string[];
  srs_test_coverage_pct: number;
  items: SrsTestCoverageItem[];
}
