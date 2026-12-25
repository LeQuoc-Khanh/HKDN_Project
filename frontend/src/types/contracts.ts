export type HttpMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
export type ValidationStatus = "Valid" | "Warning" | "Invalid Schema";
export type TestType = "positive" | "negative" | "boundary";
export type OverallStatus = "PASS" | "FAIL" | "ERROR";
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
