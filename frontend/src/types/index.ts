export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
export type TestType = 'positive' | 'negative' | 'boundary';
export type ValidationStatus = 'Valid' | 'Warning' | 'Invalid Schema';
export type RunStatus = 'PASS' | 'FAIL' | 'ERROR';
export type TeardownStatus = 'CLEANED' | 'SKIPPED' | 'FAILED' | 'NOT_REQUIRED' | string;

export interface FieldRule {
  type?: string;
  format?: string;
  min?: number;
  max?: number;
  minLength?: number;
  maxLength?: number;
  pattern?: string;
  enum?: unknown[];
  required?: boolean;
  description?: string;
  default?: unknown;

  properties?: Record<string, FieldRule>;
  items?: FieldRule;
}

export interface EndpointSpec {
  endpoint_id: string;
  path: string;
  method: HttpMethod;
  summary: string;

  rules: Record<string, FieldRule>;
  required_fields: string[];
  rule_hash: string;

  operation_id?: string;
  tags?: string[];
  params?: Array<{ name: string; in: 'path' | 'query' | 'header'; required?: boolean; schema?: FieldRule }>;
  responses?: Record<string, { description?: string; schema?: Record<string, unknown> }>;
}

export interface Prerequisite {
  action: string;
  extract?: Record<string, string>;
}

export interface DeclarativeTestSpec {
  test_id: string;
  endpoint_id: string;
  field_path: string;
  rule_hash: string;
  test_type: TestType;
  title: string;
  prerequisites?: Prerequisite[];
  request: {
    method: HttpMethod;
    path: string;
    headers?: Record<string, string>;
    query?: Record<string, unknown>;
    body?: unknown;
  };
  extract_vars?: Record<string, string>;
  assertions: {
    expected_status: number;
    schema_check: boolean;
    business_check?: {
      method: HttpMethod;
      path: string;
      expected_status: number;
      json_path?: string;
      expected_value?: unknown;
    } | null;
  };
  teardown?: {
    method: HttpMethod;
    path: string;
    body?: unknown;
  } | null;
  validation_status?: ValidationStatus;
  validation_errors?: ValidationError[];
}

export interface ValidationError {
  code?: string;
  field_path?: string;
  message: string;
  severity?: 'error' | 'warning';
}

export interface TestCase extends DeclarativeTestSpec {
  validation_status: ValidationStatus;
  validation_errors: ValidationError[];
  updated_at?: string;
}

export interface HttpStatusTier {
  passed: boolean;
  expected: number;
  actual: number;
}

export interface ResponseSchemaTier {
  passed: boolean;
  errors: string[];
}

export interface BusinessStateTier {
  passed: boolean;
  detail: string;
}

export interface AssertionTiers {
  http_status: HttpStatusTier;
  response_schema: ResponseSchemaTier;
  business_state: BusinessStateTier;
}

export interface ExecutionResult {
  run_batch_id: string;
  test_id: string;
  test_title?: string;
  endpoint_id?: string;
  test_type?: TestType;
  overall_status: RunStatus;
  tiers: AssertionTiers;
  teardown_status: TeardownStatus;
  teardown_detail?: string;
  latency_ms: number;
  request_sent?: {
    method: string;
    url: string;
    headers?: Record<string, string>;
    body?: unknown;
  };
  response_received?: {
    status_code: number;
    headers?: Record<string, string>;
    body?: unknown;
  };
  executed_at?: string;
}

export interface RunSummary {
  total: number;
  pass: number;
  fail: number;
  error?: number;
  pass_rate_pct?: number;
  coverage_pct: number;
}

export interface ExecuteRunResponse {
  run_batch_id: string;
  summary: RunSummary;
  results: ExecutionResult[];
}

export interface CoverageReport {
  run_batch_id: string;
  endpoint_coverage_pct: number;
  method_coverage_pct: number;
  summary: RunSummary;
  covered_endpoints?: string[];
  uncovered_endpoints?: string[];
  distribution?: Record<TestType, { total: number; passed: number; failed: number }>;
  by_status?: Record<ValidationStatus, number>;
  results?: ExecutionResult[];
  generated_at?: string;
}

export interface SwaggerImportRequest {
  source_type: 'url' | 'file';
  content: string;
  name?: string;
}

export interface SwaggerImportResponse {
  spec_id: string;
  name?: string;
  version?: string;
  endpoints_count: number;
  endpoints: EndpointSpec[];
}

export interface GenerateTestsRequest {
  spec_id: string;
  endpoint_ids: string[];
  test_types?: TestType[];
}

export interface GenerateTestsResponse {
  spec_id?: string;
  test_cases: TestCase[];
  healed_count?: number;
}

export interface ValidateTestsRequest {
  test_case_ids?: string[];

  spec?: DeclarativeTestSpec;
}

export interface ValidationResultItem {
  test_id: string;
  validation_status: ValidationStatus;
  validation_errors: ValidationError[];
}

export interface ValidateTestsResponse {
  results: ValidationResultItem[];
}

export interface ExecuteRunRequest {
  spec_id: string;
  test_case_ids: string[];
  target_base_url: string;
}

export interface SwaggerSpecMeta {
  id: string;
  name: string;
  version: string;
  raw_spec_json?: Record<string, unknown>;
  created_at?: string;
}
